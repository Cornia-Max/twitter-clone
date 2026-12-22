import { blend, box, disc, fan, frame, g, grid, ground, path, range, shade, word } from './pen';
import type { Draw } from './boards';

const led = (x: number, y: number, colour = '#39d37a'): string => disc(x, y, 1.3, { fill: colour });
const holes = (x: number, y: number, w: number, h: number): string =>
  grid(x, y, Math.floor(w / 4), Math.floor(h / 4), 4, 4, (px, py) =>
    disc(px + 1.5, py + 1.5, 1.15, { fill: '#0a0b0c' })
  );

/** A server from the front, with a glimpse of its lid. */
function chassis(units: number, front: string): string {
  const h = 20 * units;
  const y = 104 - h / 2;
  return frame(
    ground(100, y + h + 5, 90) +
      path(`M22 ${y}L36 ${y - 22}H164L178 ${y}Z`, { fill: 'url(#t)' }) +
      box(8, y, 184, h, { fill: '#0f1012', r: 1.5 }) +
      box(8, y, 9, h, { fill: '#a8adb3', r: 1 }) +
      box(183, y, 9, h, { fill: '#a8adb3', r: 1 }) +
      box(18, y + 2, 164, h - 4, { fill: 'url(#a)' }) +
      g(`translate(0 ${y})`, front),
    blend('a', ['#33363b', '#1d1f22']) + blend('t', ['#c9cdd2', '#9ba0a6'])
  );
}
const bays = (x: number, y: number, count: number, w: number, h: number): string =>
  range(count)
    .map(
      (i) =>
        box(x + i * w, y, w - 1.6, h, { fill: '#26292d', stroke: '#4d5259', width: 0.6, r: 0.8 }) +
        led(x + i * w + 3, y + 3, i % 5 === 3 ? '#4aa3ff' : '#39d37a')
    )
    .join('');

const server4u = (): string =>
  chassis(4, bays(24, 6, 12, 12.6, 22) + holes(24, 34, 152, 38) + led(178, 8, '#4aa3ff'));
const server2u = (): string =>
  chassis(2, bays(24, 5, 8, 11, 30) + holes(116, 6, 56, 28) + led(178, 6, '#4aa3ff'));
const server1u = (): string => chassis(1.2, bays(24, 5, 4, 27, 14) + holes(134, 6, 40, 12));

const rack = ({ n = 42 }: Draw): string => {
  const h = n > 30 ? 168 : 120;
  const y = 186 - h;
  return frame(
    ground(104, 188, 52) +
      path(`M138 ${y}L160 ${y + 10}V180L138 186Z`, { fill: '#141517' }) +
      box(54, y, 86, h, { fill: 'url(#a)', r: 1.5 }) +
      box(60, y + 7, 74, h - 14, { fill: '#0d0e10' }) +
      grid(62, y + 9, 24, Math.floor((h - 18) / 3), 3, 3, (px, py) =>
        disc(px + 1, py + 1, 0.95, { fill: '#3a3e43' })
      ) +
      box(127, y + h / 2 - 12, 4, 24, { fill: '#b9bec4', r: 2 }),
    blend('a', ['#34373c', '#202225'], false)
  );
};

const openrack = ({ n = 25 }: Draw): string => {
  const post = (x: number, y: number, dark: boolean): string =>
    box(x, y, 7, 150, { fill: dark ? '#2a2c30' : '#3f4349' }) +
    range(24)
      .map((i) => box(x + 2.3, y + 6 + i * 6, 2.4, 2.4, { fill: '#c9cdd1' }))
      .join('');
  return frame(
    ground(100, 186, 60) +
      post(64, 18, true) +
      post(150, 18, true) +
      box(64, 18, 93, 6, { fill: '#2a2c30' }) +
      path('M46 32L66 20M137 32L156 20M46 176L66 164M137 176L156 164', { stroke: '#33363b', width: 6 }) +
      post(42, 30, false) +
      post(134, 30, false) +
      box(42, 30, 99, 7, { fill: '#4a4e55' }) +
      box(42, 172, 99, 7, { fill: '#4a4e55' }) +
      disc(46, 184, 4, { fill: '#1a1b1d' }) +
      disc(137, 184, 4, { fill: '#1a1b1d' }) +
      word(91, 36, `${n}U`, { size: 5, fill: '#d9dce0' })
  );
};

