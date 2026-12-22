"""Builds public/fonts/droid-sans-mono.woff2: Android's terminal typeface plus what it lacks and terminals need.

    python3 make-font.py DroidSansMono.ttf ../../../public/fonts/droid-sans-mono.woff2     (needs fonttools, brotli)

Droid Sans Mono has no box drawing, blocks, braille, arrows or key symbols; Android takes them from other fonts, a
browser from whatever the machine has, with other widths and gaps between the lines of a table or a progress bar. The
shapes below are drawn here, exactly one cell wide and high.
"""

import math
import sys
import unicodedata

from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

W, TOP, BOTTOM = 1229, 1901, -500
MX, MY = W // 2, (TOP + BOTTOM) // 2
LIGHT, HEAVY, GAP = 150, 300, 190


class Shape:
    """Contours that may overlap: all of them turn the same way, so the outline is their union."""

    def __init__(self):
        self.contours = []

    def poly(self, points):
        area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, points[1:] + points[:1]))
        self.contours.append(points[::-1] if area > 0 else points)
        return self

    def rect(self, x0, y0, x1, y1):
        """What reaches the edge of the cell goes a hair beyond it, so neighbours join without a seam."""
        x0, y0 = (at - 12 if at <= edge else at for at, edge in ((x0, 0), (y0, BOTTOM)))
        x1, y1 = (at + 12 if at >= edge else at for at, edge in ((x1, W), (y1, TOP)))
        return self.poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])

    def line(self, a, b, width):
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dy) or 1
        ox, oy = -dy / length * width / 2, dx / length * width / 2
        return self.poly([(a[0] + ox, a[1] + oy), (b[0] + ox, b[1] + oy), (b[0] - ox, b[1] - oy), (a[0] - ox, a[1] - oy)])

    def path(self, points, width, closed=False):
        for a, b in zip(points, points[1:] + (points[:1] if closed else [])):
            self.line(a, b, width)
        for x, y in points if closed else points[1:-1]:
            self.disc(x, y, width / 2, 12)
        return self

    def disc(self, x, y, r, n=28):
        return self.poly([(x + r * math.cos(2 * math.pi * i / n), y + r * math.sin(2 * math.pi * i / n)) for i in range(n)])

    def ring(self, x, y, r, width, start=0, end=360, n=36):
        steps = [math.radians(start + (end - start) * i / n) for i in range(n + 1)]
        for a, b in zip(steps, steps[1:]):
            inner, outer = r - width / 2, r + width / 2
            self.poly([(x + q * math.cos(t), y + q * math.sin(t)) for q, t in ((outer, a), (outer, b), (inner, b), (inner, a))])
        return self

    def glyph(self):
        pen = TTGlyphPen(None)
        for contour in self.contours:
            points = [(round(x), round(y)) for x, y in contour]
            pen.moveTo(points[0])
            for point in points[1:]:
                pen.lineTo(point)
            pen.closePath()
        return pen.glyph()


def arms(name):
    """'DOWN LIGHT AND RIGHT UP HEAVY' -> {'D': 1, 'R': 2, 'U': 2}; 3 is double."""
    sides = {'UP': 'U', 'DOWN': 'D', 'LEFT': 'L', 'RIGHT': 'R', 'VERTICAL': 'UD', 'HORIZONTAL': 'LR'}
    weights = {'LIGHT': 1, 'SINGLE': 1, 'HEAVY': 2, 'DOUBLE': 3}
    out = {}
    parts = [part.split() for part in name.split(' AND ')]
    leading = None
    for part in parts:
        found = [w for w in part if w in weights]
        named = ''.join(sides[w] for w in part if w in sides)
        weight = weights[found[0]] if found else leading
        if part[0] in weights:
            leading = weight
        for side in named:
            out[side] = weight
    # 'VERTICAL AND HORIZONTAL HEAVY' style names give the weight only once, at the end.
    last = next((weights[w] for part in reversed(parts) for w in part if w in weights), 1)
    return {side: weight or last for side, weight in out.items()}


