# Makes the RACE TO A MILLION and MILLIONAIRE cutscene stamps (white lettering on a gold-rimmed plate).
# Run from the repo root: python3 tools/stamps/make-stamps.py
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
import sys
FONT = '/usr/share/fonts/truetype/google-fonts/ofl/montserrat/Montserrat-Italic[wght].ttf'

def font(size):
    f = ImageFont.truetype(FONT, size)
    try: f.set_variation_by_axes([900])
    except Exception: pass
    return f

def vgrad(w, h, stops):
    g = Image.new('RGBA', (w, h))
    px = g.load()
    for y in range(h):
        t = y / max(1, h - 1)
        for i in range(len(stops) - 1):
            (t0, c0), (t1, c1) = stops[i], stops[i + 1]
            if t0 <= t <= t1:
                k = (t - t0) / (t1 - t0 or 1)
                c = tuple(int(c0[j] + (c1[j] - c0[j]) * k) for j in range(3)) + (255,)
                break
        for x in range(w): px[x, y] = c
    return g

GOLD = [(0, (255, 255, 255)), (0.5, (250, 250, 252)), (0.8, (226, 228, 236)), (1, (205, 208, 220))]

def plate(w, h, radius, rim=7):
    """Rounded plate: gold rim, warm brown-gold fill with a soft centre highlight."""
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, h - 1], radius=radius, fill=255)
    rimg = vgrad(w, h, [(0, (255, 226, 120)), (0.5, (214, 140, 30)), (1, (150, 82, 12))])
    img.paste(rimg, (0, 0), mask)
    inner = Image.new('L', (w, h), 0)
    ImageDraw.Draw(inner).rounded_rectangle([rim, rim, w - 1 - rim, h - 1 - rim], radius=max(4, radius - rim), fill=255)
    fill = vgrad(w, h, [(0, (150, 84, 24)), (0.45, (110, 58, 18)), (1, (78, 38, 10))])
    hl = Image.new('L', (w, h), 0)
    ImageDraw.Draw(hl).ellipse([w * 0.15, -h * 0.3, w * 0.85, h * 0.7], fill=110)
    hl = hl.filter(ImageFilter.GaussianBlur(h * 0.25))
    fill = Image.composite(Image.new('RGBA', (w, h), (220, 150, 60, 255)), fill, hl)
    img.paste(fill, (0, 0), inner)
    return img

def lettering(text, size, skew_canvas):
    f = font(size)
    l, t, r, b = f.getbbox(text, stroke_width=0)
    tw, th = r - l, b - t
    pad = int(size * 0.35)
    W, H = tw + pad * 2, th + pad * 2
    m = Image.new('L', (W, H), 0)
    ImageDraw.Draw(m).text((pad - l, pad - t), text, font=f, fill=255)
    stroke = Image.new('L', (W, H), 0)
    ImageDraw.Draw(stroke).text((pad - l, pad - t), text, font=f, fill=255, stroke_width=max(3, size // 14), stroke_fill=255)
    glow = stroke.filter(ImageFilter.GaussianBlur(size * 0.12))
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    out.paste(Image.new('RGBA', (W, H), (255, 214, 120, 255)), (0, 0), glow.point(lambda v: int(v * 0.35)))
    out.paste(Image.new('RGBA', (W, H), (40, 20, 6, 255)), (0, 0), stroke)
    # gradient fill confined to the glyph box
    g = vgrad(W, H, [(0, GOLD[0][1])] + [((pad + th * t) / H, c) for t, c in GOLD] + [(1, GOLD[-1][1])])
    out.paste(g, (0, 0), m)
    # thin bright inner edge on top
    edge = ImageChops.subtract(m, m.filter(ImageFilter.MinFilter(3)))
    out.paste(Image.new('RGBA', (W, H), (255, 252, 220, 255)), (0, 0), edge.point(lambda v: v // 2))
    return out

def stamp(path, text, w, h, size, radius, blob=False):
    base = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    if blob:
        # MILLIONAIRE: a glowing brown blob behind the words inside a thin gold frame.
        frame = Image.new('RGBA', (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(frame)
        d.rounded_rectangle([18, int(h * 0.16), w - 19, int(h * 0.84)], radius=int(h * 0.12), outline=(255, 196, 90, 255), width=4)
        blobm = Image.new('L', (w, h), 0)
        ImageDraw.Draw(blobm).ellipse([int(w * 0.06), int(h * 0.04), int(w * 0.94), int(h * 0.96)], fill=255)
        blobm = blobm.filter(ImageFilter.GaussianBlur(10))
        b = vgrad(w, h, [(0, (128, 66, 18)), (0.5, (104, 50, 14)), (1, (86, 40, 10))])
        glowm = blobm.filter(ImageFilter.GaussianBlur(18)).point(lambda v: int(v * 0.8))
        base.paste(Image.new('RGBA', (w, h), (255, 170, 40, 255)), (0, 0), glowm)
        base.paste(b, (0, 0), blobm)
        base = Image.alpha_composite(base, frame)
    else:
        pm = plate(w - 24, h - 40, radius)
        glow = Image.new('L', (w, h), 0)
        ImageDraw.Draw(glow).rounded_rectangle([12, 20, w - 13, h - 21], radius=radius, fill=255)
        glow = glow.filter(ImageFilter.GaussianBlur(9))
        base.paste(Image.new('RGBA', (w, h), (255, 180, 50, 255)), (0, 0), glow.point(lambda v: int(v * 0.7)))
        base.alpha_composite(pm, (12, 20))
    let = lettering(text, size, True)
    # italic lean already in the font; scale to fit
    maxw, maxh = int(w * 0.74), int(h * (0.4 if blob else 0.42))
    k = min(maxw / let.width, maxh / let.height) 
    let = let.resize((int(let.width * k), int(let.height * k)), Image.LANCZOS)
    base.alpha_composite(let, ((w - let.width) // 2, (h - let.height) // 2))
    base.save(path, 'WEBP', quality=92, method=6)


stamp('client/public/assets/cutscenes/club-opening/race-stamp-million.webp', 'RACE TO A MILLION', 759, 187, 120, 52)
stamp('client/public/assets/cutscenes/billionaire/millionaire-stamp.webp', 'MILLIONAIRE', 1074, 315, 230, 80)
print('ok')
