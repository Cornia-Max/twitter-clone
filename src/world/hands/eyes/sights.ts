import { canvasOf, load, sightOf } from '@/world/pictures/files';
import type { Sight } from '@/brain';

/** Longest side of what somebody sees of a picture: enough to read a page, no more than that costs. */
const SIDE = 1280;

export function seenIn(canvas: HTMLCanvasElement, label: string, side = SIDE): Sight[] {
  const scale = Math.min(1, side / Math.max(canvas.width, canvas.height));
  let small = canvas;
  if (scale < 1) {
    const made = canvasOf(canvas.width * scale, canvas.height * scale);
    made.context.imageSmoothingQuality = 'high';
    made.context.drawImage(canvas, 0, 0, made.canvas.width, made.canvas.height);
    small = made.canvas;
  }
  const seen = sightOf(small);
  return seen ? [{ label, ...seen.sight }] : [];
}

/** The picture behind an address: `vfs:…`, https or data. */
export async function lookAt(
  url: string,
  label: string
): Promise<{ sights: Sight[]; width: number; height: number } | null> {
  const picture = await load({ kind: 'image', url }, SIDE);
  return picture && { sights: [{ label, ...picture.sight }], width: picture.width, height: picture.height };
}

/** Small versions side by side with their numbers, so that choosing one costs a single look. */
export async function contactSheet(urls: string[]): Promise<Sight[]> {
  const [across, wide, high, gap] = [4, 300, 230, 8];
  const loaded = await Promise.all(urls.map((url) => load({ kind: 'image', url }, 420).catch(() => null)));
  if (!loaded.some(Boolean)) return [];
  const rows = Math.ceil(urls.length / across);
  const { canvas, context: c } = canvasOf(across * (wide + gap) + gap, rows * (high + gap) + gap);
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  loaded.forEach((picture, i) => {
    const x = gap + (i % across) * (wide + gap);
    const y = gap + Math.floor(i / across) * (high + gap);
    c.fillStyle = '#eeeeee';
    c.fillRect(x, y, wide, high);
    if (picture) {
      const scale = Math.min(wide / picture.width, high / picture.height);
      const [w, h] = [picture.width * scale, picture.height * scale];
      c.drawImage(picture.canvas, x + (wide - w) / 2, y + (high - h) / 2, w, h);
    }
    c.fillStyle = '#000000';
    c.fillRect(x, y, 34, 26);
    c.fillStyle = '#ffffff';
    c.font = 'bold 17px sans-serif';
    c.textBaseline = 'middle';
    c.fillText(String(i + 1), x + 8, y + 14);
  });
  return seenIn(canvas, 'What was found, numbered');
}
