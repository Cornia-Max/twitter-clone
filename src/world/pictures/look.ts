import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { load } from './files';
import type { Lane } from '@/brain';
import type { Ms } from '@/contracts/common';
import type { Visible } from './files';

const KEEP = 300;
const sights = createSlice('sights', () => ({ byUrl: {} as Record<string, { text: string; at: Ms }> }));
/** Pictures in data: URLs are long; their fingerprint is enough. */
const keyOf = ({ url, posterUrl }: Visible): string => {
  const address = posterUrl ?? url;
  return address.length > 300 ? `${address.length}:${hash(address)}` : address;
};

const LOOK_SYSTEM = `You look at pictures for the people of this world who saw them. Describe each one so that somebody who only has your words can react to it as if they had seen it.
One to three plain sentences: what kind of picture it is (photo, screenshot, chart, meme, logo, drawing), what it shows, short readable text word for word, the numbers that matter, and anything striking, funny, wrong or embarrassing in it. No praise and no guesses about intent.
Never say or guess who a real person in a photo is; describe them the way a stranger would.`;

/** Looks at up to four pictures nobody has looked at yet. Afterwards `shown()` knows what is in them. */
export async function look(items: Visible[], lane: Lane = 'react'): Promise<void> {
  const fresh = items.filter((item) => !sights.get().byUrl[keyOf(item)]).slice(0, 4);
  if (!fresh.length || !brainAvailable(lane)) return;
  const loaded = await Promise.all(fresh.map((item) => load(item)));
  const seen = fresh.flatMap((item, i) => (loaded[i] ? [{ item, picture: loaded[i] }] : []));
  if (!seen.length) return;
  try {
    const { pictures } = await brain.json({
      task: 'world.look',
      lane,
      system: LOOK_SYSTEM,
      pictures: seen.map(({ picture }, i) => ({ label: `Picture ${i + 1}`, ...picture.sight })),
      prompt: `Describe ${seen.length === 1 ? 'the picture' : `each of the ${seen.length} pictures, in order`}.`,
      schema: z.object({ pictures: z.array(z.string()).describe(`exactly ${seen.length}, in order`) }),
      maxTokens: 2000
    });
    sights.set((s) => {
      seen.forEach(({ item }, i) => {
        const text = pictures[i]?.trim();
        if (text) s.byUrl[keyOf(item)] = { text: text.slice(0, 700), at: clock.now() };
      });
      const old = Object.entries(s.byUrl).sort(([, a], [, b]) => b.at - a.at);
      for (const [key] of old.slice(KEEP)) delete s.byUrl[key];
    });
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  }
}

/** What a picture shows, for a prompt: what Claude saw in it, else its alt text, else nothing. */
export const shown = (item: Visible): string | undefined =>
  sights.get().byUrl[keyOf(item)]?.text ?? item.alt?.trim() ?? undefined;