def box(name):
    shape = Shape()
    if 'DASH' in name:
        count = {'DOUBLE': 2, 'TRIPLE': 3, 'QUADRUPLE': 4}[next(w for w in name.split() if w in ('DOUBLE', 'TRIPLE', 'QUADRUPLE'))]
        width = HEAVY if 'HEAVY' in name else LIGHT
        for i in range(count):
            if 'HORIZONTAL' in name:
                step = W / count
                shape.rect(i * step + step * 0.18, MY - width / 2, (i + 1) * step - step * 0.18, MY + width / 2)
            else:
                step = (TOP - BOTTOM) / count
                shape.rect(MX - width / 2, BOTTOM + i * step + step * 0.18, MX + width / 2, BOTTOM + (i + 1) * step - step * 0.18)
        return shape
    if 'DIAGONAL' in name:
        if 'CROSS' in name or 'RIGHT TO LOWER LEFT' in name:
            shape.line((0, BOTTOM), (W, TOP), LIGHT)
        if 'CROSS' in name or 'LEFT TO LOWER RIGHT' in name:
            shape.line((0, TOP), (W, BOTTOM), LIGHT)
        return shape
    if 'ARC' in name:
        dx, dy = (1 if 'RIGHT' in name else -1), (1 if 'UP' in name else -1)
        r = W / 2
        cx, cy = MX + dx * r, MY + dy * r
        start = {(1, -1): 90, (-1, -1): 0, (-1, 1): 270, (1, 1): 180}[(dx, dy)]
        shape.ring(cx, cy, r, LIGHT, start, start + 90, 14)
        return shape.rect(MX - LIGHT / 2, cy, MX + LIGHT / 2, TOP if dy > 0 else BOTTOM)
    sides = arms(name)
    vertical = max(sides.get('U', 0), sides.get('D', 0))
    level = max(sides.get('L', 0), sides.get('R', 0))
    size = {0: 0, 1: LIGHT, 2: HEAVY}
    for side, weight in sides.items():
        across = side in 'LR'
        other = vertical if across else level
        if weight != 3:
            reach = GAP + LIGHT / 2 if other == 3 and len(sides) < 4 and not (
                {'L', 'R'} <= sides.keys() if not across else {'U', 'D'} <= sides.keys()) else max(size.get(other, LIGHT), size[weight]) / 2
            if other == 3 and ({'L', 'R'} <= sides.keys() if not across else {'U', 'D'} <= sides.keys()):
                # A single line meets a double one that passes by: it ends at the nearer rail, or crosses both.
                through = ({'U', 'D'} if not across else {'L', 'R'}) <= sides.keys()
                reach = GAP if through else -GAP
            half = size[weight] / 2
            if side == 'L':
                shape.rect(0, MY - half, MX + reach, MY + half)
            if side == 'R':
                shape.rect(MX - reach, MY - half, W, MY + half)
            if side == 'U':
                shape.rect(MX - half, MY - reach, MX + half, TOP)
            if side == 'D':
                shape.rect(MX - half, BOTTOM, MX + half, MY + reach)
            continue
        for rail in (-GAP, GAP):
            half = LIGHT / 2
            # How far this rail runs into the middle: to the near rail where another arm leaves on its side, else past it.
            near = 'D' if rail < 0 else 'U'
            beside = ('L' if rail < 0 else 'R') if not across else near
            opposite = {'L': 'R', 'R': 'L', 'U': 'D', 'D': 'U'}[side]
            if other == 3:
                reach = -GAP + half if beside in sides else GAP + half
            else:
                reach = half
            if opposite in sides and other != 3:
                reach = half
            if side == 'L':
                shape.rect(0, MY + rail - half, MX + reach, MY + rail + half)
            if side == 'R':
                shape.rect(MX - reach, MY + rail - half, W, MY + rail + half)
            if side == 'U':
                shape.rect(MX + rail - half, MY - reach, MX + rail + half, TOP)
            if side == 'D':
                shape.rect(MX + rail - half, BOTTOM, MX + rail + half, MY + reach)
    return shape


def block(code):
    shape = Shape()
    height = TOP - BOTTOM
    if code == 0x2580:
        return shape.rect(0, MY, W, TOP)
    if 0x2581 <= code <= 0x2588:
        return shape.rect(0, BOTTOM, W, BOTTOM + height * (code - 0x2580) / 8)
    if 0x2589 <= code <= 0x258F:
        return shape.rect(0, BOTTOM, W * (0x2590 - code) / 8, TOP)
    if code == 0x2590:
        return shape.rect(MX, BOTTOM, W, TOP)
    if 0x2591 <= code <= 0x2593:
        side = {0x2591: 80, 0x2592: 118, 0x2593: 140}[code]
        columns, rows = 6, 12
        for i in range(columns):
            for j in range(rows):
                if code != 0x2593 and (i + j) % 2:
                    continue
                x, y = (i + 0.5) * W / columns, BOTTOM + (j + 0.5) * height / rows
                shape.rect(x - side / 2, y - side / 2, x + side / 2, y + side / 2)
        return shape
    if code == 0x2594:
        return shape.rect(0, TOP - height / 8, W, TOP)
    if code == 0x2595:
        return shape.rect(W * 7 / 8, BOTTOM, W, TOP)
    name = unicodedata.name(chr(code)).replace('QUADRANT ', '')
    for part in name.split(' AND '):
        upper, left = 'UPPER' in part, 'LEFT' in part
        shape.rect(0 if left else MX, MY if upper else BOTTOM, MX if left else W, TOP if upper else MY)
    return shape


