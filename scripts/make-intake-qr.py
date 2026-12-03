#!/usr/bin/env python3
"""Phone-screen QR image for the event intake form (buildablelabs.com/intake).

Shows on Aditi's phone at events: people scan it and the form opens in their browser.
Uses the real logo (public/brand/mark-metallic.svg, never redrawn or recoloured), the brand fonts
in app/fonts, high error correction, and checks that the finished image scans to the right link.

Setup, once (any folder outside the repo is fine for the venv):
    python3 -m venv ~/.venvs/blqr && ~/.venvs/blqr/bin/pip install "qrcode[pil]" fonttools brotli opencv-python-headless

Run from the repo root (needs node_modules for sharp, which draws the logo):
    ~/.venvs/blqr/bin/python scripts/make-intake-qr.py --out ~/Desktop/intake-qr.png
    ~/.venvs/blqr/bin/python scripts/make-intake-qr.py --src tie-delhi --out ~/Desktop/intake-qr-tie.png
"""

import argparse
import io
import subprocess
import tempfile
from pathlib import Path

import qrcode
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
LOGO_SVG = ROOT / "public/brand/mark-metallic.svg"
FONTS = ROOT / "app/fonts"
BASE_URL = "https://www.buildablelabs.com/intake"

W, H = 1170, 2532  # a modern phone screen, portrait
BG = (10, 11, 14)
WHITE = (245, 246, 248)
PERI = (124, 140, 255)
BRIGHT = (39, 91, 255)
MUTED = (122, 130, 150)
QUIET = (86, 93, 110)
LINE = (37, 42, 52)
GREEN = (61, 220, 151)


def font(tmp: Path, name: str, size: int, weight: int | None = None) -> ImageFont.FreeTypeFont:
    ttf = tmp / f"{name}.ttf"
    if not ttf.exists():
        f = TTFont(FONTS / f"{name}.woff2")
        f.flavor = None
        f.save(ttf)
    loaded = ImageFont.truetype(str(ttf), size)
    if weight is not None:
        try:
            loaded.set_variation_by_axes([weight])
        except OSError:
            pass
    return loaded


def logo_png(height: int) -> Image.Image:
    # sharp (already a dependency of the app) turns the official SVG into pixels unchanged.
    script = (
        "require('sharp')(process.argv[1],{density:1200}).resize({height:+process.argv[2]})"
        ".png().toBuffer().then(b=>process.stdout.write(b))"
    )
    out = subprocess.run(["node", "-e", script, str(LOGO_SVG), str(height)], cwd=ROOT, check=True, capture_output=True).stdout
    return Image.open(io.BytesIO(out)).convert("RGBA")


def spaced(draw: ImageDraw.ImageDraw, xy, text, fnt, fill, spacing, anchor="l"):
    """Mono labels with wide letter-spacing. anchor: l(eft) or m(iddle) on x."""
    widths = [draw.textlength(ch, font=fnt) for ch in text]
    total = sum(widths) + spacing * (len(text) - 1)
    x, y = xy
    if anchor == "m":
        x -= total / 2
    for ch, w in zip(text, widths):
        draw.text((x, y), ch, font=fnt, fill=fill)
        x += w + spacing
    return total


def backdrop() -> Image.Image:
    img = Image.new("RGB", (W, H), BG)
    glow = Image.new("RGB", (W, H), BG)
    g = ImageDraw.Draw(glow)
    g.ellipse((W * 0.35, -H * 0.18, W * 1.45, H * 0.30), fill=(22, 40, 110))
    g.ellipse((-W * 0.55, H * 0.70, W * 0.55, H * 1.20), fill=(30, 34, 80))
    glow = glow.filter(ImageFilter.GaussianBlur(220))
    img = Image.blend(img, glow, 0.9)
    grid = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grid)
    step = 84  # the site's 56px grid at 1.5x
    for x in range(0, W, step):
        gd.line([(x, 0), (x, H)], fill=(124, 140, 255, 16), width=1)
    for y in range(0, H, step):
        gd.line([(0, y), (W, y)], fill=(124, 140, 255, 16), width=1)
    img = img.convert("RGBA")
    img.alpha_composite(grid)
    top = ImageDraw.Draw(img)
    top.line([(0, 0), (W, 0)], fill=BRIGHT, width=3)
    return img


