import { blend, box, disc, fan, frame, g, grid, ground, path, range, shade, word } from './pen';

export interface Draw {
  colour?: string;
  text: string;
  n?: number;
}

const GOLD = '#d3a94c';
const contacts = (x: number, y: number, count: number, step = 2.6): string =>
  range(count)
    .map((i) => box(x + i * step, y, step * 0.62, 7, { fill: GOLD }))
    .join('');
/** Slot bracket on the left end of a card. */
const bracket = (y: number, h: number): string =>
  box(9, y - 8, 5, h + 20, { fill: '#b9bec4', r: 1 }) + box(9, y - 8, 2, h + 20, { fill: '#e4e7ea' });

const gpu3 = ({ colour = '#33363b', text }: Draw): string =>
  frame(
    ground(104, 146, 84) +
      bracket(62, 70) +
      box(14, 62, 176, 72, { fill: 'url(#a)', r: 6 }) +
      path('M14 74L52 62H78L66 78H40L28 98H14ZM190 122L152 134H126L138 118H164L176 98H190Z', {
        fill: shade(colour, 0.16)
      }) +
      box(14, 128, 176, 6, { fill: shade(colour, -0.45), r: 2 }) +
      contacts(34, 134, 22) +
      fan(47, 98, 28) +
      fan(103, 98, 28) +
      fan(159, 98, 28) +
      box(76, 55, 58, 8, { fill: shade(colour, -0.3), r: 1 }) +
      word(105, 61.4, text, { size: 5.6, fill: '#e8eaec' }) +
      path('M16 64H188', { stroke: shade(colour, 0.45), width: 1.2, opacity: 0.7 }),
    blend('a', [shade(colour, 0.12), colour, shade(colour, -0.35)])
  );

const founders = ({ text }: Draw): string =>
  frame(
    ground(104, 144, 82) +
      bracket(66, 66) +
      box(14, 66, 174, 68, { fill: 'url(#a)', r: 5 }) +
      box(18, 70, 166, 60, { fill: '#16171a', r: 3 }) +
      grid(60, 72, 28, 1, 3, 0, (x, y) => box(x, y, 1.5, 56, { fill: '#2c2e33' })) +
      path('M18 70H76L104 100L76 130H18ZM184 70H132L104 100L132 130H184Z', {
        fill: 'none',
        stroke: '#c8ccd1',
        width: 3.4
      }) +
      fan(48, 100, 26, { body: '#1b1c1f' }) +
      fan(158, 100, 26, { body: '#1b1c1f' }) +
      word(104, 103, text, { size: 7, fill: '#d9dce0', extra: 'letter-spacing=".6"' }) +
      contacts(34, 134, 22),
    blend('a', ['#dfe2e6', '#a9aeb5', '#7a7f86'])
  );

const blower = ({ text, n = 2 }: Draw): string => {
  const h = n === 1 ? 52 : 62;
  const y = 100 - h / 2;
  return frame(
    ground(104, y + h + 13, 80) +
      bracket(y, h) +
      box(14, y, 172, h, { fill: 'url(#a)', r: 3 }) +
      box(14, y, 172, 9, { fill: '#33363a', r: 3 }) +
      path(`M14 ${y + h - 8}H186`, { stroke: '#76b900', width: 2.2 }) +
      fan(152, y + h / 2 + 2, h * 0.4, { body: '#0f1012', blade: '#2d3034', blades: 13 }) +
      grid(24, y + 18, 3, 8, 5, (h - 34) / 7, (x, yy) => box(x, yy, 3, 2, { fill: '#0b0c0d' })) +
      word(82, y + h / 2 + 2, 'NVIDIA', { size: 11, fill: '#f0f1f2', extra: 'letter-spacing="1"' }) +
      word(82, y + h / 2 + 13, text, { size: 7.5, fill: '#aeb3b8', weight: 400 }) +
      contacts(34, y + h, 22),
    blend('a', ['#2a2c30', '#1a1b1e', '#0f1012'])
  );
};

const passive = ({ colour = '#8f959c', text }: Draw): string =>
  frame(
    ground(104, 142, 82) +
      bracket(68, 62) +
      box(14, 68, 174, 62, { fill: 'url(#a)', r: 2 }) +
      box(14, 68, 174, 11, { fill: shade(colour, 0.35), r: 2 }) +
      range(30)
        .map((i) => box(20 + i * 5.5, 82, 2, 45, { fill: shade(colour, -0.28), opacity: 0.55 }))
        .join('') +
      box(58, 90, 86, 28, { fill: shade(colour, 0.2), r: 2 }) +
      word(101, 103, 'NVIDIA', { size: 9.5, fill: '#16181b', extra: 'letter-spacing="1"' }) +
      word(101, 113, text, { size: 7.5, fill: '#2f3337' }) +
      contacts(34, 130, 22) +
      box(178, 72, 10, 16, { fill: '#17181a', r: 1 }),
    blend('a', [shade(colour, 0.3), colour, shade(colour, -0.3)])
  );

