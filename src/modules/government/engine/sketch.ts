import { bus } from '@/kernel/bus';
import { rng } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { inHomeTime } from '@/world/brief';
import { notify } from '@/world/comms';
import { imageOf, canvasOf } from '@/world/pictures/files';
import type { Unsubscribe } from '@/contracts/common';
import type { Visit } from '@/contracts/outside';
import type { Rng } from '@/kernel/rng';

/* A pencil sketch of a meeting, as papers print one from a room without cameras. Nobody in it has a face: a picture of
 * somebody who exists would be a lie, a drawing of two people at a desk is not. */

export const WIDTH = 1200;
export const HEIGHT = 900;
type Point = [number, number];

/** A line as a hand draws it: twice, a little beside itself, and never quite straight. */
function stroke(r: Rng, points: Point[], loose = 3): string {
  const once = (): string => {
    const at = points.map(([x, y]): Point => [x + r.float(-loose, loose), y + r.float(-loose, loose)]);
    return at
      .map(([x, y], i) => {
        if (!i) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
        const [px, py] = at[i - 1];
        const bow = Math.hypot(x - px, y - py) * 0.012;
        const [mx, my] = [(x + px) / 2 + r.float(-bow, bow), (y + py) / 2 + r.float(-bow, bow)];
        return `Q${mx.toFixed(1)} ${my.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join('');
  };
  return `<path d="${once()}${once()}"/>`;
}
const box = (r: Rng, x: number, y: number, w: number, h: number): string =>
  stroke(r, [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y]
  ]);
const shade = (r: Rng, x: number, y: number, w: number, h: number, step = 13): string => {
  let lines = '';
  for (let at = 0; at < w; at += step)
    lines += `M${(x + at + r.float(-2, 2)).toFixed(1)} ${y + h}L${(x + Math.min(w, at + h * 0.45)).toFixed(1)} ${(y + h - Math.min(h, (w - at) / 0.45)).toFixed(1)}`;
  return `<path d="${lines}" opacity=".32" stroke-width="1.6"/>`;
};

/** Somebody from the side or from behind: a head, shoulders, a sleeve. No face, no hair anybody would know. */
function figure(r: Rng, x: number, y: number, size: number, facing: 1 | -1, suit: string): string {
  const s = (n: number): number => n * size;
  const body = `M${x - s(62)} ${y + s(210)}C${x - s(70)} ${y + s(90)} ${x - s(52)} ${y + s(62)} ${x - s(16)} ${y + s(50)}L${x + s(16)} ${y + s(50)}C${x + s(54)} ${y + s(62)} ${x + s(70)} ${y + s(92)} ${x + s(62)} ${y + s(210)}Z`;
  const head = `<ellipse cx="${x + facing * s(5)}" cy="${y}" rx="${s(32)}" ry="${s(41)}" transform="rotate(${facing * 6} ${x} ${y})" fill="#f3e9d8"/>`;
  return `<path d="${body}" fill="${suit}"/>${head}${stroke(
    r,
    [
      [x + facing * s(30), y + s(88)],
      [x + facing * s(70), y + s(150)],
      [x + facing * s(128), y + s(158)]
    ],
    2
  )}${stroke(
    r,
    [
      [x - s(11), y + s(52)],
      [x + facing * s(4), y + s(92)],
      [x + s(13), y + s(52)]
    ],
    1.5
  )}`;
}

const windows = (r: Rng): string =>
  [330, 600, 870]
    .map((x) => {
      const w = 170;
      const left = x - w / 2;
      return `${box(r, left, 130, w, 300)}${stroke(r, [
        [x, 130],
        [x, 430]
      ])}${stroke(r, [
        [left, 280],
        [left + w, 280]
      ])}${stroke(r, [
        [left - 26, 112],
        [left - 34, 452]
      ])}${stroke(r, [
        [left + w + 26, 112],
        [left + w + 34, 452]
      ])}${shade(r, left - 34, 130, 28, 320, 9)}`;
    })
    .join('');

function office(r: Rng): string {
  return `${windows(r)}
${figure(r, 790, 392, 1.25, -1, '#3b4252')}
<path d="M300 600L930 600L990 640L240 640Z" fill="#c8a97e"/>
<path d="M262 640L968 640L952 800L278 800Z" fill="#b08d5f"/>
${box(r, 262, 640, 706, 160)}${stroke(r, [
    [300, 600],
    [930, 600],
    [990, 640],
    [240, 640],
    [300, 600]
  ])}
${box(r, 330, 668, 170, 108)}${box(r, 720, 668, 170, 108)}
${box(r, 560, 604, 92, 22)}${stroke(r, [
    [690, 602],
    [690, 566],
    [716, 552]
  ])}
${shade(r, 270, 650, 690, 146, 20)}
${figure(r, 372, 505, 1.5, 1, '#7a5c48')}`;
}

function chamber(r: Rng): string {
  const row = [210, 390, 570, 750, 930, 1070]
    .map((x) => figure(r, x, 285, 0.72, x < 600 ? 1 : -1, r.pick(['#3b4252', '#55606e', '#4b3f45'])))
    .join('');
  return `${[120, 330, 870, 1080].map((x) => `${box(r, x - 22, 70, 44, 330)}${shade(r, x - 20, 80, 38, 316, 10)}`).join('')}
${row}
<path d="M90 396L1130 396L1130 500L90 500Z" fill="#8c6a45"/>${box(r, 90, 396, 1040, 104)}${shade(r, 96, 400, 1020, 96, 18)}
<path d="M330 690L880 690L880 820L330 820Z" fill="#b08d5f"/>${box(r, 330, 690, 550, 130)}
${stroke(r, [
  [600, 690],
  [606, 640],
  [576, 622]
])}${box(r, 690, 664, 110, 28)}
${figure(r, 480, 590, 1.35, 1, '#7a5c48')}`;
}

function call(r: Rng): string {
  return `<path d="M250 180L950 180L950 620L250 620Z" fill="#e8eef0"/>${box(r, 250, 180, 700, 440)}${box(r, 274, 202, 652, 396)}
${figure(r, 600, 372, 1.05, -1, '#3b4252')}
${stroke(r, [
  [250, 620],
  [170, 740],
  [1030, 740],
  [950, 620]
])}${shade(r, 230, 636, 740, 90, 17)}
${box(r, 790, 480, 112, 84)}${figure(r, 846, 508, 0.22, -1, '#7a5c48')}`;
}

export function sketchOf(
  visit: Pick<Visit, 'id' | 'kind' | 'title' | 'place'>,
  date: string,
  byVideo = false
): string {
  const r = rng(`sketch:${visit.id}`);
  const room = byVideo ? call(r) : visit.kind === 'government.hearing' ? chamber(r) : office(r);
  const plain = (text: string): string =>
    text.replace(/[&<>]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[sign] ?? sign);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><rect width="100%" height="100%" fill="#f3e9d8"/><g fill="none" stroke="#2c2a29" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${room}</g><g font-family="Georgia, serif" fill="#2c2a29"><text x="60" y="858" font-size="25">${plain(`${visit.place.name}, ${date}`.slice(0, 68))}</text><text x="1140" y="858" font-size="21" text-anchor="end">Simulated. Nobody is shown as they look.</text></g></svg>`;
}

/** Into the photos of the phone, from where it can be posted like any other picture. */
async function keep(visit: Visit): Promise<void> {
  const { at = 0 } = visit;
  const svg = sketchOf(
    visit,
    inHomeTime(at, { month: 'long', day: 'numeric', year: 'numeric' }),
    !!visit.byVideo
  );
  const image = await imageOf(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const { canvas, context } = canvasOf(WIDTH, HEIGHT);
  context.drawImage(image, 0, 0, WIDTH, HEIGHT);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) return;
  const path = `/Pictures/Sketches/simulated-meeting-${visit.id.slice(-6)}.png`;
  await vfs.write('phone', path, new Uint8Array(await blob.arrayBuffer()));
  notify({
    appId: 'photos',
    title: 'A sketch of your meeting',
    body: `Drawn after "${visit.title}", without faces. It is in your photos.`,
    group: `sketch:${visit.id}`
  });
}

export const startSketches = (): Unsubscribe =>
  bus.on('visit.ended', ({ visit }) => {
    if (visit.status !== 'done' || !/^government\.(visit|hearing)$/.test(visit.kind)) return;
    void keep(visit).catch((error: unknown) => console.warn('[government] the sketch was not drawn', error));
  });
