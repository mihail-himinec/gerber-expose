#!/usr/bin/env python3
"""Generate app icon + DMG background from the in-app BrandMark geometry."""

from __future__ import annotations

import math
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT_ICON = ROOT / "installer" / "gerber-expose-icon-1024.png"
OUT_BG = ROOT / "installer" / "dmg-background.png"

# Mirror src/components/BrandMark.tsx
N = 5
VIEW = 32.0
CENTER = VIEW / 2.0
ACCENTS = ["#5BA8FF", "#FF4FA3", "#B4E000", "#FF5C5C"]
BASE = (156, 164, 176, 230)
PATH = [(1, 1), (3, 0), (4, 3), (2, 4), (0, 2), (3, 2)]


def layout(c: int, r: int) -> tuple[float, float, float]:
    nx = (c - (N - 1) / 2) / ((N - 1) / 2)
    ny = (r - (N - 1) / 2) / ((N - 1) / 2)
    d = min(1.0, math.hypot(nx, ny))
    pull = 1 - 0.22 * d * d
    span = 11.0
    return (
        CENTER + nx * span * pull,
        CENTER + ny * span * pull,
        1.55 + (2.4 - 1.55) * (1 - d * 0.7),
    )


LAYOUT = [layout(k % N, k // N) for k in range(N * N)]


def hex_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def draw_brand_mark(
    draw: ImageDraw.ImageDraw,
    *,
    origin: tuple[float, float],
    scale: float,
    accent_index: int = 0,
    base_alpha: int = 230,
) -> None:
    """Paint BrandMark into an existing draw context. origin = top-left of 32-unit view."""
    ox, oy = origin
    accent_cell = PATH[accent_index][1] * N + PATH[accent_index][0]
    accent = (*hex_rgb(ACCENTS[accent_index % len(ACCENTS)]), 255)
    base = (BASE[0], BASE[1], BASE[2], base_alpha)

    for k, (x, y, r) in enumerate(LAYOUT):
        cx = ox + x * scale
        cy = oy + y * scale
        if k == accent_cell:
            rr = r * 1.22 * scale
            color = accent
        else:
            rr = r * scale
            color = base
        draw.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=color)


def rounded_rect_mask(size: int, radius: float) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def make_icon(size: int = 1024) -> Image.Image:
    # Dark plate under the mark; transparent corners outside the squircle.
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    plate = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    pd = ImageDraw.Draw(plate)
    # ~10% inset so Dock size matches other macOS app icons (was ~2% → looked oversized).
    inset = int(size * 0.10)
    radius = int(size * 0.185)
    pd.rounded_rectangle(
        (inset, inset, size - 1 - inset, size - 1 - inset),
        radius=radius,
        fill=(18, 20, 24, 255),
    )
    img = Image.alpha_composite(img, plate)
    draw = ImageDraw.Draw(img, "RGBA")

    # Keep BrandMark inside the plate with comfortable padding.
    mark_scale = size * 0.56 / VIEW
    mark_origin = (
        (size - VIEW * mark_scale) / 2,
        (size - VIEW * mark_scale) / 2,
    )
    draw_brand_mark(draw, origin=mark_origin, scale=mark_scale, accent_index=0, base_alpha=235)
    return img


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/System/Library/Fonts/SFNS.ttf",
        "/System/Library/Fonts/SFNSDisplay.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf" if bold else "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/Library/Fonts/Arial.ttf",
    ]
    if bold:
        candidates = [
            "/System/Library/Fonts/SFNS.ttf",
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/System/Library/Fonts/Helvetica.ttc",
        ] + candidates
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def make_background(width: int = 640, height: int = 508) -> Image.Image:
    # QymCAD-style light installer plate with our BrandMark.
    base = (244, 246, 249, 255)
    img = Image.new("RGBA", (width, height), base)
    draw = ImageDraw.Draw(img, "RGBA")

    # Faint isometric-ish grid
    grid = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grid)
    step = 28
    line = (180, 190, 205, 28)
    for x in range(-height, width + height, step):
        gd.line([(x, 0), (x + height, height)], fill=line, width=1)
        gd.line([(x, 0), (x - height, height)], fill=line, width=1)
    img = Image.alpha_composite(img, grid)
    draw = ImageDraw.Draw(img, "RGBA")

    # Header: mark + title
    mark_px = 36
    mark_scale = mark_px / VIEW
    mark_x, mark_y = 36, 28
    draw_brand_mark(draw, origin=(mark_x, mark_y), scale=mark_scale, accent_index=0, base_alpha=200)

    title_font = font(22, bold=True)
    sub_font = font(13)
    text_x = mark_x + mark_px + 14
    draw.text((text_x, 30), "Gerber Expose", fill=(40, 48, 58, 255), font=title_font)
    draw.text((text_x, 56), "Gerber CAM for laser & mill", fill=(120, 130, 142, 255), font=sub_font)

    # Arc arrow (left app → right Applications), BrandMark accent gradient
    arrow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    ad = ImageDraw.Draw(arrow)
    # Approximate thick arc with many short segments
    cx, cy, rad = width / 2, 210, 145
    for i in range(70):
        t0 = math.pi * 0.85 + (math.pi * 0.30) * (i / 70)
        t1 = math.pi * 0.85 + (math.pi * 0.30) * ((i + 1) / 70)
        u = i / 69
        # blue → pink across BrandMark accents
        c0 = hex_rgb(ACCENTS[0])
        c1 = hex_rgb(ACCENTS[1])
        col = (
            int(c0[0] + (c1[0] - c0[0]) * u),
            int(c0[1] + (c1[1] - c0[1]) * u),
            int(c0[2] + (c1[2] - c0[2]) * u),
            220,
        )
        p0 = (cx + rad * math.cos(t0), cy + rad * math.sin(t0) * 0.55)
        p1 = (cx + rad * math.cos(t1), cy + rad * math.sin(t1) * 0.55)
        ad.line([p0, p1], fill=col, width=10)
    # Arrow head near Applications
    tip = (cx + rad * math.cos(math.pi * 1.15), cy + rad * math.sin(math.pi * 1.15) * 0.55)
    ad.polygon(
        [
            (tip[0] + 18, tip[1]),
            (tip[0] - 4, tip[1] - 12),
            (tip[0] - 4, tip[1] + 12),
        ],
        fill=(*hex_rgb(ACCENTS[1]), 230),
    )
    arrow = arrow.filter(ImageFilter.GaussianBlur(0.4))
    img = Image.alpha_composite(img, arrow)
    draw = ImageDraw.Draw(img, "RGBA")

    # Bottom instruction card (Gatekeeper)
    card = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    cd = ImageDraw.Draw(card)
    margin = 28
    top = 330
    cd.rounded_rectangle(
        (margin, top, width - margin, height - 22),
        radius=16,
        fill=(255, 255, 255, 245),
        outline=(220, 226, 234, 255),
        width=1,
    )
    # Divider leaving room visually under drag zone
    cd.line([(margin + 150, top + 24), (margin + 150, height - 44)], fill=(230, 234, 240, 255), width=1)

    # Three steps
    step_y = top + 48
    centers = [220, 360, 500]
    labels = ["1", "2", "3"]
    colors = [ACCENTS[0], ACCENTS[1], ACCENTS[3]]
    for i, (cx_s, lab, col) in enumerate(zip(centers, labels, colors)):
        # Icon glyph placeholders
        if i == 0:
            cd.ellipse((cx_s - 18, step_y - 18, cx_s + 18, step_y + 18), outline=(140, 150, 160, 255), width=3)
            cd.ellipse((cx_s - 4, step_y - 4, cx_s + 4, step_y + 4), fill=(140, 150, 160, 255))
        elif i == 1:
            cd.rounded_rectangle(
                (cx_s - 16, step_y - 18, cx_s + 16, step_y + 18),
                radius=4,
                outline=hex_rgb(col) + (255,),
                width=3,
            )
            cd.line([(cx_s - 6, step_y + 2), (cx_s - 1, step_y + 8), (cx_s + 8, step_y - 6)], fill=hex_rgb(col) + (255,), width=3)
        else:
            cd.rounded_rectangle(
                (cx_s - 42, step_y - 14, cx_s + 42, step_y + 14),
                radius=8,
                fill=(248, 249, 251, 255),
                outline=(200, 208, 218, 255),
                width=1,
            )
            cd.text((cx_s - 34, step_y - 7), "Open Anyway", fill=(50, 56, 64, 255), font=font(11))

        # Number badge
        badge_y = step_y + 36
        rgb = hex_rgb(col)
        cd.ellipse((cx_s - 11, badge_y - 11, cx_s + 11, badge_y + 11), fill=(*rgb, 255))
        cd.text((cx_s - 3, badge_y - 7), lab, fill=(255, 255, 255, 255), font=font(12, bold=True))

        if i < 2:
            nxt = centers[i + 1]
            cd.line([(cx_s + 28, step_y), (nxt - 28, step_y)], fill=(210, 216, 224, 255), width=2)

    img = Image.alpha_composite(img, card)
    return img.convert("RGB")


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--icon", action="store_true", help="Regenerate app icon only")
    parser.add_argument("--bg", action="store_true", help="Regenerate crude procedural DMG bg")
    parser.add_argument("--all", action="store_true", help="Regenerate icon + procedural bg")
    args = parser.parse_args()
    # Default: icon only — never silently overwrite a hand-polished DMG background.
    do_icon = args.icon or args.all or not (args.icon or args.bg or args.all)
    do_bg = args.bg or args.all

    OUT_ICON.parent.mkdir(parents=True, exist_ok=True)
    if do_icon:
        icon = make_icon(1024)
        icon.save(OUT_ICON, "PNG")
        print(f"wrote {OUT_ICON}")
    if do_bg:
        bg = make_background(640, 508)
        bg.save(OUT_BG, "PNG")
        print(f"wrote {OUT_BG}")


if __name__ == "__main__":
    main()

