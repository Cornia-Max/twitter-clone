import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { skipping } from '@/kernel/time';
import { customers, fileOf } from './account-desk/files';
import { describeFile } from './account-desk/work';
import { actors, noteAbout, rememberActor } from './actors';
import { agreementsWith } from './agreements';
import { inHomeTime, worldBrief } from './brief';
import { mail, sms } from './comms';
import { activeEmployees, currentCompany } from './company';
import { customerDesk } from './desks';
import { localTime, orgActor, orgOf, orgsIn, zoneOf } from './orgs';
import { persona } from './personas';
import { cameByNumber, howTheyKnowPhone, inTheirBooks, publicNumber } from './phone-number';
import { getPlayer, playerName } from './player';
import {
  atHome,
  homeZone,
  inTheNews,
  leading,
  newsAbout,
  planWith,
  ringPlayer,
  writtenBefore
} from './ringing';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/*
 * Who picks up the phone today. In every conversation somebody can decide to ring, but a telephone mostly rings because
 * of something in the day of whoever rings. So once a day, in the morning, those who have to do with the player and have
 * the number are looked at together, and Claude decides who of them rings, when and why. How many it can be is chance
 * and depends on how known the player is; nobody is asked on a day on which the phone stays silent.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'ringing.day': Record<string, never>;
  }
}

/** Who rang because of their own day, so that the same thing does not come twice. */
export const dayCalls = createSlice('ringing_day', () => ({
  lately: [] as { at: Ms; actorId: Id; who: string; about: string }[]
}));

/* ------------------------------------------------------ how many -------------------------------------------------- */

/** Calls to be expected on an ordinary day: about one for somebody nobody knows, four for the head of a known house. */
export function callsPerDay({
  news,
  followers,
  staff,
  leads
}: {
  /** News about them within a week. */
  news: number;
  followers: number;
  staff: number;
  /** They lead a real, known organisation. */
  leads: boolean;
}): number {
  return Math.min(
    5,
    0.9 +
      Math.min(1.6, news * 0.4) +
      Math.min(1, Math.max(0, Math.log10(Math.max(1, followers) / 1000)) * 0.4) +
      Math.min(0.8, staff * 0.15) +
      (leads ? 1.8 : 0)
  );
}

/** Independent of each other, as calls are: three on one day, none on the next. */
export function drawn(expected: number, random: () => number = () => chaos.next()): number {
  const floor = Math.exp(-expected);
  let n = 0;
  for (let p = random(); p > floor && n < 6; p *= random()) n++;
  return n;
}

/* -------------------------------------------------------- who ----------------------------------------------------- */

const isPerson = ({ kind }: Actor): boolean => kind === 'persona' || kind === 'public_figure';

interface Candidate {
  actor: Actor;
  /** How they have the number. */
  from: string;
  /** How much there is between them and the player at the moment. */
  weight: number;
}

const MOST = 13;

/** Everybody who has to do with the player and could ring. */
export function couldRing(now: Ms = clock.now()): Candidate[] {
  const team = new Set(activeEmployees().map(({ actorId }) => actorId));
  const last = new Map<Id, Ms>();
  const touch = (id: Id | undefined, at: Ms): void => {
    if (id && at > (last.get(id) ?? 0)) last.set(id, at);
  };
  for (const m of mail.get().items)
    if (now - m.at < 30 * DAY && m.folder !== 'spam' && m.folder !== 'drafts') touch(m.actorId, m.at);
  for (const m of sms.get().messages) if (now - m.at < 30 * DAY) touch(m.actorId, m.at);
  for (const { actorId, updatedAt } of Object.values(customers.get().files)) touch(actorId, updatedAt);
  const rang = new Set(
    dayCalls
      .get()
      .lately.filter(({ at }) => now - at < 3 * DAY)
      .map(({ actorId }) => actorId)
  );
  const list: Candidate[] = [];
  for (const actor of Object.values(actors.get().byId)) {
    const { id, relation, simulatable, kind, handles } = actor;
    if (!simulatable || relation.blockedPlayer || rang.has(id) || planWith(id)) continue;
    // Control rooms and public persons do not ring because of their day.
    if (handles.phone?.replace(/\D/g, '').length === 3 || (kind === 'public_figure' && !team.has(id)))
      continue;
    const books = inTheirBooks(actor);
    const close = isPerson(actor) && relation.familiarity >= 12;
    if (!books && !close && !team.has(id) && !last.has(id)) continue;
    const from = howTheyKnowPhone(actor);
    if (!from) continue;
    const days = last.has(id) ? (now - last.get(id)!) / DAY : 30;
    list.push({
      actor,
      from,
      weight:
        (team.has(id) ? 2 : 0) + (close ? 1.5 : 0) + (books ? 1 : 0) + (fileOf(id) ? 1.5 : 0) + 3 / (1 + days)
    });
  }
  return list
    .sort((a, b) => b.weight * chaos.float(0.6, 1.4) - a.weight * chaos.float(0.6, 1.4))
    .slice(0, MOST);
}

