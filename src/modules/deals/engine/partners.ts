import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { openApp } from '@/os/api';
import { actorCard, actors, getActor, noteAbout, rememberActor } from '@/world/actors';
import { agreements, endAgreement, getAgreement, offerAgreement, signAgreement } from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { activeEmployees, currentCompany } from '@/world/company';
import { deliverEmail, mail, notify, playerEmail, receiveSms, sendEmail, sendSms } from '@/world/comms';
import { ownHost } from '@/world/desks';
import { recall, record } from '@/world/journal';
import { charge, usd } from '@/world/money';
import { orgActor, orgOf, ORGS } from '@/world/orgs';
import { changeTalk, inTalks, partners as talks, saveTalk, talkWith, thinkWith } from '@/world/partners';
import { persona } from '@/world/personas';
import { getPlayer, playerName, simulatedPhoneNumber } from '@/world/player';
import { grantPowers } from '@/world/powers';
import { orderDraft, spokenWith } from './draft';
import { DEALS, meansOf, partyName, playerFacts, writesFrom } from './parties';
import { readTerms, scheduleOf, Terms } from './terms';
import type { Actor, Channel, TranscriptLine } from '@/contracts/actors';
import type { Agreement, Obligation } from '@/contracts/agreements';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Place } from '@/contracts/outside';
import type {
  PartnerDuty,
  PartnerHit,
  PartnerRow,
  PartnersDesk,
  PartnerWay,
  WayId
} from '@/contracts/partners';
import type { Talk } from '@/world/partners';
import type { Power } from '@/world/powers';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Both said yes: somebody writes down what exactly they said yes to. */
    'deals.handshake': { actorId: Id; terms: string; companyId?: Id };
    /** Whoever really decides, or can judge what was sent, has a look at it. */
    'deals.inside': { actorId: Id; what: string };
  }
}
/* ------------------------------------------------- what they think of it ------------------------------------------ */

/** Talk of doing something together, whoever brings it up and in whatever app. It decides nothing but that they think. */
const TOGETHER =
  /\b(partner(s|ship|ships|ing)?|collab(s|orat\w*)?|team(ing)? up|work(ing)? together|join(ing)? forces|sponsor\w*|cross-?promot\w*|co-?(brand|host|market)\w*|ambassador)\b/i;

const VIEW = `Somebody wants to do something together with the one described in <you>. Before anybody answers, think it over as them, from the inside.
<known> is what the world really knows of them: what they are, what they posted, what was in the news. Where it is thin, go by what you know about them, their business and their place. Never invent news, numbers or deals of a real organisation; what they feel, fear and want inside is yours to work out.
Read the proposal properly first: who gives what, and who gains by it. Then be exactly as keen as they really would be, without politeness and without grumpiness. Whoever lives from customers is glad of a steady one; free work, free material or free publicity is worth something; most honest business between strangers ends in "yes, if". Nobody turns down money for something they sell to others every season because they have not heard of the buyer: they ask two questions and name their terms. Suspicion is for what is suspicious, and the big and famous have less need of anybody than the small.
who: who there really gets to read such a message and decides, by role, and who else has to agree and what that person cares about. A corner shop is its owner between two customers; a star has a manager who sees two hundred of these a week; a ministry has a desk officer, a legal adviser and a minister who thinks of the next election; a lab has somebody who will check the technical claim. No names of real people, unless it is that person themselves. How formal, how quick, in what tone they answer. Under 45 words.
worth: one sentence with numbers. What they usually get, or would have to pay, for the same thing from anybody else, next to what is offered here, and who gets the better end of it. An offer above their usual price is good news, one far below it is not.
thinking: their own private view, first person, under 140 words, blunt, nobody else will read it. What they are after right now and what they are short of. What this one proposal would really bring them, and what it would cost in time, money or reputation. How the one who asks looks from where they stand: size, record, who has heard of them. What their people, owners, fans, voters or rivals would say. What exactly would get a yes out of them: nearly everybody has a price, a condition or somebody who must agree, and names it to themselves honestly. Once the player meets it, it is a yes, and quickly: nobody sensible moves the goalposts on something that is good for them. And how it stands with them now, anywhere between "yes, today" and laughing at it. Concrete to the point that it fits nobody else: their own products, streets, prices, seasons, rivals. Small and useful can be worth more to them than big and vague; a waste of time is called one, and so is a chance.`;

const View = z.object({ who: z.string(), worth: z.string(), thinking: z.string() });
const viewOf = ({ who, worth, thinking }: z.infer<typeof View>): NonNullable<Talk['view']> => ({
  who: oneLine(who).slice(0, 400),
  text: `${oneLine(worth).slice(0, 350)} ${oneLine(thinking).slice(0, 1100)}`,
  at: clock.now()
});
/** People change their minds, but not from one day to the next. */
const STANDS: Ms = 45 * DAY;

const running = new Map<Id, Promise<void>>();

async function workOut(actor: Actor, talk: Talk): Promise<void> {
  const known = await (tryService('agency')?.dossier(actor.id) ?? Promise.resolve('')).catch(() => '');
  const about = getActor(actor.id) ?? actor;
  const view = await brain.json({
    task: 'partners.view',
    lane: 'react',
    system: VIEW,
    schema: View,
    prompt: [
      worldBrief({ news: 4 }),
      `<you>\n${actorCard(about)}\n</you>`,
      known && `<known>\n${known}\n</known>`,
      `<remembered>\n${recall({ actorId: actor.id, about: talk.idea, limit: 6 }).map(oneLine).join('\n') || 'nothing'}\n</remembered>`,
      `<who_asks>\n${playerFacts(talk.companyId)}\n</who_asks>`,
      `<proposal>\n${talk.by === 'them' ? 'They came up with it themselves: ' : ''}${quoted(talk.idea)}\n</proposal>`,
      talk.view && `What they thought last time, some weeks ago: ${talk.view.text}`
    ]
      .filter(Boolean)
      .join('\n')
  });
  changeTalk(actor.id, (t) => {
    t.view = viewOf(view);
  });
}

