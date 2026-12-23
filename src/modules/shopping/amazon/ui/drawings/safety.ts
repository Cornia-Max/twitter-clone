import { blend, box, disc, frame, g, grid, ground, oval, path, shade, word } from './pen';
import type { Draw } from './boards';

const camera = ({ colour = '#f1f1ef', text }: Draw): string =>
  frame(
    ground(100, 172, 44) +
      (text === 'indoor'
        ? path('M100 128V160', { stroke: shade(colour, -0.18), width: 9 }) +
          oval(100, 164, 38, 7, { fill: 'url(#a)' })
        : path('M126 116C158 118 164 138 164 160', { stroke: shade(colour, -0.16), width: 11 }) +
          oval(164, 164, 21, 7, { fill: 'url(#a)' })) +
      disc(96, 86, 52, { fill: 'url(#a)' }) +
      disc(92, 86, 38, { fill: '#17181b' }) +
      disc(92, 86, 16, { fill: '#2a2f3a' }) +
      disc(92, 86, 9, { fill: '#0b0d12' }) +
      disc(88, 81, 3.4, { fill: '#7fa6d8', opacity: 0.8 }) +
      disc(92, 113, 2.2, { fill: '#6fe08a' }),
    blend('a', [shade(colour, 0.5), colour, shade(colour, -0.16)])
  );
const head = (x: number, turn: number, colour: string): string =>
  g(
    `rotate(${turn} ${x} 66)`,
    box(x - 30, 42, 60, 46, { fill: shade(colour, -0.06), r: 9, stroke: shade(colour, -0.3) }),
    box(x - 24, 48, 48, 34, { fill: 'url(#l)', r: 5 })
  );
const lamp = blend('l', ['#fffdf0', '#ffe9a6']);
const floodcam = ({ colour = '#1d1e21' }: Draw): string =>
  frame(
    head(50, -8, colour) +
      head(150, 8, colour) +
      box(76, 60, 48, 22, { fill: shade(colour, 0.12), r: 8 }) +
      box(80, 80, 40, 74, { fill: colour, r: 18 }) +
      disc(100, 104, 13, { fill: '#0a0b0d', stroke: '#4a4e55', width: 2 }) +
      disc(97, 101, 3, { fill: '#87aee0' }) +
      oval(100, 136, 12, 8, { fill: '#e9ebee' }),
    lamp
  );
const floodlight = ({ colour = '#eceef0' }: Draw): string =>
  frame(
    head(52, -10, colour) +
      head(148, 10, colour) +
      disc(100, 96, 24, { fill: colour, stroke: shade(colour, -0.2) }) +
      path('M100 118V136', { stroke: shade(colour, -0.2), width: 8 }) +
      path('M82 142A18 18 0 0 1 118 142Z', { fill: '#fff', stroke: shade(colour, -0.25) }),
    lamp
  );
const deadbolt = ({ colour = '#b9b4aa' }: Draw): string =>
  frame(
    ground(100, 180, 40) +
      box(62, 18, 76, 124, { fill: 'url(#a)', r: 16, stroke: shade(colour, -0.35) }) +
      box(72, 28, 56, 72, { fill: '#15171a', r: 8 }) +
      grid(84, 44, 3, 4, 16, 15, (x, y, i) =>
        word(x, y + 3, '123456789*0#'[i], { size: 9, fill: '#dfe7f2' })
      ) +
      disc(100, 122, 11, { fill: shade(colour, 0.3), stroke: shade(colour, -0.35) }) +
      box(98.6, 116, 2.8, 12, { fill: '#3a3732', r: 1 }) +
      box(70, 152, 60, 20, { fill: shade(colour, -0.08), r: 4, stroke: shade(colour, -0.35) }),
    blend('a', [shade(colour, 0.35), colour, shade(colour, -0.18)])
  );