const wallrack = (): string =>
  frame(
    path('M150 44L172 34V152L150 162Z', { fill: '#1a1b1e' }) +
      box(30, 44, 122, 118, { fill: 'url(#a)', r: 1.5 }) +
      box(40, 54, 102, 98, { fill: '#5d7383', opacity: 0.9 }) +
      path('M40 54H100L40 128Z', { fill: '#fff', opacity: 0.16 }) +
      range(6)
        .map((i) => path(`M46 ${68 + i * 14}H136`, { stroke: '#33424d', width: 2 }))
        .join('') +
      disc(146, 103, 3, { fill: '#c3c8cd' }),
    blend('a', ['#383b40', '#222427'])
  );

const lcd = (x: number, y: number, w: number, h: number, text: string): string =>
  box(x, y, w, h, { fill: '#1b5cab', r: 1.5 }) + word(x + w / 2, y + h * 0.66, text, { size: h * 0.42 });

const ups = (): string =>
  frame(
    ground(104, 172, 62) +
      path('M126 42L172 56V162L126 170Z', { fill: '#1a1b1e' }) +
      box(56, 42, 72, 128, { fill: 'url(#a)', r: 4 }) +
      lcd(66, 54, 52, 26, '1000W') +
      disc(76, 92, 4, { fill: '#33a852' }) +
      disc(92, 92, 4, { fill: '#5b6067' }) +
      disc(108, 92, 4, { fill: '#5b6067' }) +
      range(9)
        .map((i) => box(66, 106 + i * 6, 52, 2.6, { fill: '#0f1012', r: 1 }))
        .join(''),
    blend('a', ['#3a3d42', '#232528'], false)
  );
const upstower = (): string =>
  frame(
    ground(102, 172, 52) +
      path('M118 40L160 52V164L118 170Z', { fill: '#17181a' }) +
      path('M66 46Q66 38 76 38H120V170H66Z', { fill: 'url(#a)' }) +
      lcd(76, 58, 36, 34, '98%') +
      disc(94, 110, 6, { fill: '#17181a', stroke: '#61666d', width: 1.5 }) +
      box(78, 132, 32, 5, { fill: '#17181a', r: 2 }) +
      word(94, 156, 'PFC', { size: 6, fill: '#9ca1a7' }),
    blend('a', ['#383b40', '#212326'], false)
  );
const upsrack = (): string =>
  chassis(
    3,
    holes(24, 8, 60, 44) +
      holes(128, 8, 46, 44) +
      lcd(90, 14, 32, 22, '5400W') +
      led(94, 46) +
      led(102, 46, '#f3b23c')
  );

const port = (x: number, y: number, w: number, lit: boolean): string =>
  box(x, y, w, 9, { fill: '#08090a', stroke: '#7d838a', width: 0.7, r: 0.6 }) +
  (lit ? led(x + 2, y - 2.2) : '');
const networkSwitch = ({ n = 8, colour = '#3d4248' }: Draw): string => {
  const rows = n > 8 ? 2 : 1;
  const columns = Math.min(16, Math.ceil(n / rows));
  const w = Math.min(15, 132 / columns);
  return frame(
    ground(100, 128, 86) +
      path('M20 84L38 64H162L180 84Z', { fill: 'url(#t)' }) +
      box(14, 84, 172, 40, { fill: 'url(#a)', r: 2 }) +
      grid(30, rows > 1 ? 91 : 100, columns, rows, w, 15, (x, y, i) => port(x, y, w - 2, i % 3 !== 2)) +
      led(176, 92) +
      led(176, 98, '#f3b23c'),
    blend('a', [shade(colour, 0.12), shade(colour, -0.3)]) +
      blend('t', [shade(colour, 0.35), shade(colour, 0.1)])
  );
};

const coil = (stroke: string, width: number, dy = 0): string =>
  range(4)
    .map(
      (i) =>
        `<ellipse cx="100" cy="${98 + dy}" rx="${46 + i * width * 0.9}" ry="${40 + i * width * 0.8}" fill="none" stroke="${i % 2 ? shade(stroke, 0.16) : stroke}" stroke-width="${width}"/>`
    )
    .join('');
const plug = (x: number, y: number, angle: number, body: string, tip: string): string =>
  g(
    `translate(${x} ${y}) rotate(${angle})`,
    box(-9, -7, 26, 14, { fill: body, r: 2 }),
    box(15, -5.5, 15, 11, { fill: tip, r: 1 }),
    box(-15, -3, 8, 6, { fill: shade(body, -0.3), r: 2 })
  );