/** Houses that would want something from somebody whose number stands somewhere for anybody. */
function fromOutside(found: string): Candidate[] {
  const houses = [
    ...orgsIn('media'),
    ...orgsIn('investor', 'finance'),
    ...orgsIn('chips', 'cloud', 'software')
  ];
  const own = leading()?.domain;
  return chaos
    .sample(
      houses.filter(({ domain }) => domain !== own),
      5
    )
    .map((org) => ({ actor: orgActor(org), from: found, weight: 1 }));
}

/** What is signed is signed, and nobody rings to ask for it. */
const contractsWith = (actorId: Id, now: Ms): string[] =>
  agreementsWith(actorId)
    .filter(
      ({ status, offeredAt }) => status === 'signed' || (status === 'offered' && now - offeredAt < 30 * DAY)
    )
    .slice(-2)
    .map(
      ({ title, status, obligations }) =>
        `Contract "${oneLine(title)}": ${status === 'signed' ? 'signed by both, nothing in it is missing or still to be agreed' : 'sent to the player, not signed yet'}. ${obligations
          .slice(0, 5)
          .map(
            (duty) =>
              `${duty.by === 'player' ? 'The player' : 'They'}: ${oneLine(duty.text).slice(0, 110)} (${duty.status})`
          )
          .join('; ')}`
    );

function describe({ actor, from }: Candidate, ref: string): string {
  const { relation } = actor;
  const job = activeEmployees().find(({ actorId }) => actorId === actor.id);
  const org = orgOf(actor);
  const file = fileOf(actor.id);
  const desk = isPerson(actor) ? undefined : customerDesk(actor)?.facts;
  const before = writtenBefore(actor, 520);
  return [
    `<${ref}>`,
    `${actor.name}: ${[...new Set([actor.occupation, actor.headline, actor.location])].filter(Boolean).join(', ').slice(0, 220) || (org ? `${org.sector}, a real organisation` : actor.kind)}`,
    job && `Works for the player: ${job.title}${job.currentTask ? `, busy with ${job.currentTask}` : ''}`,
    isPerson(actor) &&
      `Feels about the player: ${relation.sentiment} (-100 to 100); ${relation.familiarity >= 25 ? 'knows them well' : relation.familiarity >= 12 ? 'knows them' : 'hardly knows them'}`,
    org && zoneOf(org) !== homeZone() && `Local time there: ${localTime(zoneOf(org), clock.now()).text}`,
    `Has the number: ${from}`,
    relation.notes.length > 0 &&
      `Remembers: ${relation.notes
        .slice(-2)
        .map(({ text }) => oneLine(text))
        .join(' / ')
        .slice(0, 320)}`,
    file && `Record: ${oneLine(describeFile(file)).slice(0, 420)}`,
    desk && `On file: ${oneLine(desk).slice(0, 520)}`,
    ...contractsWith(actor.id, clock.now()),
    before && `Between them:\n${before}`,
    `</${ref}>`
  ]
    .filter(Boolean)
    .join('\n');
}

/** Ways in which somebody new comes by the number. Without one of them nobody new can ring. */
function waysIn(known: Candidate[]): string[] {
  const company = currentCompany();
  const [friend] = known.filter(({ actor }) => isPerson(actor));
  const found = friend && publicNumber(friend.actor);
  return [
    found && `anybody could find it: ${found}`,
    company?.status === 'active' &&
      `the public company register prints it as the contact of ${company.legalName || company.name}`,
    friend && `${friend.actor.name} passed it on`,
    'it is on a list of numbers that is sold to people who sell something on the phone'
  ].filter((way): way is string => !!way);
}

/* ------------------------------------------------------ the day --------------------------------------------------- */

