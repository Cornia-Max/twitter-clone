import { clock, DAY } from '@/kernel/clock';
import { mail, sms } from '@/world/comms';
import { cabinet, conversation, knowledge } from '@/world/helper/facts';
import { checked } from '@/world/helper/answers';
import { letDeputies, placeOf, placesOpen, readTalk, whenArrived } from '@/world/helper/state';
import { APP_ID } from '@/world/helper/steps';
import { addSource, isTaken, moreAreas } from './registry';
import { arrived } from './look';
import { HOME, pathOf } from './notice';
import { askFor, autopilot, running } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { HelperApp, Talk } from '@/world/helper/types';
import type { Act, Area, Ask, Matter, Pilot } from './types';

/* Conversations: whoever wrote and got no answer yet. Reading and sending is what the player's assistant uses too. */

const RECENT = 4 * DAY;
const MOST = 10;

/** What was waiting when it was turned on: people who wrote in the last days and got no answer. */
function waiting(): { app: HelperApp; ref: string }[] {
  const since = clock.now() - RECENT;
  const threads = new Map<Id, boolean>();
  for (const m of [...mail.get().items].sort((a, b) => b.at - a.at)) {
    if (m.at < since) break;
    if (m.folder === 'drafts' || m.folder === 'trash' || threads.has(m.threadId)) continue;
    threads.set(m.threadId, m.folder === 'inbox' && m.provenance !== 'player' && m.provenance !== 'system');
  }
  const numbers = new Map<string, boolean>();
  for (const m of [...sms.get().messages].reverse()) {
    if (m.at < since) break;
    if (!numbers.has(m.thread)) numbers.set(m.thread, m.direction === 'in' && !!m.actorId);
  }
  const open = <T>(all: Map<T, boolean>): T[] => [...all].filter(([, is]) => is).map(([key]) => key);
  return [
    ...open(threads).map((ref) => ({ app: 'gmail' as const, ref })),
    ...open(numbers).map((ref) => ({ app: 'messages' as const, ref }))
  ];
}

/** With several companies a mail belongs to the one it names, otherwise to the one that was there first. */
function belongs(pilot: Pilot, talk: Talk): boolean {
  // The mailbox of a company belongs to that company, also when no deputy decides there.
  if (talk.companyId) return talk.companyId === pilot.companyId;
  const all = running();
  if (all.length < 2) return true;
  const text = [talk.subject, ...talk.lines.slice(-4).map(({ text }) => text)].join('\n').toLowerCase();
  const named = all.find(({ name }) => text.includes(name.toLowerCase()));
  return (named ?? all[0]).companyId === pilot.companyId;
}

const theirsIn = ({ lines }: Talk): string =>
  lines
    .slice(lines.findLastIndex(({ mine }) => mine) + 1)
    .map(({ text }) => text)
    .join('\n');

const same = (text: string): string => text.replace(/\W+/g, ' ').trim().toLowerCase().slice(0, 80);
/** The question to the player about it, as long as the last word there is only that an answer comes. */
function heldIn({ app, ref, lines }: Talk): Ask | undefined {
  const last = lines.at(-1);
  const ask = last?.mine ? askFor(`talk:${app}:${ref}`) : undefined;
  return ask?.held && same(last!.text).includes(same(ask.held)) ? ask : undefined;
}