const dac = (): string =>
  frame(
    coil('#1f2124', 6) + plug(62, 158, 160, '#b4b9bf', '#d9dce0') + plug(142, 158, 20, '#b4b9bf', '#d9dce0')
  );
const ethernet = ({ n = 1 }: Draw): string => {
  const colours = ['#2f6fd0', '#d8363a', '#2f9a57', '#e2b62d', '#2b2d31'].slice(0, Math.max(1, n));
  return frame(
    colours
      .map((colour, i) =>
        g(
          `translate(${(i - (colours.length - 1) / 2) * 15} ${(i - 2) * 9}) scale(.86) translate(16 16)`,
          coil(colour, 4.6),
          plug(66, 146, 150, colour, '#dfe6ea'),
          plug(136, 146, 30, colour, '#dfe6ea')
        )
      )
      .join('')
  );
};
const riser = (): string =>
  frame(
    path('M52 40H150V52C150 84 128 92 128 124V150H74V124C74 92 52 84 52 52Z', { fill: 'url(#a)' }) +
      range(9)
        .map((i) =>
          path(`M${59 + i * 10.4} 46C${59 + i * 10.4} 84 ${78 + i * 5.6} 92 ${78 + i * 5.6} 146`, {
            stroke: '#0f1012',
            width: 1,
            opacity: 0.6
          })
        )
        .join('') +
      box(42, 26, 116, 18, { fill: '#17181a', r: 2 }) +
      box(48, 31, 104, 5, { fill: '#3b3f45' }) +
      box(62, 146, 78, 16, { fill: '#17181a', r: 2 }) +
      range(24)
        .map((i) => box(67 + i * 2.9, 160, 1.8, 9, { fill: '#d3a94c' }))
        .join(''),
    blend('a', ['#3a3e44', '#24272b'])
  );
const pcipower = (): string =>
  frame(
    range(8)
      .map((i) =>
        path(`M${58 + i * 5} 62C${40 + i * 7} 108 ${84 + i * 6} 104 ${100 + i * 5} 144`, {
          stroke: i % 2 ? '#26282c' : '#37393e',
          width: 4.6
        })
      )
      .join('') +
      box(50, 36, 48, 28, { fill: '#17181a', r: 3 }) +
      box(54, 32, 40, 8, { fill: '#e2b62d', r: 1 }) +
      box(92, 142, 48, 28, { fill: '#17181a', r: 3 }) +
      box(96, 166, 40, 8, { fill: '#2b2d31', r: 1 })
  );
const pdu = (): string =>
  frame(
    g(
      'rotate(24 100 100)',
      box(82, 6, 36, 188, { fill: 'url(#a)', r: 3 }),
      grid(88, 14, 2, 9, 14, 13, (x, y) =>
        box(x, y, 10, 9, { fill: '#08090a', stroke: '#6b7077', width: 0.6, r: 1.5 })
      ),
      box(88, 134, 24, 14, { fill: '#5a0d10', r: 1 }),
      word(100, 144, '12.4A', { size: 7.4, fill: '#ff5a50' }),
      grid(88, 154, 2, 3, 14, 12, (x, y) =>
        box(x, y, 10, 8, { fill: '#08090a', stroke: '#6b7077', width: 0.6, r: 1.5 })
      )
    ),
    blend('a', ['#3b3f44', '#26282c'], false)
  );
const meter = (): string =>
  frame(
    ground(100, 176, 44) +
      box(60, 24, 80, 150, { fill: 'url(#a)', r: 14 }) +
      box(70, 38, 60, 32, { fill: '#a9b79c', r: 3 }) +
      word(100, 61, '412.7', { size: 18, fill: '#20261c' }) +
      range(5)
        .map((i) => box(70 + i * 12.4, 78, 9, 9, { fill: '#cc5a2c', r: 2 }))
        .join('') +
      disc(100, 132, 27, { fill: '#e8eaec', stroke: '#9ba1a8', width: 1.4 }) +
      box(88, 118, 4, 14, { fill: '#26292d', r: 1 }) +
      box(107, 120, 4, 12, { fill: '#26292d', r: 1 }) +
      disc(100, 144, 4.4, { fill: '#26292d' }),
    blend('a', ['#fbfbfc', '#cfd3d8'], false)
  );