const SYSTEM = `It is a day in this world, and somewhere people have a reason to pick up the telephone and ring the player. Decide who of them does today, when, and why.
A call is what somebody does when it is urgent, awkward, worth money, quicker said than written, or when they are simply somebody who rings: a landlord with a leak, a nephew who needs a favour, a clerk who has to clear a file before noon, a salesman with a number to reach, an employee who does not dare to write it. What is only information comes as a letter and is no call.
- The reason comes out of the day of whoever rings, and rests on what stands in their block. What happens on their own side is yours to decide, as concrete as life: which pipe, which form, how much, until when. What was between them and the player is not: no debt, order, appointment or promise that does not stand there, and what stands there as paid or done is paid and done.
- An office rings through one person with a job there. Utilities, landlords, clinics, couriers, suppliers, recruiters, newspapers and staff ring people; an online shop, a bank or a software house hardly ever does without a real case on file.
- Take different kinds of people and matters, and nothing like what came lately. Not every call is a problem: some want to give something, buy something, tell something, or just talk.
- Do not take the first in the list because they are first.
who: the ref, or "new" for somebody the player has never heard of. speaker: first name and job of the one who speaks, for an office. Otherwise null.
new: only with "new": an invented person with first and last name, what they do and for whom (a plain invented or local firm, never a real one), where they live, how they talk, and way: the number of the way they came by the telephone number. The reason has to fit that way. Otherwise null.
at: when they ring, HH:MM on the player's clock, between 08:15 and 20:45, at an hour such people ring.
about: 2 to 5 words, as it would stand on the display.
why: two or three sentences for whoever speaks for them: the real reason, what they want out of the call, and what they would rather not say.
sells: true when they ring many numbers a day to sell something.`;

const Calls = (refs: string[], most: number) =>
  z.object({
    calls: z
      .array(
        z.object({
          who: z.enum(refs as [string, ...string[]]),
          speaker: z.object({ name: z.string(), job: z.string() }).nullable(),
          new: z
            .object({
              name: z.string(),
              job: z.string(),
              place: z.string(),
              voice: z.string(),
              way: z.number()
            })
            .nullable(),
          at: z.string(),
          about: z.string(),
          why: z.string(),
          sells: z.boolean()
        })
      )
      // How many is drawn before anybody is asked: "nobody" is no answer to who it is. One is the only lower bound
      // that the API itself keeps to, and here it is asked again when nothing comes.
      .min(1)
      .describe(`exactly ${most}, never empty`)
  });

const today = (at: Ms): string =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: homeZone(), dateStyle: 'short' }).format(at);

/** The next morning, before anybody rings. */
const nextMorning = (now: Ms): Ms => {
  const at = atHome(today(now), 7, 0) + chaos.float(0, 50) * MINUTE;
  return at > now + HOUR ? at : atHome(today(now + DAY), 7, 0) + chaos.float(0, 50) * MINUTE;
};
const plan = (at: Ms): void => void schedule('ringing.day', {}, { at, key: 'ringing.day' });

/** While days pass within seconds only the first ones are thought through. */
let inSkip = 0;

