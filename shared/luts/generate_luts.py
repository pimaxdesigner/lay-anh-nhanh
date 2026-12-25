#!/usr/bin/env python3
"""Generate 10 curated 3D .cube LUTs (Wedding Reportage & Portrait) + manifest.json."""

import json
import math
import os

OUT_DIR = "/home/antigravity/lay-anh-nhanh/shared/luts"
SIZE = 17  # 17^3 = 4913 entries: fast on mobile WebGL/Canvas and crisp on CoreImage


def clamp(x, lo=0.0, hi=1.0):
    return max(lo, min(hi, x))


def luma(r, g, b):
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def mix(a, b, t):
    return a * (1.0 - t) + b * t


def s_curve(x, amount):
    """Smooth filmic contrast curve centered around 0.5."""
    if amount == 0:
        return x
    # Soft S-curve via smoothstep blend
    s = x * x * (3.0 - 2.0 * x)
    return clamp(mix(x, s, amount))


def lift_gamma_gain(x, lift=0.0, gamma=1.0, gain=1.0):
    x = clamp(x * gain + lift * (1.0 - x))
    if gamma != 1.0 and x > 0.0:
        x = pow(x, 1.0 / gamma)
    return clamp(x)


def set_saturation(r, g, b, sat):
    y = luma(r, g, b)
    return (
        clamp(mix(y, r, sat)),
        clamp(mix(y, g, sat)),
        clamp(mix(y, b, sat)),
    )


def apply_split_tone(r, g, b, sh_rgb, hi_rgb, sh_amt, hi_amt):
    y = luma(r, g, b)
    sw = pow(1.0 - y, 1.6) * sh_amt
    hw = pow(y, 1.6) * hi_amt
    r = clamp(r + (sh_rgb[0] - 0.5) * 2.0 * sw + (hi_rgb[0] - 0.5) * 2.0 * hw)
    g = clamp(g + (sh_rgb[1] - 0.5) * 2.0 * sw + (hi_rgb[1] - 0.5) * 2.0 * hw)
    b = clamp(b + (sh_rgb[2] - 0.5) * 2.0 * sw + (hi_rgb[2] - 0.5) * 2.0 * hw)
    return r, g, b


def fade_blacks(r, g, b, floor):
    return (
        clamp(floor + r * (1.0 - floor * 0.65)),
        clamp(floor + g * (1.0 - floor * 0.65)),
        clamp(floor + b * (1.0 - floor * 0.65)),
    )


# --- Wedding Reportage LUTs ---

def wedding_warm_film(r, g, b):
    r = lift_gamma_gain(r, 0.015, 1.06, 1.03)
    g = lift_gamma_gain(g, 0.010, 1.03, 1.00)
    b = lift_gamma_gain(b, 0.005, 0.96, 0.95)
    r, g, b = s_curve(r, 0.24), s_curve(g, 0.24), s_curve(b, 0.24)
    r, g, b = apply_split_tone(r, g, b, (0.56, 0.50, 0.45), (0.58, 0.53, 0.46), 0.06, 0.07)
    r, g, b = set_saturation(r, g, b, 0.95)
    return fade_blacks(r, g, b, 0.025)


def wedding_ivory_clean(r, g, b):
    # Clean airy whites, reduce yellow tungsten cast
    r = lift_gamma_gain(r, 0.005, 1.07, 1.04)
    g = lift_gamma_gain(g, 0.005, 1.06, 1.03)
    b = lift_gamma_gain(b, 0.010, 1.04, 1.06)
    r, g, b = s_curve(r, 0.16), s_curve(g, 0.16), s_curve(b, 0.16)
    r, g, b = apply_split_tone(r, g, b, (0.48, 0.50, 0.53), (0.52, 0.51, 0.50), 0.04, 0.03)
    return set_saturation(r, g, b, 0.92)