/** Asked before every answer. Costs something only when there is a proposal they have not thought about yet. */
async function think(actor: Actor, transcript: TranscriptLine[]): Promise<void> {
  const known = talkWith(actor.id);
  const last = transcript.filter(({ from }) => from === 'player').at(-1);
  const proposes = !!last && TOGETHER.test(last.text);
  if (!known) {
    if (!proposes || !actor.simulatable || activeEmployees().some(({ actorId }) => actorId === actor.id))
      return;
    open({ actorId: actor.id, by: 'player', idea: last.text, companyId: currentCompany()?.id });
  } else if (known.over && proposes && last.at > known.over.at)
    changeTalk(actor.id, (t) => void delete t.over);
  const talk = talkWith(actor.id);
  if (!talk || talk.over || (talk.view && clock.now() - talk.view.at < STANDS)) return;
  const job = running.get(actor.id) ?? workOut(actor, talk).finally(() => void running.delete(actor.id));
  running.set(actor.id, job);
  try {
    await job;
  } catch (error) {
    // Whatever Claude will not think through is answered without it; everything else is tried again by who asked.
    if (!(error instanceof BrainError) || error.problem !== 'refused') throw error;
  }
}

function open(input: Pick<Talk, 'actorId' | 'by' | 'idea' | 'companyId'> & Partial<Talk>): Talk {
  const old = talkWith(input.actorId);
  return saveTalk({
    channel: 'email',
    ...(old && { view: old.view, place: old.place }),
    openedAt: clock.now(),
    ...input,
    said: [...(old?.said ?? []), ...(input.said ?? [])]
  });
}

/* ------------------------------------------------ what they can do about it --------------------------------------- */

const isPerson = ({ kind }: Actor): boolean => kind === 'persona' || kind === 'public_figure';
/** Nobody at Nvidia shakes on something, and nobody at a festival with a website. A baker does, and a singer may. */
const shakesHands = (actor: Actor): boolean =>
  isPerson(actor) || (!orgOf(actor) && !actor.website && actor.reach <= 20_000);

/** The baker asks her husband tonight, the ministry its lawyers next week. */
const haveItLookedAt = (actor: Actor, what: string, at: Ms): void =>
  void schedule(
    'deals.inside',
    { actorId: actor.id, what },
    {
      at: at + (shakesHands(actor) ? 6 * HOUR : actor.kind === 'org' ? 2 * DAY : DAY),
      key: `inside:${actor.id}`
    }
  );

