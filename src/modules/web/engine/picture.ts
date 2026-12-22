import { frameAgent } from '@/world/hands/eyes/agent';
import { useAgent as giveAgent, withAgent } from '@/world/hands/eyes/blind';
import { paint } from '@/world/hands/eyes/paint';
import { seenIn } from '@/world/hands/eyes/sights';
import type { Sight } from '@/brain';
import type { Copy, Order } from '@/world/hands/eyes/agent';

/** A page in a sandboxed frame, as whoever opened it sees it. */

/** Enough to judge how it looks; more costs more. */
const SIDE = 1000;
const PATIENCE = 6000;

giveAgent(frameAgent());

export const withEyes = withAgent;

let asked = 0;
function ask<T>(frame: HTMLIFrameElement, order: Order): Promise<T | null> {
  const id = ++asked;
  return new Promise((resolve) => {
    const listen = ({ source, data }: MessageEvent<{ eyes?: number; answer?: T }>): void => {
      if (source === frame.contentWindow && data?.eyes === id) end(data.answer ?? null);
    };
    const end = (answer: T | null): void => {
      clearTimeout(timer);
      window.removeEventListener('message', listen);
      resolve(answer);
    };
    const timer = setTimeout(() => end(null), PATIENCE);
    window.addEventListener('message', listen);
    frame.contentWindow?.postMessage({ eyes: id, order }, '*');
  });
}

/** Nothing when it cannot be painted: then the page is judged by what it says. */
export async function pictureOf(frame: HTMLIFrameElement): Promise<Sight | undefined> {
  const copy = await ask<Copy>(frame, 'copy');
  if (!copy) return undefined;
  try {
    return seenIn(await paint(copy, { scale: 1 }), 'The top of the page on a computer', SIDE)[0];
  } catch {
    return undefined;
  }
}
