"""
Rebuilds the level overview artwork in public/illustrations/levels/ (see README.md there).

  python scripts/make_level_art.py <stage-3-reference.png> <stage-2-reference.png>

The two references are the 1600 × 900 Stage 3 and Stage 2 design images. Levels 1 and 4–10 are
composed from public/illustrations/stages/scene-N.jpg. No text is baked into any image.
Requires Pillow and NumPy.
"""
from PIL import Image, ImageFilter, ImageDraw
import numpy as np
import os, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'illustrations')
OUT = os.path.join(ROOT, 'levels')
SRC = ROOT
W, H = 2000, 440

def feather_mask(w, h, left, right=0):
    m = Image.new('L', (w, h), 255)
    d = ImageDraw.Draw(m)
    for x in range(left):
        d.line([(x, 0), (x, h)], fill=int(255 * x / left))
    for x in range(right):
        d.line([(w - 1 - x, 0), (w - 1 - x, h)], fill=int(255 * x / right))
    return m

def navy_canvas(top=(8, 22, 58), bottom=(14, 36, 86)):
    c = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(c)
    for y in range(H):
        t = y / H
        d.line([(0, y), (W, y)], fill=tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    return c

def from_reference(ref_path, box, out_name):
    art = Image.open(ref_path).convert('RGB').crop(box)
    s = H / art.height
    art = art.resize((round(art.width * s), H), Image.LANCZOS)
    canvas = navy_canvas()
    # A soft, darkened echo of the art's left edge sits under the copy so the join is not a hard line.
    echo = art.crop((0, 0, min(420, art.width), H)).transpose(Image.FLIP_LEFT_RIGHT)
    echo = echo.resize((W - art.width + 420, H)).filter(ImageFilter.GaussianBlur(40))
    echo = Image.blend(echo, canvas.crop((0, 0, echo.width, H)), 0.86)
    canvas.paste(echo, (0, 0))
    x = W - art.width
    canvas.paste(art, (x, 0), feather_mask(art.width, H, 260))
    canvas.save(f'{OUT}/{out_name}', quality=86, optimize=True, progressive=True)

def from_scene(n):
    scene = Image.open(f'{SRC}/stages/scene-{n}.jpg').convert('RGB')
    sw, sh = scene.size
    band = scene.crop((0, int(sh * 0.08), sw, int(sh * 0.715)))
    # Background: the scene's own cliffs and sky, enlarged and blurred, so the panorama reads as one place.
    sky = scene.crop((int(sw * 0.5), int(sh * 0.05), sw, int(sh * 0.45)))
    bg = sky.resize((W, round(sky.height * W / sky.width)), Image.LANCZOS)
    top = max(0, (bg.height - H) // 2)
    bg = bg.crop((0, top, W, top + H)).filter(ImageFilter.GaussianBlur(22))
    bg = Image.blend(bg, navy_canvas(), 0.42)
    # Foreground: the sharp scene panel with the torii and the level's emblem, placed right of centre.
    fs = H / band.height
    fg = band.resize((round(band.width * fs), H), Image.LANCZOS)
    cx = int(W * 0.66)
    x = max(0, min(W - fg.width, cx - fg.width // 2))
    bg.paste(fg, (x, 0), feather_mask(fg.width, H, 170, 150))
    bg.save(f'{OUT}/level-{n}-hero.jpg', quality=86, optimize=True, progressive=True)

def gold_badge():
    """Level 3's badge recoloured from purple to the gold of its theme."""
    im = Image.open(f'{SRC}/stages/badge-3.webp').convert('RGBA')
    alpha = im.getchannel('A')
    hsv = np.array(im.convert('RGB').convert('HSV')).astype(np.float32)
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    m = s > 25
    h[m] = (31 + (h[m] - 185) * 0.35) % 255
    s[m] = np.clip(s[m] * 1.15, 0, 255)
    v[m] = np.clip(v[m] * 1.08 + 8, 0, 255)
    rgb = Image.fromarray(np.stack([h, s, v], -1).astype('uint8'), 'HSV').convert('RGB')
    Image.merge('RGBA', (*rgb.split(), alpha)).save(f'{OUT}/badge-3-gold.webp', quality=92)

if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    stage3, stage2 = sys.argv[1], sys.argv[2]
    os.makedirs(OUT, exist_ok=True)
    gold_badge()
    from_reference(stage3, (640, 80, 1556, 362), 'level-3-hero.jpg')
    from_reference(stage2, (626, 82, 1556, 330), 'level-2-hero.jpg')
    for n in (1, 4, 5, 6, 7, 8, 9, 10):
        from_scene(n)
    land = Image.open(stage3).convert('RGB').crop((0, 648, 250, 896))
    land = land.resize((500, 496), Image.LANCZOS)
    land.save(f'{OUT}/level-3-landmark.png', optimize=True)
