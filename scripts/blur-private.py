"""Produce the two remaining site screens from the supplied originals.

- plan.webp:   the "You" screen with the account email, display name and avatar
               obscured (they are personal data and this page is public).
- voices.webp: the scrolled Books grid, used for the EchoPlus visual.

Originals in assets-src/screens/ are never modified.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets-src" / "screens"
OUT = ROOT / "public" / "assets" / "screens"
MAX_WIDTH = 1000
QUALITY = 88
BLUR = 22

# Boxes are in the original PNG's pixel coordinates: (left, top, right, bottom).
PRIVATE_BOXES = [
    (55, 145, 390, 445),   # avatar picture
    (0, 150, 1242, 305),   # display name + account email (full width, no seams)
    (1085, 25, 1220, 150), # avatar in the app header bar
]
FEATHER = 14


def blur_boxes(img: Image.Image) -> Image.Image:
    mask = Image.new("L", img.size, 0)
    draw = ImageDraw.Draw(mask)
    for box in PRIVATE_BOXES:
        draw.rectangle(box, fill=255)
    # Soften the mask so the blurred area has no hard rectangular edge.
    mask = mask.filter(ImageFilter.GaussianBlur(FEATHER))

    blurred = img.filter(ImageFilter.GaussianBlur(BLUR)).filter(ImageFilter.GaussianBlur(BLUR))
    return Image.composite(blurred, img, mask)


def write(img: Image.Image, name: str) -> None:
    w, h = img.size
    if w > MAX_WIDTH:
        h = round(h * MAX_WIDTH / w)
        w = MAX_WIDTH
        img = img.resize((w, h), Image.LANCZOS)
    dest = OUT / name
    img.save(dest, "WEBP", quality=QUALITY, method=6)
    print(f"{name}  {w}x{h}  {dest.stat().st_size / 1024:.0f} KB")


def main() -> None:
    with Image.open(SRC / "profile.PNG") as src:
        write(blur_boxes(src.convert("RGB")), "plan.webp")

    with Image.open(SRC / "Discover 2.PNG") as src:
        write(src.convert("RGB"), "voices.webp")


if __name__ == "__main__":
    main()
