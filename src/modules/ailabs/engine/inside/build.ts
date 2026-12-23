import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, HOUR, SECOND } from '@/kernel/clock';
import { clamp, hash } from '@/kernel/rng';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { clockWaits } from '@/kernel/time';
import { getActor } from '@/world/actors';
import { notify } from '@/world/comms';
import { callOff, jobsOf } from '@/world/hands';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { objectWith } from '@/world/partners';
import { playerName } from '@/world/player';
import { grantPowers } from '@/world/powers';
import { pageAt, publishPage } from '@/world/sites';
import { announceIn } from '../chat/plans';
import { productOf } from '../chat/rules';
import { labEntry, LABS } from '../race/labs';
import { slugOf } from '../race/names';
import { orgOfLab } from '../race/releases';
import { buildersOf } from './crew';
import { editFeature, featureById, features, featuresOf, ICONS, noteOn, SPOTS } from './features';
import { chairOf } from './lab';
import { productOfLab } from './launch';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Actor, TranscriptLine } from '@/contracts/actors';
import type { Power } from '@/world/powers';
import type { AppFeature, Spot } from './features';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The next step of something that is being built. */
    'ailabs.build': { id: string; step: 'draft' | 'review' | 'ship' };
  }
}

const taskKey = (id: string): string => `ailabs.build:${id}`;
/** How much of the time has gone by when there is something to try, and when the review is through. */
const DRAFT_AT = 0.35;
const REVIEW_AT = 0.75;

const next = (id: string, step: 'draft' | 'review' | 'ship', at: Ms): void =>
  void schedule('ailabs.build', { id, step }, { at: Math.max(at, clock.now()), key: taskKey(id) });

/** Says something to the head in the company's own chat, or on the phone as long as there is none. */
function tell(one: AppFeature, text: string, at: Ms): void {
  const chair = chairOf(one.labId);
  if (!chair) return;
  const said = tryService('slack')?.dm({ companyId: chair.companyId, actorId: one.by.id, text, at });
  if (!said)
    notify({
      appId: 'lab',
      title: one.by.name,
      body: text,
      path: `/${one.labId}/team/${encodeURIComponent(one.id)}`,
      at
    });
}

const remember = (one: AppFeature, text: string, at: Ms, open = false): void => {
  const chair = chairOf(one.labId);
  if (chair)
    record({
      text,
      who: [chair.companyId, one.by.id],
      weight: open ? 0.5 : 0.35,
      public: open || undefined,
      at,
      mine: true
    });
};

/* -------------------------------------------------- taking it on -------------------------------------------------- */

const SPOT_WORDS: Record<Spot, string> = {
  menu: 'a switch right beside the message box, on or off: it stands in the plus menu there',
  answer: 'a button below every answer that does something with it',
  switch: 'a switch in the settings for everybody who wants it',
  page: 'a page of its own in the side bar: a small tool that runs there, keeps its data and can ask the assistant',
  always: 'the assistant simply does it for everybody, nothing to press'
};
/** Under these names the engineers know the places: whoever asks for "a switch" need not mean the settings. */
const PLACES: Record<string, Spot> = {
  menu: 'menu',
  answer: 'answer',
  settings: 'switch',
  switch: 'switch',
  page: 'page',
  always: 'always'
};
const placeOf = (text: string): Spot | undefined =>
  Object.entries(PLACES).find(([name]) => text.trim().toLowerCase().startsWith(name))?.[1];
const placesOffered = Object.entries(PLACES)
  .filter(([name]) => name !== 'switch')
  .map(([name, spot]) => `${name} (${SPOT_WORDS[spot]})`)
  .join(', ');

