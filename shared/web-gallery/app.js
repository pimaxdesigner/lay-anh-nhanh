/* Pimax Studio — Lấy Ảnh Nhanh
 * Client-side Liquid Glass Gallery & Real 3D .cube LUT Photo Editor
 */
(function () {
  "use strict";

  // ----- State -----
  const state = {
    branding: {
      studioName: "Pimax Studio",
      phone: "0963 594 519",
      phoneRaw: "0963594519",
      sessionTitle: "Khoảnh khắc của bạn",
      sessionLabel: "Phiên chia sẻ nhanh",
      eyebrow: "CANON EOS R6 MARK II • LẤY ẢNH TỨC THÌ",
    },
    photos: [],
    luts: [],
    lutCache: new Map(), // id -> { size, data: Float32Array }
    activeCat: "all",
    selectMode: false,
    selectedIds: new Set(),

    // Editor state
    currentIdx: 0,
    sourceImg: null,
    comparing: false,
    renderTimer: null,
    edits: defaultEdits(),
  };

  function defaultEdits() {
    return {
      lutId: null,
      lutIntensity: 0.85,
      skinSmooth: 0,
      skinGlow: 0,
      exposure: 0,
      contrast: 0,
      warmth: 0,
      saturation: 0,
      crop: "original",
      frame: "none",
    };
  }

  // ----- DOM Refs -----
  const $ = (id) => document.getElementById(id);
  const el = {
    ambientPhoto: $("ambientPhoto"),
    zaloBanner: $("zaloBanner"),
    dismissZaloBtn: $("dismissZaloBtn"),
    studioName: $("studioName"),
    sessionLabel: $("sessionLabel"),
    heroEyebrow: $("heroEyebrow"),
    heroTitle: $("heroTitle"),
    photoCountBadge: $("photoCountBadge"),
    footerStudioName: $("footerStudioName"),
    callLink: $("callLink"),
    zaloLink: $("zaloLink"),
    dockContactBtn: $("dockContactBtn"),
    photoGrid: $("photoGrid"),
    emptyState: $("emptyState"),
    gridHint: $("gridHint"),
    btnStartMulti: $("btnStartMulti"),
    btnOpenFirstEdit: $("btnOpenFirstEdit"),
    dockSelectBtn: $("dockSelectBtn"),
    dockSelectLabel: $("dockSelectLabel"),
    dockDownloadBtn: $("dockDownloadBtn"),
    dockDownloadLabel: $("dockDownloadLabel"),
    editorModal: $("editorModal"),
    closeEditorBtn: $("closeEditorBtn"),
    editorCounter: $("editorCounter"),
    compareBtn: $("compareBtn"),
    compareBadge: $("compareBadge"),
    prevPhotoBtn: $("prevPhotoBtn"),
    nextPhotoBtn: $("nextPhotoBtn"),
    editorCanvas: $("editorCanvas"),
    editorLoading: $("editorLoading"),
    lutStrip: $("lutStrip"),
    importCubeInput: $("importCubeInput"),
    lutIntensity: $("lutIntensity"),
    lutIntensityVal: $("lutIntensityVal"),
    skinSmooth: $("skinSmooth"),
    skinSmoothVal: $("skinSmoothVal"),
    skinGlow: $("skinGlow"),
    skinGlowVal: $("skinGlowVal"),
    adjExposure: $("adjExposure"),
    adjExposureVal: $("adjExposureVal"),
    adjContrast: $("adjContrast"),
    adjContrastVal: $("adjContrastVal"),
    adjWarmth: $("adjWarmth"),
    adjWarmthVal: $("adjWarmthVal"),
    adjSaturation: $("adjSaturation"),
    adjSaturationVal: $("adjSaturationVal"),
    resetEditBtn: $("resetEditBtn"),
    savePhotoBtn: $("savePhotoBtn"),
    saveGuideModal: $("saveGuideModal"),
    saveGuideImg: $("saveGuideImg"),
    closeSaveGuideBtn: $("closeSaveGuideBtn"),
    toast: $("toast"),
  };

  let toastTimer = null;
  function showToast(msg, ms = 2600) {
    el.toast.textContent = msg;
    el.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add("hidden"), ms);
  }

  function isIOS() {
    return /iPhone|iPad|iPod/i.test(navigator.userAgent);
  }

  function detectZalo() {
    if (/Zalo/i.test(navigator.userAgent)) {
      el.zaloBanner.classList.remove("hidden");
    }
  }

  // ----- Parse .cube 3D LUT -----
  function parseCubeLUT(text) {
    const lines = text.split(/\r?\n/);
    let size = 0;
    const vals = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("TITLE") || line.startsWith("DOMAIN_")) continue;
      if (line.startsWith("LUT_3D_SIZE")) {
        size = parseInt(line.split(/\s+/)[1], 10);
        continue;
      }
      const parts = line.split(/\s+/);
      if (parts.length >= 3) {
        const r = parseFloat(parts[0]);
        const g = parseFloat(parts[1]);
        const b = parseFloat(parts[2]);
        if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
          vals.push(r, g, b);
        }
      }
    }
    if (!size || vals.length < size * size * size * 3) {
      throw new Error("File .cube không hợp lệ");
    }
    return { size, data: new Float32Array(vals) };
  }

  async function ensureLutLoaded(lutId) {
    if (!lutId) return null;
    if (state.lutCache.has(lutId)) return state.lutCache.get(lutId);
    const meta = state.luts.find((l) => l.id === lutId);
    if (!meta || !meta.url) return null;
    const res = await fetch(meta.url);
    const text = await res.text();
    const parsed = parseCubeLUT(text);
    state.lutCache.set(lutId, parsed);
    return parsed;
  }

  function sampleLutTrilinear(lut, r, g, b) {
    const s = lut.size;
    const d = lut.data;
    const maxIdx = s - 1;
    const rf = Math.max(0, Math.min(1, r)) * maxIdx;
    const gf = Math.max(0, Math.min(1, g)) * maxIdx;
    const bf = Math.max(0, Math.min(1, b)) * maxIdx;

    const r0 = Math.floor(rf), r1 = Math.min(maxIdx, r0 + 1), rt = rf - r0;
    const g0 = Math.floor(gf), g1 = Math.min(maxIdx, g0 + 1), gt = gf - g0;
    const b0 = Math.floor(bf), b1 = Math.min(maxIdx, b0 + 1), bt = bf - b0;

    const idx = (ri, gi, bi) => ((bi * s + gi) * s + ri) * 3;
    const i000 = idx(r0, g0, b0), i100 = idx(r1, g0, b0);
    const i010 = idx(r0, g1, b0), i110 = idx(r1, g1, b0);
    const i001 = idx(r0, g0, b1), i101 = idx(r1, g0, b1);
    const i011 = idx(r0, g1, b1), i111 = idx(r1, g1, b1);

    const out = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const c00 = d[i000 + c] * (1 - rt) + d[i100 + c] * rt;
      const c10 = d[i010 + c] * (1 - rt) + d[i110 + c] * rt;
      const c01 = d[i001 + c] * (1 - rt) + d[i101 + c] * rt;
      const c11 = d[i011 + c] * (1 - rt) + d[i111 + c] * rt;
      const c0 = c00 * (1 - gt) + c10 * gt;
      const c1 = c01 * (1 - gt) + c11 * gt;
      out[c] = c0 * (1 - bt) + c1 * bt;
    }
    return out;
  }

  // ----- Skin Probability Mask (keeps eyes/hair/background sharp) -----
  function skinMask(r, g, b) {
    // Simple YCbCr skin region approximation
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    const cbDist = Math.abs(cb - 106) / 26;
    const crDist = Math.abs(cr - 151) / 24;
    const d = Math.max(cbDist, crDist);
    if (d >= 1.15) return 0;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (l < 42 || l > 246) return 0;
    return Math.max(0, Math.min(1, 1.15 - d));
  }

  // ----- Compute Crop Rect -----
  function getCropRect(iw, ih, ratioStr) {
    if (ratioStr === "original") return { sx: 0, sy: 0, sw: iw, sh: ih };
    const [rw, rh] = ratioStr.split(":").map(Number);
    const target = rw / rh;
    const current = iw / ih;
    let sw = iw, sh = ih, sx = 0, sy = 0;
    if (current > target) {
      sw = Math.round(ih * target);
      sx = Math.round((iw - sw) / 2);
    } else {
      sh = Math.round(iw / target);
      sy = Math.round((ih - sh) / 2);
    }
    return { sx, sy, sw, sh };
  }

  // ----- Render Photo Pipeline to Target Canvas -----
  async function renderToCanvas(canvas, maxDim, bypassEdits) {
    if (!state.sourceImg) return;
    const img = state.sourceImg;
    const crop = getCropRect(img.naturalWidth, img.naturalHeight, bypassEdits ? "original" : state.edits.crop);

    const scale = maxDim ? Math.min(1, maxDim / Math.max(crop.sw, crop.sh)) : 1;
    const dw = Math.max(1, Math.round(crop.sw * scale));
    const dh = Math.max(1, Math.round(crop.sh * scale));

    const isPolaroid = !bypassEdits && state.edits.frame === "polaroid";
    const padSide = isPolaroid ? Math.round(Math.min(dw, dh) * 0.055) : 0;
    const padBottom = isPolaroid ? Math.round(Math.min(dw, dh) * 0.17) : 0;

    canvas.width = dw + padSide * 2;
    canvas.height = dh + padSide + padBottom;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    if (isPolaroid) {
      ctx.fillStyle = "#faf7f2";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    // Offscreen work canvas for image pixels
    const work = document.createElement("canvas");
    work.width = dw;
    work.height = dh;
    const wctx = work.getContext("2d", { willReadFrequently: true });
    wctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, dw, dh);

    if (!bypassEdits) {
      const e = state.edits;
      const needsPixel =
        e.lutId || e.skinSmooth > 0 || e.skinGlow > 0 ||
        e.exposure !== 0 || e.contrast !== 0 || e.warmth !== 0 || e.saturation !== 0;

      if (needsPixel) {
        let lut = null;
        if (e.lutId) {
          try {
            lut = await ensureLutLoaded(e.lutId);
          } catch (err) {
            console.warn("LUT load error:", err);
          }
        }

        const imgData = wctx.getImageData(0, 0, dw, dh);
        const px = imgData.data;

        // Precompute softly blurred copy only if skin smoothing > 0
        let blurPx = null;
        if (e.skinSmooth > 0) {
          const bCanvas = document.createElement("canvas");
          bCanvas.width = dw;
          bCanvas.height = dh;
          const bctx = bCanvas.getContext("2d", { willReadFrequently: true });
          const blurRadius = Math.max(1.5, Math.min(8, (dw / 900) * (e.skinSmooth / 20)));
          bctx.filter = `blur(${blurRadius.toFixed(1)}px)`;
          bctx.drawImage(work, 0, 0);
          blurPx = bctx.getImageData(0, 0, dw, dh).data;
        }

        const expMul = Math.pow(2, e.exposure / 55);
        const contrastFactor = 1 + e.contrast / 100;
        const warmthShift = e.warmth * 0.85;
        const satMul = 1 + e.saturation / 100;
        const smoothAmt = e.skinSmooth / 100;
        const glowAmt = e.skinGlow / 100;
        const lutAmt = e.lutIntensity;

        for (let i = 0; i < px.length; i += 4) {
          let r = px[i];
          let g = px[i + 1];
          let b = px[i + 2];

          // Skin smoothing + skin glow
          if (smoothAmt > 0 || glowAmt > 0) {
            const sm = skinMask(r, g, b);
            if (sm > 0) {
              if (blurPx && smoothAmt > 0) {
                const k = sm * smoothAmt * 0.72;
                r = r * (1 - k) + blurPx[i] * k;
                g = g * (1 - k) + blurPx[i + 1] * k;
                b = b * (1 - k) + blurPx[i + 2] * k;
              }
              if (glowAmt > 0) {
                const lift = sm * glowAmt * 18;
                r += lift * 1.15;
                g += lift * 0.92;
                b += lift * 0.86;
              }
            }
          }

          // Exposure & warmth
          r = r * expMul + warmthShift;
          g = g * expMul + warmthShift * 0.12;
          b = b * expMul - warmthShift * 0.95;

          // Contrast
          r = (r - 128) * contrastFactor + 128;
          g = (g - 128) * contrastFactor + 128;
          b = (b - 128) * contrastFactor + 128;

          // Saturation
          if (satMul !== 1) {
            const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            r = l + (r - l) * satMul;
            g = l + (g - l) * satMul;
            b = l + (b - l) * satMul;
          }

          // Clamp before LUT
          let rn = Math.max(0, Math.min(1, r / 255));
          let gn = Math.max(0, Math.min(1, g / 255));
          let bn = Math.max(0, Math.min(1, b / 255));

          // 3D LUT
          if (lut && lutAmt > 0) {
            const lo = sampleLutTrilinear(lut, rn, gn, bn);
            rn = rn * (1 - lutAmt) + lo[0] * lutAmt;
            gn = gn * (1 - lutAmt) + lo[1] * lutAmt;
            bn = bn * (1 - lutAmt) + lo[2] * lutAmt;
          }

          px[i] = Math.max(0, Math.min(255, Math.round(rn * 255)));
          px[i + 1] = Math.max(0, Math.min(255, Math.round(gn * 255)));
          px[i + 2] = Math.max(0, Math.min(255, Math.round(bn * 255)));
        }

        wctx.putImageData(imgData, 0, 0);
      }
    }

    ctx.drawImage(work, padSide, padSide);

    // Watermark or Polaroid caption
    if (!bypassEdits && state.edits.frame === "watermark") {
      const fs = Math.max(13, Math.round(Math.min(dw, dh) * 0.03));
      ctx.save();
      ctx.font = `600 ${fs}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.shadowColor = "rgba(0,0,0,0.6)";
      ctx.shadowBlur = 10;
      ctx.fillStyle = "rgba(255,255,255,0.88)";
      ctx.fillText(`${state.branding.studioName.toUpperCase()}  •  ${state.branding.phone}`, dw - fs * 0.85, dh - fs * 0.75);
      ctx.restore();
    } else if (isPolaroid) {
      const fs = Math.max(13, Math.round(padBottom * 0.22));
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#2b241d";
      ctx.font = `700 ${fs}px Georgia, "Times New Roman", serif`;
      ctx.fillText(state.branding.studioName, canvas.width / 2, padSide + dh + padBottom * 0.40);
      ctx.fillStyle = "#7a6a58";
      ctx.font = `500 ${Math.round(fs * 0.68)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.fillText(`HOTLINE / ZALO: ${state.branding.phone}`, canvas.width / 2, padSide + dh + padBottom * 0.70);
      ctx.restore();
    }
  }

  function scheduleRender() {
    clearTimeout(state.renderTimer);
    state.renderTimer = setTimeout(() => {
      renderToCanvas(el.editorCanvas, 1100, state.comparing);
    }, 30);
  }

  // ----- Render Branding & Gallery -----
  function applyBranding() {
    const b = state.branding;
    el.studioName.textContent = b.studioName;
    el.footerStudioName.textContent = b.studioName;
    el.sessionLabel.textContent = b.sessionLabel || "Phiên chia sẻ nhanh";
    el.heroTitle.textContent = b.sessionTitle || "Khoảnh khắc của bạn";
    el.heroEyebrow.textContent = b.eyebrow || "CANON EOS R6 MARK II • LẤY ẢNH TỨC THÌ";
    el.callLink.href = `tel:${b.phoneRaw}`;
    el.callLink.innerHTML = `<svg class="ui-ico" viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg> Gọi ${b.phone}`;
    el.zaloLink.href = `https://zalo.me/${b.phoneRaw}`;
    el.dockContactBtn.href = `tel:${b.phoneRaw}`;
    document.title = `${b.studioName} — Lấy Ảnh Nhanh`;
  }

  function renderGrid() {
    const count = state.photos.length;
    el.photoCountBadge.textContent = `${count} ảnh`;
    el.emptyState.classList.toggle("hidden", count > 0);
    el.photoGrid.innerHTML = "";

    if (count > 0 && !el.ambientPhoto.src) {
      el.ambientPhoto.src = state.photos[0].thumbUrl;
      el.ambientPhoto.onload = () => el.ambientPhoto.classList.add("loaded");
    }

    state.photos.forEach((p, idx) => {
      const card = document.createElement("article");
      const selected = state.selectedIds.has(p.id);
      card.className = "photo-card" + (selected ? " selected" : "");
      card.innerHTML = `
        <img src="${p.thumbUrl}" loading="lazy" alt="${p.name || "Ảnh chụp"}" />
        <div class="select-badge" data-select="${p.id}"><svg class="ui-ico-sm" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
        <div class="photo-card-overlay">
          <span class="photo-time">${p.capturedAt || ""}</span>
          <span class="photo-edit-tag">Chỉnh &amp; lưu</span>
        </div>
      `;

      card.addEventListener("click", (ev) => {
        const hitBadge = ev.target.closest(".select-badge");
        if (state.selectMode || hitBadge) {
          ev.stopPropagation();
          toggleSelect(p.id);
        } else {
          openEditor(idx);
        }
      });

      el.photoGrid.appendChild(card);
    });

    updateDockUI();
  }

  function toggleSelect(id) {
    if (state.selectedIds.has(id)) {
      state.selectedIds.delete(id);
    } else {
      state.selectedIds.add(id);
    }
    renderGrid();
  }

  function updateDockUI() {
    const selCount = state.selectedIds.size;
    el.dockSelectBtn.classList.toggle("active", state.selectMode);
    el.dockSelectLabel.textContent = state.selectMode ? "Xong chọn" : "Chọn nhiều";
    el.gridHint.textContent = state.selectMode
      ? `Đang chọn ${selCount} ảnh`
      : "Chạm vào ảnh để chỉnh & lưu";

    if (selCount > 0) {
      el.dockDownloadBtn.classList.remove("hidden");
      el.dockDownloadLabel.textContent = `Tải ${selCount} ảnh`;
    } else {
      el.dockDownloadBtn.classList.add("hidden");
    }
  }

  // ----- LUT Strip -----
  function renderLutStrip() {
    el.lutStrip.innerHTML = "";
    const filtered = state.activeCat === "all"
      ? state.luts
      : state.luts.filter((l) => l.category === state.activeCat);

    // Original chip
    const orig = document.createElement("button");
    orig.className = "lut-item" + (state.edits.lutId === null ? " active" : "");
    orig.innerHTML = `
      <span class="lut-swatch" style="background: linear-gradient(135deg, #4b5563, #1f2937);"></span>
      <span class="lut-name">Ảnh gốc</span>
    `;
    orig.addEventListener("click", () => {
      state.edits.lutId = null;
      renderLutStrip();
      scheduleRender();
    });
    el.lutStrip.appendChild(orig);

    filtered.forEach((lut) => {
      const btn = document.createElement("button");
      btn.className = "lut-item" + (state.edits.lutId === lut.id ? " active" : "");
      btn.title = lut.description || lut.name;
      btn.innerHTML = `
        <span class="lut-swatch" style="background: linear-gradient(135deg, ${lut.swatch || "#d4a373"}, rgba(25,25,30,0.85));"></span>
        <span class="lut-name">${lut.name}</span>
      `;
      btn.addEventListener("click", () => {
        state.edits.lutId = lut.id;
        renderLutStrip();
        scheduleRender();
      });
      el.lutStrip.appendChild(btn);
    });
  }

  // ----- Editor Modal -----
  function syncSlidersToState() {
    el.lutIntensity.value = Math.round(state.edits.lutIntensity * 100);
    el.lutIntensityVal.textContent = `${el.lutIntensity.value}%`;
    el.skinSmooth.value = state.edits.skinSmooth;
    el.skinSmoothVal.textContent = `${state.edits.skinSmooth}%`;
    el.skinGlow.value = state.edits.skinGlow;
    el.skinGlowVal.textContent = `${state.edits.skinGlow}%`;
    el.adjExposure.value = state.edits.exposure;
    el.adjExposureVal.textContent = state.edits.exposure;
    el.adjContrast.value = state.edits.contrast;
    el.adjContrastVal.textContent = state.edits.contrast;
    el.adjWarmth.value = state.edits.warmth;
    el.adjWarmthVal.textContent = state.edits.warmth;
    el.adjSaturation.value = state.edits.saturation;
    el.adjSaturationVal.textContent = state.edits.saturation;

    document.querySelectorAll("#cropRatioGroup .opt-pill").forEach((b) => {
      b.classList.toggle("active", b.dataset.crop === state.edits.crop);
    });
    document.querySelectorAll("#frameStyleGroup .opt-pill").forEach((b) => {
      b.classList.toggle("active", b.dataset.frame === state.edits.frame);
    });
  }

  function openEditor(idx) {
    if (!state.photos.length) return;
    state.currentIdx = Math.max(0, Math.min(state.photos.length - 1, idx));
    el.editorModal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    loadCurrentPhoto();
  }

  function closeEditor() {
    el.editorModal.classList.add("hidden");
    document.body.style.overflow = "";
  }

  function loadCurrentPhoto() {
    const p = state.photos[state.currentIdx];
    el.editorCounter.textContent = `${state.currentIdx + 1} / ${state.photos.length}`;
    el.editorLoading.classList.remove("hidden");
    const img = new Image();
    try {
      const targetUrl = new URL(p.fullUrl, window.location.href);
      if (targetUrl.origin !== window.location.origin) {
        img.crossOrigin = "anonymous";
      }
    } catch (_) {}
    img.onload = async () => {
      state.sourceImg = img;
      el.editorLoading.classList.add("hidden");
      await renderToCanvas(el.editorCanvas, 1100, state.comparing);
    };
    img.onerror = () => {
      el.editorLoading.textContent = "Không tải được ảnh";
    };
    img.src = p.fullUrl;
  }

  // ----- Save Export -----
  async function saveCurrentPhoto() {
    if (!state.sourceImg) return;
    const btn = el.savePhotoBtn;
    const oldHtml = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = "Đang xuất ảnh đẹp…";
    try {
      const exportCanvas = document.createElement("canvas");
      await renderToCanvas(exportCanvas, 2400, false);
      const blob = await new Promise((res) => exportCanvas.toBlob(res, "image/jpeg", 0.93));
      const p = state.photos[state.currentIdx];
      const fileName = `Pimax_${(p.name || "photo").replace(/\W+/g, "_")}.jpg`;

      // Try native share sheet on mobile (best UX on iOS to Save Image)
      if (isIOS() && navigator.canShare) {
        const file = new File([blob], fileName, { type: "image/jpeg" });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: state.branding.studioName });
          showToast("Đã mở bảng lưu ảnh!");
          return;
        }
      }

      if (isIOS()) {
        const dataUrl = exportCanvas.toDataURL("image/jpeg", 0.92);
        el.saveGuideImg.src = dataUrl;
        el.saveGuideModal.classList.remove("hidden");
        return;
      }

      // Android / Desktop direct download
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast("Đã lưu ảnh về điện thoại!");
    } catch (err) {
      if (err && err.name !== "AbortError") {
        console.error(err);
        showToast("Có lỗi khi xuất ảnh, thử lại nhé.");
      }
    } finally {
      btn.disabled = false;
      btn.innerHTML = oldHtml;
    }
  }

  function downloadSelectedZip() {
    const ids = Array.from(state.selectedIds);
    if (!ids.length) return;
    const url = `/api/zip?ids=${encodeURIComponent(ids.join(","))}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = "PimaxStudio_AnhDaChon.zip";
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`Đang tải ${ids.length} ảnh…`);
  }

  // ----- Data Fetch & Realtime -----
  async function loadAllData() {
    try {
      const [bRes, pRes, lRes] = await Promise.all([
        fetch("/api/branding"),
        fetch("/api/photos"),
        fetch("/api/luts"),
      ]);
      if (bRes.ok) state.branding = { ...state.branding, ...(await bRes.json()) };
      if (pRes.ok) state.photos = await pRes.json();
      if (lRes.ok) state.luts = await lRes.json();
      applyBranding();
      renderLutStrip();
      renderGrid();
    } catch (err) {
      console.warn("API unavailable, check simulator server:", err);
    }
  }

  function connectRealtime() {
    if (!window.EventSource) {
      setInterval(loadAllData, 3000);
      return;
    }
    const es = new EventSource("/api/events");
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "photos_updated") {
          fetch("/api/photos")
            .then((r) => r.json())
            .then((list) => {
              state.photos = list;
              renderGrid();
              showToast("Đã có ảnh mới trong phiên!");
            });
        }
      } catch (_) {}
    };
    es.onerror = () => {
      es.close();
      setInterval(loadAllData, 4000);
    };
  }

  // ----- Event Listeners -----
  function bindEvents() {
    el.dismissZaloBtn.addEventListener("click", () => el.zaloBanner.classList.add("hidden"));

    el.btnStartMulti.addEventListener("click", () => {
      state.selectMode = !state.selectMode;
      if (!state.selectMode) state.selectedIds.clear();
      renderGrid();
    });

    el.btnOpenFirstEdit.addEventListener("click", () => {
      if (state.photos.length) openEditor(0);
      else showToast("Chưa có ảnh nào trong phiên");
    });

    el.dockSelectBtn.addEventListener("click", () => {
      state.selectMode = !state.selectMode;
      if (!state.selectMode) state.selectedIds.clear();
      renderGrid();
    });

    el.dockDownloadBtn.addEventListener("click", downloadSelectedZip);

    el.closeEditorBtn.addEventListener("click", closeEditor);
    el.prevPhotoBtn.addEventListener("click", () => {
      if (!state.photos.length) return;
      state.currentIdx = (state.currentIdx - 1 + state.photos.length) % state.photos.length;
      loadCurrentPhoto();
    });
    el.nextPhotoBtn.addEventListener("click", () => {
      if (!state.photos.length) return;
      state.currentIdx = (state.currentIdx + 1) % state.photos.length;
      loadCurrentPhoto();
    });

    // Compare hold
    const startCompare = () => {
      state.comparing = true;
      el.compareBadge.classList.remove("hidden");
      renderToCanvas(el.editorCanvas, 1100, true);
    };
    const endCompare = () => {
      if (!state.comparing) return;
      state.comparing = false;
      el.compareBadge.classList.add("hidden");
      renderToCanvas(el.editorCanvas, 1100, false);
    };
    el.compareBtn.addEventListener("pointerdown", startCompare);
    window.addEventListener("pointerup", endCompare);
    window.addEventListener("pointercancel", endCompare);

    // Tabs
    document.querySelectorAll(".tab-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-pill").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        $(`tab-${btn.dataset.tab}`).classList.add("active");
      });
    });

    // LUT category chips
    document.querySelectorAll(".cat-chip[data-cat]").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.querySelectorAll(".cat-chip[data-cat]").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        state.activeCat = chip.dataset.cat;
        renderLutStrip();
      });
    });

    // Import custom .cube
    el.importCubeInput.addEventListener("change", async (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = parseCubeLUT(text);
        const id = "custom_" + Date.now();
        const name = file.name.replace(/\.cube$/i, "").slice(0, 14);
        state.lutCache.set(id, parsed);
        state.luts.unshift({ id, name, category: "Phóng sự cưới", swatch: "#c9a66b" });
        state.edits.lutId = id;
        renderLutStrip();
        scheduleRender();
        showToast(`Đã nhập màu "${name}"!`);
      } catch (err) {
        showToast("File .cube không đúng định dạng");
      }
      ev.target.value = "";
    });

    // Sliders
    el.lutIntensity.addEventListener("input", () => {
      state.edits.lutIntensity = Number(el.lutIntensity.value) / 100;
      el.lutIntensityVal.textContent = `${el.lutIntensity.value}%`;
      scheduleRender();
    });
    el.skinSmooth.addEventListener("input", () => {
      state.edits.skinSmooth = Number(el.skinSmooth.value);
      el.skinSmoothVal.textContent = `${state.edits.skinSmooth}%`;
      scheduleRender();
    });
    el.skinGlow.addEventListener("input", () => {
      state.edits.skinGlow = Number(el.skinGlow.value);
      el.skinGlowVal.textContent = `${state.edits.skinGlow}%`;
      scheduleRender();
    });
    el.adjExposure.addEventListener("input", () => {
      state.edits.exposure = Number(el.adjExposure.value);
      el.adjExposureVal.textContent = state.edits.exposure;
      scheduleRender();
    });
    el.adjContrast.addEventListener("input", () => {
      state.edits.contrast = Number(el.adjContrast.value);
      el.adjContrastVal.textContent = state.edits.contrast;
      scheduleRender();
    });
    el.adjWarmth.addEventListener("input", () => {
      state.edits.warmth = Number(el.adjWarmth.value);
      el.adjWarmthVal.textContent = state.edits.warmth;
      scheduleRender();
    });
    el.adjSaturation.addEventListener("input", () => {
      state.edits.saturation = Number(el.adjSaturation.value);
      el.adjSaturationVal.textContent = state.edits.saturation;
      scheduleRender();
    });

    // Crop pills
    document.querySelectorAll("#cropRatioGroup .opt-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.edits.crop = btn.dataset.crop;
        syncSlidersToState();
        scheduleRender();
      });
    });

    // Frame pills
    document.querySelectorAll("#frameStyleGroup .opt-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.edits.frame = btn.dataset.frame;
        syncSlidersToState();
        scheduleRender();
      });
    });

    el.resetEditBtn.addEventListener("click", () => {
      state.edits = defaultEdits();
      syncSlidersToState();
      renderLutStrip();
      scheduleRender();
      showToast("Đã đặt lại về ảnh gốc");
    });

    el.savePhotoBtn.addEventListener("click", saveCurrentPhoto);
    el.closeSaveGuideBtn.addEventListener("click", () => el.saveGuideModal.classList.add("hidden"));
  }

  // ----- Init -----
  detectZalo();
  applyBranding();
  syncSlidersToState();
  bindEvents();
  loadAllData().then(connectRealtime);
})();
