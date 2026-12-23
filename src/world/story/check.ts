import { oneLine } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { oddDates } from './dates';
import { CHECKED, touches } from './door';
import { unmarked } from './marks';
import { holds, stories } from './state';
import type { Story } from './state';

/* What somebody finds out who looks closely at a file that is meant to prove something. */

/** Lines with times, mails, a talk: something that says that somebody did something. */
const RECORD =
  /^\s*\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d|^\s*(?:From|To|Subject):\s|^\s*\[[^\]\n]{4,24}\]\s*[^:\n]{2,50}:\s|\b(?:confidential|internal only|leaked?|screenshot of)\b/im;

/** The true story a text is about. */
export function storyIn(text: string): Story | undefined {
  const [best] = stories
    .get()
    .items.filter(holds)
    .map((story) => ({ story, hits: touches(story, text) }))
    .filter(({ hits }) => hits >= 2)
    .sort((a, b) => b.hits - a.hits);
  return best?.story;
}

/** For whoever takes a closer look at files they were sent. '' for files that are no evidence of anything. */
export function whatAFileIsWorth(files: { name: string; text: string }[]): string {
  const lines = files.flatMap(({ name, text }) => {
    const words = unmarked(text);
    if (!RECORD.test(words)) return [];
    const odd = oddDates(words, clock.now());
    const story = storyIn(words);
    const head = `${oneLine(name).slice(0, 60)}:`;
    if (story)
      return [
        `${head} ${
          odd.length
            ? odd.map(oneLine).join(' ')
            : 'names, dates and places in it agree with what can be found out.'
        } Somebody who asks around finds a second person who knows of the matter from their own work and would confirm it without their name.`
      ];
    return [
      `${head} ${odd.map(oneLine).join(' ')} Nobody else has it, nobody who should know has heard of it, and nothing in it says who made it: anybody could have typed it.`.replace(
        /\s+/g,
        ' '
      )
    ];
  });
  return lines.length ? `${CHECKED} this out, if they take the time:\n${lines.join('\n')}` : '';
}