/** "Legal is still checking", "we will come back to you": what is said like that has to happen, or it is a dead end. */
const LATER =
  /\b((come|get|be|write) back to you|let you know|(is|are) (still )?(being )?(check|review|verif|test|look)\w*|(once|until|when|after) (the|our|that|legal|it|they|we)\b|(will|'ll) (check|review|ask|look|read|test|try|pass|forward|discuss|talk to))/i;

function keepWord(actorId: Id, answer: string[], at: Ms): void {
  const actor = getActor(actorId);
  const said = answer.join('\n');
  if (!actor?.simulatable || !inTalks(actorId) || !LATER.test(said)) return;
  // The date of an earlier look stays: asking three times does not make anybody start anew.
  if (pendingTasks('deals.inside').some(({ payload }) => payload.actorId === actorId)) return;
  haveItLookedAt(actor, `What they told the player would still happen inside: ${said.slice(0, 700)}`, at);
}

function partnerPowers(actor: Actor): Power[] {
  const talk = talkWith(actor.id);
  if (!talk || talk.over || !actor.simulatable) return [];
  const bound = agreementsOf(actor.id).some(({ status }) => status === 'signed');
  const list: Power[] = [];
  if (!bound)
    list.push({
      id: 'turn_down_partnership',
      what: 'end the talks about working together with the player: a no that is meant as one, in your answer or without any. Not while you are still asking, bargaining or waiting for something. text: the true reason in one short sentence, as you would tell the player.',
      allow: ({ text }) => (text?.trim() ? true : 'give the reason'),
      run: ({ text = '' }, moment) => {
        const why = text.trim().slice(0, 240);
        changeTalk(actor.id, (t) => void (t.over = { at: moment?.at ?? clock.now(), by: 'them', why }));
        return `${actor.name} does not want to work together with ${partyName(talk.companyId)}: ${why}`;
      }
    });
  if (!pendingTasks('deals.inside').some(({ payload }) => payload.actorId === actor.id))
    list.push({
      id: 'look_into_it',
      when: 'talk',
      what: "the player has shown or offered something new that whoever answers here cannot judge or decide alone: a sample, numbers, a reference, better terms. It goes to whoever can (the engineer who tries it out, the boss, the lawyer, the minister, the manager's client), and they come back to the player by themselves. Whenever your answer says that something is being checked, was passed on or is up to somebody else, this belongs to it, also when you said so before: without it nobody ever looks and you never come back. text: what is looked at, by whom, and what they want to find out.",
      allow: ({ text }) => (text?.trim() ? true : 'say what is looked at'),
      run: ({ text = '' }, moment) => {
        haveItLookedAt(actor, text.trim(), Math.max(clock.now(), moment?.at ?? 0));
        return '';
      }
    });
  if (shakesHands(actor))
    list.push({
      id: 'shake_hands',
      when: 'talk',
      what: 'settle it with a handshake, without papers or lawyers, the way private people and small businesses do. It binds both of you. Only when the player has already said yes, in this conversation, to exactly these terms; as long as they have not, say your terms and wait for their yes. When they accept what you asked for, this is the moment: something that comes first, like money on Monday, is one of the terms and no reason to put it off. text: who does what, how often and by when, with every amount, on both sides.',
      allow: ({ text }) => ((text?.trim().length ?? 0) < 20 ? 'say what exactly was agreed' : true),
      run: ({ text = '' }, moment) => {
        schedule(
          'deals.handshake',
          { actorId: actor.id, terms: text.trim(), companyId: talk.companyId },
          { at: Math.max(clock.now(), moment?.at ?? 0) + 5 * SECOND, key: `handshake:${actor.id}` }
        );
        return '';
      }
    });
  return list;
}

const INSIDE = `${VIEW}

This time somebody there has taken a proper look at what the player sent or offered, as <looked_at> says. The look is over: however many days or weeks it took, they have passed, everybody who had to read it has read it, and there is a result. It is never still being checked. What the player describes as being in a file or behind a link is there and is what they say it is, unless something in the conversation speaks against it: an honest check of good work finds good work, and of a boast a boast. Then they think again. The view may stay, soften or turn round completely; it follows from what they found.
says: what they now write to the player, by themselves, in the same tone and by the same channel as before: what the look at it showed, concretely, and what follows: a no, a condition, their own terms, or that they draw up the contract if the player agrees to exactly this. No subject line. Never "we will get back to you" once more.
settles: when with this both sides want the same thing, the player has already offered or accepted exactly these terms and you want them too: all terms, who does what by when, with every amount and duty on both sides. It then binds you: a contract from your lawyers goes to the player, or between small businesses and private people it counts as a handshake. Then says tells them that the contract is on its way. Otherwise null, also when it is you who has just named new terms.`;

const Inside = View.extend({ says: z.string(), settles: z.string().nullable() });

async function lookInside(actor: Actor, talk: Talk, what: string, at: Ms): Promise<void> {
  const { says, settles, ...view } = await brain.json({
    task: 'partners.inside',
    lane: 'react',
    system: INSIDE,
    schema: Inside,
    prompt: [
      worldBrief({ news: 2 }),
      `<you>\n${actorCard(actor)}\n</you>`,
      `<who_asks>\n${playerFacts(talk.companyId)}\n</who_asks>`,
      `<conversation>\n${spokenWith(actor)
        .map(({ from, text }) => `${from === 'player' ? 'Player' : 'They'}: ${quoted(text)}`)
        .join('\n')}\n</conversation>`,
      `<looked_at>\n${quoted(what)}\nAll of this is done by now. What came out of it is yours to say.\n</looked_at>`
    ].join('\n')
  });
  changeTalk(actor.id, (t) => {
    t.view = viewOf(view);
    if (says.trim()) t.said.push({ from: 'actor', text: says.trim().slice(0, 900), at });
  });
  if (says.trim()) writeBack(actor, talk, says.trim(), at);
  const terms = settles?.trim() ?? '';
  if (terms.length < 20) return;
  if (shakesHands(actor))
    schedule(
      'deals.handshake',
      { actorId: actor.id, terms, companyId: talk.companyId },
      { at: at + 5 * SECOND, key: `handshake:${actor.id}` }
    );
  else if (playerEmail())
    orderDraft({ actorId: actor.id, companyId: talk.companyId, transcript: spokenWith(actor), terms });
}

/** They come back to the player where the two of them have been talking. */
function writeBack(actor: Actor, talk: Talk, text: string, at: Ms): void {
  const { phone, x } = actor.handles;
  const mine = talk.channel === 'x_dm' && x ? xAccount(talk.companyId) : undefined;
  if (mine) return void bus.emit('x.stranger', { accountId: mine.id, actorId: actor.id, text, at });
  if (phone && talk.channel !== 'email' && talk.channel !== 'x_dm')
    return void receiveSms({ thread: phone, threadName: actor.name, body: text, actorId: actor.id, at });
  const threadId = lastThread(actor);
  const before = mail.get().items.filter((m) => m.threadId === threadId && !!threadId);
  const theirs = before.find((m) => m.provenance !== 'player')?.from;
  deliverEmail({
    from: theirs ?? { name: actor.name, email: writesFrom(actor) },
    actorId: actor.id,
    subject: before[0] ? `Re: ${before[0].subject.replace(/^(re|fwd?):\s*/i, '')}` : 'Working together',
    text,
    threadId,
    category: 'primary',
    provenance: actor.real ? 'simulated' : 'fictional',
    at
  });
}

const NOTARY = `Two sides settled something between them by word of mouth or in messages, without a contract. Write down what they agreed, exactly that, for both of them to remember.
agreed: true only when "they" and the player both said yes to the same terms. A question, a maybe or an offer nobody answered is not a yes.
text: the agreement in plain everyday words, two to five short sentences, no legal language, naming both sides.
obligations: each side's duties as few and as simple as they are. Only kinds the facts list as possible; whatever fits no other kind is "other". Nothing that nobody said, nothing that has already happened, like money that has arrived, and nothing that is only a no: "no discount" belongs in the text and is no duty. A price that was only called "the normal price" gets the amount it really comes to there, the days of a week or month added up. Where no date was named, take the one that goes without saying: a poster this week, a delivery every Monday.
damages are 0 and confidential is false: nobody spoke of that.`;

const Note = Terms.extend({
  agreed: z.boolean(),
  title: z.string().describe('2 to 6 words'),
  text: z.string()
});

async function shake(
  { actorId, terms, companyId }: { actorId: Id; terms: string; companyId?: Id },
  at: Ms
): Promise<void> {
  const actor = getActor(actorId);
  if (!actor?.simulatable) return;
  const means = meansOf(actor, companyId);
  const write = (problems: string[]) =>
    brain.json({
      task: 'deals.handshake',
      lane: 'react',
      system: NOTARY,
      schema: Note,
      prompt: [
        worldBrief({ news: 0 }),
        `<they>\n${actorCard(actor)}\n</they>`,
        `<player>\n${playerFacts(companyId)}\n</player>`,
        `Possible for them: payment, x_post, introduction, exclusivity, other${means.host ? `, website (${means.host})` : ''}. For the player: payment, x_post, website, exclusivity, other.`,
        `<conversation>\n${spokenWith(actor)
          .map(({ from, text }) => `${from === 'player' ? 'Player' : 'They'}: ${quoted(text)}`)
          .join('\n')}\n</conversation>`,
        `<they_say_was_agreed>\n${quoted(terms)}\n</they_say_was_agreed>`,
        problems.length > 0 && `This does not work, write it differently: ${problems.join(' ')}`
      ]
        .filter(Boolean)
        .join('\n')
    });
  // Nobody who shakes hands at noon is late at noon.
  const fromTomorrow = (written: z.infer<typeof Note>): z.infer<typeof Note> => ({
    ...written,
    obligations: written.obligations.map((o) => ({ ...o, dueDays: Math.max(1, o.dueDays ?? 7) }))
  });
  let note = fromTomorrow(await write([]));
  let read = readTerms(note, means);
  if (note.agreed && read.problems.length) {
    note = fromTomorrow(await write(read.problems));
    read = readTerms(note, means);
  }
  const { terms: duties } = read;
  if (!note.agreed || !duties.obligations.length) return;
  const names = { player: partyName(companyId), them: actor.name };
  const now = Math.max(at, clock.now() - DAY);
  const agreement = offerAgreement({
    ...duties,
    kind: duties.kind === 'sponsorship' ? 'sponsorship' : 'partnership',
    // Whoever shook hands can also say that it is over.
    noticeMs: duties.noticeMs ?? 7 * DAY,
    // And whoever forgot once hears about it before it is over.
    cureMs: Math.max(duties.cureMs ?? 0, 7 * DAY),
    penaltyCents: undefined,
    counterPenaltyCents: undefined,
    confidential: undefined,
    handshake: true,
    title: note.title.trim() || `Agreement with ${actor.name}`,
    counterpartyId: actor.id,
    counterpartyName: actor.name,
    counterpartyEmail: writesFrom(actor),
    sentBy: 'counterparty',
    companyId,
    text: `${note.text.trim()}\n\n${scheduleOf(duties, names)}`,
    owner: DEALS,
    at: now
  });
  signAgreement(agreement.id, playerName(), now);
  record({
    text: `${names.them} and ${names.player} shook hands on working together: ${oneLine(note.text)}`,
    who: [actor.id],
    weight: 0.45,
    mine: true,
    at: now
  });
  notify({
    appId: 'partners',
    title: `Agreed with ${actor.name}`,
    body: note.text.trim(),
    path: `/with/${encodeURIComponent(actor.id)}`,
    group: `partner:${actor.id}`,
    at: now
  });
}

/* ----------------------------------------------------- finding them ----------------------------------------------- */

const clean = (text: string): string => text.trim().replace(/\s+/g, ' ');
const slug = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
const count = (n: number): string =>
  Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const DOMAIN = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/.*)?$/i;
const PRIVATE = 'A real private person. This world only mirrors them, so nobody can answer in their name.';
const DEAD = /\((?:[^()]*\b)?\d{3,4}[^()]*[\u2013\u2014-]\s*(?:[^()\d]*)\d{3,4}\)/;

/** Nobody waits for the slowest of five sources. */
const within = <T>(job: Promise<T>, instead: T, ms = 9000): Promise<T> =>
  Promise.race([
    job.catch(() => instead),
    new Promise<T>((resolve) => setTimeout(() => resolve(instead), ms))
  ]);

const SMALL = new Set<Place['kind']>(['shop', 'cafe', 'restaurant', 'venue', 'hotel']);

/** Where they are, for whoever was found on the map: a visit needs an address, not a name. */
const spots = new Map<Id, Place>();

const TEMPER = {
  warmth: 0.6,
  skepticism: 0.5,
  humor: 0.5,
  generosity: 0.4,
  techSavvy: 0.35,
  temper: 0.35,
  activity: 0.7
};
const STRANGER = { sentiment: 0, familiarity: 0, notes: [] };

/** A business around the corner: its name and place are real, whoever stands at the counter is not. */
function shopActor(place: Place): Actor {
  const id = `place:${place.id}`;
  spots.set(id, place);
  const known = getActor(id);
  if (known) return known;
  return rememberActor({
    id,
    kind: 'org',
    name: place.name,
    real: true,
    simulatable: true,
    handles: {
      email: `${slug(place.name).slice(0, 24) || 'shop'}@gmail.com`,
      phone: simulatedPhoneNumber(id)
    },
    bio: `${place.category ?? 'Business'} at ${[place.address, place.city, place.country].filter(Boolean).join(', ')}. Small and local; whoever runs it answers.`,
    location: [place.city, place.country].filter(Boolean).join(', '),
    interests: [],
    voice:
      'whoever runs the place, between two customers, the way people talk there: short, warm or tired, never corporate',
    traits: TEMPER,
    reach: 300,
    relation: { ...STRANGER }
  });
}

const SOMEBODY = `The player describes somebody near them they would like to work with, without a name. Make up who that is: fictional, ordinary, fitting the place and the description, never a real business or a real person. A business gets the kind of name such a place really has there, not a clever one.
what: what they do, for whom, how many they are, since when, one thing that goes well and one that does not. Two sentences.
where: street or quarter in the player's own town.
voice: how the one who answers talks and writes, under 15 words.`;

async function somebody(description: string): Promise<Id | null> {
  const home = getPlayer()?.home;
  const made = await brain.json({
    task: 'partners.somebody',
    lane: 'live',
    system: SOMEBODY,
    schema: z.object({
      name: z.string(),
      kind: z.enum(['business', 'person']),
      job: z.string(),
      what: z.string(),
      where: z.string(),
      voice: z.string()
    }),
    prompt: `The player lives in ${[home?.city, home?.region, home?.country].filter(Boolean).join(', ') || 'a town'}.\nWho they mean: ${quoted(description)}`
  });
  if (!home) return null;
  const seed = `partner:${slug(description)}`;
  const base = persona(seed);
  const business = made.kind === 'business';
  const name = clean(made.name) || base.name;
  const id = `local:${slug(name)}`;
  if (business) {
    // A few minutes on foot from home, always the same corner.
    const r = rng(seed);
    spots.set(id, {
      ...home,
      id,
      name,
      kind: 'shop',
      category: made.job,
      address: clean(made.where),
      lat: home.lat + r.float(-0.006, 0.006),
      lon: home.lon + r.float(-0.006, 0.006)
    });
  }
  return rememberActor({
    ...base,
    id,
    kind: business ? 'org' : 'persona',
    name,
    real: false,
    simulatable: true,
    handles: { email: `${slug(name).slice(0, 24) || base.id}@gmail.com`, phone: simulatedPhoneNumber(seed) },
    avatarUrl: business ? undefined : base.avatarUrl,
    occupation: made.job,
    headline: undefined,
    bio: `${made.what} ${made.where}`,
    location: [made.where, home?.city].filter(Boolean).join(', '),
    voice: made.voice,
    reach: 150,
    relation: { ...STRANGER }
  }).id;
}

/** Whoever runs a website can be written to there, also when the page says nothing about them. */
async function atSite(domain: string): Promise<Id | null> {
  const met = await tryService('agency')?.meet(domain);
  if (!met) return null;
  if (!met.website && !met.handles.email)
    actors.set((s) => {
      if (s.byId[met.id]) s.byId[met.id].website = `https://${domain}`;
    });
  return met.id;
}

async function byHandle(handle: string): Promise<Actor | undefined> {
  const account = await tryService('social')?.lookup(handle);
  return account ? getActor(account.actorId ?? account.id) : undefined;
}

/** Stars leave an address for business on their own site or in their profile. */
async function reachable(actor: Actor): Promise<Actor> {
  if (actor.kind !== 'public_figure' || actor.handles.email) return actor;
  const written = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(actor.bio ?? '')?.[0];
  const site = actor.website ? ownHost(actor.website) : undefined;
  const own =
    site && !/(youtu|instagram|facebook|tiktok|twitch|linktr|spotify|x\.com|t\.co|bit\.ly)/.test(site);
  const guess = `${slug(actor.name)}.com`;
  const domain = own ? site : (await within(mirror.domain(guess), null))?.registered ? guess : undefined;
  const email = written ?? (domain && `business@${domain}`);
  if (email) actors.set((s) => void (s.byId[actor.id].handles.email = email));
  return getActor(actor.id) ?? actor;
}

/** Somebody from the encyclopedia: a person is met on X, a country at its government, everybody else at their own site. */
async function fromWiki(title: string, imageUrl?: string): Promise<Id | null> {
  const page = await within(mirror.wikiSummary(title), null);
  const about = `${page?.description ?? ''}. ${page?.extract ?? ''}`;
  const name = title.replace(/\s*\([^)]*\)$/, '');
  const person = /\b(born|he is|she is|his|her)\b/i.test(about.slice(0, 700));
  if (person) {
    if (DEAD.test(about.slice(0, 300)) || /\b(was|were) an?\b/.test(about.slice(0, 160))) return null;
    const { profile } = await within(mirror.xFind({ name }), { profile: null, failed: true });
    const met = profile ? await byHandle(profile.handle) : undefined;
    if (met) return (await reachable(met)).id;
    const actor = rememberActor({
      id: `known:${slug(name)}`,
      kind: 'public_figure',
      name,
      real: true,
      simulatable: true,
      handles: {},
      avatarUrl: imageUrl ?? page?.imageUrl,
      bio: page?.extract.slice(0, 500),
      interests: [],
      voice: 'like in their interviews; business is answered by their manager',
      traits: { ...TEMPER, skepticism: 0.7, activity: 0.4 },
      reach: 1_000_000,
      relation: { ...STRANGER }
    });
    return (await reachable(actor)).id;
  }
  const agency = tryService('agency');
  const state = /\b(country|sovereign state|republic|island nation)\b/i.test(page?.description ?? '');
  const town = /\b(city|town|municipality|capital|village|parish|state)\b/i.test(page?.description ?? '');
  const office = state ? `Government of ${name}` : town ? `City of ${name}` : name;
  const met = (await agency?.meet(office)) ?? (await agency?.meet(title)) ?? null;
  if (!met) return null;
  if (!met.avatarUrl && imageUrl && !state && !town)
    actors.set((s) => void (s.byId[met.id].avatarUrl = imageUrl));
  return met.id;
}

