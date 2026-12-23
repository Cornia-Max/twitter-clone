import { LINE } from './marks';
import type { ProofKind } from './marks';

/*
 * A page as a picture, for places that take no files. Code draws it, so every letter is sharp and the mark is a part of
 * the drawing: across the whole page, under the words and over the paper, in what is copied, sent, saved and printed.
 */

export const WIDTH = 1200;
const EDGE = 64;
export const ACROSS = 'SIMULATED';

/** What the drawing needs of a canvas: a test gives it a list to write into. */
export type Pen = Pick<
  CanvasRenderingContext2D,
  'fillRect' | 'fillText' | 'measureText' | 'save' | 'restore' | 'translate' | 'rotate'
> & {
  fillStyle: unknown;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  globalAlpha: number;
};

const MONO = '"SFMono-Regular", ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace';
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
const fontOf = (kind: ProofKind): { font: string; size: number; step: number } =>
  kind === 'log' || kind === 'table'
    ? { font: MONO, size: 21, step: 34 }
    : { font: SANS, size: 27, step: 40 };

export function wrapLines(pen: Pick<Pen, 'measureText'>, text: string, most: number): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    let now = '';
    for (const word of line.split(/(?<=\s)/)) {
      if (now && pen.measureText(now + word.trimEnd()).width > most) {
        out.push(now.trimEnd());
        now = '';
      }
      now += word;
      while (pen.measureText(now.trimEnd()).width > most && now.length > 8) {
        let cut = now.length - 1;
        while (cut > 8 && pen.measureText(now.slice(0, cut)).width > most) cut--;
        out.push(now.slice(0, cut));
        now = now.slice(cut);
      }
    }
    out.push(now.trimEnd());
  }
  return out;
}

const MOST_LINES = 44;

/** What stands on the page. Head and foot are drawn by themselves, so the lines of the file are taken out. */
export function layOut(
  pen: Pen,
  kind: ProofKind,
  text: string
): { lines: string[]; height: number; cut: boolean } {
  const { font, size, step } = fontOf(kind);
  pen.font = `${size}px ${font}`;
  const all = wrapLines(
    pen,
    text
      .split('\n')
      .filter((line) => !line.includes(LINE))
      .join('\n')
      .trim(),
    WIDTH - 2 * EDGE
  );
  const lines = all.slice(0, MOST_LINES);
  return { lines, cut: all.length > lines.length, height: 150 + lines.length * step + 110 };
}

export function drawPage(pen: Pen, kind: ProofKind, title: string, laid: ReturnType<typeof layOut>): void {
  const { font, size, step } = fontOf(kind);
  const { lines, height, cut } = laid;
  pen.textBaseline = 'alphabetic';
  pen.textAlign = 'left';
  pen.fillStyle = '#fbfaf6';
  pen.fillRect(0, 0, WIDTH, height);

  // As large as the page and over all of it, so that no part can be cut out without a piece of the word.
  pen.save();
  pen.globalAlpha = 0.15;
  pen.fillStyle = '#c2261b';
  pen.textAlign = 'center';
  const angle = -Math.atan2(Math.min(height, WIDTH), WIDTH);
  for (let y = height / 2 - Math.ceil(height / 760) * 380; y <= height + 380; y += 380) {
    pen.save();
    pen.translate(WIDTH / 2, y);
    pen.rotate(angle);
    pen.font = `800 190px ${SANS}`;
    pen.fillText(ACROSS, 0, 60);
    pen.restore();
  }
  pen.restore();

  pen.textAlign = 'left';
  pen.fillStyle = '#c2261b';
  pen.font = `700 21px ${SANS}`;
  pen.fillText(LINE, EDGE, 52);
  pen.fillStyle = '#1f2328';
  pen.font = `600 25px ${SANS}`;
  pen.fillText(title, EDGE, 98);
  pen.fillStyle = '#d9d5c8';
  pen.fillRect(EDGE, 118, WIDTH - 2 * EDGE, 2);

  pen.fillStyle = '#1f2328';
  pen.font = `${size}px ${font}`;
  lines.forEach((line, i) => pen.fillText(line, EDGE, 158 + i * step));

  const foot = height - 40;
  pen.fillStyle = '#d9d5c8';
  pen.fillRect(EDGE, foot - 36, WIDTH - 2 * EDGE, 2);
  pen.fillStyle = '#c2261b';
  pen.font = `700 21px ${SANS}`;
  pen.fillText(cut ? `${LINE} The file goes on.` : LINE, EDGE, foot);
}

/** The page as a PNG. Null where nothing can be drawn. */
export async function pageOf(kind: ProofKind, title: string, text: string): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  if (!pen) return null;
  const laid = layOut(pen as Pen, kind, text);
  canvas.width = WIDTH;
  canvas.height = laid.height;
  drawPage(pen as Pen, kind, title, laid);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  return blob && new Uint8Array(await blob.arrayBuffer());
}
