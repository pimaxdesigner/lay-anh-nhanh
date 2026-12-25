#!/usr/bin/env node
/**
 * Pimax Studio — Lấy Ảnh Nhanh Simulator Server
 * Zero external dependencies (Node 22+ built-ins only).
 * Serves:
 *   - /                 -> shared/web-gallery/ (iOS Liquid Glass Customer UI)
 *   - /luts/*.cube      -> shared/luts/
 *   - /api/branding     -> Pimax Studio metadata
 *   - /api/luts         -> 10 Wedding Reportage & Portrait LUT manifest
 *   - /api/photos       -> Session photo list
 *   - /api/events       -> SSE stream for live updates
 *   - /api/zip?ids=...  -> Store-only ZIP generator for instant batch downloads
 *   - /media/:id        -> Sample photo bytes
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WEB_DIR = path.join(ROOT, "shared", "web-gallery");
const LUTS_DIR = path.join(ROOT, "shared", "luts");
const SAMPLES_DIR = path.join(__dirname, "samples");

const PORT = Number(process.env.PORT || 8080);

const BRANDING = {
  studioName: "Pimax Studio",
  phone: "0963 594 519",
  phoneRaw: "0963594519",
  sessionTitle: "Khoảnh khắc của bạn",
  sessionLabel: "Phiên chia sẻ nhanh • QR tạm",
  eyebrow: "CANON EOS R6 MARK II • LẤY ẢNH TỨC THÌ",
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".cube": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
};

// Minimal CRC32 + Store-only ZIP builder (fast, zero CPU waste on JPEG)
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildStoreZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // store only
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    localParts.push(local, data);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + data.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, end]);
}

function listPhotos() {
  if (!fs.existsSync(SAMPLES_DIR)) return [];
  const files = fs
    .readdirSync(SAMPLES_DIR)
    .filter((f) => /\.(jpe?g|png)$/i.test(f))
    .sort();
  return files.map((file, i) => {
    const stat = fs.statSync(path.join(SAMPLES_DIR, file));
    const id = file.replace(/\.[^.]+$/, "");
    const time = stat.mtime.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    return {
      id,
      name: file,
      capturedAt: time,
      thumbUrl: `/media/${encodeURIComponent(file)}`,
      fullUrl: `/media/${encodeURIComponent(file)}`,
      order: i,
    };
  });
}

function listLuts() {
  const manifestPath = path.join(LUTS_DIR, "manifest.json");
  if (!fs.existsSync(manifestPath)) return [];
  const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  return raw.map((item) => ({
    ...item,
    url: `/luts/${encodeURIComponent(item.file)}`,
  }));
}

const sseClients = new Set();

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function serveFile(res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Access-Control-Allow-Origin": "*",
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(parsed.pathname);

  if (pathname === "/api/branding") {
    return sendJson(res, 200, BRANDING);
  }
  if (pathname === "/api/photos") {
    return sendJson(res, 200, listPhotos());
  }
  if (pathname === "/api/luts") {
    return sendJson(res, 200, listLuts());
  }
  if (pathname === "/api/events") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write("data: {\"type\":\"connected\"}\n\n");
    sseClients.add(res);
    req.on("close", () => sseClients.delete(res));
    return;
  }
  if (pathname === "/api/zip") {
    const ids = (parsed.searchParams.get("ids") || "").split(",").filter(Boolean);
    const photos = listPhotos().filter((p) => ids.includes(p.id));
    if (!photos.length) {
      res.writeHead(400);
      res.end("No photos selected");
      return;
    }
    const entries = photos.map((p) => ({
      name: `PimaxStudio_${p.name}`,
      data: fs.readFileSync(path.join(SAMPLES_DIR, p.name)),
    }));
    const zip = buildStoreZip(entries);
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="PimaxStudio_AnhDaChon.zip"',
      "Content-Length": zip.length,
    });
    res.end(zip);
    return;
  }

  if (pathname.startsWith("/media/")) {
    const safeName = path.basename(pathname.slice("/media/".length));
    return serveFile(res, path.join(SAMPLES_DIR, safeName));
  }
  if (pathname.startsWith("/luts/")) {
    const safeName = path.basename(pathname.slice("/luts/".length));
    return serveFile(res, path.join(LUTS_DIR, safeName));
  }

  if (pathname.startsWith("/s/")) {
    const sub = pathname.slice("/s/".length);
    const slashIdx = sub.indexOf("/");
    const tail = slashIdx === -1 ? "index.html" : sub.slice(slashIdx + 1) || "index.html";
    const safeTail = path.normalize(tail).replace(/^(\.\.[/\\])+/, "");
    return serveFile(res, path.join(WEB_DIR, safeTail));
  }

  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const safePath = path.normalize(rel).replace(/^(\.\.[/\\])+/, "");
  return serveFile(res, path.join(WEB_DIR, safePath));
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Pimax Studio — Lấy Ảnh Nhanh Simulator running at http://localhost:${PORT}`);
  console.log(`Photos loaded: ${listPhotos().length} | LUTs loaded: ${listLuts().length}`);
});