const picture = (actor: Actor): string | undefined => {
  if (actor.avatarUrl) return actor.avatarUrl;
  const host = actor.website ? ownHost(actor.website) : undefined;
  return actor.real && host ? mirror.faviconUrl(host, 128) : undefined;
};

/** "the bakery at the corner" is a bakery, and one that can be walked to: the same word finds shops all over the world. */
async function nearby(wanted: string): Promise<Place[]> {
  const home = getPlayer()?.home;
  const thing = wanted
    .replace(/^(the|a|an|my|our|some|any)\s+/i, '')
    .replace(/\s+(at|around|on|in|near|next|by|down|from|who|that|with)\s.*$/i, '');
  if (!home || thing.length < 3) return [];
  return (await tryService('outside')?.find(thing, home, 0.18, 14)) ?? [];
}

async function find(query: string): Promise<PartnerHit[]> {
  const wanted = clean(query).slice(0, 160);
  if (wanted.length < 2) return [];
  const lower = wanted.toLowerCase();
  const domain = DOMAIN.exec(wanted)?.[1].toLowerCase();
  const handle = /^@?([A-Za-z0-9_]{2,15})$/.exec(wanted)?.[1];
  const staff = new Set(activeEmployees().map(({ actorId }) => actorId));

  const known = Object.values(actors.get().byId)
    .filter(
      (a) =>
        !staff.has(a.id) &&
        (a.name.toLowerCase().includes(lower) ||
          (handle && a.handles.x?.toLowerCase() === handle.toLowerCase()) ||
          (domain && a.website && ownHost(a.website) === domain))
    )
    .sort(
      (a, b) =>
        Number(b.simulatable) - Number(a.simulatable) || b.relation.familiarity - a.relation.familiarity
    )
    .slice(0, 5)
    .map((a): PartnerHit => ({
      key: a.id,
      name: a.name,
      detail: clean(
        [a.handles.x && `@${a.handles.x}`, a.occupation ?? (a.website && ownHost(a.website)), a.location]
          .filter(Boolean)
          .slice(0, 2)
          .join(', ') || 'You know them'
      ),
      imageUrl: picture(a),
      blocked: a.simulatable ? undefined : PRIVATE,
      pick: async () => (await reachable(a)).id
    }));
  const listed = ORGS.filter(
    (org) =>
      org.name.toLowerCase().includes(lower) ||
      org.domain === domain ||
      (handle && org.x?.toLowerCase() === handle.toLowerCase())
  )
    .slice(0, 4)
    .map((org): PartnerHit => ({
      key: org.domain,
      name: org.name,
      detail: org.domain,
      imageUrl: mirror.faviconUrl(org.domain, 128),
      pick: () => Promise.resolve(orgActor(org).id)
    }));

  const [profile, pages, places] = await Promise.all([
    handle && !listed.length
      ? within(tryService('social')?.lookup(handle) ?? Promise.resolve(null), null)
      : null,
    domain || wanted.startsWith('@') ? [] : within(mirror.wikiSearch(wanted, 4), []),
    domain || wanted.startsWith('@') ? [] : within(nearby(wanted), [])
  ]);

  const met = profile ? getActor(profile.actorId ?? profile.id) : undefined;
  // A stranger who happens to have the word as a handle is not who was meant, unless the handle was asked for.
  const onX: PartnerHit[] =
    profile && (met?.simulatable !== false || wanted.startsWith('@'))
      ? [
          {
            key: `x:${profile.handle}`,
            name: profile.name,
            detail: `@${profile.handle}, ${count(profile.followers)} followers`,
            imageUrl: profile.avatarUrl,
            blocked: met && !met.simulatable ? PRIVATE : undefined,
            pick: async () => {
              const actor = met ?? (await byHandle(profile.handle));
              return actor ? (await reachable(actor)).id : null;
            }
          }
        ]
      : [];
  const site: PartnerHit[] =
    domain && !listed.length
      ? [
          {
            key: domain,
            name: domain,
            detail: 'Whoever runs this website',
            imageUrl: mirror.faviconUrl(domain, 128),
            pick: () => atSite(domain)
          }
        ]
      : [];
  const wiki = pages
    .filter(({ title }) => !/\(disambiguation\)/.test(title))
    .map((page): PartnerHit => ({
      key: `wiki:${page.title}`,
      name: page.title,
      detail: clean(page.snippet.replace(/<[^>]+>/g, '').replace(/&\w+;/g, ' ')).slice(0, 110),
      imageUrl: page.imageUrl,
      pick: () => fromWiki(page.title, page.imageUrl)
    }));
  const near = places
    .filter(({ kind, category }) => kind !== 'street' && kind !== 'home' && !!category)
    .slice(0, 5)
    .map((place): PartnerHit => ({
      key: `place:${place.id}`,
      name: place.name,
      detail: clean([place.category, place.address || place.city].filter(Boolean).join(', ')),
      // A shop is whoever stands in it. A university or a hospital on the map is known by more than its address.
      pick: async () =>
        SMALL.has(place.kind)
          ? shopActor(place).id
          : (
              (await within(tryService('agency')?.meet(place.name) ?? Promise.resolve(null), null, 45_000)) ??
              shopActor(place)
            ).id
    }));
  /** The word is a kind of business, and there are some of that kind in town. */
  const kindOf = places.some(({ category }) => !!category && lower.includes(category.toLowerCase()));
  // The encyclopedia does not know everybody and does not always answer; a name is enough to go looking for them.
  const byName: PartnerHit[] =
    kindOf ||
    wiki.length ||
    known.length ||
    listed.length ||
    onX.length ||
    domain ||
    /^(the|a|an|my|some)\b/i.test(wanted)
      ? []
      : [
          {
            key: `name:${wanted}`,
            name: wanted,
            detail: 'Look for them by this name',
            pick: async () => {
              const met = await tryService('agency')?.meet(wanted);
              if (!met) return null;
              // "Realmadrid" is what the address says; the player knows how it is written.
              if (!met.name.includes(' ') && slug(met.name) === slug(wanted))
                actors.set((s) => {
                  if (s.byId[met.id]) s.byId[met.id].name = wanted;
                });
              return met.id;
            }
          }
        ];
  const described: PartnerHit[] =
    domain || wanted.startsWith('@')
      ? []
      : [
          {
            key: 'words',
            name: `\u201c${wanted}\u201d`,
            detail: `Somebody like that in ${getPlayer()?.home.city ?? 'your town'}, made up by the world`,
            invented: true,
            pick: () => somebody(wanted)
          }
        ];

  // A name comes up in several places; the first of them is who was meant.
  const seen = new Set<string>();
  const wordy = /^(the|a|an|my|some)\b|\b(around|at|on|near|next to|down) (the|my|our)\b/i.test(wanted);
  const order = wordy
    ? [...near, ...described, ...known, ...listed, ...wiki]
    : kindOf
      ? [
          ...known,
          ...near,
          ...described,
          ...listed,
          ...wiki.filter(({ name }) => slug(name) !== slug(wanted))
        ]
      : [...known, ...listed, ...onX, ...site, ...wiki, ...byName, ...near, ...described];
  return order
    .map((hit) => ({
      ...hit,
      // Who turns out to be somebody's private page, or nobody at all, cannot answer.
      pick: async () => {
        const id = await hit.pick();
        return id && getActor(id)?.simulatable ? id : null;
      }
    }))
    .filter((hit) => {
      const key = hit.key.startsWith('place:') ? `${hit.name}${hit.detail}` : slug(hit.name) || hit.key;
      return !seen.has(key) && !!seen.add(key);
    })
    .slice(0, 12);
}