def wedding_golden_hour(r, g, b):
    r = lift_gamma_gain(r, 0.020, 1.08, 1.07)
    g = lift_gamma_gain(g, 0.010, 1.02, 1.00)
    b = lift_gamma_gain(b, 0.000, 0.90, 0.88)
    r, g, b = s_curve(r, 0.22), s_curve(g, 0.22), s_curve(b, 0.22)
    r, g, b = apply_split_tone(r, g, b, (0.54, 0.48, 0.44), (0.62, 0.54, 0.40), 0.05, 0.10)
    r, g, b = set_saturation(r, g, b, 1.04)
    return fade_blacks(r, g, b, 0.020)


def wedding_moody_reception(r, g, b):
    r = lift_gamma_gain(r, -0.010, 0.96, 1.02)
    g = lift_gamma_gain(g, -0.010, 0.95, 0.99)
    b = lift_gamma_gain(b, -0.005, 0.94, 0.96)
    r, g, b = s_curve(r, 0.34), s_curve(g, 0.34), s_curve(b, 0.34)
    r, g, b = apply_split_tone(r, g, b, (0.44, 0.48, 0.54), (0.58, 0.52, 0.45), 0.07, 0.07)
    r, g, b = set_saturation(r, g, b, 0.86)
    return fade_blacks(r, g, b, 0.032)


def wedding_classic_bw(r, g, b):
    # Classic red-weighted portrait/wedding B&W film
    y = clamp(0.32 * r + 0.56 * g + 0.12 * b)
    y = s_curve(y, 0.36)
    y = clamp(0.028 + y * 0.955)
    # Subtle warm silver gelatin tint
    return (clamp(y * 1.01), y, clamp(y * 0.985))


# --- Portrait LUTs ---

def portrait_creamy_skin(r, g, b):
    r = lift_gamma_gain(r, 0.015, 1.09, 1.03)
    g = lift_gamma_gain(g, 0.012, 1.05, 1.01)
    b = lift_gamma_gain(b, 0.015, 1.02, 0.99)
    r, g, b = s_curve(r, 0.14), s_curve(g, 0.14), s_curve(b, 0.14)
    r, g, b = apply_split_tone(r, g, b, (0.52, 0.50, 0.52), (0.55, 0.52, 0.49), 0.04, 0.05)
    r, g, b = set_saturation(r, g, b, 0.93)
    return fade_blacks(r, g, b, 0.028)


def portrait_korean_airy(r, g, b):
    # Bright, airy, softly desaturated greens for Asian skin tones
    r = lift_gamma_gain(r, 0.018, 1.12, 1.05)
    g = lift_gamma_gain(g, 0.015, 1.10, 1.03)
    b = lift_gamma_gain(b, 0.022, 1.08, 1.06)
    # Slightly tame strong green cast
    if g > r and g > b:
        excess = g - max(r, b)
        g = clamp(g - excess * 0.25)
    r, g, b = s_curve(r, 0.10), s_curve(g, 0.10), s_curve(b, 0.10)
    r, g, b = set_saturation(r, g, b, 0.88)
    return fade_blacks(r, g, b, 0.020)


def portrait_editorial_neutral(r, g, b):
    r = lift_gamma_gain(r, 0.000, 1.02, 1.02)
    g = lift_gamma_gain(g, 0.000, 1.02, 1.01)
    b = lift_gamma_gain(b, 0.000, 1.01, 1.02)
    r, g, b = s_curve(r, 0.26), s_curve(g, 0.26), s_curve(b, 0.26)
    return set_saturation(r, g, b, 0.94)


def portrait_sunset_glow(r, g, b):
    r = lift_gamma_gain(r, 0.020, 1.08, 1.08)
    g = lift_gamma_gain(g, 0.008, 1.00, 0.99)
    b = lift_gamma_gain(b, 0.005, 0.91, 0.90)
    r, g, b = s_curve(r, 0.20), s_curve(g, 0.20), s_curve(b, 0.20)
    r, g, b = apply_split_tone(r, g, b, (0.52, 0.46, 0.50), (0.63, 0.52, 0.42), 0.06, 0.11)
    return set_saturation(r, g, b, 1.06)


