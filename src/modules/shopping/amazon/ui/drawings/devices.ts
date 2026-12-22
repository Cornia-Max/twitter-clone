import { blend, box, disc, fan, frame, g, grid, ground, path, range, shade, word } from './pen';
import type { Draw } from './boards';

const wallpaper = blend('s', ['#1b2f6b', '#7b3fa0', '#f08a5d'], false);

function notebook(colour: string, { screen = 'url(#s)', keys = '#17181a', wide = 0 } = {}): string {
  return (
    ground(100, 158, 90) +
    box(34 - wide, 40, 132 + wide * 2, 92, {
      fill: '#0c0d0f',
      r: 5,
      stroke: shade(colour, 0.2),
      width: 1.4
    }) +
    box(38 - wide, 44, 124 + wide * 2, 82, { fill: screen, r: 2 }) +
    path(`M${34 - wide} 131H${166 + wide}L${188 + wide / 2} 152H${12 - wide / 2}Z`, { fill: 'url(#a)' }) +
    path(`M${41 - wide} 134H${159 + wide}L${166 + wide} 143H${34 - wide}Z`, { fill: keys }) +
    path('M80 146H120L122 151H78Z', { fill: shade(colour, -0.14) }) +
    path(
      `M${12 - wide / 2} 152H${188 + wide / 2}Q${187 + wide / 2} 157 ${180 + wide / 2} 157H${20 - wide / 2}Q${13 - wide / 2} 157 ${12 - wide / 2} 152Z`,
      { fill: shade(colour, -0.3) }
    )
  );
}
const macbook = ({ colour = '#2e3034' }: Draw): string =>
  frame(
    notebook(colour) + box(91, 44, 18, 5, { fill: '#0c0d0f', r: 1.5 }),
    wallpaper + blend('a', [shade(colour, 0.28), colour])
  );
const laptop = ({ colour = '#1c1c1e' }: Draw): string =>
  frame(
    notebook(colour, { screen: 'url(#s)' }) + disc(100, 139, 1.5, { fill: '#d8363a' }),
    blend('s', ['#cfe3f7', '#5e9bd6', '#1d4f91'], false) + blend('a', [shade(colour, 0.24), colour])
  );
const gaminglaptop = (): string =>
  frame(
    notebook('#25272b', { keys: 'url(#k)', wide: 6 }) +
      path('M14 156H186', { stroke: 'url(#k)', width: 2.4 }),
    blend('s', ['#12061f', '#6d1b7b', '#ff3d6e'], false) +
      blend('a', ['#3a3d43', '#1b1c1f']) +
      blend('k', ['#ff3d6e', '#7b5cff', '#2fc4ff'], false)
  );
const metalBox = (h: number, front: string): string => {
  const y = 128 - h / 2;
  return frame(
    ground(100, y + h + 4, 66) +
      path(`M34 ${y}C34 ${y - 14} 52 ${y - 26} 64 ${y - 26}H136C148 ${y - 26} 166 ${y - 14} 166 ${y}Z`, {
        fill: 'url(#t)'
      }) +
      box(34, y - 6, 132, h + 6, { fill: 'url(#a)', r: 7 }) +
      g(`translate(0 ${y})`, front),
    blend('a', ['#e6e8eb', '#c2c6cb']) + blend('t', ['#f7f8f9', '#dcdfe3'])
  );
};
const macstudio = (): string =>
  metalBox(
    64,
    box(46, 34, 5, 13, { fill: '#55595f', r: 2.5 }) +
      box(57, 34, 5, 13, { fill: '#55595f', r: 2.5 }) +
      box(70, 38, 28, 4, { fill: '#55595f', r: 2 }) +
      disc(154, 42, 1.4, { fill: '#fff' })
  );
const macmini = (): string =>
  metalBox(
    36,
    box(48, 12, 4.4, 11, { fill: '#55595f', r: 2.2 }) +
      box(58, 12, 4.4, 11, { fill: '#55595f', r: 2.2 }) +
      disc(152, 18, 2.6, { fill: '#55595f' })
  );
const spark = (): string =>
  frame(
    ground(100, 152, 64) +
      box(38, 78, 124, 70, { fill: 'url(#a)', r: 6 }) +
      path('M38 84L54 58H146L162 84Z', { fill: '#ead9a0' }) +
      grid(44, 86, 28, 14, 4, 4, (x, y) => disc(x + 2, y + 2, 1.5, { fill: '#8c7334' })) +
      box(38, 78, 8, 70, { fill: '#e7d391', r: 3 }) +
      box(154, 78, 8, 70, { fill: '#b2974d', r: 3 }),
    blend('a', ['#d9c37c', '#a88d45'])
  );