const lowprofile = ({ text }: Draw): string =>
  frame(
    ground(104, 136, 70) +
      box(22, 74, 5, 66, { fill: '#c3c8cd', r: 1 }) +
      box(27, 80, 146, 42, { fill: 'url(#a)', r: 2 }) +
      range(26)
        .map((i) => box(34 + i * 5.2, 83, 2, 36, { fill: '#5f656c', opacity: 0.55 }))
        .join('') +
      box(74, 88, 58, 25, { fill: '#e4e7ea', r: 2 }) +
      word(103, 99, 'NVIDIA', { size: 7.5, fill: '#17191c', extra: 'letter-spacing=".7"' }) +
      word(103, 109, text, { size: 7.5, fill: '#3b7a00' }) +
      contacts(44, 122, 22),
    blend('a', ['#c9cdd2', '#9aa0a7', '#747a81'])
  );

const module = ({ text }: Draw): string =>
  frame(
    ground(100, 168, 66) +
      path('M34 60L100 34L168 60V140L102 166L34 140Z', { fill: '#1d5a34' }) +
      path('M34 60L100 34L168 60L102 86Z', { fill: 'url(#a)' }) +
      path('M34 60L102 86V166L34 140Z', { fill: '#17452a' }) +
      path('M58 60L100 44L144 60L102 76Z', { fill: '#cfd3d7' }) +
      path('M76 60L101 50.5L127 60L102 69.5Z', { fill: '#6f757c' }) +
      grid(110, 96, 5, 5, 11, 11, (x, y) => box(x, y - (x - 110) * 0.38 + 4, 7, 5, { fill: GOLD })) +
      word(68, 124, text, { size: 13, fill: '#d6e6da', extra: 'transform="skewY(21) translate(0 -26)"' }),
    blend('a', ['#2f8a50', '#1f6b3c'])
  );

const ram = ({ colour = '#5d636b', n = 2 }: Draw): string => {
  const stick = (y: number): string =>
    g(
      `translate(0 ${y})`,
      box(14, 26, 172, 14, { fill: '#17191c' }),
      contacts(20, 36, 30),
      contacts(106, 36, 29),
      path('M14 0H186L190 6V28H10V6Z', { fill: 'url(#a)' }),
      path('M10 20L60 6H98L72 28H10Z', { fill: shade(colour, 0.16) }),
      path('M14 0H186', { stroke: shade(colour, 0.55), width: 1.4 }),
      word(146, 18, 'DDR5', { size: 9, fill: '#eceef0', extra: 'letter-spacing="1"' })
    );
  return frame(
    ground(100, n > 1 ? 160 : 128, 82) + (n > 1 ? stick(48) + stick(108) : stick(78)),
    blend('a', [shade(colour, 0.2), colour, shade(colour, -0.35)])
  );
};

const sodimm = (): string =>
  frame(
    ground(100, 134, 74) +
      box(24, 66, 152, 60, { fill: 'url(#a)', r: 2 }) +
      grid(
        32,
        74,
        4,
        1,
        35,
        0,
        (x, y) =>
          box(x, y, 28, 30, { fill: '#16181a', r: 1.5 }) +
          word(x + 14, y + 17, 'FURY', { size: 5.5, fill: '#9ca1a6' })
      ) +
      contacts(30, 118, 24) +
      contacts(102, 118, 26),
    blend('a', ['#2b2e33', '#1a1c1f'])
  );

const nvme = ({ text }: Draw): string =>
  frame(
    g(
      'rotate(-18 100 100)',
      box(16, 76, 168, 48, { fill: '#121417', r: 2 }),
      box(28, 80, 140, 40, { fill: 'url(#a)', r: 1.5 }),
      box(28, 80, 26, 40, { fill: '#c8102e' }),
      word(108, 98, text, { size: 13, extra: 'letter-spacing=".5"' }),
      word(108, 110, 'NVMe M.2 SSD', { size: 6.5, weight: 400, fill: '#b9bec4' }),
      range(9)
        .map((i) => box(172, 80 + i * 4.4, 12, 2.4, { fill: GOLD }))
        .join(''),
      disc(16, 100, 5, { fill: '#fff' })
    ),
    blend('a', ['#34383e', '#17191c'])
  );

