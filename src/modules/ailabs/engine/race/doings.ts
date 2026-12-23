import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { skipping } from '@/kernel/time';
import { worldBrief } from '@/world/brief';
import { record } from '@/world/journal';
import { findOrg } from '@/world/orgs';
import { chairOf } from '../inside/lab';
import { LABS } from './labs';
import { orgOfLab } from './releases';
import { liveModels, race } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { LabEntry } from './labs';

/*
 * Between two models a lab is not silent: it changes an app, publishes a piece of research, opens a programme. A real one
 * says something like that nearly every day. One question covers what all of them did in the days that have passed, a few
 * days or a skipped month, so it costs the same however long the player was gone.
 */

export const doings = createSlice('labdoings', () => ({
  /** Up to when it is known what they did. */
  until: 0 as Ms,
  said: [] as { labId: Id; title: string; at: Ms }[]
}));

/** So much has to have passed before anybody asks. */
const EVERY: Ms = 3 * DAY;
/** What lies further back nobody scrolls down to. */
const LOOKS_BACK: Ms = 45 * DAY;
/** Of so many the whole page is written; the others only say it on X. */
const PAGES = 3;

const SYSTEM = `You keep the calendar of the AI labs in a private world simulator: what they did and said in public between two model releases, as their own accounts and newsrooms would have it. Everything is marked as simulated where it shows.
- Choose who did something. Anthropic, OpenAI and Google say something nearly every week, so in a month each of them has three or four of the notes; the others share the rest. The days are spread as life spreads them: two on one day, then nothing for four, few on weekends and holidays, never at even distances.
- What it can be: something new in an app or tool of theirs that exists (Claude Code, ChatGPT, Codex, Gemini, Grok, Le Chat, the API), how something works that annoyed people until now, a paper or a post of their research with what it found, a rule for safety, a programme for schools, science or developers, a meet-up, an office, a feature that is taken away. Small and concrete, the way such notes are: one thing, what it does, who gets it and from when.
- Never: a new or renamed model, a new version number, weights, prices, limits in numbers, test scores or places in rankings, how many people use something, revenue, money raised, a deal or quarrel with another company, the name of any person, the player or their company. Those have their own books in this world, and yours would contradict them.
- It fits what stands in the lists: nobody announces again what they have announced, nothing contradicts what is going on, and what belongs to a season fits the date.
- post: what the lab's account writes on X, in exactly the manner of that account: Anthropic matter-of-fact and in whole sentences, OpenAI short, xAI and DeepSeek terse. One or two sentences, no hashtags, no emoji unless that account uses them, no link.
- title: the heading in their newsroom. facts: three to six plain sentences with everything their page has to say, so that a colleague can write it from that alone.
- weight: 0 for a note only their users care about, 1 for what everybody in the field talks about. Most lie below 0.4.`;

interface Speaker {
  lab: LabEntry;
  org: Actor;
}
const speakers = (): Speaker[] =>
  LABS.flatMap((lab) => {
    const org = chairOf(lab.id) ? undefined : orgOfLab(lab.id);
    return org?.simulatable && lab.xHandle ? [{ lab, org }] : [];
  })
    .sort((a, b) => b.lab.fame - a.lab.fame)
    .slice(0, 12);

const dayOf = (at: Ms): string => new Date(at).toUTCString().slice(0, 16);

async function lately(from: Ms, to: Ms): Promise<void> {
  const all = speakers();
  if (all.length < 2) return;
  const days = Math.max(1, Math.floor((to - from) / DAY));
  const count = clamp(Math.round(days / 2), 2, 16);
  const names = all.map(({ lab }) => lab.name) as [string, ...string[]];
  const models = liveModels();
  const { news } = await brain.json({
    task: 'ailabs.doings',
    lane: 'react',
    system: SYSTEM,
    maxTokens: 400 + count * 330,
    schema: z.object({
      news: z.array(
        z.object({
          lab: z.enum(names),
          days_ago: z.number(),
          title: z.string(),
          post: z.string(),
          facts: z.string(),
          weight: z.number()
        })
      )
    }),
    prompt: `${worldBrief({ news: 6 })}
<labs>
${all
  .map(({ lab }) => {
    const own = models.filter(({ labId }) => labId === lab.id).slice(0, 3);
    const said = doings.get().said.filter(({ labId }) => labId === lab.id);
    return `${lab.name} (@${lab.xHandle}). Newest models: ${own.map(({ name }) => name).join(', ') || 'none'}.${said.length ? ` Announced before: ${said.map(({ title }) => title).join(' / ')}.` : ''}`;
  })
  .join('\n')}
</labs>
Today is ${dayOf(to)}. Write ${count} such notes from the ${days} ${days === 1 ? 'day' : 'days'} since ${dayOf(from)}. days_ago: 0 for today, at most ${days}.`
  });

  const told = news
    .slice(0, count + 2)
    .flatMap((note) => {
      const speaker = all.find(({ lab }) => lab.name === note.lab);
      const title = oneLine(note.title).slice(0, 140);
      const post = note.post.trim();
      if (!speaker || !title || !post) return [];
      // During the office hours of the American coast, on which most of them sit.
      const at = new Date(to - clamp(note.days_ago, 0, days) * DAY).setUTCHours(
        15 + chaos.float(0, 7),
        41 * chaos.float(0, 1)
      );
      return [
        {
          ...speaker,
          title,
          post,
          facts: note.facts.trim(),
          weight: clamp(note.weight, 0, 1),
          at: clamp(at, from, to)
        }
      ];
    })
    .sort((a, b) => a.at - b.at);
  doings.set((s) => {
    s.said = [...s.said, ...told.map(({ lab, title, at }) => ({ labId: lab.id, title, at }))].slice(-60);
  });
  const paged = new Set(told.toSorted((a, b) => b.weight - a.weight).slice(0, PAGES));
  for (const one of told) {
    const { lab, org, title, post, facts, weight, at } = one;
    const host = findOrg(lab.xHandle ?? lab.name)?.domain;
    record({ text: `${org.name}: ${title}`, who: [org.id], public: true, weight: 0.12 + weight * 0.2, at });
    // The page first: the post links to it, as they all do.
    const page =
      paged.has(one) && host
        ? await tryService('sites')
            ?.announce({ host, byId: org.id, brief: `${title}.\n${facts}`, at })
            .catch(() => null)
        : undefined;
    tryService('social')?.postAs({
      actorId: org.id,
      text: post,
      url: page?.url,
      at,
      importance: 0.1 + weight * 0.4
    });
  }
}

let busy = false;
let nextTry = 0;

/** Asks when enough days have passed. After a skip it covers all of them at once. */
export async function catchUpWithLabs(now: Ms = clock.now()): Promise<void> {
  const { startedAt } = race.get();
  if (busy || !startedAt || skipping() || Date.now() < nextTry || !brainAvailable('react')) return;
  // What the labs really say is mirrored. Only the days that are ahead of the real calendar are empty.
  const from = Math.max(doings.get().until || startedAt, now - LOOKS_BACK, Date.now());
  if (now - from < EVERY) return;
  busy = true;
  // However fast the clock runs, nobody pays for this more often than that.
  nextTry = Date.now() + 10 * 60_000;
  try {
    await lately(from, now);
    doings.set((s) => void (s.until = now));
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  } finally {
    busy = false;
  }
}
