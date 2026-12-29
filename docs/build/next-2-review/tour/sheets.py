#!/usr/bin/env python3
"""Contact sheets from a tour walk (walk.mjs): python3 -I sheets.py <shots folder> <out folder>

  desktop.jpg / phone.jpg      every step's whole screen, at the moment 60% into its animation
  art-desktop-N.jpg            the art of each step at four moments (10%, 35%, 60%, and its last frame), 14 steps a sheet
"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

shots, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
try:
    FONT = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 15)
except OSError:
    FONT = ImageFont.load_default()
BG, FG, MUTED = (24, 24, 32), (232, 232, 240), (140, 140, 168)


def titles(size):
    r = json.load(open(os.path.join(shots, size, 'report.json')))
    return {s['n']: s.get('title', '') for s in r['steps']}


def grid(files, labels, tw, cols, path, pad=10, lab=22):
    ims = [Image.open(f).convert('RGB') for f in files]
    th = round(ims[0].height * tw / ims[0].width)
    rows = (len(ims) + cols - 1) // cols
    sheet = Image.new('RGB', (pad + cols * (tw + pad), pad + rows * (th + lab + pad)), BG)
    d = ImageDraw.Draw(sheet)
    for i, (im, label) in enumerate(zip(ims, labels)):
        x, y = pad + (i % cols) * (tw + pad), pad + (i // cols) * (th + lab + pad)
        d.text((x, y + 2), label[:int(tw / 8)], fill=FG, font=FONT)
        sheet.paste(im.resize((tw, th), Image.LANCZOS), (x, y + lab))
    sheet.save(path, quality=86, optimize=True)
    print(path, sheet.size)


for size, tw, cols in (('desktop', 400, 6), ('phone', 210, 7)):
    t = titles(size)
    n = sorted(t)
    grid([os.path.join(shots, size, '%02d.png' % i) for i in n], ['%d  %s' % (i, t[i]) for i in n], tw, cols, os.path.join(out, size + '.jpg'))

# The art at four moments, one row per step.
t = titles('desktop')
steps = [i for i in sorted(t) if os.path.exists(os.path.join(shots, 'desktop', 'art-%02d-0.png' % i)) and i < max(t)]
for k in range(0, len(steps), 14):
    part = steps[k:k + 14]
    files, labels = [], []
    for i in part:
        for f, when in enumerate(('10%', '35%', '60%', 'end')):
            files.append(os.path.join(shots, 'desktop', 'art-%02d-%d.png' % (i, f)))
            labels.append(('%d  %s' % (i, t[i]))[:40] + '  ' + when if f == 0 else when)
    grid(files, labels, 340, 4, os.path.join(out, 'art-%d.jpg' % (k // 14 + 1)))
