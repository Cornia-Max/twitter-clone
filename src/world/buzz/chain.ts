import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { getActor } from '../actors';
import { headlines } from '../headlines';
import { buzz } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Headline } from '../headlines';
import type { Link } from './state';

/* One thing leads to the next: what somebody did because of what they had heard, so that it can be followed back. */

/** Keeps what they did about it, for whoever asks later what it all goes back to. */
export function led(cause: Id | undefined, who: Id, text: string, at: Ms = clock.now()): void {
  // A letter or a call comes with lines for the envelope.
  const clean = text
    .replace(/^\s*(to|from|who|when):.*$/gim, '')
    // The subject is a sentence of its own, or it runs into the first line of the letter.
    .replace(/^\s*(?:subject|about|why):[ \t]*(.*)$/gim, (_, line: string) =>
      !line.trim() || /[.!?]\s*$/.test(line) ? line : `${line.trim()}.`
    )
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 300);
  if (!cause || !clean) return;
  if (buzz.get().links.some((link) => link.cause === cause && link.who === who && link.text === clean))
    return;
  buzz.set(
    (s) =>
      void s.links.unshift({
        id: newId('led'),
        at,
        cause,
        who,
        name: getActor(who)?.name ?? 'Somebody',
        text: clean
      })
  );
}

export type Follow =
  | { kind: 'deed'; at: Ms; link: Link; because: Headline }
  | { kind: 'news'; at: Ms; headline: Headline; because: Headline };

const MOST = 40;

/** Everything that came of these events, and of what came of them, oldest first. */
export function whatFollowed(roots: Headline[]): Follow[] {
  const { items } = headlines.get();
  const { links } = buzz.get();
  const known = new Map(roots.map((one) => [one.id, one]));
  const found: Follow[] = [];
  const queue = [...roots];
  for (let next = queue.shift(); next && found.length < MOST; next = queue.shift()) {
    const because = next;
    for (const link of links)
      if (link.cause === because.id) found.push({ kind: 'deed', at: link.at, link, because });
    for (const headline of items)
      if (headline.because === because.id && !known.has(headline.id)) {
        known.set(headline.id, headline);
        queue.push(headline);
        found.push({ kind: 'news', at: headline.at, headline, because });
      }
  }
  return found.sort((a, b) => a.at - b.at);
}