const alarmkit = ({ colour = '#f4f5f6' }: Draw): string => {
  const edge = shade(colour, -0.2);
  return frame(
    ground(100, 168, 78) +
      box(20, 62, 74, 74, { fill: colour, r: 14, stroke: edge }) +
      disc(57, 99, 23, { stroke: '#2f8fe0', width: 3.4 }) +
      box(104, 48, 46, 88, { fill: colour, r: 9, stroke: edge }) +
      grid(116, 66, 3, 4, 11, 13, (x, y) => disc(x, y, 3.4, { fill: '#c5cad1' })) +
      box(160, 52, 16, 40, { fill: colour, r: 4, stroke: edge }) +
      box(178, 58, 7, 28, { fill: colour, r: 3, stroke: edge }) +
      path('M160 104H188V128Q174 142 160 128Z', { fill: colour, stroke: edge }) +
      box(28, 146, 26, 14, { fill: colour, r: 4, stroke: edge }) +
      box(62, 146, 26, 14, { fill: colour, r: 4, stroke: edge }) +
      box(106, 146, 26, 14, { fill: colour, r: 4, stroke: edge })
  );
};
const powerstation = ({ colour = '#2b2d31', text }: Draw): string =>
  frame(
    ground(100, 166, 76) +
      path('M34 60C34 40 48 38 58 38H142C152 38 166 40 166 60', { stroke: shade(colour, 0.2), width: 11 }) +
      box(24, 56, 152, 106, { fill: 'url(#a)', r: 13 }) +
      box(24, 56, 152, 13, { fill: shade(colour, 0.35), r: 7 }) +
      box(66, 78, 68, 32, { fill: '#0b1218', r: 5 }) +
      word(88, 100, '100', { size: 17, fill: '#7fe3ff' }) +
      word(115, 99, '% 14h', { size: 8, fill: '#7fe3ff' }) +
      grid(44, 126, 4, 1, 20, 0, (x, y) =>
        box(x - 7, y - 7, 14, 14, { fill: '#0e0f11', r: 3, stroke: '#5b6068' })
      ) +
      grid(126, 126, 3, 1, 15, 0, (x, y) =>
        box(x - 5, y - 3, 10, 6, { fill: '#0e0f11', r: 2, stroke: '#5b6068' })
      ) +
      word(100, 152, text ? 'DELTA Pro' : 'DELTA', { size: 9, fill: '#cfd3d9' }),
    blend('a', [shade(colour, 0.2), colour])
  );
const generator = ({ colour = '#c8202f' }: Draw): string =>
  frame(
    ground(100, 168, 74) +
      path('M52 62C54 36 70 32 84 32H128C144 32 152 42 154 62', { stroke: '#1b1c1f', width: 11 }) +
      path('M26 92C28 66 44 58 62 56H146C166 58 174 74 176 96V150Q176 160 166 160H36Q26 160 26 150Z', {
        fill: 'url(#a)'
      }) +
      box(40, 84, 64, 56, { fill: '#222428', r: 7 }) +
      grid(52, 100, 3, 2, 20, 22, (x, y) => disc(x, y, 6.6, { fill: '#e9ebee', stroke: '#8a9098' })) +
      grid(118, 92, 8, 1, 6, 0, (x, y) => box(x, y, 3, 38, { fill: shade(colour, -0.45), r: 1.4 })) +
      word(142, 150, 'HONDA', { size: 10 }) +
      box(34, 160, 26, 8, { fill: '#1b1c1f', r: 3 }) +
      box(140, 160, 26, 8, { fill: '#1b1c1f', r: 3 }),
    blend('a', [shade(colour, 0.22), colour, shade(colour, -0.2)])
  );
const dish = ({ colour = '#f2f3f4' }: Draw): string =>
  frame(
    ground(100, 172, 62) +
      path('M96 112L74 168M104 112L132 168', { stroke: shade(colour, -0.35), width: 6 }) +
      g('rotate(-17 100 84)', box(28, 46, 144, 78, { fill: 'url(#a)', r: 9, stroke: shade(colour, -0.2) })) +
      box(148, 140, 34, 28, { fill: colour, r: 5, stroke: shade(colour, -0.2) }),
    blend('a', ['#ffffff', shade(colour, -0.09)])
  );
const cellrouter = ({ colour = '#26282c' }: Draw): string =>
  frame(
    ground(100, 160, 78) +
      [40, 68, 132, 160]
        .map((x, i) =>
          g(
            `rotate(${[-9, -4, 4, 9][i]} ${x} 104)`,
            box(x - 5, 26, 10, 80, { fill: shade(colour, 0.12), r: 5 })
          )
        )
        .join('') +
      box(24, 100, 152, 52, { fill: 'url(#a)', r: 10 }) +
      grid(74, 128, 5, 1, 13, 0, (x, y, i) => disc(x, y, 2.6, { fill: i < 4 ? '#58d68d' : '#4aa3ff' })) +
      word(152, 131, '5G', { size: 11, fill: '#dfe3e8' }),
    blend('a', [shade(colour, 0.2), colour])
  );

export const SAFETY: Record<string, (draw: Draw) => string> = {
  camera,
  floodcam,
  floodlight,
  deadbolt,
  alarmkit,
  powerstation,
  generator,
  dish,
  cellrouter
};
