"""Generate crisp, supersampled JubaoDesk brand assets for the Windows installer."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ASSETS_DIR = Path(r"c:\aicodex\jubaodesk\assets")
ASSETS_DIR.mkdir(parents=True, exist_ok=True)


def draw_brand_icon(size: int) -> Image.Image:
    # 4x supersampling for razor-sharp anti-aliased edges
    s = size * 4
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Background rounded squircle with deep navy -> electric cyan-blue diagonal gradient
    grad = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    px = grad.load()
    for y in range(s):
        for x in range(s):
            t = (x * 0.55 + y * 0.45) / s
            r = int(12 + (20 - 12) * t)
            g = int(24 + (116 - 24) * t)
            b = int(58 + (245 - 58) * t)
            px[x, y] = (r, g, b, 255)

    mask = Image.new("L", (s, s), 0)
    mdraw = ImageDraw.Draw(mask)
    pad = int(s * 0.05)
    radius = int(s * 0.23)
    mdraw.rounded_rectangle([pad, pad, s - pad, s - pad], radius=radius, fill=255)
    img.paste(grad, (0, 0), mask)

    # Subtle inner border highlight (1px crisp glass edge)
    draw.rounded_rectangle(
        [pad, pad, s - pad, s - pad],
        radius=radius,
        outline=(140, 210, 255, 95),
        width=max(2, s // 64),
    )

    # Monitor frame (stylized dual-screen / remote control glyph)
    mw = int(s * 0.56)
    mh = int(s * 0.40)
    mx0 = (s - mw) // 2
    my0 = int(s * 0.24)
    mx1 = mx0 + mw
    my1 = my0 + mh
    stroke = max(4, int(s * 0.055))

    # Outer monitor
    draw.rounded_rectangle(
        [mx0, my0, mx1, my1],
        radius=int(s * 0.065),
        fill=(10, 22, 48, 175),
        outline=(255, 255, 255, 245),
        width=stroke,
    )

    # Monitor stand
    stand_y = my1 + int(s * 0.085)
    cx = s // 2
    draw.line([(cx, my1), (cx, stand_y)], fill=(255, 255, 255, 240), width=stroke)
    draw.line(
        [(cx - int(s * 0.14), stand_y), (cx + int(s * 0.14), stand_y)],
        fill=(255, 255, 255, 240),
        width=stroke,
    )

    # Inner glowing connection chevron / lightning pulse (cyan accent)
    inner_l = mx0 + int(mw * 0.22)
    inner_r = mx1 - int(mw * 0.22)
    inner_cy = (my0 + my1) // 2
    dy = int(mh * 0.20)
    accent = (76, 232, 255, 255)
    draw.line(
        [(inner_l, inner_cy - dy), (cx - int(mw * 0.04), inner_cy), (inner_l, inner_cy + dy)],
        fill=accent,
        width=max(3, int(stroke * 0.85)),
        joint="curve",
    )
    draw.line(
        [(cx + int(mw * 0.04), inner_cy + dy), (inner_r, inner_cy + dy)],
        fill=(255, 255, 255, 235),
        width=max(3, int(stroke * 0.85)),
    )

    # Live status dot (emerald green) at top-right of bezel
    dot_r = int(s * 0.052)
    dot_cx = mx1 - int(s * 0.01)
    dot_cy = my0 + int(s * 0.01)
    draw.ellipse(
        [dot_cx - dot_r, dot_cy - dot_r, dot_cx + dot_r, dot_cy + dot_r],
        fill=(34, 211, 136, 255),
        outline=(12, 24, 58, 255),
        width=max(2, s // 72),
    )

    return img.resize((size, size), Image.Resampling.LANCZOS)


def make_wizard_side() -> None:
    # Inno Setup modern sidebar: 164x314 (24-bit RGB BMP)
    w, h = 164, 314
    img = Image.new("RGB", (w, h), (11, 19, 43))
    px = img.load()
    for y in range(h):
        for x in range(w):
            t = y / h
            r = int(10 + (18 - 10) * t)
            g = int(18 + (52 - 18) * t)
            b = int(42 + (112 - 42) * t)
            px[x, y] = (r, g, b)

    draw = ImageDraw.Draw(img)
    # Subtle architectural grid lines
    for gx in range(0, w, 24):
        draw.line([(gx, 0), (gx, h)], fill=(26, 48, 92), width=1)
    for gy in range(0, h, 24):
        draw.line([(0, gy), (w, gy)], fill=(26, 48, 92), width=1)

    # Paste centered brand icon
    icon = draw_brand_icon(84)
    img.paste(icon, ((w - 84) // 2, 56), icon)

    # Clean accent bar
    draw.rounded_rectangle([42, 160, w - 42, 163], radius=2, fill=(56, 189, 248))

    # Minimal crisp text
    try:
        font_title = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", 18)
        font_sub = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 11)
    except OSError:
        font_title = ImageFont.load_default()
        font_sub = ImageFont.load_default()

    title = "JubaoDesk"
    bbox = draw.textbbox((0, 0), title, font=font_title)
    tw = bbox[2] - bbox[0]
    draw.text(((w - tw) // 2, 176), title, fill=(248, 250, 252), font=font_title)

    sub = "Pro Remote Control"
    bbox2 = draw.textbbox((0, 0), sub, font=font_sub)
    sw = bbox2[2] - bbox2[0]
    draw.text(((w - sw) // 2, 204), sub, fill=(148, 197, 255), font=font_sub)

    ver = "v1.2.2  x64"
    bbox3 = draw.textbbox((0, 0), ver, font=font_sub)
    vw = bbox3[2] - bbox3[0]
    draw.text(((w - vw) // 2, 282), ver, fill=(100, 145, 205), font=font_sub)

    img.save(ASSETS_DIR / "wizard-side.bmp", format="BMP")


def make_wizard_small() -> None:
    # Inno Setup header small icon: 55x58 (24-bit RGB BMP)
    w, h = 55, 58
    img = Image.new("RGB", (w, h), (255, 255, 255))
    icon = draw_brand_icon(48)
    img.paste(icon, ((w - 48) // 2, (h - 48) // 2), icon)
    img.save(ASSETS_DIR / "wizard-small.bmp", format="BMP")


def main() -> None:
    icon_256 = draw_brand_icon(256)
    icon_256.save(ASSETS_DIR / "jubaodesk.png", format="PNG")
    icon_256.save(
        ASSETS_DIR / "jubaodesk.ico",
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    make_wizard_side()
    make_wizard_small()
    print("Generated brand assets in", ASSETS_DIR)


if __name__ == "__main__":
    main()
