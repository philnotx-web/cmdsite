# Bakes the words of the terminal's banners into term/banners.png: how far each pixel is from the
# edge of a letter (a signed distance field), so a shader can cut them out of metal at any size.
#
#   python3 banners.py <Tektur.woff2> <NewRocker.woff2> <a bold sans, e.g. DejaVuSans-Bold.ttf>
#
# Rows of 128 px, one em-ish high: "stole", ".cc", "@", "ph1lv" and four coin marks. Grey 128 is the
# edge, brighter is inside; SPREAD px of the row map to the full range. Prints where each word and
# letter is (in rows' heights), for term/gpu.js.
# Tektur and New Rocker are under the SIL Open Font License.
import sys, io, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt as edt
from fontTools.ttLib import TTFont

ROW, W, UP, SPREAD = 128, 512, 8, 20

def font(path, size):
    t = TTFont(path); t.flavor = None
    b = io.BytesIO(); t.save(b); b.seek(0)
    return ImageFont.truetype(b, size)

def row(chunks, fnt, height=.74, bars=False):
    """chunks: letters; centred, the tallest letter `height` rows high. Returns the field and boxes."""
    word = ''.join(chunks)
    f = font(fnt, 1000); l, t, r, b = f.getbbox(word)
    k = min(height * ROW * UP / (b - t), .94 * W * UP / (r - l))
    f = font(fnt, int(1000 * k)); l, t, r, b = f.getbbox(word)
    im = Image.new('L', (W * UP, ROW * UP)); x = (W * UP - (r - l)) / 2 - l; y = (ROW * UP - (b - t)) / 2 - t
    ImageDraw.Draw(im).text((x, y), word, font=f, fill=255)
    if bars:  # a B becomes the bitcoin sign: two strokes out of its top and foot
        h = b - t; y0 = (ROW * UP - h) / 2
        for cx in (W * UP / 2 - .2 * h, W * UP / 2 + .1 * h):
            for a, z in ((y0 - .16 * h, y0 + .06 * h), (y0 + .94 * h, y0 + 1.16 * h)):
                ImageDraw.Draw(im).rectangle((cx - .055 * h, a, cx + .055 * h, z), fill=255)
    boxes = [x + f.getlength(''.join(chunks[:i])) for i in range(len(chunks) + 1)]
    m = np.asarray(im) > 127
    d = (edt(m) - edt(~m)) / UP
    d = d.reshape(ROW, UP, W, UP).mean((1, 3))
    return d, [round((b / UP - W / 2) / ROW, 3) for b in boxes], round((r - l) / UP / ROW, 3)

tek, rock, sans = sys.argv[1:4]
rows = [row(list('stole'), tek, .8), row(list('.cc'), tek, .8), row(['@'], rock, .86), row(list('ph1lv'), rock, .86)]
marks = np.concatenate([row([c], f, .56, c == 'B')[0][:, W // 2 - 64:W // 2 + 64] for c, f in (('B', tek), ('S', tek), ('$', sans), ('€', sans))], 1)
field = np.concatenate([r[0] for r in rows] + [marks], 0)
out = np.clip(128 + field / SPREAD * 127, 0, 255).astype(np.uint8)
Image.fromarray(out).save(os.path.join(os.path.dirname(__file__), '../../term/banners.png'), optimize=True)
x = font(tek, 1000)
print('.cc beside stole: scale', round((x.getbbox('c')[3] - x.getbbox('c')[1]) / (x.getbbox('stole')[3] - x.getbbox('stole')[1]), 3))
for n, r in zip(('stole', '.cc', '@', 'ph1lv'), rows): print(n, 'width', r[2], 'letters', r[1])
