import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { findActor, getActor, rememberActor } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { deliverEmail, notify, playerEmail } from '@/world/comms';
import { countryName, officialsOf } from '@/world/governments';
import { seatOf } from '@/world/governments/seats';
import { record } from '@/world/journal';
import { localName } from '@/world/local-names';
import { cancelSubscription, charge, subscribe, usd } from '@/world/money';
import { fullName, persona, personaAvatar } from '@/world/personas';
import { getPlayer, playerName } from '@/world/player';
import { receive } from './powers';
import { voiceIn, writers } from './steps';
import { government, HOST, isOver } from './state';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Voice } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The representative has been to see somebody and says what came of it. */
    'government.errand': { voiceId: Id; errandId: Id };
  }
}

type Outcome = { ok: true } | { ok: false; message: string };

/* ------------------------------------------- somebody who speaks for the player --------------------------------- */

/** The public register such a person stands in, where the country has one, and what a month costs, in dollars. */
const REGISTER: Record<string, { rule: string; monthly: [number, number] }> = {
  US: {
    rule: 'Listed under the Lobbying Disclosure Act: who pays, how much and about what is public every quarter.',
    monthly: [15_000, 45_000]
  },
  EU: {
    rule: 'Listed in the EU Transparency Register, or there are no meetings with commissioners.',
    monthly: [12_000, 30_000]
  },
  GB: {
    rule: 'Listed in the Register of Consultant Lobbyists, with the names of all clients.',
    monthly: [9_000, 22_000]
  },
  DE: {
    rule: 'Listed in the Lobbyregister of the Bundestag, with client and budget.',
    monthly: [9_000, 22_000]
  },
  FR: {
    rule: 'Listed in the register of interest representatives kept by the HATVP.',
    monthly: [8_000, 20_000]
  },
  CA: {
    rule: 'Listed in the federal Registry of Lobbyists, with every meeting reported.',
    monthly: [8_000, 18_000]
  }
};
const termsIn = (country: string) =>
  REGISTER[country] ?? {
    rule: 'Hands in a letter of authority from you before every meeting.',
    monthly: [2_500, 7_000] as [number, number]
  };

export interface Offer {
  id: Id;
  name: string;
  firm: string;
  about: string;
  avatarUrl: string;
  monthlyCents: Cents;
}

const BEFORE = [
  'ran the office of a member of parliament for nine years',
  'wrote speeches in the ministry of finance, then got bored',
  'was a trade attaché for twelve years and still has everybody’s private number',
  'was the spokesperson of an energy company through two crises',
  'led the committee staff for technology and commerce',
  'was a journalist in the capital before changing sides'
];
const WAY = [
  'Patient, says no to clients more often than to ministers.',
  'Fast, loud, known in every corridor and not loved in all of them.',
  'Quiet and exact; knows the text of a bill better than its authors.',
  'Charming, expensive lunches, gets the meeting and leaves the details to others.'
];

/** Two people one could take there. Always the same ones, all invented. */
export function offersIn(country: string): Offer[] {
  const { monthly } = termsIn(country);
  return [0, 1].map((i) => {
    const seed = `lobby:${country}:${i}`;
    const r = rng(seed);
    const known = localName(seed, country);
    const name = known?.name ?? fullName(seed);
    const second = (localName(`${seed}:partner`, country)?.name ?? fullName(`${seed}:partner`))
      .split(' ')
      .at(-1);
    return {
      id: `lobby_${country.toLowerCase()}_${i}`,
      name,
      firm: `${name.split(' ').at(-1)} & ${second} Public Affairs`,
      about: `${name.split(' ')[0]} ${BEFORE[(r.int(0, 2) + i * 3) % BEFORE.length]}. ${WAY[(r.int(0, 1) + i * 2) % WAY.length]}`,
      avatarUrl: personaAvatar(seed, known ? (known.presents === 'feminine' ? 'woman' : 'man') : undefined),
      monthlyCents: Math.round(r.float(...monthly) / 500) * 50_000
    };
  });
}
export const registerOf = (country: string): string => termsIn(country).rule;

