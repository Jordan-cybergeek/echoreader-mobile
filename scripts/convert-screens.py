"""Convert the supplied app screenshots into web-friendly WebP files.

Originals are never edited: this reads the PNGs from the source folder and
writes resized derivatives into public/assets/screens/.
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "public" / "assets" / "screens"
OUT = SRC
MAX_WIDTH = 1000
QUALITY = 88

# supplied file -> slot name used by src/data.ts
MAPPING = {
    "Home.PNG": "home",
    "Books.PNG": "library",
    "discover.PNG": "discover",
    "reading.PNG": "player",
    "profile.PNG": "plan",
}


def main() -> None:
    for name, slot in MAPPING.items():
        src = SRC / name
        if not src.exists():
            print(f"missing: {name}")
            continue
        with Image.open(src) as img:
            img = img.convert("RGB")
            w, h = img.size
            if w > MAX_WIDTH:
                h = round(h * MAX_WIDTH / w)
                w = MAX_WIDTH
                img = img.resize((w, h), Image.LANCZOS)
            dest = OUT / f"{slot}.webp"
            img.save(dest, "WEBP", quality=QUALITY, method=6)
            print(f"{name} -> {dest.name}  {w}x{h}  {dest.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