def portrait_soft_vintage(r, g, b):
    r = lift_gamma_gain(r, 0.025, 1.03, 0.99)
    g = lift_gamma_gain(g, 0.020, 1.01, 0.97)
    b = lift_gamma_gain(b, 0.028, 0.95, 0.93)
    r, g, b = s_curve(r, 0.18), s_curve(g, 0.18), s_curve(b, 0.18)
    r, g, b = apply_split_tone(r, g, b, (0.48, 0.51, 0.52), (0.58, 0.53, 0.46), 0.08, 0.08)
    r, g, b = set_saturation(r, g, b, 0.82)
    return fade_blacks(r, g, b, 0.055)


LUTS = [
    ("wedding_warm_film", "Warm Film", "Phóng sự cưới", "Tông film ấm, giữ váy cưới tinh khôi", wedding_warm_film, "#d4a373"),
    ("wedding_ivory_clean", "Trắng Ngà", "Phóng sự cưới", "Trong trẻo thanh lịch, khử ám đèn tiệc", wedding_ivory_clean, "#e8dfd5"),
    ("wedding_golden_hour", "Nắng Chiều", "Phóng sự cưới", "Ánh mật ong dịu cho lễ ngoài trời", wedding_golden_hour, "#e9b872"),
    ("wedding_moody_reception", "Tiệc Tối", "Phóng sự cưới", "Tương phản sâu lắng, giàu không khí", wedding_moody_reception, "#5c6b73"),
    ("wedding_classic_bw", "Đen Trắng", "Phóng sự cưới", "B&W film phóng sự đầy cảm xúc", wedding_classic_bw, "#8d8d8d"),
    ("portrait_creamy_skin", "Da Kem", "Chân dung", "Mịn màng tôn sắc da châu Á", portrait_creamy_skin, "#e6b8a2"),
    ("portrait_korean_airy", "Hàn Quốc", "Chân dung", "Sáng nhẹ tươi tắn, dịu màu lá xanh", portrait_korean_airy, "#f2d5c4"),
    ("portrait_editorial_neutral", "Tạp Chí", "Chân dung", "Màu trung tính sắc nét tự nhiên", portrait_editorial_neutral, "#a8a29e"),
    ("portrait_sunset_glow", "Hoàng Hôn", "Chân dung", "Viền nắng ấm áp cho ngoại cảnh", portrait_sunset_glow, "#d97757"),
    ("portrait_soft_vintage", "Cổ Điển", "Chân dung", "Fade nhẹ hoài niệm kiểu film cũ", portrait_soft_vintage, "#b7a99a"),
]


def write_cube(path, title, fn):
    with open(path, "w", encoding="utf-8") as f:
        f.write(f'TITLE "{title}"\n')
        f.write(f"LUT_3D_SIZE {SIZE}\n")
        f.write("DOMAIN_MIN 0.0 0.0 0.0\n")
        f.write("DOMAIN_MAX 1.0 1.0 1.0\n\n")
        for bi in range(SIZE):
            b = bi / (SIZE - 1)
            for gi in range(SIZE):
                g = gi / (SIZE - 1)
                for ri in range(SIZE):
                    r = ri / (SIZE - 1)
                    ro, go, bo = fn(r, g, b)
                    f.write(f"{ro:.6f} {go:.6f} {bo:.6f}\n")


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    manifest = []
    for lut_id, name, category, desc, fn, swatch in LUTS:
        filename = f"{lut_id}.cube"
        write_cube(os.path.join(OUT_DIR, filename), name, fn)
        manifest.append({
            "id": lut_id,
            "name": name,
            "category": category,
            "description": desc,
            "file": filename,
            "size": SIZE,
            "swatch": swatch,
        })
    with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(f"Generated {len(LUTS)} LUT files in {OUT_DIR}")


if __name__ == "__main__":
    main()