/* ---------------------------------------------------- reaching them ----------------------------------------------- */

const CHANNEL: Record<WayId, Channel> = {
  email: 'email',
  x: 'x_dm',
  sms: 'sms',
  call: 'call',
  visit: 'in_person'
};

function mailOf(actor: Actor): string | undefined {
  const { email } = actor.handles;
  if (email?.includes('@')) return email;
  const domain = email ?? (actor.kind === 'org' && actor.website ? ownHost(actor.website) : undefined);
  return domain && `partnerships@${domain}`;
}

const xAccount = (companyId?: Id) => {
  const social = tryService('social');
  return (companyId && social?.companyAccount(companyId)) || social?.me();
};

function ways(actorId: Id): PartnerWay[] {
  const actor = getActor(actorId);
  if (!actor?.simulatable) return [];
  const { x, phone } = actor.handles;
  const address = mailOf(actor);
  const place = spots.get(actorId) ?? talkWith(actorId)?.place;
  // The number of a stranger is not something one simply has. That of a shop hangs in its window.
  const number = phone && (actor.kind === 'org' || actor.relation.familiarity >= 8) ? phone : undefined;
  const list: PartnerWay[] = [];
  if (address)
    list.push({
      id: 'email',
      label: 'Mail',
      detail: address,
      blocked: playerEmail() ? undefined : 'You have no mail address yet. Set up Gmail first.'
    });
  if (x)
    list.push({
      id: 'x',
      label: 'Message on X',
      detail: `@${x}`,
      blocked: xAccount() ? undefined : 'You have no account on X yet.'
    });
  if (number)
    list.push({ id: 'sms', label: 'Text', detail: number }, { id: 'call', label: 'Call', detail: number });
  if (place)
    list.push({
      id: 'visit',
      label: 'Go there',
      detail: [place.address || place.name, place.city].filter(Boolean).join(', ')
    });
  // For whoever sells bread a text is the usual way; a mail is what nobody there reads.
  return number && !orgOf(actor)
    ? [...list.filter(({ id }) => id !== 'email'), ...list.filter(({ id }) => id === 'email')]
    : list;
}

