"""Generate the site icons and social images from the project logo.

Sources (in the project's design/logo/ folder by default):
    logo_dark.png         logo on a dark background, roughly square
    logo_transparent.png  logo without background (for logo.png and schema.org)

Output (angular/public/img/ by default):
    favicon.ico, apple-touch-icon.png, icon-192.png, icon-512.png, logo.png, og-cover.jpg

Usage:
    python generate-assets.py [--project <root>] [--bg "#151515"] [--dry-run]

Requires Pillow (pip install pillow) in the Python that runs the script.
Ported from website_fmcinfo/generate_assets.py.
"""

import argparse
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:  # pragma: no cover - depends on the environment
    sys.exit("Pillow is not installed: run 'pip install pillow' and try again.")

ICO_SIZES = [16, 32, 48, 64, 128, 256]


def parse_color(value: str) -> tuple[int, int, int]:
    """Turn '#rrggbb' into an RGB tuple."""
    value = value.lstrip("#")
    if len(value) != 6:
        raise argparse.ArgumentTypeError(f"invalid colour '{value}', expected #rrggbb")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))


def fit_on_background(img: Image.Image, width: int, height: int, background) -> Image.Image:
    """Scale the image to fit inside width x height, centred on a solid background."""
    img = img.convert("RGBA")
    img.thumbnail((width, height), Image.LANCZOS)
    canvas = Image.new("RGB", (width, height), background)
    canvas.paste(img, ((width - img.width) // 2, (height - img.height) // 2), img)
    return canvas


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate site icons from the project logo.")
    parser.add_argument("--project", type=Path, default=Path.cwd(), help="project root (default: current folder)")
    parser.add_argument("--dark", type=Path, help="dark logo (default: design/logo/logo_dark.png)")
    parser.add_argument("--transparent", type=Path, help="transparent logo (default: design/logo/logo_transparent.png)")
    parser.add_argument("--out", type=Path, help="output folder (default: angular/public/img)")
    parser.add_argument("--bg", type=parse_color, default=parse_color("#151515"), help="background colour, #rrggbb")
    parser.add_argument("--dry-run", action="store_true", help="list the files without writing them")
    args = parser.parse_args()

    root = args.project.resolve()
    dark_src = args.dark or root / "design" / "logo" / "logo_dark.png"
    transparent_src = args.transparent or root / "design" / "logo" / "logo_transparent.png"
    out = args.out or root / "angular" / "public" / "img"

    missing = [p for p in (dark_src, transparent_src) if not p.exists()]
    if missing:
        for path in missing:
            print(f"ERROR: missing source file {path}")
        return 1

    dark = Image.open(dark_src).convert("RGBA")
    transparent = Image.open(transparent_src).convert("RGBA")

    outputs = {
        "apple-touch-icon.png": fit_on_background(dark, 180, 180, args.bg),
        "icon-192.png": fit_on_background(dark, 192, 192, args.bg),
        "icon-512.png": fit_on_background(dark, 512, 512, args.bg),
        "og-cover.jpg": fit_on_background(dark, 1200, 630, args.bg),
    }

    # logo.png: transparent logo on white, as schema.org expects an opaque image.
    logo = transparent.copy()
    logo.thumbnail((512, 512), Image.LANCZOS)
    logo_canvas = Image.new("RGB", logo.size, (255, 255, 255))
    logo_canvas.paste(logo, mask=logo.getchannel("A"))
    outputs["logo.png"] = logo_canvas

    if not args.dry_run:
        out.mkdir(parents=True, exist_ok=True)
        # Square canvas first, so every favicon size stays square even with a wide logo.
        fit_on_background(dark, 256, 256, args.bg).save(out / "favicon.ico", format="ICO", sizes=[(s, s) for s in ICO_SIZES])
        for name, image in outputs.items():
            if name.endswith(".jpg"):
                image.save(out / name, "JPEG", quality=92, optimize=True)
            else:
                image.save(out / name, "PNG", optimize=True)

    for name in ["favicon.ico", *outputs]:
        print(f"{'would write' if args.dry_run else 'wrote'} {out / name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