const slab = (colour: string, w: number, h: number, front: string): string =>
  g(
    'rotate(8 100 100)',
    box(100 - w / 2 + 5, 100 - h / 2 + 3, w, h, { fill: shade(colour, -0.4), r: 13 }),
    box(100 - w / 2, 100 - h / 2, w, h, { fill: colour, r: 13, stroke: shade(colour, 0.35), width: 1.2 }),
    front
  );
const phone = ({ colour = '#26282b' }: Draw): string =>
  frame(
    g(
      'translate(-28 0)',
      slab(
        colour,
        78,
        162,
        box(66, 30, 68, 22, { fill: shade(colour, 0.12), r: 11, stroke: shade(colour, 0.4), width: 0.8 }) +
          range(3)
            .map(
              (i) =>
                disc(80 + i * 17, 41, 6.4, { fill: '#0a0b0d', stroke: '#5b6067', width: 1.2 }) +
                disc(78.5 + i * 17, 39.4, 1.6, { fill: '#5b7fb0' })
            )
            .join('')
      )
    ) +
      g(
        'translate(26 4)',
        slab(
          '#0c0d0f',
          78,
          162,
          box(64, 22, 72, 156, { fill: 'url(#s)', r: 10 }) +
            disc(100, 30, 2.4, { fill: '#0c0d0f' }) +
            word(100, 76, '9:41', { size: 19, weight: 400 })
        )
      ),
    wallpaper
  );
const tablet = (): string =>
  frame(
    slab('#17181a', 128, 168, box(42, 22, 116, 156, { fill: 'url(#s)', r: 7 })),
    blend('s', ['#0d1a3a', '#1f6fb2', '#f3b45a'], false)
  );
const kindle = (): string =>
  frame(
    slab(
      '#1b1c1e',
      120,
      162,
      box(50, 32, 100, 126, { fill: '#e9e7df', r: 3 }) +
        word(100, 54, 'Chapter One', { size: 9, fill: '#33342f' }) +
        range(13)
          .map((i) => box(60, 66 + i * 6.6, i % 5 === 4 ? 52 : 80, 2, { fill: '#8d8b83' }))
          .join('') +
        word(100, 171, 'kindle', { size: 7, fill: '#7b8087', weight: 400 })
    )
  );
const monitor = ({ n = 27 }: Draw): string =>
  frame(
    ground(100, 172, 42) +
      box(92, 130, 16, 36, { fill: '#a9aeb5' }) +
      path('M66 166H134L142 172H58Z', { fill: '#c3c7cc' }) +
      box(n > 30 ? 10 : 18, 30, n > 30 ? 180 : 164, n > 30 ? 106 : 98, { fill: '#101114', r: 4 }) +
      box(n > 30 ? 14 : 22, 34, n > 30 ? 172 : 156, n > 30 ? 95 : 87, { fill: 'url(#s)' }) +
      path(n > 30 ? 'M14 34H110L60 129H14Z' : 'M22 34H108L64 121H22Z', { fill: '#fff', opacity: 0.09 }),
    n > 30 ? blend('s', ['#0f2a4a', '#2f7fa8', '#d9e6c8'], false) : wallpaper
  );
const keyboard = ({ colour = '#33363c' }: Draw): string =>
  frame(
    g(
      'rotate(-9 100 100)',
      box(8, 66, 184, 72, { fill: 'url(#a)', r: 6 }),
      grid(15, 73, 15, 5, 11.5, 12, (x, y, i) =>
        i === 14
          ? disc(x + 4.5, y + 4.6, 5, { fill: '#c9cdd2' })
          : box(x, y, 9.8, 10, {
              fill: i === 0 || i === 44 ? '#d9764a' : i % 15 > 12 || i % 15 === 0 ? '#5b6069' : '#e9eaec',
              r: 1.8
            })
      ),
      box(50, 121, 58, 10, { fill: '#e9eaec', r: 1.8 })
    ),
    blend('a', [shade(colour, 0.2), shade(colour, -0.2)])
  );
const mouse = (): string =>
  frame(
    ground(104, 164, 50) +
      path('M56 116C50 62 78 32 112 34C150 36 160 78 154 122C150 156 128 166 104 164C78 162 60 150 56 116Z', {
        fill: 'url(#a)'
      }) +
      path('M56 116C46 118 38 130 44 142C52 154 70 156 82 156C64 148 58 134 56 116Z', { fill: '#212327' }) +
      path('M104 36C100 60 98 78 100 96', { stroke: '#17181a', width: 1.4 }) +
      box(97, 52, 11, 28, { fill: '#c9cdd2', r: 5 }) +
      range(6)
        .map((i) => path(`M98 ${56 + i * 4}H107`, { stroke: '#7d838a', width: 1 }))
        .join(''),
    blend('a', ['#565b63', '#2a2c31'])
  );