export function hire(country: string, offerId: Id, source: PaySource): Outcome {
  if (voiceIn(country)) return { ok: false, message: 'Somebody already speaks for you there.' };
  const offer = offersIn(country).find(({ id }) => id === offerId);
  if (!offer) return { ok: false, message: 'This person is not available any more.' };
  const paid = subscribe({
    merchant: offer.firm,
    plan: `Representation in ${seatOf(country)?.city ?? countryName(country)}`,
    amountCents: offer.monthlyCents,
    interval: 'month',
    source,
    category: 'legal',
    ref: `government:${offer.id}`
  });
  if (!paid.ok) return paid;
  const seed = `${offer.id}:person`;
  const slug = offer.name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z]+/g, '.');
  const home = offer.firm
    .toLowerCase()
    .replace(/ public affairs$/, '')
    .replace(/[^a-z]+/g, '');
  const actor =
    getActor(offer.id) ??
    rememberActor({
      ...persona(seed),
      id: offer.id,
      kind: 'persona',
      name: offer.name,
      real: false,
      simulatable: true,
      handles: { email: `${slug}@${home}-affairs.example` },
      avatarUrl: offer.avatarUrl,
      headline: `Partner, ${offer.firm}`,
      bio: offer.about,
      occupation: `registered representative at ${offer.firm}, speaks for clients before the government of ${countryName(country)}`,
      location: seatOf(country)?.city ?? countryName(country),
      voice: 'frank, dry, knows everybody by first name, says what will not work before what might',
      reach: 900,
      relation: { sentiment: 5, familiarity: 10, notes: [] }
    });
  const client = writers()[0]?.name ?? playerName();
  const at = clock.now();
  government.set((s) => {
    s.voices = [
      ...(s.voices ?? []),
      {
        id: newId('voice'),
        country,
        actorId: actor.id,
        name: offer.name,
        monthlyCents: offer.monthlyCents,
        since: at,
        subscriptionId: paid.subscription.id,
        client,
        errands: []
      }
    ];
  });
  record({
    text: `${offer.name} of ${offer.firm} is registered to speak for ${client} before the government of ${countryName(country)}, for ${usd(offer.monthlyCents)} a month.`,
    who: [actor.id],
    public: true,
    weight: 0.3,
    at
  });
  return { ok: true };
}

const editVoice = (id: Id, recipe: (voice: Voice) => void): void =>
  government.set((s) => {
    const voice = (s.voices ?? []).find((one) => one.id === id);
    if (voice) recipe(voice);
  });

export function dismiss(id: Id): void {
  const voice = (government.get().voices ?? []).find((one) => one.id === id);
  if (!voice || voice.endedAt) return;
  if (voice.subscriptionId) cancelSubscription(voice.subscriptionId);
  editVoice(id, (one) => void (one.endedAt = clock.now()));
}

export function sendOut(id: Id, text: string): Outcome {
  const voice = (government.get().voices ?? []).find((one) => one.id === id);
  const words = text.trim().slice(0, 900);
  if (!voice || voice.endedAt) return { ok: false, message: 'Nobody speaks for you there any more.' };
  if (words.length < 15) return { ok: false, message: 'Say in a sentence what they should achieve.' };
  if (voice.errands.some(({ report }) => !report))
    return { ok: false, message: 'They are still on your last errand.' };
  const at = clock.now();
  const errandId = newId('errand');
  editVoice(id, (one) => void one.errands.push({ id: errandId, at, text: words }));
  schedule('government.errand', { voiceId: id, errandId }, { at: at + chaos.float(10, 40) * HOUR });
  return { ok: true };
}