const cpu = ({ colour = '#e4572e', text, n = 1 }: Draw): string => {
  const size = n > 1 ? 74 : 62;
  return frame(
    g(
      'rotate(-12 100 100)',
      box(100 - size, 100 - size * 0.9, size * 2, size * 1.8, { fill: '#2b6b46', r: 4 }),
      grid(100 - size + 4, 100 - size * 0.9 + 4, 12, 2, (size * 2 - 8) / 11.6, size * 1.8 - 10, (x, y) =>
        box(x, y, 3, 2.4, { fill: GOLD })
      ),
      path(
        `M${100 - size + 10} ${100 - size * 0.7}H${100 + size - 10}V${100 - size * 0.3}H${100 + size - 16}V${100 + size * 0.3}H${100 + size - 10}V${100 + size * 0.7}H${100 - size + 10}V${100 + size * 0.3}H${100 - size + 16}V${100 - size * 0.3}H${100 - size + 10}Z`,
        { fill: 'url(#a)', stroke: '#8b9096', width: 0.8 }
      ),
      word(100, 100, text, { size: 15, fill: '#30343a' }),
      word(100, 113, 'Made in Taiwan', { size: 5.5, weight: 400, fill: '#5d636a' }),
      box(74, 82, 52, 2.6, { fill: colour })
    ),
    blend('a', ['#f3f4f6', '#c5c9ce', '#9ea3a9'])
  );
};

const mobo = ({ colour = '#1c1d20' }: Draw): string =>
  frame(
    box(26, 22, 148, 156, { fill: 'url(#a)', r: 3 }) +
      box(26, 26, 26, 62, { fill: '#8d939a', r: 2 }) +
      box(58, 30, 66, 13, { fill: '#6d7379', r: 2 }) +
      box(70, 50, 42, 42, { fill: '#c9cdd1', r: 2 }) +
      box(77, 57, 28, 28, { fill: '#e9ebee', stroke: '#8a9097', r: 1 }) +
      range(4)
        .map((i) =>
          box(130 + i * 9, 32, 5, 76, { fill: i % 2 ? '#3c4046' : '#0e0f11', stroke: '#5e646b', width: 0.6 })
        )
        .join('') +
      range(3)
        .map((i) =>
          box(40, 112 + i * 21, 82, 7, {
            fill: i === 1 ? '#3c4046' : '#d5d8db',
            stroke: '#5e646b',
            width: 0.6,
            r: 1
          })
        )
        .join('') +
      box(40, 123, 56, 7, { fill: '#5b6168', r: 1 }) +
      box(132, 120, 32, 32, { fill: '#6d7379', r: 3 }) +
      box(138, 126, 20, 20, { fill: '#8d939a', r: 2 }) +
      grid(40, 172, 18, 1, 6.6, 0, (x, y) => box(x, y - 2, 3, 3, { fill: GOLD })),
    blend('a', [shade(colour, 0.12), shade(colour, -0.1)])
  );

const pi = (): string =>
  frame(
    g(
      'rotate(-10 100 100)',
      box(22, 50, 156, 102, { fill: 'url(#a)', r: 8 }),
      grid(34, 56, 20, 2, 5.6, 5.6, (x, y) => box(x, y, 3.2, 3.2, { fill: GOLD })),
      box(76, 84, 32, 32, { fill: '#b8bdc3', r: 2 }),
      box(46, 86, 20, 26, { fill: '#17181a', r: 1 }),
      box(152, 60, 30, 22, { fill: '#c6cacf', r: 1 }),
      box(152, 88, 30, 22, { fill: '#2f6fc4', r: 1 }),
      box(152, 116, 30, 26, { fill: '#c6cacf', r: 1 }),
      box(40, 143, 14, 11, { fill: '#c6cacf', r: 2 }),
      box(66, 143, 16, 11, { fill: '#dfe2e5', r: 1 }),
      box(90, 143, 16, 11, { fill: '#dfe2e5', r: 1 }),
      disc(29, 57, 3, { fill: '#fff' }),
      disc(29, 145, 3, { fill: '#fff' })
    ),
    blend('a', ['#2f9a57', '#1c7440'])
  );

const jetson = (): string =>
  frame(
    ground(100, 158, 70) +
      box(28, 112, 144, 40, { fill: '#23262a', r: 3 }) +
      box(28, 108, 144, 8, { fill: '#2d7a47' }) +
      range(3)
        .map((i) => box(38 + i * 30, 126, 24, 16, { fill: '#c4c9ce', r: 1 }))
        .join('') +
      box(130, 124, 32, 20, { fill: '#c4c9ce', r: 1 }) +
      box(52, 48, 96, 60, { fill: 'url(#a)', r: 3 }) +
      fan(100, 78, 26, { body: '#141518' }),
    blend('a', ['#34383d', '#1a1c1f'])
  );

export const BOARDS: Record<string, (draw: Draw) => string> = {
  gpu3,
  founders,
  blower,
  passive,
  lowprofile,
  module,
  ram,
  sodimm,
  nvme,
  cpu,
  mobo,
  pi,
  jetson
};
