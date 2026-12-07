"""Convert the supplied tabletop packs (transparent 1440x900 PNGs) to WebP for the web build.

Usage:
  python3 -I tools/convert_tabletops.py <theme>=<pack folder> [...] <out dir>
  e.g. python3 -I tools/convert_tabletops.py blue=~/Gamblers_League_Tabletops \
         black=~/Felt_Variants/black red=~/Felt_Variants/red client/public/assets/tabletops

Writes <out>/<theme>/manifest.json (image paths point at .webp), tables/<slug>.webp at full
size for seated screens and floor/<slug>.webp (480 px wide) for the isometric floor.
Placement coordinates stay in the original 1440x900 space.
"""
import json
import os
import sys

from PIL import Image


def convert(theme: str, src: str, out_root: str) -> None:
    with open(os.path.join(src, 'manifest.json'), encoding='utf-8') as f:
        manifest = json.load(f)
    out = os.path.join(out_root, theme)
    os.makedirs(os.path.join(out, 'tables'), exist_ok=True)
    os.makedirs(os.path.join(out, 'floor'), exist_ok=True)
    for slug, t in manifest['tables'].items():
        img = Image.open(os.path.join(src, t['image'])).convert('RGBA')
        img.save(os.path.join(out, 'tables', f'{slug}.webp'), 'WEBP', quality=82, method=6)
        small = img.resize((480, round(480 * img.height / img.width)), Image.LANCZOS)
        small.save(os.path.join(out, 'floor', f'{slug}.webp'), 'WEBP', quality=84, method=6)
        t['image'] = f'tables/{slug}.webp'
        t['floorImage'] = f'floor/{slug}.webp'
    manifest['theme'] = theme
    with open(os.path.join(out, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    print(theme, len(manifest['tables']), 'tables')


if __name__ == '__main__':
    *pairs, out_root = sys.argv[1:]
    for pair in pairs:
        theme, src = pair.split('=', 1)
        convert(theme, os.path.expanduser(src), out_root)
