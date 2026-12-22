import { z } from 'zod';
import { brain } from '@/brain';
import { worldBrief } from '@/world/brief';
import { cleanDomain, domainProblem, TLDS } from '../tlds';

const Ideas = z.object({
  names: z
    .array(z.string())
    .describe('16 full domain names with their ending, lower case, best first, no two built the same way')
});

const SYSTEM = `You are a naming agency. Somebody searches for a domain name, and nearly every plain word and obvious combination was registered decades ago. Propose names that have a real chance of being free and that a founder would be proud to say on the phone.
Work from what the words mean, how they sound, and what <world> says about the person's company if the search has to do with it. Use what agencies use: a coined word that keeps the sound, a second word that says something true, a verb in front that people would really say, an old word with the right meaning, an ending that finishes the word, a place, an image. At most five of the sixteen contain the searched word itself. The others stand on their own: hold on to its sound or its meaning, or to what the company does, and leave the word behind. Two or three syllables beat four. No digits, no hyphens, no misspelling that has to be explained, no "get", "my", "hq", "online" or "app" glued on: the shop lists those already.
Never use the trademark of somebody else. Use only endings from the list; about half of the names end in .com.`;

const kept = new Map<string, Promise<string[]>>();

/** What a naming agency would propose. Asked once per search and not checked: whoever shows them asks the registry. */
export function ideasFor(query: string): Promise<string[]> {
  const key = query.trim().toLowerCase();
  const known = kept.get(key);
  if (known) return known;
  const ask = brain
    .json({
      task: 'web.names.ideas',
      lane: 'live',
      system: SYSTEM,
      prompt: `${worldBrief({ only: [], news: 0 })}\nEndings: ${Object.keys(TLDS)
        .map((tld) => `.${tld}`)
        .join(' ')}\n<search>${key.replace(/[<>]/g, '').slice(0, 120)}</search>`,
      schema: Ideas
    })
    .then(({ names }) =>
      [...new Set(names.map(cleanDomain))].filter((name) => !domainProblem(name)).slice(0, 18)
    );
  kept.set(key, ask);
  ask.catch(() => kept.delete(key));
  return ask;
}

/** 'openai' is also open.ai: the ending finishes the word. */
export function hacksOf(label: string): string[] {
  const word = label.toLowerCase().replace(/[^a-z0-9]/g, '');
  return Object.keys(TLDS)
    .filter((tld) => !tld.includes('.') && word.endsWith(tld) && word.length > tld.length + 1)
    .map((tld) => `${word.slice(0, -tld.length)}.${tld}`);
}