async function propose({
  actorId,
  way,
  text,
  subject,
  companyId
}: Parameters<PartnersDesk['propose']>[0]): Promise<{ ok: boolean; message?: string }> {
  const actor = getActor(actorId);
  const words = text.trim();
  if (!actor?.simulatable) return { ok: false, message: PRIVATE };
  if (!words) return { ok: false, message: 'Write what you have in mind.' };
  const how = ways(actorId).find(({ id }) => id === way);
  if (!how) return { ok: false, message: `${actor.name} cannot be reached that way.` };
  if (how.blocked) return { ok: false, message: how.blocked };
  const before = talkWith(actorId);
  const place = spots.get(actorId) ?? before?.place;
  open({
    actorId,
    by: 'player',
    idea: words,
    companyId,
    channel: CHANNEL[way],
    address: how.detail,
    ...(place && { place }),
    said: way === 'call' || way === 'visit' ? [] : [{ from: 'player', text: words, at: clock.now() }]
  });
  const undo = (message: string): { ok: false; message: string } => {
    talks.set((s) => {
      if (before) s.byId[actorId] = before;
      else delete s.byId[actorId];
    });
    return { ok: false, message };
  };
  try {
    if (way === 'email') {
      const sent = sendEmail({
        to: [{ name: actor.name, email: how.detail }],
        subject: subject?.trim() || `Working together: ${partyName(companyId)}`,
        text: words
      });
      return sent ? { ok: true } : undo('The mail could not be sent.');
    }
    if (way === 'x') {
      const social = tryService('social');
      const from = xAccount(companyId);
      const to = await social?.lookup(actor.handles.x!);
      if (!social || !from || !to) return undo('X cannot be reached right now.');
      await social.sendMessage({ accountId: from.id, toId: to.id, text: words });
      return { ok: true };
    }
    if (way === 'sms') {
      sendSms(how.detail, words, actor.name);
      return { ok: true };
    }
    if (way === 'call') {
      // Nobody can think for ten seconds with a ringing phone in the hand.
      if (brainAvailable('live')) await think(actor, []).catch(() => undefined);
      openApp('phone', `/call/${encodeURIComponent(actorId)}`);
      return { ok: true };
    }
    return visit(actorId) ? { ok: true } : undo('Nobody knows where that is.');
  } catch (error) {
    return undo(error instanceof Error ? error.message : 'It could not be sent.');
  }
}

