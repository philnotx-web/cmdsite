"""The outlines of the letters in "stole.cc", taken from the site's own fonts, for the 3D wordmark.

    pip install fonttools brotli skia-pathops
    python3 tools/turntable/glyphs.py        # writes tools/turntable/glyphs.js

One em is 1 unit, y up, the baseline at 0. Each glyph is a list of closed outlines, each a flat list
of numbers: a point to start at, then a control point and an end point for every curve.
"""
import json
from pathlib import Path

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import removeOverlaps
from fontTools.varLib.instancer import instantiateVariableFont

HERE = Path(__file__).resolve().parent
FONTS = HERE.parents[1] / 'fonts'


class Quads(BasePen):
    """Everything as quadratic curves; a straight line is one with its control point in the middle."""

    def __init__(self, glyphs, em):
        super().__init__(glyphs)
        self.em, self.out = em, []

    def n(self, *pts):
        return [round(v / self.em, 4) for p in pts for v in p]

    def _moveTo(self, p):
        self.out.append(self.n(p))

    def _lineTo(self, p):
        q = self._getCurrentPoint()
        self.out[-1] += self.n(((p[0] + q[0]) / 2, (p[1] + q[1]) / 2), p)

    def _qCurveToOne(self, c, p):
        self.out[-1] += self.n(c, p)

    def _curveToOne(self, a, b, p):  # near enough at this size: split once, each half as one curve
        q = self._getCurrentPoint()
        mid = [(q[i] + 3 * a[i] + 3 * b[i] + p[i]) / 8 for i in (0, 1)]
        self._qCurveToOne([(q[i] + 3 * a[i]) / 4 for i in (0, 1)], mid)
        self._qCurveToOne([(3 * b[i] + p[i]) / 4 for i in (0, 1)], p)

    def _closePath(self):
        c = self.out[-1]
        if c[:2] != c[-2:]:
            c += [round((c[0] + c[-2]) / 2, 4), round((c[1] + c[-1]) / 2, 4), c[0], c[1]]


def outlines(font):
    glyphs, names, em = font.getGlyphSet(), font.getBestCmap(), font['head'].unitsPerEm
    out = {}
    for ch in 'stole.c':
        pen = Quads(glyphs, em)
        glyphs[names[ord(ch)]].draw(pen)
        out[ch] = pen.out
    return out


inter = TTFont(FONTS / 'inter-latin-opsz-normal.woff2')
inter = instantiateVariableFont(inter, {'wght': 650, 'opsz': 32})
# a variable font's strokes may lie over each other: one clean outline each
removeOverlaps(inter, [inter.getBestCmap()[ord(c)] for c in 'stole.c'])
tektur = TTFont(FONTS / 'tektur-latin-700-normal.woff2')
data = {'inter': outlines(inter), 'tektur': outlines(tektur)}
text = json.dumps(data, separators=(',', ':'))
(HERE / 'glyphs.js').write_text(
    '// Made by glyphs.py from the fonts in /fonts (Inter and Tektur, both OFL): don\'t edit.\n'
    f'export const GLYPHS = {text};\n')
print({f: {k: (len(v), sum(map(len, v))) for k, v in g.items()} for f, g in data.items()}, len(text), 'bytes')