def braille(code):
    shape = Shape()
    places = [(0, 0), (0, 1), (0, 2), (1, 0), (1, 1), (1, 2), (0, 3), (1, 3)]
    for bit, (column, row) in enumerate(places):
        if code >> bit & 1:
            shape.disc(W * (0.27 + 0.46 * column), TOP - (TOP - BOTTOM) * (row + 0.5) / 4, 118, 12)
    return shape


def arrow(directions, double=False, width=140):
    """A shaft across the cell with a head on each named side."""
    shape = Shape()
    mid, reach, wing = 720, 500, 250
    ways = {'L': (-1, 0), 'R': (1, 0), 'U': (0, 1), 'D': (0, -1)}
    heads = [ways[d] for d in directions]
    dx, dy = heads[0]
    tips = [(MX + x * reach, mid + y * reach) for x, y in heads]
    tail = tips[1] if len(tips) > 1 else (MX - dx * reach, mid - dy * reach)
    for rail in ((-120, 120) if double else (0,)):
        ox, oy = dy * rail, dx * rail
        cut = 170 if double else 40
        end = (tail[0] + dx * (cut if len(tips) > 1 else 0) + ox, tail[1] + dy * (cut if len(tips) > 1 else 0) + oy)
        shape.line(end, (tips[0][0] - dx * cut + ox, tips[0][1] - dy * cut + oy), width * (0.8 if double else 1))
    for (x, y), (hx, hy) in zip(tips, heads):
        back = (x - hx * wing * 1.1, y - hy * wing * 1.1)
        spread = wing * 1.1 * (1.3 if double else 1)
        shape.path([(back[0] + hy * spread, back[1] + hx * spread), (x - hx * 20, y - hy * 20), (back[0] - hy * spread, back[1] - hx * spread)], width)
    return shape


def triangle(way, size=470):
    corners = {'R': [(-0.8, 1), (1, 0), (-0.8, -1)], 'L': [(0.8, 1), (-1, 0), (0.8, -1)], 'U': [(-1, -0.8), (0, 1), (1, -0.8)], 'D': [(-1, 0.8), (0, -1), (1, 0.8)]}
    return Shape().poly([(MX + x * size, 700 + y * size) for x, y in corners[way]])


def tab_key():
    shape = Shape()
    for y, way in ((960, -1), (480, 1)):
        tip, tail = MX + way * 440, MX - way * 520
        shape.line((tail, y), (tip, y), 110)
        shape.path([(tip - way * 200, y + 200), (tip, y), (tip - way * 200, y - 200)], 110)
        shape.line((tip + way * 70, y - 230), (tip + way * 70, y + 230), 110)
    return shape


def erase(way):
    """The Backspace key's label, or its mirror image for Delete."""
    flip = lambda points: [(MX + way * (x - MX), y) for x, y in points]
    shape = Shape().path(flip([(60, 700), (420, 1120), (1170, 1120), (1170, 280), (420, 280)]), 100, closed=True)
    return shape.path(flip([(570, 900), (970, 500)]), 100).path(flip([(570, 500), (970, 900)]), 100)


def keyboard():
    shape = Shape().path([(50, 1080), (1180, 1080), (1180, 330), (50, 330)], 90, closed=True)
    for row, y in enumerate((900, 710)):
        for i in range(5):
            shape.rect(170 + i * 200, y - 45, 260 + i * 200, y + 45)
    return shape.rect(330, 470, 900, 560)


def corner(way):
    if way > 0:
        shape = Shape().path([(1080, 1180), (150, 1180), (150, 250)], 100)
        tip, back = (380, 950), (1000, 330)
    else:
        shape = Shape().path([(150, 250), (1080, 250), (1080, 1180)], 100)
        tip, back = (850, 480), (230, 1100)
    shape.line(back, tip, 100)
    return shape.path([(tip[0] + way * 330, tip[1]), tip, (tip[0], tip[1] - way * 330)], 100)


def helm():
    shape = Shape().ring(MX, 720, 380, 90).ring(MX, 720, 110, 80, n=18)
    for i in range(8):
        a = math.radians(i * 45)
        shape.line((MX + 110 * math.cos(a), 720 + 110 * math.sin(a)), (MX + 540 * math.cos(a), 720 + 540 * math.sin(a)), 80)
    return shape