const ERRAND = `You are the person on the card: registered to speak for a client before a government of this world. You have been to see one of the officials on the list, or their staff, about what the client wants. Tell the client what came of it.
It goes as such things really go: you get a hearing, not a decision. A good, concrete request that also serves the country opens a door; a vague one, a selfish one or one against the line of the government does not. Never offer or promise anything of value to an official; if the client asks for that, refuse, and say that you would lose your licence and they would face a prosecutor.
with is the handle of whoever you saw. report is what you write to the client, whom you call 'you', 60 to 130 words, frank, first person, concrete: who said what, what they really care about, what to do next. Only what stands on the card, in the list and in earlier errands has happened before. does is meeting when they agreed to see the client in person (to get that is what you are paid for: whoever brings jobs or investment, or is hit by something on the table, mostly gets it), order when they are ready to have something drawn up now (rare, only when it is clearly in their own interest), otherwise nothing. what is for a meeting its subject, for an order exactly what is to be decided, otherwise empty.
No crimes, illnesses, affairs or family matters of real people, nothing about elections.`;

async function errand(voiceId: Id, errandId: Id, at: Ms): Promise<void> {
  const voice = (government.get().voices ?? []).find(({ id }) => id === voiceId);
  const job = voice?.errands.find(({ id }) => id === errandId);
  const actor = voice && getActor(voice.actorId);
  if (!voice || !job || job.report || !actor) return;
  const people = officialsOf(voice.country).slice(0, 10);
  const acts = government.get().acts.filter((act) => act.country === voice.country && !isOver(act));
  const said = await brain.json({
    task: 'government.errand',
    lane: 'react',
    system: ERRAND,
    maxTokens: 800,
    prompt: `${worldBrief({ at, news: 4 })}
<you>
${actor.name}, ${actor.headline}. ${actor.bio} Capital: ${seatOf(voice.country)?.city ?? countryName(voice.country)}. Client: ${voice.client}, led by ${playerName()}.
</you>
<officials>
${people.map((one) => `${one.handle || `none:${one.name}`}: ${one.name}, ${one.role}${(findActor('x', one.handle)?.relation.notes ?? []).slice(-2).map(({ text }) => ` Remembers: ${oneLine(text)}`)}`).join('\n')}
</officials>
<on_the_table>
${
  acts
    .slice(0, 5)
    .map((act) => `- ${oneLine(act.title)} (${act.status}): ${oneLine(act.summary)}`)
    .join('\n') || '- nothing'
}
</on_the_table>
<earlier_errands>
${
  voice.errands
    .filter(({ report }) => report)
    .slice(-3)
    .map(({ text, report }) => `- ${oneLine(text)} -> ${oneLine(report?.text ?? '')}`)
    .join('\n') || '- none'
}
</earlier_errands>
<wants>
${oneLine(job.text)}
</wants>`,
    schema: z.object({
      with: z.string(),
      report: z.string(),
      does: z.enum(['nothing', 'meeting', 'order']),
      what: z.string()
    })
  });
  const key = said.with.replace(/^@/, '').toLowerCase();
  const official =
    people.find((one) => (one.handle || `none:${one.name}`).toLowerCase() === key) ?? people[0];
  const text = said.report.trim();
  if (!text || !official) return;
  editVoice(voiceId, (one) => {
    const target = one.errands.find(({ id }) => id === errandId);
    if (target) target.report = { at, text, with: `${official.name}, ${official.role}` };
  });
  record({
    text: `${voice.name} saw ${official.name} (${official.role}, ${official.of}) for ${voice.client}: ${job.text.slice(0, 200)}`,
    who: [actor.id],
    weight: 0.35,
    at
  });
  const about = said.what.trim();
  if (said.does === 'meeting' && about)
    await receive(official, { startsAt: at + chaos.int(4, 11) * DAY, about, byVoice: voice.name });
  if (said.does === 'order' && about && official.kind !== 'office' && official.handle)
    schedule(
      'government.look',
      {
        by: official.handle,
        order: `${about} (${voice.name} brought it up for ${voice.client}.)`.slice(0, 600)
      },
      { at: at + chaos.float(20, 60) * HOUR, key: 'government.order' }
    );
  if (playerEmail())
    deliverEmail({
      from: { name: voice.name, email: actor.handles.email ?? `office@${HOST}` },
      actorId: actor.id,
      subject: `${countryName(voice.country)}: what ${official.name} said`,
      text,
      category: 'primary',
      provenance: 'simulated',
      at
    });
  else
    notify({
      appId: 'chrome',
      title: `${voice.name} reports from ${seatOf(voice.country)?.city ?? countryName(voice.country)}`,
      body: text.slice(0, 140),
      url: `https://${HOST}/country/${voice.country}`,
      at
    });
}