const ac = (): string =>
  frame(
    ground(96, 180, 48) +
      range(2)
        .map((i) =>
          path(`M140 ${72 + i * 24}C172 ${74 + i * 20} 166 ${40 + i * 34} 188 ${40 + i * 26}`, {
            stroke: '#cfd3d7',
            width: 13
          })
        )
        .join('') +
      box(50, 30, 96, 146, { fill: 'url(#a)', r: 9, stroke: '#b5bac0', width: 0.8 }) +
      box(60, 42, 76, 30, { fill: '#2b2e33', r: 3 }) +
      range(5)
        .map((i) => path(`M64 ${48 + i * 5}H132`, { stroke: '#50555b', width: 1.6 }))
        .join('') +
      box(80, 82, 36, 12, { fill: '#17181a', r: 3 }) +
      word(98, 91, '68', { size: 8, fill: '#7fd3ff' }) +
      range(8)
        .map((i) => box(62, 106 + i * 7, 72, 3, { fill: '#cbcfd4', r: 1.5 }))
        .join('') +
      disc(64, 178, 4, { fill: '#33363b' }) +
      disc(132, 178, 4, { fill: '#33363b' }),
    blend('a', ['#ffffff', '#dfe2e6'], false)
  );

const tower = ({ colour = '#1b1c1f' }: Draw): string => {
  const light = colour > '#aaaaaa';
  const glow = ['#ff4fa3', '#7b5cff', '#2fc4ff'];
  return frame(
    ground(102, 184, 62) +
      path('M124 18L170 26V174L124 182Z', { fill: '#101215' }) +
      path('M129 28L165 34V166L129 172Z', { fill: 'url(#w)' }) +
      box(134, 104, 27, 14, { fill: '#2b2e34', r: 1 }) +
      range(2)
        .map((i) => fan(147, 62 + i * 78, 11, { body: '#17191d', blade: glow[i] }))
        .join('') +
      box(48, 18, 78, 164, { fill: 'url(#a)', r: 3, ...(light && { stroke: '#c0c5cb' }) }) +
      range(3)
        .map((i) => fan(87, 52 + i * 46, 21, { body: light ? '#e2e5e9' : '#141518', blade: glow[i] }))
        .join(''),
    blend('a', [shade(colour, 0.1), shade(colour, -0.12)], false) + blend('w', ['#2b2350', '#123a55'])
  );
};
const enclosure = ({ colour = '#1b1c1f' }: Draw): string =>
  frame(
    ground(102, 184, 62) +
      path('M122 18L170 28V174L122 182Z', { fill: shade(colour, -0.35) }) +
      box(46, 18, 78, 164, { fill: 'url(#a)', r: 2 }) +
      path('M114 24V176', { stroke: shade(colour, 0.24), width: 1.2 }) +
      range(16)
        .map((i) => path(`M118 ${28 + i * 9}H123`, { stroke: '#0a0b0c', width: 2 }))
        .join('') +
      disc(56, 25, 2, { fill: '#aeb3b9' }),
    blend('a', [shade(colour, 0.2), colour], false)
  );
const rig = (): string =>
  frame(
    ground(100, 176, 84) +
      path('M20 60H180M20 60V170M180 60V170M20 168H180M36 40H164M36 40L20 60M164 40L180 60', {
        stroke: '#50555c',
        width: 6
      }) +
      range(6)
        .map((i) =>
          g(
            `translate(${32 + i * 23.5} 66)`,
            box(0, 0, 18, 50, { fill: '#1c1e21', r: 2 }),
            fan(9, 13, 7.6),
            fan(9, 34, 7.6),
            path('M9 50C9 62 5 60 5 72', { stroke: '#2f3237', width: 4 })
          )
        )
        .join('') +
      box(40, 136, 92, 30, { fill: '#1f6b3a', r: 1 }) +
      box(140, 128, 32, 38, { fill: '#26282c', r: 2 }) +
      box(66, 142, 20, 18, { fill: '#c5c9ce', r: 1 })
  );

export const RACKS: Record<string, (draw: Draw) => string> = {
  server4u,
  server2u,
  server1u,
  rack,
  openrack,
  wallrack,
  ups,
  upstower,
  upsrack,
  switch: networkSwitch,
  dac,
  ethernet,
  riser,
  pcipower,
  pdu,
  meter,
  ac,
  tower,
  case: enclosure,
  rig
};
