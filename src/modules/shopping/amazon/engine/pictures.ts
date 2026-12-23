import { clock } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { presentable } from '@/world/lookup/private';
import { normalise } from '../../shared/match';
import { sketch } from '../../shared/sketch';
import { shelves } from './state';
import type { Id } from '@/contracts/common';
import type { Product } from './types';

const SYSTEM = `You are the product photographer of an online shop and work in SVG. Each drawing shows one product alone, the way its first picture in the shop does: cut out, seen slightly from the side or from the front, lit softly from the upper left, filling about four fifths of the frame.
viewBox="0 0 200 200", no background, no frame, no shadow on the floor larger than the product, no text except a short word that is really printed on the product. Build it from its real parts with the right proportions, so that it is recognised at 80 pixels: outline first, then the parts that make it this thing, then light: linear gradients along the form, one highlight, one darker side. Muted, natural colours of the material; white and light grey things get a slightly darker edge so they do not vanish on white.
At most 18 elements and 900 characters each. Give gradient ids a prefix of their own per drawing.`;

/** Draws what has no picture yet. Things from the table of real products have their own drawings. */
export function drawProducts(products: Product[]): Promise<void> {
  const open = products.filter((product) => !product.look && !productSvg(product.id));
  if (!open.length) return Promise.resolve();
  return sketch(
    open.map((product) => ({
      key: product.id,
      what: `${product.title.slice(0, 110)}. ${product.words ?? ''}`
    })),
    {
      system: SYSTEM,
      task: 'amazon.draw',
      done: (id, svg) =>
        shelves.set((s) => {
          if (s.products[id]) s.products[id].svg = svg;
        })
    }
  );
}

export const productSvg = (id: Id): string | undefined => shelves.get().products[id]?.svg;

/** Does the title of a photo really name this product? 'RTX 4090' must not be shown for 'RTX 4080'. */
export function namesIt(title: string, name: string): boolean {
  const there = new Set(normalise(title).split(' '));
  const wanted = normalise(name).split(' ');
  const models = wanted.filter((word) => /\d/.test(word));
  const hits = wanted.filter((word) => there.has(word)).length;
  return (
    models.every((word) => there.has(word)) && hits >= Math.min(wanted.length, Math.max(2, wanted.length - 1))
  );
}

const asked = new Set<Id>();

/** Free photos of exactly this product, with the name of who took them. */
export async function findPhotos(product: Product): Promise<void> {
  if (!product.photo || shelves.get().photos[product.id] || asked.has(product.id)) return;
  asked.add(product.id);
  // The name comes from Claude, which may have taken a word out of what the player typed.
  const name = presentable(product.photo, '');
  if (!name) return;
  const found = await mirror.images(name, 12);
  const photos = found
    .filter(
      ({ title, width, height }) => namesIt(title, product.photo as string) && width >= 500 && height >= 350
    )
    .slice(0, 3)
    .map(({ url, thumbUrl, credit, sourceUrl }) => ({ url: thumbUrl || url, credit, source: sourceUrl }));
  if (found.length) shelves.set((s) => void (s.photos[product.id] = photos));
}

let line: Promise<void> = Promise.resolve();
/** The same for a list, one after the other: the archive slows down whoever asks for much at once. */
export function findPhotosOf(products: Product[]): void {
  for (const product of products.slice(0, 12))
    if (product.photo && !shelves.get().photos[product.id])
      line = line.then(() => findPhotos(product)).catch(() => undefined);
}

const HARD: Record<string, number> = { High: 0.1, Medium: 0.4, Low: 0.75, None: 1 };

/** What the clouds have left tells how scarce a card is. Looked up twice a day at most. */
export async function checkScarcity(): Promise<void> {
  const now = clock.now();
  if (now - shelves.get().scarcity.at < 12 * 3600_000) return;
  const prices = await mirror.gpuPrices();
  if (!prices.length) return;
  const { tryService } = await import('@/kernel/services');
  const skus = tryService('compute')?.skus() ?? [];
  shelves.set((s) => {
    const bySku: Record<string, number> = {};
    for (const { id, name } of skus) {
      const wanted = normalise(name.replace(/NVIDIA|AMD|GeForce/gi, ''));
      const match = prices.find((price) => normalise(price.name).includes(wanted));
      if (match?.stock) bySku[id] = HARD[match.stock] ?? 0.35;
    }
    s.scarcity = { at: now, bySku };
  });
}