/* ----------------------------------------------------- donations -------------------------------------------------- */

export interface GiftRules {
  /** Who may give, as the law there has it. */
  law: string;
  /** What everybody can read about it afterwards. */
  open: string;
  /** Why somebody from elsewhere cannot, in the words of the form. */
  foreign: string;
  /** Per person and year, dollars. */
  most?: number;
  /** Below this it is no donation in the sense of the law, and nobody asks where it comes from. Dollars. */
  small?: number;
  parties: string[];
}
const GIFTS: Record<string, GiftRules> = {
  US: {
    law: 'Only citizens and holders of a green card may give, from their own money. Companies may not give to a party at all.',
    open: 'Name, job and employer of everybody who gives more than $200 are public.',
    foreign:
      'You live outside the United States. Federal law (52 U.S.C. 30121) forbids foreign nationals to give anything to a party or a candidate, in any election, and forbids the party to take it.',
    most: 44_300,
    parties: ['Democratic National Committee', 'Republican National Committee']
  },
  GB: {
    law: 'Anything over £500 may only come from somebody on a UK electoral register, or from a company that does business there.',
    open: 'Large donations are published by the Electoral Commission every quarter.',
    foreign:
      'You are not on a UK electoral register. A party has to send back anything over £500 from you within 30 days.',
    small: 600,
    parties: [
      'Conservative Party',
      'Green Party',
      'Labour Party',
      'Liberal Democrats',
      'Reform UK',
      'Scottish National Party'
    ]
  },
  CA: {
    law: 'Only citizens and permanent residents may give. Companies and unions may not.',
    open: 'Names of everybody who gives more than $200 are published by Elections Canada.',
    foreign: 'You live outside Canada. Only citizens and permanent residents may give to a party there.',
    most: 1_300,
    parties: [
      'Bloc Québécois',
      'Conservative Party of Canada',
      'Liberal Party of Canada',
      'New Democratic Party'
    ]
  },
  DE: {
    law: 'Germans and other citizens of the EU may give without limit, everybody else at most 1,000 euros.',
    open: 'Names behind more than 10,000 euros a year are published.',
    foreign: 'You live outside the EU. A German party may take at most 1,000 euros from you.',
    small: 1_100,
    parties: ['AfD', 'Bündnis 90/Die Grünen', 'CDU', 'CSU', 'Die Linke', 'SPD']
  },
  FR: {
    law: 'Only people may give, French or living in France, at most 7,500 euros a year. Companies may not.',
    open: 'The accounts of the parties are published every year.',
    foreign:
      'You do not live in France and are not known to be French. A party may not take anything from you.',
    most: 8_000,
    parties: [
      'La France insoumise',
      'Les Républicains',
      'Parti socialiste',
      'Rassemblement national',
      'Renaissance'
    ]
  },
  JM: {
    law: 'People and companies may give. Foreign governments and their agencies may not. One donor may give at most five percent of what a party may spend.',
    open: 'Large donations in an election campaign have to be declared to the Electoral Commission.',
    foreign: '',
    most: 195_000,
    parties: ['Jamaica Labour Party', "People's National Party"]
  }
};
export const giftRules = (country: string): GiftRules | undefined => GIFTS[country];