const webcam = (): string =>
  frame(
    ground(100, 158, 40) +
      box(84, 116, 32, 30, { fill: '#2a2c30', r: 4 }) +
      path('M66 146H134V156H66Z', { fill: '#1b1c1f' }) +
      box(24, 66, 152, 54, { fill: 'url(#a)', r: 27 }) +
      disc(100, 93, 21, { fill: '#08090a', stroke: '#4d5259', width: 2 }) +
      disc(100, 93, 11, { fill: '#14233c' }) +
      disc(95, 88, 3.4, { fill: '#7fa6da' }) +
      disc(142, 93, 1.8, { fill: '#e9ebee' }),
    blend('a', ['#3b3e44', '#17181b'])
  );
const mic = (): string =>
  frame(
    ground(104, 184, 34) +
      path('M100 128V170M76 182H128', { stroke: '#26282c', width: 7 }) +
      path('M52 88C46 128 72 142 100 140', { stroke: '#33363b', width: 6 }) +
      g(
        'rotate(-24 104 90)',
        box(52, 66, 58, 48, { fill: '#17181a', r: 20 }),
        box(100, 68, 58, 44, { fill: 'url(#a)', r: 6 }),
        grid(60, 72, 10, 8, 4.6, 4.8, (x, y) => disc(x, y, 1.2, { fill: '#3b3f45' })),
        box(112, 84, 34, 8, { fill: '#55595f', r: 2 }),
        word(129, 90.4, 'SM7B', { size: 6 })
      ),
    blend('a', ['#3d4147', '#1c1e21'])
  );
const headphones = (): string =>
  frame(
    path('M48 118C40 28 160 28 152 118', { stroke: '#17181a', width: 13 }) +
      path('M52 104C48 40 152 40 148 104', { stroke: '#3d4147', width: 3 }) +
      box(28, 98, 40, 66, { fill: 'url(#a)', r: 19 }) +
      box(132, 98, 40, 66, { fill: 'url(#a)', r: 19 }) +
      box(60, 104, 14, 54, { fill: '#33363b', r: 7 }) +
      box(126, 104, 14, 54, { fill: '#33363b', r: 7 }) +
      word(47, 134, 'SONY', { size: 6, fill: '#c9b27a' }),
    blend('a', ['#383b41', '#141517'], false)
  );
const charger = (): string =>
  frame(
    ground(100, 160, 44) +
      path('M132 52L160 62V146L132 158Z', { fill: '#1a1b1e' }) +
      box(56, 52, 78, 106, { fill: 'url(#a)', r: 9 }) +
      range(3)
        .map((i) => box(79, 72 + i * 22, 32, 10, { fill: '#08090a', r: 5, stroke: '#7d838a', width: 0.8 }))
        .join('') +
      word(95, 148, '100W', { size: 8, fill: '#c3c8cd' }),
    blend('a', ['#4a4e55', '#2b2d31'])
  );
const powerbank = (): string =>
  frame(
    ground(102, 176, 40) +
      path('M130 30L154 38V166L130 174Z', { fill: '#141517' }) +
      box(58, 28, 74, 146, { fill: 'url(#a)', r: 8 }) +
      box(66, 38, 58, 44, { fill: '#08090a', r: 4 }) +
      word(95, 62, '84%', { size: 15, fill: '#7fe0a8' }) +
      word(95, 75, '2.1 h', { size: 7, fill: '#9ca1a7', weight: 400 }) +
      word(95, 160, 'ANKER', { size: 9, fill: '#d3d7db' }),
    blend('a', ['#43474e', '#1f2124'], false)
  );
const router = (): string =>
  frame(
    ground(100, 158, 76) +
      range(4)
        .map((i) => path(`M${40 + i * 40} 116L${26 + i * 49} 34`, { stroke: '#232528', width: 7 }))
        .join('') +
      path('M28 112H172L186 142H14Z', { fill: 'url(#a)' }) +
      box(14, 142, 172, 13, { fill: '#141517', r: 3 }) +
      range(6)
        .map((i) => disc(74 + i * 10, 148.5, 1.5, { fill: i ? '#4aa3ff' : '#39d37a' }))
        .join('') +
      path('M60 118L100 136L140 118', { stroke: '#50555c', width: 2 }),
    blend('a', ['#3a3d43', '#202225'])
  );
