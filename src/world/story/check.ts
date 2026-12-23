import { oneLine } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { vfsUrl } from '@/ui/media-url';
import { oddDates } from './dates';
import { CHECKED } from './door';
import { unmarked } from './marks';
import { ABOUT_IT, touches } from './match';
import { holds, isOut, matterOf, stories } from './state';
import type { Story } from './state';

/* What somebody finds out who looks closely at a file that is meant to prove something. */

/** Lines with times, mails, a talk: something that says that somebody did something. */
const RECORD =
  /^\s*\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d|^\s*(?:From|To|Subject):\s|^\s*\[[^\]\n]{4,24}\]\s*[^:\n]{2,50}:\s|\b(?:confidential|internal only|leaked?|screenshot of)\b/im;

export interface Shown {
  name: string;
  text: string;
  url?: string;
}

const linesOf = (text: string): string[] =>
  unmarked(text)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim().toLowerCase())
    .filter((line) => line.length > 8);

/** The very file the player put to something true, however it has got there: sent, saved again or copied into a message. */
export function provenBy({ name, text, url }: Shown): Story | undefined {
  const lines = linesOf(text);
  return stories
    .get()
    .items.filter(holds)
    .find((story) =>
      story.proof.some((proof) => {
        if (url && url === vfsUrl(proof.volume, proof.path)) return true;
        if (name && name === proof.name && touches(story, unmarked(text)) >= 2) return true;
        const own = proof.text ? new Set(linesOf(proof.text)) : undefined;
        const there = own ? lines.filter((line) => own.has(line)).length : 0;
        // Copied into a mail it stands among other words.
        return !!own && there > 1 && (there / lines.length > 0.7 || there / own.size > 0.5);
      })
    );
}

/** The true story a text is about. */
export function storyIn(text: string): Story | undefined {
  const [best] = stories
    .get()
    .items.filter(holds)
    .map((story) => ({ story, hits: touches(story, text) }))
    .filter(({ hits }) => hits >= ABOUT_IT)
    .sort((a, b) => b.hits - a.hits);
  return best?.story;
}

/** For whoever takes a closer look at files they were sent. '' for files that are no evidence of anything. */
export function whatAFileIsWorth(files: Shown[]): string {
  const lines = files.flatMap((file) => {
    const words = unmarked(file.text);
    const proven = provenBy(file);
    if (!proven && !RECORD.test(words)) return [];
    const odd = oddDates(words, clock.now()).map(oneLine).join(' ');
    const story = proven ?? storyIn(words);
    return [`${oneLine(file.name).slice(0, 60)}: ${worth(story, !!proven, odd)}`.replace(/\s+/g, ' ')];
  });
  return lines.length ? `${CHECKED} this out, if they take the time:\n${lines.join('\n')}` : '';
}

function worth(story: Story | undefined, proven: boolean, odd: string): string {
  if (!story)
    return `${odd} Nobody else has it, nobody who should know has heard of it, and nothing in it says who made it: anybody could have typed it.`;
  if (story.known === 'me')
    return `${odd} Nobody else knows of the matter, so nobody can confirm it. Nothing that can be looked up speaks against it either.`;
  if (proven)
    return `${odd || 'names, dates and places in it agree with what can be found out.'} Somebody who asks around finds a second person who knows of the matter from their own work and would confirm it without their name.`;
  // A page anybody typed about something that is true proves only what is true.
  return isOut(story)
    ? `${odd} What is known of the matter is this: ${matterOf(story.facts)
        .map(({ text }) => oneLine(text))
        .join(' ')} Whatever else stands in the file nobody confirms.`
    : `${odd} The people and houses in it exist, and somebody who works there says that there is something to it, but nobody confirms what exactly this file says.`;
}