const YEAR = 365 * DAY;
const givenTo = (country: string): Cents =>
  (government.get().gifts ?? [])
    .filter((gift) => gift.country === country && clock.now() - gift.at < YEAR)
    .reduce((sum, { cents }) => sum + cents, 0);

const isFrom = (country: string): boolean => getPlayer()?.home.countryCode === country;
const inUnion = (): boolean => {
  const home = getPlayer()?.home.countryCode ?? '';
  return 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.includes(home);
};

/** Why the player may not give, or not that much. Undefined when they may. */
export function notAllowed(country: string, cents: Cents): string | undefined {
  const rules = GIFTS[country];
  if (!rules) return 'There is no party here that takes donations from abroad.';
  const all = cents + givenTo(country);
  const stranger = !isFrom(country) && !(country === 'DE' && inUnion());
  if (stranger && rules.foreign && all > (rules.small ?? 0) * 100) return rules.foreign;
  if (rules.most && all > rules.most * 100)
    return `That is over the limit of about ${usd(rules.most * 100)} a year for one person.`;
  return undefined;
}

export function donate(country: string, to: string, cents: Cents, source: PaySource): Outcome {
  if (!GIFTS[country]?.parties.includes(to)) return { ok: false, message: 'Choose who gets it.' };
  if (!Number.isFinite(cents) || cents < 100)
    return { ok: false, message: 'Enter an amount of a dollar or more.' };
  const why = notAllowed(country, cents);
  if (why) return { ok: false, message: why };
  const paid = charge({
    source,
    amountCents: Math.round(cents),
    merchant: to,
    memo: 'Donation (simulated)',
    category: 'donation',
    ref: 'government:gift'
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  const at = clock.now();
  const gift = { id: newId('gift'), at, country, to, cents: Math.round(cents), by: playerName() };
  government.set((s) => void (s.gifts = [...(s.gifts ?? []), gift]));
  const large = cents >= 100_000;
  record({
    text: `${playerName()} gave ${usd(gift.cents)} to ${to} (${countryName(country)}).${large ? ' It stands in the public list of donors.' : ''}`,
    who: [],
    public: large,
    weight: large ? 0.4 : 0.15,
    at
  });
  if (playerEmail())
    deliverEmail({
      from: { name: to, email: `donors@${HOST}` },
      subject: `Receipt for your donation of ${usd(gift.cents)}`,
      text: `*Simulated receipt, written for this game. The real party got nothing and did not write this.*\n\n${usd(gift.cents)} received on ${inHomeTime(at, { month: 'long', day: 'numeric', year: 'numeric' })} from ${playerName()}.\n\n${GIFTS[country].open}\n\nA donation buys no decision and no meeting.`,
      category: 'updates',
      provenance: 'simulated',
      at
    });
  return { ok: true };
}

export const startCapital = (): Unsubscribe[] => [
  onTask('government.errand', async ({ voiceId, errandId }, task) => {
    try {
      await errand(voiceId, errandId, task.at);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      if (error.problem !== 'refused' && error.problem !== 'bad_output') return { retryIn: 2 * HOUR };
      if (waitedFor(task) < DAY) return { retryIn: 30 * MINUTE };
      editVoice(voiceId, (one) => {
        const target = one.errands.find(({ id }) => id === errandId);
        if (target)
          target.report = {
            at: clock.now(),
            text: 'Nobody had time for me this week. Ask me again, in other words.',
            with: 'nobody'
          };
      });
    }
    return undefined;
  }),
  // The fee was not paid for good: they take other clients.
  bus.on('money.subscription', ({ subscription, event }) => {
    if (event === 'started' || subscription.status === 'active') return;
    const voice = (government.get().voices ?? []).find(
      ({ subscriptionId, endedAt }) => subscriptionId === subscription.id && !endedAt
    );
    if (voice && subscription.status === 'canceled')
      editVoice(voice.id, (one) => void (one.endedAt = clock.now()));
  })
];