SYMBOLS = {
    '←': arrow('L'), '→': arrow('R'), '↑': arrow('U'), '↓': arrow('D'), '↔': arrow('LR'), '↕': arrow('UD'),
    '⇐': arrow('L', True), '⇒': arrow('R', True), '⇑': arrow('U', True), '⇓': arrow('D', True), '⇔': arrow('LR', True),
    '⇳': arrow('UD', True), '⟶': arrow('R'), '➜': arrow('R', width=230), '➤': triangle('R'),
    '▶': triangle('R'), '◀': triangle('L'), '▲': triangle('U'), '▼': triangle('D'), '►': triangle('R'), '◄': triangle('L'),
    '▸': triangle('R', 300), '▾': triangle('D', 300),
    '●': Shape().disc(MX, 700, 400), '○': Shape().ring(MX, 700, 370, 100), '◉': Shape().ring(MX, 700, 400, 90).disc(MX, 700, 220),
    '◦': Shape().ring(MX, 700, 180, 90), '■': Shape().rect(170, 260, W - 170, 1150), '□': Shape().path([(200, 1120), (W - 200, 1120), (W - 200, 290), (200, 290)], 100, True),
    '▪': Shape().rect(MX - 220, 480, MX + 220, 920), '◆': Shape().poly([(MX, 1200), (W - 110, 700), (MX, 200), (110, 700)]),
    '✓': Shape().path([(180, 700), (480, 360), (1060, 1180)], 140), '✔': Shape().path([(180, 700), (480, 380), (1060, 1180)], 230),
    '✗': Shape().line((220, 260), (1010, 1140), 150).line((220, 1140), (1010, 260), 150), '✘': Shape().line((220, 260), (1010, 1140), 240).line((220, 1140), (1010, 260), 240),
    '✕': Shape().line((220, 280), (1010, 1120), 130).line((220, 1120), (1010, 280), 130),
    '★': Shape().poly([(MX + (560 if i % 2 == 0 else 225) * math.sin(math.pi * i / 5), 690 + (560 if i % 2 == 0 else 225) * math.cos(math.pi * i / 5)) for i in range(10)]),
    '⚠': Shape().path([(MX, 1230), (1130, 220), (100, 220)], 110, True).rect(MX - 60, 560, MX + 60, 920).disc(MX, 400, 75),
    'ℹ': Shape().ring(MX, 700, 480, 100).rect(MX - 60, 400, MX + 60, 800).disc(MX, 960, 75),
    '❯': Shape().path([(330, 1200), (830, 700), (330, 200)], 190), '❮': Shape().path([(900, 1200), (400, 700), (900, 200)], 190),
    '⏎': Shape().path([(1050, 1100), (1050, 560), (200, 560)], 120).path([(450, 810), (190, 560), (450, 310)], 120),
    '↲': Shape().path([(1050, 1100), (1050, 560), (200, 560)], 120).path([(450, 810), (190, 560), (450, 310)], 120),
    '↹': tab_key(), '⇥': Shape().line((120, 700), (960, 700), 120).path([(690, 980), (970, 700), (690, 420)], 120).line((1080, 380), (1080, 1020), 120),
    '⌫': erase(1), '⌦': erase(-1), '⌨': keyboard(), '☰': Shape().rect(150, 1010, 1080, 1120).rect(150, 650, 1080, 760).rect(150, 290, 1080, 400),
    '⎘': Shape().path([(330, 1180), (1080, 1180), (1080, 480), (330, 480)], 95, True).path([(330, 950), (150, 950), (150, 230), (850, 230), (850, 480)], 95),
    '⇱': corner(1), '⇲': corner(-1), '⎈': helm(),
    '⎇': Shape().path([(120, 1050), (430, 1050), (830, 400), (1110, 400)], 110).line((740, 1050), (1110, 1050), 110),
    '⎋': Shape().ring(MX + 40, 640, 420, 100, 170, 460).line((MX + 40, 640), (190, 1130), 100).path([(190, 760), (190, 1130), (560, 1130)], 100),
}


def main(source, target):
    font = TTFont(source)
    for tag in ('hdmx', 'VDMX', 'LTSH', 'DSIG', 'GSUB', 'GPOS', 'GDEF', 'kern'):
        if tag in font:
            del font[tag]
    shapes = {ord(symbol): shape for symbol, shape in SYMBOLS.items()}
    for code in range(0x2500, 0x2580):
        shapes[code] = box(unicodedata.name(chr(code)).replace('BOX DRAWINGS ', ''))
    for code in range(0x2580, 0x25A0):
        shapes[code] = block(code)
    for code in range(0x2800, 0x2900):
        shapes[code] = braille(code)
    order = font.getGlyphOrder()
    known = font.getBestCmap()
    for code, shape in shapes.items():
        if code in known:
            continue
        name = f'uni{code:04X}'
        if name not in order:
            order.append(name)
        glyph = shape.glyph()
        glyph.recalcBounds(font['glyf'])
        font['glyf'][name] = glyph
        font['hmtx'][name] = (W, getattr(glyph, 'xMin', 0) or 0)
        for table in font['cmap'].tables:
            if table.isUnicode() and table.format != 14:
                table.cmap[code] = name
    font.setGlyphOrder(order)
    font.flavor = 'woff2'
    font.save(target)


main(*sys.argv[1:])