/** One conversation as something to decide. Undefined when nobody waits for an answer. */
export function talkMatter(talk: Talk, area: Area = 'mail'): Matter | undefined {
  const last = talk.lines.at(-1);
  const held = heldIn(talk);
  if (!last || (last.mine && !held) || talk.closed) return undefined;
  const { app, ref } = talk;
  const known = knowledge(talk)
    .replace(/<me>[\s\S]*?<\/me>\n?/, '')
    .replace(/^Now: .*\n?/, '');
  const papers = talk.papers ? cabinet(talk) : '';
  const answer: Act = {
    id: 'answer',
    area,
    says: true,
    what: `sends your answer, written in "text". ${talk.place}${talk.maxLength ? ` At most ${talk.maxLength} characters.` : ''}${talk.open ? ' Anybody can read it.' : ''}${talk.papers ? ' Ids of papers that go along in "papers".' : ''}`,
    fit: (input, facts) => {
      const one = checked(talk, { text: input.text ?? '', means: null, papers: input.papers ?? [] }, '', {
        known: `${facts}\n${papers}`
      });
      return { ...input, text: one.text, papers: one.papers };
    },
    run: async (input, on) => {
      if (!input.text?.trim()) throw new Error('There was nothing to send.');
      const began = clock.now();
      if (!on()) throw new Error('Called off.');
      const problem = await placeOf(app)?.send(ref, input.text, input.papers ?? []);
      if (problem) throw new Error(problem);
      const sent =
        app === 'gmail'
          ? mail
              .get()
              .items.filter(
                (m) => m.threadId === ref && m.provenance === 'player' && m.sendAt && m.at >= began
              )
              .sort((a, b) => b.at - a.at)[0]
          : undefined;
      return { undo: sent && { kind: 'mail', ref: sent.id, until: sent.sendAt } };
    }
  };
  const steps: Act[] = (talk.steps ?? [])
    .filter(({ id }) => id === 'spam' || id === 'block')
    .map((step) => ({
      id: step.id,
      area,
      still: true,
      what: step.what,
      run: async () => ({ text: await step.run({}) })
    }));
  return {
    id: `talk:${app}:${ref}`,
    area,
    title: talk.subject ? `${talk.with}: ${talk.subject}` : talk.with,
    actorId: talk.actorId,
    address: talk.address,
    at: last.at,
    stamp: held?.stamp ?? talk.stamp,
    facts: [known, conversation(talk)].filter(Boolean).join('\n'),
    papers: papers || undefined,
    theirs: theirsIn(held ? { ...talk, lines: talk.lines.slice(0, -1) } : talk),
    warning: talk.warning,
    app: APP_ID[app],
    path: placeOf(app)?.path(ref) ?? '/',
    acts: [answer, ...steps]
  };
}

const areaOf = (app: HelperApp): Area => (app === 'x' ? 'customers' : app === 'console' ? 'desk' : 'mail');

/** The autopilot that answers this conversation as long as it is on. Then "Answer for me" leaves it alone. */
export const coversTalk = (talk: Talk): Pilot | undefined =>
  talk.closed || talk.ref === 'new' || /^(?:draft:|post)/.test(talk.ref)
    ? undefined
    : running().find((pilot) => {
        if (!belongs(pilot, talk)) return false;
        const id = `talk:${talk.app}:${talk.ref}`;
        const of = [id, `firm:${id}`, talk.actorId];
        if (pilot.mine.some((one) => of.includes(one.id))) return false;
        if (isTaken(talk.app, talk.ref)) return pilot.areas.hiring !== 'off';
        const area = areaOf(talk.app);
        if (pilot.areas[area] !== 'off') return true;
        const { actorId, address, app, ref } = talk;
        const matter: Matter = {
          ...{ id, area, actorId, address, title: talk.with, at: 0, stamp: talk.stamp, facts: '' },
          ...{ theirs: theirsIn(talk), app: APP_ID[app], path: placeOf(app)?.path(ref) ?? '/', acts: [] }
        };
        return moreAreas(pilot, matter).some((one) => pilot.areas[one] !== 'off');
      });

async function list(pilot: Pilot): Promise<Matter[]> {
  const { talks, asks } = autopilot.get();
  const refs = new Map<string, { app: HelperApp; ref: string }>();
  for (const one of waiting()) refs.set(`${one.app}:${one.ref}`, one);
  for (const [app, place] of placesOpen())
    for (const ref of place.waiting?.(clock.now() - RECENT) ?? []) refs.set(`${app}:${ref}`, { app, ref });
  const held = asks.filter((a) => a.held && clock.now() - a.at < 2 * RECENT).map((a) => a.matter.slice(5));
  for (const key of [...Object.keys(talks), ...held]) {
    const at = key.indexOf(':');
    refs.set(key, { app: key.slice(0, at) as HelperApp, ref: key.slice(at + 1) });
  }
  const found: Matter[] = [];
  for (const { app, ref } of refs.values()) {
    // Staff belongs to its company. "Answer for me" keeps still wherever this one answers, see coversTalk().
    if (app === 'console' || isTaken(app, ref)) continue;
    const talk = await readTalk(app, ref);
    const matter = talk && belongs(pilot, talk) && talkMatter(talk, areaOf(app));
    if (matter) found.push(matter);
  }
  return found.sort((a, b) => b.at - a.at).slice(0, MOST * 3);
}

export const startTalks = (): Unsubscribe[] => [
  letDeputies({
    answers: (talk) => {
      const pilot = coversTalk(talk);
      return pilot && { name: pilot.name, app: HOME, path: pathOf(pilot.companyId) };
    },
    changed: (told) => autopilot.subscribe(({ pilots }, before) => pilots !== before.pilots && told())
  }),
  addSource({ id: 'talk', list }),
  whenArrived((app, ref) => {
    if (!running().length) return;
    autopilot.set((s) => void (s.talks[`${app}:${ref}`] = clock.now()));
    arrived();
  })
];