def qr_image(url: str, size: int) -> Image.Image:
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_H, border=4, box_size=20)
    qr.add_data(url)
    qr.make(fit=True)
    code = qr.make_image(fill_color=BG, back_color="white").convert("RGBA")
    code = code.resize((size, size), Image.NEAREST)
    # The real logo in the middle, on a small dark square so the metallic mark reads (about 6% of the
    # code's area, well inside what high error correction recovers).
    modules = qr.modules_count + 8
    box = int(size * 7 / modules) | 1
    pad = Image.new("RGBA", (box, box), BG + (255,))
    mark = logo_png(int(box * 0.74))
    pad.alpha_composite(mark, ((box - mark.width) // 2, (box - mark.height) // 2))
    code.alpha_composite(pad, ((size - box) // 2, (size - box) // 2))
    return code


def build(url: str, out: Path, event: str | None):
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        img = backdrop()
        d = ImageDraw.Draw(img)
        mono = font(tmp, "jetbrains-mono", 30, 600)
        mono_small = font(tmp, "jetbrains-mono", 26, 500)
        serif = font(tmp, "instrument-serif-italic", 132)
        sans = font(tmp, "manrope", 40, 500)

        # Header: logo + wordmark, "Intake open" with the green dot.
        mark = logo_png(96)
        word_w = sum(d.textlength(c, font=mono) for c in "BUILDABLELABS") + 8 * 12
        x0 = int((W - (mark.width + 28 + word_w)) / 2)
        img.alpha_composite(mark, (x0, 190))
        spaced(d, (x0 + mark.width + 28, 222), "BUILDABLELABS", mono, WHITE, 8)
        badge = "INTAKE OPEN"
        bw = spaced(d, (W / 2 + 18, 340), badge, mono_small, (184, 190, 204), 6, anchor="m")
        dot_x = W / 2 + 18 - bw / 2 - 30
        d.ellipse((dot_x - 9, 351 - 9, dot_x + 9, 351 + 9), fill=GREEN)

        # Heading.
        for i, line in enumerate(["Let\u2019s build", "together."]):
            d.text((W / 2, 520 + i * 140), line, font=serif, fill=WHITE, anchor="mm")
        d.text((W / 2, 780), "Scan to share your details", font=sans, fill=MUTED, anchor="mm")

        # QR on a white card with a faint blue glow.
        size = 820
        card = 900
        cx, cy = (W - card) // 2, 880
        glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(glow).rectangle((cx - 10, cy - 10, cx + card + 10, cy + card + 10), fill=(39, 91, 255, 120))
        img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(40)))
        d = ImageDraw.Draw(img)
        d.rectangle((cx, cy, cx + card, cy + card), fill="white")
        img.alpha_composite(qr_image(url, size), (cx + (card - size) // 2, cy + (card - size) // 2))
        d = ImageDraw.Draw(img)

        # The link, so it can be typed if a camera won't scan.
        shown = url.replace("https://", "").replace("www.", "")
        spaced(d, (W / 2, 1890), shown.upper() if len(shown) < 34 else shown, mono, PERI, 5, anchor="m")
        d.line([(W / 2 - 60, 1985), (W / 2 + 60, 1985)], fill=LINE, width=2)
        d.text((W / 2, 2050), "Founder-led, replying in under a day.", font=sans, fill=MUTED, anchor="mm")
        if event:
            spaced(d, (W / 2, 2140), event.upper(), mono_small, QUIET, 6, anchor="m")
        spaced(d, (W / 2, 2380), "BUILDABLELABS.COM", mono_small, QUIET, 8, anchor="m")

        out.parent.mkdir(parents=True, exist_ok=True)
        img.convert("RGB").save(out, "PNG", optimize=True)


def verify(path: Path, url: str):
    import cv2

    found, _, _ = cv2.QRCodeDetector().detectAndDecode(cv2.imread(str(path)))
    if found != url:
        raise SystemExit(f"QR check FAILED: decoded {found!r}, expected {url!r}")
    print(f"QR check passed: {found}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--src", help="event tag, added as ?src= (e.g. tie-delhi)")
    parser.add_argument("--url", default=BASE_URL)
    parser.add_argument("--square", action="store_true", help="just the code (for print or the admin page), not the phone screen")
    args = parser.parse_args()
    link = f"{args.url}?src={args.src}" if args.src else args.url
    if args.square:
        args.out.expanduser().parent.mkdir(parents=True, exist_ok=True)
        qr_image(link, 1024).convert("RGB").save(args.out.expanduser(), "PNG", optimize=True)
    else:
        build(link, args.out.expanduser(), args.src)
    verify(args.out.expanduser(), link)
    print(f"Saved {args.out}")
