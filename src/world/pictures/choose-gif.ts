import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { mirror } from '@/mirror';
import { canvasOf, load, sightOf } from './files';
import { foundBy, keepSight, nameOf } from './look';
import type { Lane } from '@/brain';
import type { MediaItem } from '@/contracts/common';
import type { Gif } from '@/contracts/mirror';

/* Somebody in this world wants to say something with a GIF: they search, look at what comes up and take one that says
   it, or none. */

const CHOICES = 6;
const PATIENCE = 6000;
const CELL = { width: 230, height: 180, gap: 5 };

const CHOOSE_SYSTEM = `Somebody wants to say something with a GIF. They typed a few words into the search and now see the results on one sheet, numbered. Each stands there with one of its pictures; its title is written by a machine, the name behind it by whoever uploaded it.
pick: the number of the one that says to the other person what they want to say, so that nobody takes it for something else. A face or a gesture that fits beats one that only has the right words in its title. 0 when none does: then they leave it, which happens often. Nothing sexual, no hate, nobody who is hurt for real, no politician.
shows: what the picked one shows, one or two plain sentences. Real people are described and never named, unless its title does.
says: what the sender tells the other one with it, one short sentence as if said out loud.
tone: one to three words. from: the drawn or invented figure in it and what it is from, else "".
With 0 the other fields are "".`;

const Choice = z.object({
  pick: z.number(),
  shows: z.string(),
  says: z.string(),
  tone: z.string(),
  from: z.string()
});

async function sheetOf(gifs: Gif[]) {
  const stills = await Promise.all(
    gifs.map((gif) => load({ kind: 'image', url: gif.thumbUrl }, CELL.width).catch(() => null))
  );
  if (!stills.some(Boolean)) return null;
  const { width, height, gap } = CELL;
  const rows = Math.ceil(gifs.length / 3);
  const { canvas, context } = canvasOf(3 * width + 2 * gap, rows * height + (rows - 1) * gap);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (const [i, still] of stills.entries()) {
    const x = (i % 3) * (width + gap);
    const y = Math.floor(i / 3) * (height + gap);
    if (still) {
      const scale = Math.min(width / still.width, height / still.height);
      context.drawImage(still.canvas, x, y, still.width * scale, still.height * scale);
    }
    context.fillStyle = '#000';
    context.fillRect(x, y, 20, 20);
    context.fillStyle = '#fff';
    context.font = 'bold 14px sans-serif';
    context.fillText(String(i + 1), x + 6, y + 15);
  }
  return sightOf(canvas)?.sight ?? null;
}

export const itemOf = (gif: Gif): MediaItem => ({
  id: `gif_${gif.id}`,
  kind: 'gif',
  url: gif.url,
  width: gif.width,
  height: gif.height,
  alt: gif.title,
  provenance: 'mirrored'
});

/** A real GIF that says `means`, or none. `words` is what they type into the search. */
export async function chooseGif(
  { words, means }: { words: string; means: string },
  lane: Lane = 'react'
): Promise<MediaItem | undefined> {
  const wanted = oneLine(words)
    .replace(/^["“”]+|["“”]+$/g, '')
    .slice(0, 60);
  if (!wanted || !brainAvailable(lane)) return undefined;
  const found = await Promise.race([
    mirror.gifs(wanted),
    new Promise<null>((resolve) => setTimeout(resolve, PATIENCE, null))
  ]);
  const gifs = found?.gifs.slice(0, CHOICES) ?? [];
  if (!gifs.length) return undefined;
  const sheet = await sheetOf(gifs);
  try {
    const choice = await brain.json({
      task: 'world.gif',
      lane,
      system: CHOOSE_SYSTEM,
      ...(sheet && { pictures: [{ label: 'The results', ...sheet }] }),
      prompt: `<they_want_to_say>\n${oneLine(means).slice(0, 500)}\n</they_want_to_say>
They searched for: "${wanted}"
<results>
${gifs.map((gif, i) => `${i + 1}. ${oneLine(gif.title).slice(0, 140)}${nameOf(gif.url) ? ` (${nameOf(gif.url).slice(0, 60)})` : ''}`).join('\n')}
</results>`,
      schema: Choice,
      maxTokens: 500
    });
    const gif = gifs[Math.round(choice.pick) - 1];
    if (!gif) return undefined;
    const item = itemOf(gif);
    if (choice.shows.trim() && choice.says.trim()) keepSight(item, choice);
    else foundBy(item, wanted);
    return item;
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    return undefined;
  }
}
