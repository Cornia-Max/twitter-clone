import { blend, box, disc, frame, g, grid, ground, path, range, shade, word } from './pen';
import type { Draw } from './boards';

const desk = ({ colour = '#c79a62' }: Draw): string =>
  frame(
    ground(100, 172, 84) +
      path('M22 78H178L190 90H10Z', { fill: 'url(#a)' }) +
      box(10, 90, 180, 6, { fill: shade(colour, -0.3), r: 1 }) +
      range(2)
        .map(
          (i) =>
            box(34 + i * 118, 96, 12, 40, { fill: '#33363b' }) +
            box(36 + i * 118, 130, 8, 38, { fill: '#50555c' }) +
            path(`M${24 + i * 118} 172H${58 + i * 118}`, { stroke: '#26282c', width: 6 })
        )
        .join('') +
      box(46, 98, 108, 6, { fill: '#26282c' }) +
      box(150, 97, 22, 5, { fill: '#17181a', r: 1.5 }),
    blend('a', [shade(colour, 0.25), colour])
  );
const chair = ({ colour = '#4a4e55' }: Draw): string =>
  frame(
    ground(100, 186, 48) +
      path('M62 26Q100 14 138 26L134 96Q100 106 66 96Z', {
        fill: shade(colour, 0.32),
        stroke: shade(colour, -0.3),
        width: 5
      }) +
      grid(70, 30, 11, 12, 6, 5.4, (x, y) => disc(x, y, 0.9, { fill: shade(colour, -0.4) })) +
      path('M52 108H148Q156 124 142 128H58Q44 124 52 108Z', { fill: colour }) +
      path('M46 78H40V112M154 78H160V112', { stroke: '#2b2d31', width: 6 }) +
      box(34, 72, 24, 7, { fill: '#2b2d31', r: 3 }) +
      box(142, 72, 24, 7, { fill: '#2b2d31', r: 3 }) +
      box(95, 128, 10, 32, { fill: '#6b7077' }) +
      path('M100 160L54 180M100 160L146 180M100 160V184M100 160L74 172M100 160L126 172', {
        stroke: '#33363b',
        width: 5
      }) +
      [54, 100, 146].map((x) => disc(x, 183, 4.4, { fill: '#17181a' })).join('')
  );
const monitorarm = (): string =>
  frame(
    ground(100, 180, 40) +
      box(95, 36, 10, 134, { fill: '#26282c', r: 2 }) +
      box(66, 168, 68, 9, { fill: '#33363b', r: 2 }) +
      path('M100 86H52M100 86H148', { stroke: '#3f4349', width: 8 }) +
      [52, 148]
        .map(
          (x) =>
            box(x - 24, 62, 48, 48, { fill: '#17181a', r: 3 }) +
            [-16, 16]
              .flatMap((dx) => [-16, 16].map((dy) => disc(x + dx, 86 + dy, 2.4, { fill: '#8d939a' })))
              .join('')
        )
        .join('')
  );
const whiteboard = (): string =>
  frame(
    box(16, 42, 168, 120, { fill: '#fff', r: 3, stroke: '#a9aeb5', width: 5 }) +
      path('M36 130L64 104L88 116L126 74', { stroke: '#1b5cab', width: 3 }) +
      path('M36 72H84M36 84H70', { stroke: '#c8102e', width: 2.6 }) +
      disc(158, 62, 5, { fill: '#2b2d31' }) +
      box(70, 160, 60, 7, { fill: '#c3c7cc', r: 2 }) +
      box(84, 157, 26, 4, { fill: '#1b5cab', r: 2 })
  );
const papers = (): string =>
  frame(
    ground(100, 176, 66) +
      range(5)
        .map((i) =>
          g(
            `translate(${i % 2 ? 3 : -2} ${146 - i * 24})`,
            box(36, 0, 126, 25, { fill: i % 2 ? '#fdfdfd' : '#f3f5f6', r: 2, stroke: '#bfc4ca' }),
            box(36, 0, 30, 25, { fill: '#1b7fa6', r: 2 }),
            word(112, 16, 'COPY PAPER', { size: 8, fill: '#33363b' })
          )
        )
        .join('')
  );
const toolkit = (): string =>
  frame(
    g(
      'rotate(-8 100 100)',
      box(24, 40, 152, 122, { fill: '#17181a', r: 7 }),
      box(32, 48, 136, 106, { fill: '#26282c', r: 4 }),
      grid(40, 56, 12, 4, 10.6, 13, (x, y, i) =>
        box(x, y, 6, 9, { fill: i % 7 === 2 ? '#d3a94c' : '#aeb3b9', r: 1 })
      ),
      box(40, 118, 78, 11, { fill: '#1b7fd6', r: 5 }),
      box(118, 121, 40, 5, { fill: '#c3c7cc', r: 2 }),
      path('M44 140H104M44 147H92', { stroke: '#8d939a', width: 3 }),
      box(124, 134, 34, 12, { fill: '#3f4349', r: 3 })
    )
  );

/** Title set on up to four lines, as large as the longest word allows. */
const book = ({ colour = '#2f5d50', text }: Draw): string => {
  const lines: string[] = [];
  for (const part of text.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${part}`.length <= 12) lines[lines.length - 1] = `${last} ${part}`;
    else lines.push(part);
  }
  const size = Math.min(17, 128 / Math.max(...lines.map((line) => line.length)) + 2);
  return frame(
    ground(104, 187, 54) +
      path('M148 18L156 24V184L148 186Z', { fill: '#e9e6dc', stroke: '#c4c0b2', width: 0.6 }) +
      box(44, 14, 106, 172, { fill: 'url(#a)', r: 2 }) +
      box(44, 14, 7, 172, { fill: shade(colour, -0.35), r: 1 }) +
      path('M58 128C80 104 96 152 116 122S140 120 144 110V180H58Z', {
        fill: shade(colour, 0.3),
        opacity: 0.55
      }) +
      path('M58 146C84 126 98 164 118 142S138 140 144 134V180H58Z', {
        fill: shade(colour, 0.55),
        opacity: 0.5
      }) +
      lines
        .slice(0, 5)
        .map((line, i) => word(60, 42 + i * (size + 3), line, { size, anchor: 'start' }))
        .join(''),
    blend('a', [shade(colour, 0.12), shade(colour, -0.12)], false)
  );
};

export const OFFICE: Record<string, (draw: Draw) => string> = {
  desk,
  chair,
  monitorarm,
  whiteboard,
  papers,
  toolkit,
  book
};