const portable = (): string =>
  frame(
    g(
      'rotate(-14 100 100)',
      box(38, 70, 124, 66, { fill: '#111214', r: 9 }),
      box(38, 66, 124, 64, { fill: 'url(#a)', r: 9 }),
      path('M38 104L104 66H130L62 130H46Q38 130 38 122Z', { fill: '#4a4e55', opacity: 0.45 }),
      word(74, 102, 'SAMSUNG', { size: 9 }),
      word(146, 122, 'T9', { size: 8, fill: '#c3c8cd' })
    ),
    blend('a', ['#383b41', '#1b1c1f'])
  );
const drive = ({ colour = '#33363b', text, n }: Draw): string =>
  frame(
    ground(100, 176, 52) +
      box(48, 28, 104, 146, { fill: 'url(#m)', r: 5, stroke: '#8d939a', width: 0.8 }) +
      box(56, 40, 88, 104, { fill: '#f4f5f6', r: 2 }) +
      box(56, 40, 88, 26, { fill: colour, r: 2 }) +
      word(100, 58, text, { size: 15 }) +
      range(6)
        .map((i) => box(64, 76 + i * 9, i % 2 ? 44 : 66, 3, { fill: '#a9aeb5' }))
        .join('') +
      box(116, 116, 20, 20, { fill: '#23262a' }) +
      [54, 146]
        .map((x) => disc(x, 34, 1.8, { fill: '#6b7077' }) + disc(x, 168, 1.8, { fill: '#6b7077' }))
        .join('') +
      (n ? '' : box(74, 154, 52, 8, { fill: '#17181a', r: 1 })),
    blend('m', ['#e3e6e9', '#b2b7bd', '#d5d8dc'], false)
  );
const psu = ({ text }: Draw): string =>
  frame(
    ground(104, 160, 76) +
      path('M30 66L58 42H178L156 66Z', { fill: '#3b3f45' }) +
      path('M156 66L178 42V130L156 156Z', { fill: '#17181b' }) +
      box(30, 66, 126, 90, { fill: 'url(#a)', r: 2 }) +
      fan(80, 111, 38, { body: '#0f1012', blades: 7 }) +
      range(5)
        .map((i) => disc(80, 111, 8 + i * 7.4, { stroke: '#6b7077', width: 0.8 }))
        .join('') +
      word(137, 140, text, { size: 8.4 }),
    blend('a', ['#33363b', '#1c1e21'])
  );
const cooler = (): string =>
  frame(
    ground(100, 178, 60) +
      range(2)
        .map((t) =>
          range(17)
            .map((i) =>
              box(28 + t * 82, 26 + i * 7.4, 62, 3.6, { fill: i % 2 ? '#c5c9ce' : '#dfe2e5', r: 0.6 })
            )
            .join('')
        )
        .join('') +
      range(4)
        .map((i) => path(`M${42 + i * 11} 22V158M${124 + i * 11} 22V158`, { stroke: '#b8bdc3', width: 2.6 }))
        .join('') +
      fan(100, 88, 44, { body: '#c9a98b', blade: '#6b3f2c', hub: '#5a3425' }) +
      box(66, 158, 68, 14, { fill: '#aeb3b9', r: 2 })
  );
const fans = (): string =>
  frame(
    [
      [66, 66],
      [134, 66],
      [66, 134],
      [134, 134],
      [100, 100]
    ]
      .map(
        ([x, y]) =>
          box(x - 33, y - 33, 66, 66, { fill: '#1b1c1f', r: 6, stroke: '#3f4349' }) +
          fan(x, y, 29, { body: '#101113', blade: '#45494f', blades: 5 })
      )
      .join('')
  );
const paste = (): string =>
  frame(
    g(
      'rotate(-32 100 100)',
      box(52, 84, 86, 32, { fill: '#e9ebee', r: 4, stroke: '#a9aeb5' }),
      box(66, 84, 60, 32, { fill: '#7a1f2b' }),
      word(96, 104, 'KRYONAUT', { size: 9.4 }),
      box(138, 92, 16, 16, { fill: '#c9cdd2', r: 2 }),
      box(154, 96, 18, 8, { fill: '#8d939a', r: 2 }),
      box(20, 92, 34, 16, { fill: '#d5d8dc', r: 2 }),
      box(12, 80, 8, 40, { fill: '#c3c7cc', r: 3 })
    )
  );

export const DEVICES: Record<string, (draw: Draw) => string> = {
  macbook,
  laptop,
  gaminglaptop,
  macstudio,
  macmini,
  spark,
  phone,
  tablet,
  kindle,
  monitor,
  keyboard,
  mouse,
  webcam,
  mic,
  headphones,
  charger,
  powerbank,
  router,
  portable,
  hdd: drive,
  ssd: (draw) => drive({ colour: '#1b5cab', ...draw, n: 1 }),
  psu,
  cooler,
  fan: fans,
  paste
};