/** The newest mail thread with them, whoever wrote first. */
const lastThread = (actor: Actor): Id | undefined => {
  const address = mailOf(actor)?.toLowerCase();
  return mail
    .get()
    .items.filter(
      (m) =>
        m.folder !== 'drafts' &&
        m.brand !== 'docusign' &&
        (m.actorId === actor.id || (!!address && m.to.some(({ email }) => email.toLowerCase() === address)))
    )
    .sort((a, b) => b.at - a.at)[0]?.threadId;
};

/** Whoever wants to see money first sees it, and then says what it means. */
function sendMoney(
  ...[actorId, amountCents, source]: Parameters<PartnersDesk['sendMoney']>
): ReturnType<PartnersDesk['sendMoney']> {
  const actor = getActor(actorId);
  const talk = talkWith(actorId);
  if (!actor || !talk) return { ok: false, message: 'There is nobody to send it to.' };
  const paid = charge({
    source,
    amountCents,
    merchant: actor.name,
    memo: `For ${actor.name}`,
    category: 'other',
    ref: `partner:${actorId}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  const what = `${usd(amountCents)} from ${partyName(talk.companyId)} arrived in the account`;
  changeTalk(
    actorId,
    (t) =>
      void t.said.push({
        from: 'player',
        text: `(sent ${usd(amountCents)}, it has arrived)`,
        at: clock.now()
      })
  );
  record({
    text: `${playerName()} sent ${usd(amountCents)} to ${actor.name}`,
    who: [actorId],
    weight: 0.3,
    mine: true
  });
  if (actor.simulatable && !talk.over)
    schedule(
      'deals.inside',
      { actorId, what: `${what}. That is a fact, seen on the bank statement.` },
      { at: clock.now() + 20 * MINUTE, key: `inside:${actorId}` }
    );
  return { ok: true };
}

/** Walks in on them. The scene knows what was said so far and what the player came for. */
function visit(actorId: Id): boolean {
  const actor = getActor(actorId);
  const talk = talkWith(actorId);
  const outside = tryService('outside');
  const place = talk?.place ?? spots.get(actorId);
  if (!actor || !talk || !outside || !place) return false;
  void think(actor, []).catch(() => undefined);
  const said = talk.said
    .filter(({ at }) => at <= clock.now())
    .slice(-6)
    .map(
      ({ from, text }) => `${from === 'player' ? playerName() : actor.name}: ${quoted(text.slice(0, 300))}`
    )
    .join('\n');
  const { id } =
    outside
      .visits()
      .find((v) => v.kind === 'partners.visit' && v.status === 'open' && v.withIds.includes(actorId)) ??
    outside.arrange({
      kind: 'partners.visit',
      title: `Talk to ${actor.name}`,
      place,
      withIds: [actorId],
      situation: `${playerName()} comes by to talk about working together. Whoever decides at ${actor.name} is there and may have customers. ${
        said
          ? `So far:\n${said}`
          : `What ${playerName()} has in mind and has not said yet: ${quoted(talk.idea.slice(0, 500))}`
      }`
    });
  openApp('outside', `/visit/${id}`);
  return true;
}

function openChat(actorId: Id): void {
  const actor = getActor(actorId);
  const talk = talkWith(actorId);
  if (!actor) return;
  const { x, phone } = actor.handles;
  if (talk?.channel === 'x_dm' && x) return openApp('x', `/messages/compose?to=${encodeURIComponent(x)}`);
  if (talk?.channel === 'sms' && phone) return openApp('messages', `/thread/${encodeURIComponent(phone)}`);
  const thread = lastThread(actor);
  if (thread) return openApp('gmail', `/thread/${encodeURIComponent(thread)}`);
  if (phone && !mailOf(actor)) return openApp('messages', `/new?to=${encodeURIComponent(phone)}`);
  openApp('gmail', `/compose?to=${encodeURIComponent(mailOf(actor) ?? writesFrom(actor))}`);
}

/* ------------------------------------------------------- the list ------------------------------------------------- */

const agreementsOf = (actorId: Id): Agreement[] =>
  Object.values(agreements.get().items)
    .filter((a) => a.counterpartyId === actorId && a.owner === DEALS)
    .sort((a, b) => b.offeredAt - a.offeredAt);

function nextDuty(running: Agreement[], by: Obligation['by']): PartnerDuty | undefined {
  const [first] = running
    .flatMap(({ obligations }) => obligations)
    .filter(
      (o) => o.by === by && (o.status === 'open' || o.status === 'missed') && o.check?.kind !== 'exclusivity'
    )
    .sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));
  return first && { text: first.text, dueAt: first.dueAt, late: first.status === 'missed' };
}

const ENDS: Partial<Record<Agreement['status'], string>> = {
  completed: 'Everything agreed was done',
  terminated: 'Ended with notice',
  declined: 'The contract was declined',
  expired: 'Nobody signed in time',
  withdrawn: 'The contract was taken back'
};

function rowOf(actor: Actor, talk: Talk | undefined, contracts: Agreement[], now: Ms): PartnerRow {
  const running = contracts.filter(({ status }) => status === 'signed');
  const offer = contracts.find(({ status }) => status === 'offered');
  const said = talk?.said.filter(({ at }) => at <= now) ?? [];
  const last = said.at(-1);
  const newest = contracts[0];
  // Talks that began after the last contract are about something new.
  const talking =
    !!talk && !talk.over && (!newest || offer || talk.openedAt > (newest.endedAt ?? newest.offeredAt));
  const ended = [...contracts].filter(({ status }) => status !== 'signed' && status !== 'offered')[0];
  const base = {
    actorId: actor.id,
    name: actor.name,
    avatarUrl: picture(actor),
    fictional: !actor.real,
    companyId: talk?.companyId ?? newest?.companyId,
    by: talk?.by ?? (newest?.sentBy === 'player' ? ('player' as const) : ('them' as const)),
    lastAt: Math.max(
      last?.at ?? 0,
      talk?.openedAt ?? 0,
      Math.min(now, actor.relation.lastContactAt ?? 0),
      newest?.log.at(-1)?.at ?? 0
    ),
    last: last && {
      from: last.from === 'player' ? ('player' as const) : ('actor' as const),
      text: last.text
    },
    idea: talk?.idea,
    agreementIds: contracts.map(({ id }) => id)
  };
  if (running.length)
    return {
      ...base,
      state: 'now',
      stage: offer && offer.sentBy !== 'player' ? 'sign' : 'partner',
      since: Math.min(...running.map(({ signedAt = now }) => signedAt)),
      theyOwe: nextDuty(running, 'counterparty'),
      youOwe: nextDuty(running, 'player')
    };
  if (talking || offer) {
    const drafting = pendingTasks('deals.draft').some(({ payload }) => payload.actorId === actor.id);
    return {
      ...base,
      state: 'talks',
      stage: offer
        ? offer.sentBy === 'player'
          ? 'sent'
          : 'sign'
        : drafting
          ? 'drafting'
          : last?.from === 'actor'
            ? 'answered'
            : 'waiting',
      since: talk?.openedAt ?? offer!.offeredAt
    };
  }
  const why =
    talk?.over && talk.over.at >= (ended?.endedAt ?? 0)
      ? talk.over.why
      : ended?.status === 'breached'
        ? `${ended.brokenBy === 'counterparty' ? actor.name : 'You'} ${ended.handshake ? 'did not do what was agreed' : 'broke the contract'}`
        : ended && ENDS[ended.status];
  return {
    ...base,
    state: 'ended',
    stage: talk?.over?.by === 'them' && !ended ? 'no' : 'over',
    since: talk?.over?.at ?? ended?.endedAt ?? ended?.log.at(-1)?.at ?? base.lastAt,
    why
  };
}

function rows(): PartnerRow[] {
  const now = clock.now();
  const { byId } = talks.get();
  const with_ = new Set(Object.keys(byId));
  for (const a of Object.values(agreements.get().items))
    if (a.owner === DEALS && (a.kind === 'partnership' || a.kind === 'sponsorship'))
      with_.add(a.counterpartyId);
  return [...with_]
    .flatMap((id) => {
      const actor = getActor(id);
      return actor ? [rowOf(actor, byId[id], agreementsOf(id), now)] : [];
    })
    .sort((a, b) => b.lastAt - a.lastAt);
}

/* -------------------------------------------------------- service ------------------------------------------------- */

export const partners: PartnersDesk = {
  find,
  ways,
  propose,
  sendMoney,
  visit: (actorId) => void visit(actorId),
  openChat,
  rows,
  letGo: (actorId) =>
    changeTalk(actorId, (talk) => void (talk.over = { at: clock.now(), by: 'player', why: 'You let it go' })),
  endHandshake: (agreementId) => {
    const agreement = getAgreement(agreementId);
    if (agreement?.status !== 'signed' || !agreement.handshake) return;
    endAgreement(agreementId, 'terminated', 'You ended it');
    noteAbout(
      agreement.counterpartyId,
      `The player called off what we had shaken hands on: ${agreement.title}`,
      -6
    );
    tryService('agency')?.stir({
      actorIds: [agreement.counterpartyId],
      about: `${playerName()} called off the agreement "${agreement.title}" they had shaken hands on.`,
      within: 2 * HOUR
    });
  }
};

/** Somebody proposes something by themselves: from then on it stands in the same list as what the player began. */
function onInbound(actorId: Id | undefined, text: string, channel: Channel, at: Ms): void {
  const actor = actorId ? getActor(actorId) : undefined;
  if (!actor?.simulatable || talkWith(actor.id) || !TOGETHER.test(text)) return;
  if (!/\b(you|your|we|us)\b/i.test(text) || activeEmployees().some((e) => e.actorId === actor.id)) return;
  open({
    actorId: actor.id,
    by: 'them',
    idea: text,
    companyId: currentCompany()?.id,
    channel,
    openedAt: at,
    said: [{ from: 'actor', text: text.slice(0, 900), at }]
  });
}

export function startPartners(): Unsubscribe[] {
  return [
    thinkWith(think, keepWord),
    // Only those in talks have these, and then they matter more than anything else they could do.
    grantPowers('partners', partnerPowers, { always: true }),
    bus.on('mail.received', ({ actorId, text, category, provenance, folder, at }) => {
      if (category === 'primary' && folder === 'inbox' && provenance !== 'mirrored')
        onInbound(actorId, text, 'email', at);
    }),
    bus.on('sms.received', ({ actorId, body, at }) => onInbound(actorId, body, 'sms', at)),
    // After a handshake nobody sends notices. They notice that nothing came, and do what they do about it.
    bus.on('agreement.changed', ({ agreement, event, obligationId }) => {
      const duty = agreement.obligations.find(({ id }) => id === obligationId);
      if (!agreement.handshake || event !== 'missed' || duty?.by !== 'player') return;
      tryService('agency')?.stir({
        actorIds: [agreement.counterpartyId],
        about: `${partyName(agreement.companyId)} has not done what was agreed by handshake: ${duty.text}`,
        within: 3 * HOUR
      });
      notify({
        appId: 'partners',
        title: `${agreement.counterpartyName} is waiting`,
        body: duty.text,
        path: `/with/${encodeURIComponent(agreement.counterpartyId)}`,
        group: `partner:${agreement.counterpartyId}`,
        at: clock.now()
      });
    }),
    onTask('deals.inside', async ({ actorId, what }, task) => {
      const actor = getActor(actorId);
      const talk = talkWith(actorId);
      if (!actor?.simulatable || !talk || talk.over) return;
      if (!brainAvailable('react')) return { retryIn: 10 * MINUTE };
      try {
        await lookInside(actor, talk, what, task.at);
      } catch (error) {
        if (error instanceof BrainError && error.problem !== 'refused' && waitedFor(task) < 14 * DAY)
          return { retryIn: 10 * MINUTE };
        throw error;
      }
    }),
    onTask('deals.handshake', async (payload, task) => {
      if (!brainAvailable('react')) return { retryIn: 5 * MINUTE };
      try {
        await shake(payload, task.at);
      } catch (error) {
        if (error instanceof BrainError && error.problem !== 'refused' && waitedFor(task) < 7 * DAY)
          return { retryIn: 2 * MINUTE };
        throw error;
      }
    })
  ];
}