/** Asks who rings on the day of `at` and lets it ring. Returns how many will. */
export async function planDay(at: Ms, most: number, lane: 'react' | 'ambient' = 'ambient'): Promise<number> {
  const known = couldRing(at);
  const found = known[0] ? publicNumber(known[0].actor) : null;
  const leads = leading();
  const all = [
    // Who leads a known house is rung by the world outside more than by the neighbours.
    ...(leads || found ? fromOutside(found ?? `the switchboard of ${leads!.name} put them through`) : []),
    ...known
  ];
  const ways = waysIn(known);
  const refs = all.map((_, i) => `c${i + 1}`);
  const { lately } = dayCalls.get();
  const news = leads ? newsAbout().slice(0, 5) : [];
  const now = clock.now();
  const { calls } = await brain.json({
    task: 'phone.day',
    lane,
    system: SYSTEM,
    schema: Calls([...refs, 'new'], most),
    prompt: [
      worldBrief({ at }),
      `The day: ${inHomeTime(at, { weekday: 'long', month: 'long', day: 'numeric' })}. ${playerName()} lives in ${getPlayer()?.home.city}${leads ? ` and leads ${leads.name} (${leads.title}): the press, partners, customers and people from the house ring them` : ''}.${today(now) === today(at) && localTime(homeZone(), now).hour > 7.9 ? ` It is ${inHomeTime(now, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })} now; whoever rings does it later than that.` : ''}`,
      news.length > 0 &&
        `<news>\nIn the papers about ${leads!.name} this week:\n${news.map((title) => `- ${oneLine(title)}`).join('\n')}\n</news>`,
      ...all.map((one, i) => describe(one, refs[i])),
      `<ways>\nHow somebody new can have the number:\n${ways.map((way, i) => `${i + 1}. ${way}`).join('\n')}\n</ways>`,
      lately.length > 0 &&
        `<lately>\nRang in the last days:\n${lately.map(({ who, about }) => `- ${who}: ${about}`).join('\n')}\n</lately>`,
      `Today the phone rings ${most === 1 ? 'once' : `${most} times`}. That is settled, you say who it is: ${most === 1 ? 'one call' : `${most} calls, each by somebody else`}. Whoever has nothing open with the player has something going on in their own life or work that makes them ring.${leads ? ` ${most === 1 ? 'It is' : `At least ${Math.ceil(most / 2)} of them ${most < 3 ? 'is' : 'are'}`} for the head of ${leads.name}, by somebody whom the switchboard put through and who wants something of ${leads.name}: a statement, a date, a deal, a favour, a supply. That is reason enough to ring, without a case on file.` : ''}`
    ]
      .filter(Boolean)
      .join('\n')
  });
  let count = 0;
  const seen = new Set<string>();
  for (const call of calls.slice(0, most)) {
    const why = call.why.trim().slice(0, 900);
    const time = /(\d{1,2})[:.h](\d{2})/.exec(call.at);
    if (!why || (call.who !== 'new' && seen.has(call.who))) continue;
    seen.add(call.who);
    const actor =
      call.who === 'new' ? stranger(call.new, ways, why, at + count) : all[refs.indexOf(call.who)]?.actor;
    if (!actor) continue;
    const when = time ? atHome(today(at), Number(time[1]), Number(time[2])) : at + chaos.float(1, 11) * HOUR;
    // Asked in the middle of the day, nobody rings in the morning of it.
    const then = when < now ? now + chaos.float(0.3, 3) * HOUR : when;
    const office = !isPerson(actor);
    ringPlayer({
      actorId: actor.id,
      ...(office &&
        call.speaker?.name.trim() && {
          as: {
            name: call.speaker.name.trim().split(/\s+/)[0].slice(0, 30),
            role: call.speaker.job.trim().slice(0, 80)
          }
        }),
      subject: oneLine(call.about).slice(0, 60),
      why,
      at: then,
      ...(call.who === 'new' && call.sells && { spam: true })
    });
    dayCalls.set(
      (s) =>
        void (s.lately = [
          ...s.lately,
          { at: then, actorId: actor.id, who: actor.name, about: call.about.slice(0, 60) }
        ].slice(-10))
    );
    count++;
  }
  return count;
}

function stranger(
  who: { name: string; job: string; place: string; voice: string; way: number } | null,
  ways: string[],
  why: string,
  seed: number
): Actor | undefined {
  const name = who?.name.trim().slice(0, 50);
  const way = ways[Math.round(who?.way ?? 0) - 1];
  if (!who || !name || !way) return undefined;
  const actor = rememberActor({
    ...persona(`rings:${seed}:${name}`),
    name,
    occupation: who.job.trim().slice(0, 120),
    location: who.place.trim().slice(0, 60),
    voice: who.voice.trim().slice(0, 140),
    interests: []
  });
  cameByNumber(actor.id, way);
  noteAbout(actor.id, `Wanted to ring ${playerName()}: ${why.slice(0, 200)}`, 0, 1);
  return actor;
}

async function morning(): Promise<{ retryIn: Ms } | void> {
  const now = clock.now();
  const me = getPlayer();
  const ready = !!me?.setupComplete && !!me.phone && !!tryService('calls');
  // Claude has other things to do, or cannot be reached: by noon it is still the same day.
  // Of days that are skipped the first is certain to be thought through, however much else happens in them.
  const lane = skipping() && inSkip < 1 ? 'react' : 'ambient';
  if (ready && !brainAvailable(lane) && localTime(homeZone(), now).hour < 16) return { retryIn: 25 * MINUTE };
  plan(nextMorning(now));
  if (!ready || !brainAvailable(lane) || (skipping() && inSkip++ >= 2)) return;
  const most = drawn(
    callsPerDay({
      news: inTheNews(),
      followers: tryService('social')?.me()?.followers ?? 0,
      staff: activeEmployees().length,
      leads: !!leading()
    })
  );
  if (!most) return;
  try {
    await planDay(now, most, lane);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  }
}

export function startRingingDay(): Unsubscribe[] {
  const stops = [onTask('ringing.day', () => morning()), bus.on('world.skipping', () => void (inSkip = 0))];
  // A world from before: the rest of today counts already.
  if (!pendingTasks('ringing.day').length) plan(clock.now() + chaos.float(6, 25) * MINUTE);
  return stops;
}