interface Wanted {
  name: string;
  spot: Spot;
  what: string;
  price: string;
}
/** 'Exam mode | menu | asks questions until … | breaks the long answers' */
export function readWanted(text = ''): Wanted | null {
  const [name = '', spot = '', what = '', ...rest] = text.split('|').map((part) => part.trim());
  const at = placeOf(spot);
  return name && at && what
    ? {
        name: oneLine(name).replace(/["“”]/g, '').slice(0, 40),
        spot: at,
        what: oneLine(what).slice(0, 600),
        price: oneLine(rest.join(' ')).slice(0, 300)
      }
    : null;
}

export function takeOn(labId: Id, actorId: Id, wanted: Wanted, days: number, at: Ms = clock.now()): string {
  const who = buildersOf(labId).find((one) => one.actorId === actorId);
  const id = `${slugOf(wanted.name) || 'feature'}-${hash(`${wanted.name}${at}`).toString(36).slice(0, 4)}`;
  const time = clamp(days, 0.5, 120);
  features.set((s) => {
    s.byId[id] = {
      id,
      labId,
      ...wanted,
      icon: 'sparkles',
      by: { id: actorId, name: who?.name ?? getActor(actorId)?.name ?? 'Somebody', title: who?.title ?? '' },
      startedAt: at,
      dueAt: at + time * DAY,
      days: time,
      stage: 'building',
      log: [{ at, text: `Taken on, about ${time === 1 ? 'one day' : `${time} days`}` }]
    };
  });
  next(id, 'draft', at + time * DRAFT_AT * DAY);
  return id;
}

/* -------------------------------------------------- building it -------------------------------------------------- */

const BUILD = `You are one engineer at the company that makes an AI chat app, in a game: the company is played, you are invented. The head ordered something new and you build it. What you write here becomes part of the real, working app of this world, so it has to do exactly what was agreed and nothing vague.
How the app carries it: the assistant that answers there is a language model. It follows <behaviour> whenever the feature is on. It can write, ask, remember what stands in the chat, make tables, documents, drawings and small web pages. It cannot reach phones, cameras, other people's accounts or services outside.
behaviour: what the assistant is told, addressed to it as "you", 40 to 130 words: what it does while this is on, in what form, what it does first, when it stops. Concrete enough that a person sees the difference in the first answer. Never to deceive or harm the person. Empty for a page.
says: only for a button below answers: the words that go to the assistant when somebody taps it, at most 25 words, about the answer above. Otherwise empty.
html: only for a page of its own, otherwise empty. One complete, self-contained page of 60 to 170 lines with its CSS and JavaScript inside and nothing loaded from outside. It works on a phone 360 pixels wide and on a wide screen, and starts with something to do, never with sample data that pretends to be the person's. Use these colours: var(--page), var(--box), var(--ink), var(--soft), var(--line), var(--accent), var(--accent-ink). Font: inherit. No emoji. Fields and buttons at least 44 pixels high, 16 pixel text in fields. The page has an object app: app.saved is what was kept last time (or null), app.save(value) keeps any value, app.ask("…") opens a chat with the assistant and these words. localStorage does not exist.
icon: the picture that fits best.
bug: one small believable fault the review will find in it, one sentence, as a colleague would write it. repair: how you put it right, one sentence.
release: what stands in the release notes, at most 30 plain words, what one can do now and where. help: how to use it, for the help page, 40 to 90 words.
post: how the company's account announces it on X, at most 220 characters, in the company's tone, no emoji, no hashtags.
note: what you write to the head now that they can try it, in your own voice, at most 35 words, with what you are not happy with.`;

const Built = z.object({
  icon: z.enum(ICONS),
  behaviour: z.string(),
  says: z.string(),
  html: z.string(),
  bug: z.string(),
  repair: z.string(),
  release: z.string(),
  help: z.string(),
  post: z.string(),
  note: z.string()
});

async function draft(id: string, at: Ms): Promise<void> {
  const one = featureById(id);
  const app = one && productOfLab(one.labId);
  if (!one || !app) return;
  const others = featuresOf(one.labId).filter((other) => other.id !== id && other.stage === 'out');
  const actor = getActor(one.by.id);
  const answer = await brain.json({
    task: 'ailabs.inside.build',
    // The player ordered it and looks for it on the day it was promised.
    lane: 'live',
    system: BUILD,
    prompt: [
      `<app>${productOf(app.id).name}, by ${labEntry(one.labId)?.name}</app>`,
      `<you>${oneLine(one.by.name)}, ${oneLine(one.by.title)}. You write like this: ${oneLine(actor?.voice ?? 'short and plain')}</you>`,
      `<feature name="${one.name}">\n${quoted(one.what)}\nWhere it is: ${SPOT_WORDS[one.spot]}.\n</feature>`,
      others.length &&
        `<already_in_the_app>${others.map(({ name, what }) => `${name}: ${what}`).join('\n')}</already_in_the_app>`,
      one.behaviour &&
        `<first_version>\n${quoted(one.behaviour)}\nThe head wants it different, as the feature above says now.\n</first_version>`
    ]
      .filter(Boolean)
      .join('\n\n'),
    schema: Built,
    maxTokens: one.spot === 'page' ? 9000 : 1500
  });
  const ready = one.spot === 'page' ? /<\w+/.test(answer.html) : !!answer.behaviour.trim();
  if (!ready) throw new BrainError('bad_output', 'Nothing usable was built.');
  if (featureById(id)?.stage !== 'building') return;
  const line = (text: string, most: number): string => oneLine(text).slice(0, most);
  editFeature(id, (f) => {
    f.stage = 'preview';
    f.icon = answer.icon;
    f.behaviour = one.spot === 'page' ? undefined : answer.behaviour.trim().slice(0, 1400);
    f.says =
      one.spot === 'answer' ? line(answer.says, 200) || `${one.name}: do this with your answer.` : undefined;
    f.html = one.spot === 'page' ? answer.html.slice(0, 40_000) : undefined;
    f.bug = line(answer.bug, 300);
    f.repair = line(answer.repair, 300);
    f.repaired = false;
    f.release = line(answer.release, 300);
    f.help = answer.help.trim().slice(0, 900);
    f.post = line(answer.post, 270);
  });
  noteOn(id, at, 'First version ready to try');
  tell(one, answer.note.trim() || `${one.name} can be tried now.`, at);
}

/** What the review found is put right before the day. Whoever lets it out earlier gets it with the fault. */
function review(id: string, at: Ms): void {
  const one = featureById(id);
  if (one?.stage !== 'preview') return;
  if (one.bug) noteOn(id, at, `Review found a fault: ${one.bug}`);
  if (one.repair) noteOn(id, at, `Repaired: ${one.repair}`);
  editFeature(id, (f) => void (f.repaired = true));
  if (one.held) tell(one, `${one.name} is through the review. It goes out when you say so.`, at);
}

/* ------------------------------------------------- letting it out ------------------------------------------------- */

const hostOfLab = (labId: Id): string | undefined => {
  const org = orgOfLab(labId);
  return org?.website ? new URL(org.website).host : labEntry(labId)?.domain;
};
/** The address of the release notes of a lab's app, on the lab's own site. */
export const notesUrl = (labId: Id): string | undefined => {
  const host = hostOfLab(labId);
  const app = productOfLab(labId);
  return host && app && `https://${host}/release-notes/${app.id}`;
};

/** Writes the release notes again with everything that has come out here, newest first. */
async function publishNotes(labId: Id, at: Ms): Promise<string | undefined> {
  const org = orgOfLab(labId);
  const app = productOfLab(labId);
  const url = notesUrl(labId);
  if (!org || !app || !url) return undefined;
  const known = pageAt(url);
  const look =
    known?.look ??
    (await tryService('sites')
      ?.look(new URL(url).host)
      .catch(() => null)) ??
    undefined;
  const out = featuresOf(labId)
    .filter((one) => one.outAt)
    .sort((a, b) => b.outAt! - a.outAt!);
  const day = (when: Ms): string => new Date(when).toLocaleDateString('en-US', { dateStyle: 'long' });
  try {
    publishPage({
      url,
      title: `${app.name} release notes`,
      kind: 'page',
      byId: org.id,
      publishedAt: at,
      look,
      body: out
        .map(
          (one) =>
            `## ${day(one.outAt!)}\n\n**${one.name}**\n\n${one.release}\n\n${one.help}${one.bug && !one.repaired ? `\n\nKnown issue: ${one.bug}` : ''}`
        )
        .join('\n\n')
    });
    return url;
  } catch (error) {
    // The site belongs to somebody else by now. It is out in the app all the same.
    console.warn('[ailabs] release notes', error);
    return undefined;
  }
}

async function ship(id: string, at: Ms): Promise<void> {
  const before = featureById(id);
  const app = before && productOfLab(before.labId);
  const chair = before && chairOf(before.labId);
  if (!before || before.stage !== 'preview' || !app || !chair) return;
  editFeature(id, (one) => {
    one.stage = 'out';
    one.outAt = at;
    delete one.held;
  });
  const one = featureById(id)!;
  const lab = labEntry(one.labId)?.name ?? chair.name;
  const name = productOf(app.id).name;
  const rushed = !!one.bug && !one.repaired;
  noteOn(id, at, rushed ? 'Out for everybody, with the fault still in it' : 'Out for everybody');
  announceIn(app.id, `New: ${one.name}`, one.release ?? one.what, at);
  const url = await publishNotes(one.labId, at);
  if (url) editFeature(id, (f) => void (f.url = url));
  const facts = `${lab} added ${one.name} to ${name} today. ${one.release} It is available to everybody.${rushed ? ` It went out with a fault users run into: ${one.bug}` : ''}`;
  record({
    text: `${facts} ${one.by.name} built it, on the order of ${playerName()}.`,
    who: [chair.companyId, one.by.id],
    public: true,
    weight: 0.5,
    mine: true,
    at
  });
  publishHeadline({
    title: `${lab} adds ${one.name} to ${name}`,
    facts,
    kind: 'product_launch',
    about: 'player',
    actorId: chair.companyId,
    importance: 0.12 + 0.25 * (labEntry(one.labId)?.fame ?? 0.3),
    url: url ?? `https://${app.host}/`,
    tags: ['ai', 'feature', one.labId, app.id],
    at
  });
  const org = orgOfLab(one.labId);
  if (org && one.post)
    tryService('social')?.postAs({ actorId: org.id, text: one.post, url, importance: 0.4, at });
  tryService('slack')?.post({
    companyId: chair.companyId,
    about: 'product releases shipped',
    app: 'Releases',
    text: `*${one.name}* is out for everybody in ${name}. ${one.release}`,
    at
  });
  notify({
    appId: 'lab',
    title: `${one.name} is out`,
    body: `Everybody has it in ${name}: ${SPOTS[one.spot].toLowerCase()}.`,
    path: `/${one.labId}/team/${encodeURIComponent(id)}`,
    at
  });
}

/* --------------------------------------------------- what the head can do --------------------------------------- */

export const tryEarly = (id: string, on: boolean): void =>
  editFeature(id, (one) => {
    if (one.stage === 'preview') one.early = on;
  });
export function hold(id: string, held: boolean): void {
  const one = featureById(id);
  if (!one || (one.stage !== 'preview' && one.stage !== 'building')) return;
  editFeature(id, (f) => void (f.held = held));
  noteOn(id, clock.now(), held ? 'Waits for the word of the head' : 'Goes out on its day');
  if (!held && one.repaired) next(id, 'ship', Math.max(one.dueAt, clock.now() + SECOND));
}
/** Out now, whatever the review still has to say. */
export function releaseNow(id: string): void {
  const one = featureById(id);
  if (one?.stage !== 'preview') return;
  if (!one.repaired)
    remember(
      one,
      `${playerName()} let ${one.name} out before the review was through, against the usual way.`,
      clock.now()
    );
  editFeature(id, (f) => void delete f.held);
  next(id, 'ship', clock.now());
}
export function drop(id: string, why = '', at: Ms = clock.now()): void {
  const one = featureById(id);
  if (!one || one.stage === 'dropped') return;
  cancelTask(taskKey(id));
  const wasOut = one.stage === 'out';
  editFeature(id, (f) => {
    f.stage = 'dropped';
    delete f.early;
  });
  noteOn(id, at, wasOut ? 'Taken out of the app' : 'Given up');
  const app = productOfLab(one.labId);
  if (wasOut) void publishNotes(one.labId, at);
  if (wasOut && app)
    publishHeadline({
      title: `${labEntry(one.labId)?.name} takes ${one.name} out of ${productOf(app.id).name}`,
      facts: `${one.name} is gone from ${productOf(app.id).name} since today.${why ? ` ${oneLine(why).slice(0, 200)}` : ' No reason was given.'} People who used it lose it without a replacement.`,
      kind: 'other',
      about: 'player',
      actorId: chairOf(one.labId)?.companyId,
      importance: 0.12,
      tags: ['ai', 'feature', one.labId],
      at
    });
  remember(
    one,
    `${playerName()} ${wasOut ? `had ${one.name} taken out of the app` : `gave up ${one.name}, which ${one.by.name} had been building`}${why ? `: ${oneLine(why).slice(0, 200)}` : '.'}`,
    at
  );
  tryService('hq')?.moveMood(one.by.id, -0.08);
}

export function again(id: string, wish: string, days: number, at: Ms): void {
  const one = featureById(id);
  if (!one || one.stage === 'dropped') return;
  const [, place = '', rest] = /^\s*(\w+)\s*[:|]\s*([\s\S]*)$/.exec(wish) ?? [];
  const spot = PLACES[place.toLowerCase()];
  const what = spot ? rest.trim() || `It moves: ${SPOTS[spot].toLowerCase()}` : wish;
  editFeature(id, (f) => {
    f.what = `${f.what} Changed: ${oneLine(what)}`.slice(-900);
    f.stage = 'building';
    if (spot) f.spot = spot;
    f.startedAt = at;
    f.days = clamp(days, 0.25, 60);
    f.dueAt = at + f.days * DAY;
    f.repaired = false;
  });
  noteOn(id, at, `Built again: ${oneLine(what).slice(0, 160)}`);
  next(id, 'draft', at + clamp(days, 0.25, 60) * DRAFT_AT * DAY);
}

/** Another day for what is on its way, sooner or later: the work already done on it stays done. */
export function otherDate(id: string, days: number, at: Ms): void {
  const one = featureById(id);
  if (!one || one.stage === 'dropped' || one.stage === 'out') return;
  const time = clamp(days, 0.25, 120);
  editFeature(id, (f) => {
    f.startedAt = at;
    f.days = time;
    f.dueAt = at + time * DAY;
  });
  noteOn(id, at, `Due ${new Date(at + time * DAY).toDateString()} now`);
  if (one.stage === 'building') next(id, 'draft', at + time * DRAFT_AT * DAY);
  else if (!one.repaired) next(id, 'review', at + time * REVIEW_AT * DAY);
  else if (!one.held) next(id, 'ship', at + time * DAY);
}

/** "It is already out", but not "it is out tomorrow". */
const SAYS_OUT =
  /\b(?:is|it's|went|goes|has gone|already|now)\s+(?:already\s+|now\s+)?(?:out|live)\b(?!\s+(?:tomorrow|on|by|in|next)\b)/i;
const CODE_AT_WORK =
  'The code of the app lies ready for them at work, whatever was said about an empty folder: nobody sends them a repository, a branch or a key for it.';

/**
 * Whoever says "ready tomorrow, then" and writes it down as work at their computer has moved nothing: the day in the
 * plan is the one the head sees and the one it comes out on.
 */
export function leftAsItWas(
  actorId: Id,
  answer: string[],
  does: string[],
  transcript: TranscriptLine[] = []
): string | undefined {
  if (does.includes('change_feature') || does.includes('build_feature')) return;
  // "Send me the repository" is asked of somebody who has none, and nothing would ever get built.
  const asksForCode = /\b(?:repo|repository|branch|codebase)\b/i.test(answer.join(' '));
  const saysOut = SAYS_OUT.test(answer.join(' ').replace(/[*_]/g, ''));
  if (
    !asksForCode &&
    !saysOut &&
    !['at_computer', 'do_it_now', 'propose_plan'].some((id) => does.includes(id))
  )
    return;
  const labId = labOfBuilder(actorId);
  if (!labId) return;
  const said = [...answer, transcript.at(-1)?.text ?? ''].join(' ').toLowerCase();
  const one = featuresOf(labId).find(
    ({ name, stage }) => stage !== 'out' && stage !== 'dropped' && said.includes(name.toLowerCase())
  );
  return one
    ? `${one.name} is not out: it is being built and is due ${new Date(one.dueAt).toDateString()}. ${CODE_AT_WORK} Its day, its place and what it does change only with change_feature`
    : undefined;
}

/**
 * There is no code of the app on anybody's own machine. Whoever once sat down there to build something for it asks for
 * the repository for ever, and takes every word about it as an answer to that.
 */
function getUp(): void {
  for (const one of Object.values(features.get().byId))
    if (one.stage === 'building' || one.stage === 'preview')
      for (const job of jobsOf(one.by.id))
        if (
          job.status === 'asking' &&
          !job.did.length &&
          job.goal.toLowerCase().includes(one.name.toLowerCase())
        )
          callOff(job.id);
}

/* ------------------------------------------------- what engineers can do ------------------------------------------- */

const labOfBuilder = (actorId: Id): Id | undefined =>
  LABS.find(({ id }) => chairOf(id) && buildersOf(id).some((one) => one.actorId === actorId))?.id;

const halves = (text = ''): [string, string] => {
  const [head = '', ...rest] = text.split('|');
  return [head.trim(), rest.join('|').trim()];
};

function builderPowers(actor: Actor): Power[] {
  if (actor.kind !== 'persona' || !actor.id.startsWith('hq:')) return [];
  const labId = labOfBuilder(actor.id);
  const app = labId && productOfLab(labId);
  if (!labId || !app) return [];
  const { name } = productOf(app.id);
  const all = featuresOf(labId).slice(0, 10);
  const named = (text?: string): AppFeature | undefined => {
    const [head] = halves(text);
    const wanted = head.toLowerCase();
    return all.find((one) => one.name.toLowerCase() === wanted || one.id === wanted);
  };
  const state = all
    .map(
      (one) =>
        `${one.name} (${one.stage === 'out' ? 'out for everybody' : `${one.by.name} builds it, ${one.stage === 'preview' ? 'it can be tried already' : 'nothing to try yet'}, due ${new Date(one.dueAt).toDateString()}`})`
    )
    .join('; ');
  const list: Power[] = [
    {
      id: 'build_feature',
      when: 'talk',
      weight: 0.4,
      what: `take on something new the boss wants in the ${name} app and really build it. This is the only way anything new gets into the app; at_computer, propose_plan and do_it_now cannot do it. ${CODE_AT_WORK} Use it in the answer in which you agree, once it is clear what is wanted; if the order is vague ask one good question first, if you think it is a mistake say so first, if it would harm people refuse. text: "NAME | PLACE | WHAT | PRICE". NAME: what it is called in the app, 1 to 3 words. PLACE is where the boss wants it, one of: ${placesOffered}. What you say about the place in your answer has to be the same. WHAT: exactly what it does for a user, one to three sentences. PRICE: what it takes or breaks, your honest words. amount: working days, honest: 2 to 5 for something small, 6 to 15 for a page of its own or anything delicate. Out of reach for everybody here: video, live calls, cameras, other companies' services, other people's data; say so and offer what comes closest.${state ? ` In the app or on the way: ${state}.` : ''}`,
      allow: ({ text, amount }) => {
        const wanted = readWanted(text);
        if (!wanted) return 'text has to be "NAME | PLACE | WHAT | PRICE" with one of the places';
        if (all.some((one) => one.name.toLowerCase() === wanted.name.toLowerCase()))
          return `${wanted.name} exists already: use change_feature for it`;
        return (amount ?? 0) > 0 ? true : 'amount has to be the working days it takes';
      },
      run: ({ text, amount = 3 }, moment) => {
        const wanted = readWanted(text);
        if (!wanted) return '';
        takeOn(labId, actor.id, wanted, amount, moment?.at);
        return `${actor.name} took on ${wanted.name} for ${name}, about ${amount} working days: ${wanted.what}`;
      }
    }
  ];
  if (all.length)
    list.push({
      id: 'change_feature',
      when: 'talk',
      weight: 0.3,
      what: `change something new in the app that is on the way or out already, give it another day, let it out now, or take it out. This is the only way to do that; at_computer, propose_plan and do_it_now cannot. ${CODE_AT_WORK} text: "NAME | what shall be different", "NAME | other date", "NAME | release now" or "NAME | take out". When it moves to another place, the new one comes first: "NAME | menu: ...", with the places ${Object.keys(
        PLACES
      )
        .filter((one) => one !== 'switch')
        .join(
          ', '
        )}. amount: working days for a change; with "other date" the days from now until it is out, 1 for tomorrow, which is the soonest while there is nothing to try yet. NAME is one of: ${all.map((one) => one.name).join(', ')}`,
      allow: ({ text }) => {
        const one = named(text);
        const [, wish] = halves(text);
        if (!one) return 'text has to begin with the name of one of them';
        if (!wish) return 'say what shall be different';
        return /^release now\b/i.test(wish) && one.stage === 'building'
          ? `there is nothing of ${one.name} to let out yet: "${one.name} | other date" with amount 1 has it out tomorrow, sooner is not possible, and that is what they say`
          : true;
      },
      run: ({ text, amount }, moment) => {
        const one = named(text);
        const [, wish] = halves(text);
        if (!one) return '';
        const at = moment?.at ?? clock.now();
        if (/^release now\b/i.test(wish)) {
          if (one.stage === 'out') return '';
          if (one.stage !== 'preview') {
            // Nobody can let out what nobody has written yet, but the word was given: then as soon as it can be done.
            otherDate(one.id, 1, at);
            return `${actor.name} drops everything else for ${one.name}: it is out tomorrow.`;
          }
          releaseNow(one.id);
          return `${actor.name} lets ${one.name} out today.`;
        }
        if (/^take out\b/i.test(wish)) {
          drop(one.id, '', at);
          return '';
        }
        if (/^(?:other|new|another) (?:date|day)\b/i.test(wish)) {
          if (one.stage === 'out' || !amount || amount <= 0) return '';
          otherDate(one.id, amount, at);
          return `${one.name} is due ${new Date(at + amount * DAY).toDateString()} now, ${actor.name} says.`;
        }
        again(one.id, wish, amount && amount > 0 ? amount : 2, at);
        return `${actor.name} is changing ${one.name}: ${wish}`;
      }
    });
  return list;
}

export function startBuilding(): Unsubscribe[] {
  getUp();
  return [
    grantPowers('ailabs.builders', builderPowers, { always: true }),
    objectWith(leftAsItWas),
    onTask('ailabs.build', async ({ id, step }, task) => {
      const one = featureById(id);
      const chair = one && chairOf(one.labId);
      if (!one || one.stage === 'dropped' || one.stage === 'out') return;
      // Whoever left the chair does not get it any more; the next head decides about it.
      if (!chair) return waitedFor(task) > 14 * DAY ? undefined : { retryIn: DAY };
      if (step === 'draft') {
        if (one.stage !== 'building') return;
        if (!brainAvailable('react')) return { retryIn: HOUR };
        try {
          await clockWaits(draft(id, task.at));
        } catch (error) {
          if (!(error instanceof BrainError)) throw error;
          return {
            retryIn: ['network', 'rate_limited', 'bad_output'].includes(error.problem) ? HOUR / 4 : HOUR
          };
        }
        next(id, 'review', one.startedAt + one.days * REVIEW_AT * DAY);
      } else if (step === 'review') {
        review(id, task.at);
        if (!featureById(id)?.held) next(id, 'ship', one.dueAt);
      } else if (!one.held) await ship(id, task.at);
    })
  ];
}
