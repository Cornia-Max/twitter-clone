import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp, hash, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { actorCard, converse, getActor, rememberActor } from '@/world/actors';
import { deliverEmail, handleMailTo } from '@/world/comms';
import { faces } from '@/world/faces';
import { lookUp } from '@/world/lookup';
import { charge, usd } from '@/world/money';
import { LAST_NAMES } from '@/world/names';
import { readFiles } from '@/world/papers/read';
import { playerName } from '@/world/player';
import { actorBase, firmName, freeDomain, homeOf, lawyerActor, nameIn } from './cast';
import { withoutQuote } from './clerk';
import { termsOf } from './courts';
import { change, enter, openDeadlines, opponentOf, partyOf } from './docket';
import { objection, submit } from './filing';
import { draft as writePaper, day, recordOf } from './minds';
import { creditPlayer } from './money';
import { findDefendant } from './find';
import { open } from './open';
import { PORTAL, portalLink, portalMail } from './portal';
import { makeOffer } from './settle';
import { caseOf, courtOf, engagementFor, engagementsWith, law } from './state';
import { plan } from './steps';
import type { Actor } from '@/contracts/actors';
import type { Picture } from '@/world/personas';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Deadline, LegalCase } from '@/contracts/law';
import type { PaySource } from '@/contracts/money';
import type { Task } from '@/kernel/scheduler';
import type { Power } from '@/world/powers';
import type {
  ClientFile,
  Engagement,
  FilingType,
  Firm,
  LawBill,
  Lawyer,
  MatterDocument,
  Review
} from './state';

/* The player's own side: lawyers of a city, what they cost, what they write, and how good that is. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'law.reply': { engagementId: Id };
    'law.revise': { engagementId: Id; documentId: Id; notes: string };
    'law.bill': { engagementId: Id; billId?: Id };
  }
}

/* ---------------------------------------------------- the market -------------------------------------------------- */

/** What an hour costs there compared with the United States. */
export const LEVEL: Record<string, number> = {
  US: 1,
  GB: 0.9,
  CA: 0.75,
  AU: 0.8,
  DE: 0.7,
  FR: 0.7,
  NL: 0.7,
  IE: 0.75,
  SG: 0.8,
  JM: 0.35,
  TT: 0.35,
  BB: 0.4,
  IN: 0.2,
  NG: 0.18,
  KE: 0.18,
  ZA: 0.3,
  BR: 0.3,
  MX: 0.3
};

/** Eight seats, from the office above the laundromat to the forty-second floor. Price and quality are only loosely related. */
interface Seat {
  ref: string;
  firm: number;
  size: number;
  hourly: number;
  years: number;
  skill: number;
  honesty: number;
  diligence: number;
  initials: string;
}

function seats(seed: string, level: number): Seat[] {
  const r = rng(`lawyers:${seed}`);
  const sizes = [1, 1, 4, 12, 45, 400];
  return Array.from({ length: 9 }, (_, i) => {
    // Whoever works alone has nobody else at that address.
    const firm = i < sizes.length ? i : i - 3;
    const size = sizes[firm];
    const years = r.int(2, 34);
    const prestige = Math.log10(size + 1) / 2.6;
    const skill = clamp(r.gauss(0.42 + prestige * 0.25 + Math.min(years, 20) * 0.006, 0.17), 0.08, 0.97);
    return {
      ref: `s${i + 1}`,
      firm,
      size,
      hourly:
        Math.max(4, Math.round(((160 + prestige * 620 + years * 7) * r.float(0.75, 1.35) * level) / 5)) * 5,
      years,
      skill,
      honesty: clamp(r.gauss(0.62, 0.24), 0.05, 0.98),
      diligence: clamp(r.gauss(0.6, 0.22), 0.05, 0.98),
      initials: `${r.pick([...'ABCDEFGHIJKLMNOPRSTVYZ'])}. ${r.pick([...'ABCDEFGHIJKLMNOPQRSTUVWYZ'])}.`
    };
  });
}

const CASTING = `You invent the lawyers of one city for a simulated world: fictional people and fictional firms, none of which exist. For each seat you get facts; write who sits there.
- name: a person of that place with these initials. firm: the name on the door, the same for seats with the same firm letter, as law firms are really named there; never the name of a real firm.
- practice: two to four fields, narrow for boutiques, "whatever comes through the door" for solos. Between them the seats cover business disputes, contracts and company formation, intellectual property and technology, employment, consumer matters, and regulators.
- profile: two or three sentences of what this lawyer once typed into the box "About me" between two clients: where they studied, whom they worked for before, the last matters they are glad about, for some a sentence about golf or church. Nine different people typed these, so length, order and care differ. Their weaknesses are not theirs to announce.
- street: a plausible street address without city. about: the firm in one sentence.
- voice: how they write to clients. picture: who is on the photo of their page.
- reviews: none to three by former clients, with 1 to 5 stars, typed on a phone after it was over: what it was about and how it ended for them. A client knows the bill, the waiting and the result, not the law. How good the lawyer really is shows only in what happened to them; some blame the lawyer for the judge, and some praise one who was lucky.`;

interface Cast {
  ref: string;
  name: string;
  firm: string;
  street: string;
  about: string;
  practice: string[];
  profile: string;
  voice: string;
  /** The face on their page. */
  picture: Picture;
  reviews: Review[];
}

const strengths = (seat: Seat): string =>
  `${seat.skill > 0.72 ? 'very good' : seat.skill > 0.45 ? 'solid' : 'mediocre'}, ${seat.honesty > 0.6 ? 'straight' : seat.honesty > 0.35 ? 'puts it nicer than it is' : 'oversells and overbills'}, ${seat.diligence > 0.55 ? 'reliable' : 'disorganised'}`;

async function cast(list: Seat[]): Promise<Cast[]> {
  const home = homeOf();
  const { lawyers } = await brain.json({
    task: 'law.lawyers',
    lane: 'live',
    system: CASTING,
    prompt: `City: ${home.city}, ${home.region}, ${home.country}\n${list
      .map(
        (s) =>
          `${s.ref}: firm ${'ABCDEF'[s.firm]} (${s.size === 1 ? 'one lawyer' : `${s.size} lawyers`}), ${s.initials}, ${s.years} years in practice, ${s.hourly} dollars an hour; really: ${strengths(s)}`
      )
      .join('\n')}`,
    maxTokens: 5000,
    schema: z.object({
      lawyers: z.array(
        z.object({
          ref: z.string(),
          name: z.string(),
          firm: z.string(),
          street: z.string(),
          about: z.string(),
          practice: z.array(z.string()),
          profile: z.string(),
          voice: z.string(),
          picture: z.enum(['man', 'woman', 'none']),
          reviews: z.array(z.object({ stars: z.number(), text: z.string() }))
        })
      )
    })
  });
  return lawyers;
}

/** Names from the telephone book, for a world without Claude. */
function sketched(list: Seat[], seed: string): Cast[] {
  const fields = [
    ['General practice', 'Contracts'],
    ['Consumer disputes', 'Small claims'],
    ['Employment', 'Civil litigation'],
    ['Intellectual property', 'Technology'],
    ['Company formation', 'Contracts', 'Investments'],
    ['Commercial litigation', 'Regulatory', 'Mergers and acquisitions']
  ];
  return list.map((s) => {
    const f = rng(`${seed}:firm:${s.firm}`);
    const name = nameIn(`${seed}:${s.ref}`, homeOf().countryCode);
    return {
      ref: s.ref,
      name,
      firm:
        s.size === 1
          ? `Law Office of ${name}`
          : firmName(`${seed}:${s.firm}`, homeOf().countryCode).replace(/ (LLP|PC)$/, ''),
      street: `${f.int(12, 1900)} ${f.pick(LAST_NAMES)} Street`,
      about: `${s.size === 1 ? 'A one-lawyer office' : `${s.size} lawyers`} in ${homeOf().city}.`,
      practice: fields[s.firm],
      profile: `In practice for ${s.years} years. ${fields[s.firm].join(', ')}.`,
      voice: 'short and businesslike',
      picture: 'none',
      reviews: []
    };
  });
}

let looking: Promise<void> | undefined;

/** The lawyers one can find where the player lives. Written once per city. */
export function openMarket(): Promise<void> {
  const home = homeOf();
  const place = `${home.city}:${home.countryCode}`;
  if (law.get().marketOf === place) return Promise.resolve();
  looking ??= (async () => {
    const list = seats(place, LEVEL[home.countryCode] ?? 0.45);
    const known = new Map(
      (brainAvailable() ? await cast(list) : []).map((who) => [/s\d/.exec(who.ref)?.[0], who])
    );
    // Whoever Claude left out has a name and a number like everybody else in the telephone book.
    const people = sketched(list, place).map((plain) => {
      const who = known.get(plain.ref);
      return who?.name.trim() && who.firm.trim() ? { ...who, ref: plain.ref } : plain;
    });
    const hosts = new Map<number, string>();
    for (const seat of list) {
      const who = people.find(({ ref }) => ref === seat.ref);
      if (!who) continue;
      const first = people.find(({ ref }) => list.find((s) => s.ref === ref)?.firm === seat.firm) ?? who;
      const domain =
        hosts.get(seat.firm) ??
        (await freeDomain(first.firm)) ??
        `${first.firm.toLowerCase().replace(/[^a-z]+/g, '')}law.com`;
      hosts.set(seat.firm, domain);
      settle(seat, who, first, domain, place);
    }
    law.set((s) => void (s.marketOf = place));
  })().finally(() => (looking = undefined));
  return looking;
}

function settle(seat: Seat, who: Cast, house: Cast, domain: string, place: string): void {
  const home = homeOf();
  const firmId = `firm_${hash(`${place}:${seat.firm}`).toString(36)}`;
  const id = `lawyer_${hash(`${place}:${seat.ref}`).toString(36)}`;
  const city = home.countryCode === 'US' ? `${home.city}, ${home.region}` : `${home.city}, ${home.country}`;
  const r = rng(id);
  const firm: Firm = {
    id: firmId,
    name: house.firm.trim(),
    city,
    address: house.street.trim(),
    domain,
    founded: new Date(clock.now()).getFullYear() - Math.max(seat.years, r.int(4, 60)),
    size: seat.size,
    about: house.about.trim()
  };
  rememberActor({
    ...actorBase(firmId),
    interests: ['law', 'lawyer', 'attorney', ...new Set(house.practice)],
    id: firmId,
    kind: 'org',
    name: firm.name,
    real: false,
    simulatable: true,
    handles: { email: `office@${domain}` },
    website: `https://${domain}`,
    headline: firm.about,
    bio: `Law firm in ${city}, ${firm.address}. ${firm.size === 1 ? 'One lawyer' : `${firm.size} lawyers`}, founded ${firm.founded}.`,
    location: city,
    voice:
      'the front desk of a law firm: takes the matter down, asks for names to check conflicts, promises a call back',
    reach: 200 + firm.size * 20
  });
  const title =
    seat.years < 6
      ? 'Associate'
      : firm.size === 1
        ? 'Principal'
        : seat.years < 11
          ? 'Senior Associate'
          : 'Partner';
  lawyerActor({
    id,
    seed: id,
    avatarUrl: faces().any(id, who.picture, 27 + seat.years),
    name: who.name.trim(),
    firm: firm.name,
    domain,
    city,
    headline: `${title}, ${firm.name}. ${who.practice.join(', ')}`,
    bio: `${who.profile} Charges ${usd(seat.hourly * 100)} an hour.`,
    voice: `${who.voice}. ${seat.honesty < 0.35 ? 'Promises more than the file supports and never admits a mistake.' : seat.honesty < 0.6 ? 'Puts bad news gently.' : 'Says plainly when a case is weak.'} ${seat.diligence < 0.4 ? 'Slow to answer, mixes things up.' : ''}`
  });
  const lawyer: Lawyer = {
    id,
    firmId,
    name: who.name.trim(),
    title,
    practice: who.practice.slice(0, 4),
    hourlyCents: seat.hourly * 100,
    retainerCents: Math.round((seat.hourly * r.pick([6, 8, 10, 14])) / 50) * 5000,
    skill: seat.skill,
    honesty: seat.honesty,
    diligence: seat.diligence,
    admitted: new Date(clock.now()).getFullYear() - seat.years,
    licence: String(r.int(60_000, 360_000)),
    profile: who.profile.trim(),
    reviews: who.reviews
      .slice(0, 3)
      .map(({ stars, text }) => ({ stars: clamp(Math.round(stars), 1, 5), text: text.trim() }))
      .filter(({ text }) => text)
  };
  law.set((s) => {
    s.firms[firmId] = firm;
    s.lawyers[id] = lawyer;
  });
}

/* --------------------------------------------------- engagement -------------------------------------------------- */

const patch = (id: Id, recipe: (e: Engagement) => void): Engagement | undefined => {
  law.set((s) => {
    const e = s.engagements[id];
    if (e) recipe(e);
  });
  return law.get().engagements[id];
};

/** The portal tells the client by mail that something waits there. */
function announce(e: Engagement, subject: string, text: string, at: Ms, important = true): void {
  const lawyer = law.get().lawyers[e.lawyerId];
  const firm = law.get().firms[e.firmId];
  if (!lawyer || !firm) return;
  const link = portalLink(`/matters/${e.id}`);
  deliverEmail({
    from: { name: firm.name, email: `notifications@${PORTAL}` },
    actorId: lawyer.id,
    brand: 'clio',
    subject,
    text: `${text}\n\n${link}`,
    html: portalMail(firm.name, text, link),
    category: 'primary',
    important,
    provenance: 'simulated',
    threadId: `law:matter:${e.id}:${hash(subject).toString(36)}`,
    at
  });
}

function engagementLetter(
  lawyer: Lawyer,
  firm: Firm,
  e: Pick<Engagement, 'matter' | 'retainerCents' | 'hourlyCents' | 'contingency' | 'about'>,
  file?: LegalCase
): string {
  const matter = file
    ? `We act for ${file[file.playerIs].name} in ${file.title}${file.docket ? `, ${file.docket}, before the ${file.court}` : ''} (${file.cause}), and in talks to settle it. An appeal would be a new matter.`
    : `You asked us for help with the following, in your words: \u201c${e.about.trim()}\u201d We act in this matter only.`;
  return `Dear ${playerName()},

Thank you for asking ${firm.name} to represent you. This letter sets out the terms.

1. **Matter.** ${matter}
2. **Who does the work.** ${lawyer.name}, ${lawyer.title.toLowerCase()}, is responsible for the matter.
3. **Fees.** ${!e.contingency && !e.hourlyCents ? 'This is legal aid. You pay nothing.' : e.contingency ? `Our fee is ${Math.round(e.contingency * 100)}% of whatever is recovered, by judgment or settlement. If nothing is recovered, you owe no fee. Court fees are yours.` : `We charge ${usd(e.hourlyCents)} per hour, in steps of six minutes, for everything done on the matter: reading, writing, calls, messages, hearings. Court fees and costs are extra.`}
4. **Retainer.** ${e.retainerCents ? `Before we start, ${usd(e.retainerCents)} is paid into our client trust account. Invoices are paid from it first. What is left at the end is returned.` : 'None.'}
5. **Invoices.** Every two weeks, due within 10 days. If an invoice stays unpaid for more than 30 days we may withdraw.
6. **What we need from you.** The truth, all documents, and quick answers. We cannot protect you from facts we do not know. What you tell us stays between us.
7. **No promise.** No lawyer can promise a result.
8. **Ending it.** You may end this engagement at any time.

${lawyer.name}
${firm.name}`;
}

export function proposeEngagement(
  lawyerId: Id,
  input: { about: string; retainerCents: number; contingency?: number; caseId?: Id; companyId?: Id; at?: Ms }
): Engagement | null {
  const { lawyers, firms, engagements } = law.get();
  const lawyer = lawyers[lawyerId];
  const firm = lawyer && firms[lawyer.firmId];
  if (!lawyer || !firm) return null;
  const at = input.at ?? clock.now();
  const file = caseOf(input.caseId);
  const id = newId('mat');
  const matter = file?.title ?? (input.about.split(/[.:\n]/)[0].slice(0, 70) || 'General advice');
  const base = {
    matter,
    about: input.about,
    hourlyCents: lawyer.hourlyCents,
    retainerCents: input.retainerCents,
    contingency: input.contingency
  };
  const letter: MatterDocument = {
    id: newId('mdoc'),
    at,
    name: 'Engagement letter.pdf',
    kind: 'engagement',
    status: 'waiting',
    text: engagementLetter(lawyer, firm, base, file)
  };
  const engagement: Engagement = {
    ...base,
    id,
    lawyerId,
    firmId: firm.id,
    number: String(hash(id) % 90_000).padStart(5, '0'),
    caseId: file?.id,
    companyId: input.companyId ?? file?.companyId,
    status: 'proposed',
    at,
    trustCents: 0,
    time: [],
    bills: [],
    messages: [],
    documents: [letter],
    tasks: [
      { id: newId('mtask'), at, what: 'Review and sign the engagement letter' },
      ...(input.retainerCents
        ? [{ id: newId('mtask'), at, what: `Pay the retainer of ${usd(input.retainerCents)}` }]
        : [])
    ],
    readAt: at
  };
  law.set((s) => {
    // A new offer for the same matter replaces the unsigned one.
    for (const old of Object.values(engagements))
      if (old.lawyerId === lawyerId && old.status === 'proposed') delete s.engagements[old.id];
    s.engagements[id] = engagement;
  });
  announce(
    engagement,
    `${firm.name}: engagement letter for ${matter}`,
    `Hello ${playerName()},\n\n${lawyer.name} has shared an engagement letter with you. We start when it is signed${input.retainerCents ? ` and the retainer of ${usd(input.retainerCents)} has been paid` : ''}.`,
    at
  );
  return engagement;
}

export function signEngagement(
  id: Id,
  signedName: string,
  source: PaySource | null
): { ok: true } | { ok: false; message: string } {
  const e = law.get().engagements[id];
  const lawyer = e && law.get().lawyers[e.lawyerId];
  if (!e || !lawyer || e.status !== 'proposed')
    return { ok: false, message: 'This offer is no longer open.' };
  if (!signedName.trim()) return { ok: false, message: 'Type your full name to sign.' };
  const at = clock.now();
  if (e.retainerCents) {
    if (!source) return { ok: false, message: 'Choose how to pay the retainer.' };
    const paid = charge({
      source,
      amountCents: e.retainerCents,
      merchant: law.get().firms[e.firmId]?.name ?? 'Law firm',
      memo: `Retainer, ${e.matter}`,
      category: 'legal',
      ref: `matter:${id}`
    });
    if (!paid.ok) return { ok: false, message: paid.message };
  }
  const firm = law.get().firms[e.firmId];
  patch(id, (d) => {
    d.status = 'active';
    d.at = at;
    d.trustCents = d.retainerCents;
    if (d.retainerCents)
      d.bills.push({
        id: newId('bill'),
        number: '001',
        at,
        dueAt: at,
        kind: 'retainer',
        amountCents: d.retainerCents,
        fromTrustCents: 0,
        paidAt: at
      });
    for (const doc of d.documents)
      if (doc.kind === 'engagement')
        Object.assign(doc, { status: 'approved', signedAt: at, signedName: signedName.trim() });
    for (const task of d.tasks) task.doneAt ??= at;
  });
  const file = caseOf(e.caseId);
  if (file && file.stage !== 'closed') {
    change(
      file.id,
      (d) =>
        void (d[d.playerIs].counsel = { firm: firm?.name ?? '', lawyer: lawyer.name, actorId: lawyer.id })
    );
    if (file.filedAt)
      enter(file.id, {
        at,
        by: file.playerIs,
        kind: 'notice',
        title: `Notice of appearance by ${lawyer.name}`,
        text: `${lawyer.name} of ${firm?.name} enters an appearance as counsel for ${partyOf(file).name}. All further papers are to be sent to counsel.`
      });
    plan(file.id, 'counsel', at + wait(lawyer, 0.6));
  }
  schedule('law.bill', { engagementId: id }, { at: at + 14 * DAY, key: `law:bill:${id}` });
  return { ok: true };
}

/** How long something lies on their desk. */
const wait = (lawyer: Lawyer, days: number): Ms => days * (1.8 - lawyer.diligence * 1.2) * DAY;

export function endEngagement(id: Id, why: string, at: Ms = clock.now()): void {
  const e = law.get().engagements[id];
  if (!e || e.status === 'ended') return;
  invoice(id, at);
  const now = law.get().engagements[id];
  const back = now.trustCents;
  patch(id, (d) => {
    d.status = 'ended';
    d.endedAt = at;
    d.endedWhy = why;
    d.trustCents = 0;
    // Nobody will file what was still waiting for a word from the client.
    for (const doc of d.documents) if (doc.status === 'waiting') doc.status = 'none';
    d.tasks = d.tasks.filter(({ doneAt }) => doneAt);
  });
  cancelTask(`law:bill:${id}`);
  creditPlayer(
    {
      companyId: e.companyId,
      amountCents: back,
      from: law.get().firms[e.firmId]?.name ?? 'Law firm',
      memo: `Unused retainer, ${e.matter}`,
      ref: `matter:${id}`
    },
    at
  );
  const file = caseOf(e.caseId);
  if (file && file.stage !== 'closed') {
    change(file.id, (d) => void delete d[d.playerIs].counsel);
    if (file.filedAt)
      enter(file.id, {
        at,
        by: file.playerIs,
        kind: 'notice',
        title: 'Withdrawal of counsel',
        text: `Counsel for ${partyOf(file).name} withdraws. ${partyOf(file).name} appears without a lawyer until a new appearance is entered.`
      });
  }
}

/* ------------------------------------------------------ billing -------------------------------------------------- */

export function work(id: Id, what: string, hours: number, at: Ms): void {
  patch(id, (d) => {
    const lawyer = law.get().lawyers[d.lawyerId];
    // Whoever is not honest rounds up generously.
    const billed = Math.max(0.1, Math.round(hours * (1 + (1 - (lawyer?.honesty ?? 0.6)) * 0.7) * 10) / 10);
    d.time.push({ at, what, hours: billed, cents: d.contingency ? 0 : Math.round(billed * d.hourlyCents) });
  });
}

const nextNumber = (e: Engagement): string => String(e.bills.length + 1).padStart(3, '0');

export function invoice(id: Id, at: Ms): LawBill | null {
  const e = law.get().engagements[id];
  if (!e) return null;
  const open = e.time.filter(({ billId }) => !billId);
  const sum = open.reduce((total, { cents }) => total + cents, 0);
  if (sum <= 0) return null;
  const fromTrust = Math.min(sum, e.trustCents);
  const bill: LawBill = {
    id: newId('bill'),
    number: nextNumber(e),
    at,
    dueAt: at + 10 * DAY,
    kind: 'invoice',
    amountCents: sum,
    fromTrustCents: fromTrust,
    ...(fromTrust >= sum && { paidAt: at })
  };
  const updated = patch(id, (d) => {
    d.bills.push(bill);
    d.trustCents -= fromTrust;
    for (const entry of d.time) entry.billId ??= bill.id;
  });
  if (!updated) return bill;
  const due = sum - fromTrust;
  announce(
    updated,
    `Bill ${bill.number} from ${law.get().firms[e.firmId]?.name}`,
    `Bill ${bill.number} for ${e.matter}: ${usd(sum)} for ${open.reduce((h, { hours }) => h + hours, 0).toFixed(1)} hours.${fromTrust ? ` ${usd(fromTrust)} was taken from the retainer.` : ''} ${due ? `${usd(due)} is due by ${day(bill.dueAt)}.` : 'Nothing is due.'}`,
    at,
    due > 0
  );
  if (due > 0)
    schedule(
      'law.bill',
      { engagementId: id, billId: bill.id },
      { at: bill.dueAt + 4 * DAY, key: `law:due:${bill.id}` }
    );
  return bill;
}

export const billDue = (bill: LawBill): number => (bill.paidAt ? 0 : bill.amountCents - bill.fromTrustCents);

export function payBill(
  id: Id,
  billId: Id,
  source: PaySource
): { ok: true } | { ok: false; message: string } {
  const e = law.get().engagements[id];
  const bill = e?.bills.find((b) => b.id === billId);
  if (!e || !bill || bill.paidAt) return { ok: false, message: 'This bill is already paid.' };
  const paid = charge({
    source,
    amountCents: billDue(bill),
    merchant: law.get().firms[e.firmId]?.name ?? 'Law firm',
    memo: `Bill ${bill.number}, ${e.matter}`,
    category: 'legal',
    ref: `matter:${id}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  patch(id, (d) => {
    const target = d.bills.find((b) => b.id === billId);
    if (target) target.paidAt = clock.now();
  });
  cancelTask(`law:due:${billId}`);
  return { ok: true };
}

/** Every two weeks what was worked is billed; what stays unpaid costs the player the lawyer. */
function billing(engagementId: Id, billId: Id | undefined, at: Ms): void {
  const e = law.get().engagements[engagementId];
  if (!e) return;
  if (!billId) {
    if (e.status !== 'active') return;
    invoice(engagementId, at);
    schedule('law.bill', { engagementId }, { at: at + 14 * DAY, key: `law:bill:${engagementId}` });
    return;
  }
  const bill = e.bills.find((b) => b.id === billId);
  if (!bill || bill.paidAt) return;
  if (!bill.remindedAt) {
    patch(engagementId, (d) => {
      const target = d.bills.find((b) => b.id === billId);
      if (target) target.remindedAt = at;
    });
    announce(
      e,
      `Overdue: bill ${bill.number}`,
      `Bill ${bill.number} over ${usd(billDue(bill))} was due on ${day(bill.dueAt)}. If it is not paid by ${day(at + 20 * DAY)} we have to stop working on ${e.matter}.`,
      at
    );
    schedule('law.bill', { engagementId, billId }, { at: at + 20 * DAY, key: `law:due:${billId}` });
  } else if (e.status === 'active') {
    announce(
      e,
      `We no longer represent you in ${e.matter}`,
      `Bill ${bill.number} is still unpaid. We withdraw from the matter with effect from today. Deadlines keep running; please find another lawyer quickly.\n\nThe balance of ${usd(billDue(bill))} remains due.`,
      at
    );
    endEngagement(engagementId, 'unpaid bills', at);
  }
}

/* ---------------------------------------------------- working on it ----------------------------------------------- */

export const quality = (l: Lawyer): string =>
  l.skill > 0.75
    ? 'excellent: finds the decisive point, uses the record precisely'
    : l.skill > 0.5
      ? 'competent: covers the points, nothing brilliant'
      : l.skill > 0.3
        ? 'thin: standard phrases, misses one obvious argument'
        : 'poor: vague, gets a detail wrong, overlooks the strongest defence';

const COUNSEL = `You are the lawyer named below and work for the player in this case. You look at the file and decide what has to be done for the client now.
- Papers due on the client's side come first. A paper: only of a type that is possible now, finished, in Markdown, 120 to 260 words, from the facts of the record and what the client told you. Never invent facts for the client. No caption, no signature.
- Write to the client when there is something to say: what arrived, what it means in plain words, what you advise and what it costs, what you need to know from them. Specific to this case, no general lectures. Honest or not, skilled or not: exactly as you are described.
- Settling is often the best advice. offerUsd only if the client agreed to an amount in the messages.
- hours: what this really took you, 0.2 to 9.`;

/** Their lawyer takes the file off the pile: papers to draft, a message, time on the clock. */
export async function advise(file: LegalCase, why: string | undefined, at: Ms): Promise<void> {
  const e = engagementFor(file.id);
  const lawyer = e && law.get().lawyers[e.lawyerId];
  const actor = lawyer && getActor(lawyer.id);
  if (!e || !lawyer || !actor || file.stage === 'closed') return;
  const waiting = e.documents.filter(({ status, kind }) => kind === 'draft' && status === 'waiting');
  const due = openDeadlines(file, file.playerIs);
  const possible = (
    ['answer', 'motion', 'response', 'documents', 'request', 'evidence', 'appeal'] as FilingType[]
  ).filter(
    (type) => !objection(file, file.playerIs, type) && !waiting.some(({ filing }) => filing?.type === type)
  );
  const talk = e.messages
    .slice(-10)
    .map(
      ({ from, text, at: when }) =>
        `${day(when)} ${from === 'player' ? 'Client' : 'You'}: ${text.slice(0, 500)}`
    );
  const facts = await lookUp({
    who: actor,
    transcript: e.messages.slice(-6).map(({ from, text }) => ({
      from: from === 'player' ? ('player' as const) : ('actor' as const),
      text
    }))
  });
  const answer = await brain.json({
    task: 'law.counsel',
    lane: 'react',
    system: COUNSEL,
    prompt: [
      `<you>\n${actorCard(actor)}\nQuality of your work: ${quality(lawyer)}.\n${terms(e)}\n</you>`,
      `<record>\n${recordOf(file, { for: file.playerIs, room: 4200 })}\n</record>`,
      `Your client is the ${file.playerIs === 'plaintiff' ? 'claimant' : 'defendant'}, ${partyOf(file).name}.`,
      facts,
      await papersOf(e),
      talk.length > 0 && `<messages>\n${talk.join('\n')}\n</messages>`,
      due.length > 0 && `Due on your side:\n${due.map((d) => `${d.what}, by ${day(d.dueAt)}`).join('\n')}`,
      waiting.length > 0 &&
        `Waiting for the client's approval: ${waiting.map(({ name }) => name).join(', ')}`,
      file.offers.some((o) => o.status === 'open') &&
        `Offers on the table: ${file.offers
          .filter((o) => o.status === 'open')
          .map((o) => `${usd(o.amountCents)} by the ${o.by}`)
          .join('; ')}`,
      `Today: ${day(at)}. ${why ?? 'You look at the file.'}`,
      `Papers possible now: ${possible.join(', ') || 'none'}`
    ]
      .filter(Boolean)
      .join('\n'),
    maxTokens: 2200,
    schema: z.object({
      papers: z
        .array(
          z.object({
            type: z.enum(['answer', 'motion', 'response', 'documents', 'request', 'evidence', 'appeal']),
            title: z.string(),
            text: z.string()
          })
        )
        .describe('0 to 2'),
      message: z.string().nullable(),
      offerUsd: z.number().nullable(),
      hours: z.number()
    })
  });
  let hours = clamp(answer.hours, 0.2, 9);
  for (const paper of answer.papers.slice(0, 2)) {
    if (!possible.includes(paper.type) || paper.text.trim().length < 40) continue;
    addDraft(e.id, { type: paper.type, title: paper.title.trim(), text: paper.text.trim() }, at);
  }
  if (answer.offerUsd && answer.offerUsd > 0 && e.messages.some(({ from }) => from === 'player')) {
    makeOffer(file.id, file.playerIs, { amountCents: Math.round(answer.offerUsd * 100), terms: '', at });
    hours += 0.3;
  }
  work(
    e.id,
    answer.papers[0]?.title ? `Drafting: ${answer.papers[0].title}` : 'Review of the file and advice',
    hours,
    at
  );
  if (answer.message?.trim()) lawyerSays(e.id, answer.message.trim(), at);
}

/** A paper for the client to read before it goes out. With a free hand it goes out at once. */
export function addDraft(
  engagementId: Id,
  paper: { type: FilingType; title: string; text: string },
  at: Ms
): MatterDocument | null {
  const e = law.get().engagements[engagementId];
  const file = caseOf(e?.caseId);
  if (!e) return null;
  const due =
    file &&
    openDeadlines(file, file.playerIs).find(
      ({ kind }) => kind === paper.type || (paper.type === 'motion' && kind === 'answer')
    );
  const doc: MatterDocument = {
    id: newId('mdoc'),
    at,
    name: `${paper.title}.pdf`,
    text: paper.text,
    kind: 'draft',
    filing: { type: paper.type, ...(due?.entryId && { replyTo: due.entryId }) },
    dueAt: due?.dueAt,
    status: 'waiting'
  };
  patch(engagementId, (d) => {
    d.documents.push(doc);
    d.tasks.push({ id: doc.id, at, what: `Review: ${paper.title}`, dueAt: due?.dueAt });
  });
  if (e.freeHand) approveDraft(engagementId, doc.id, at);
  else
    announce(
      e,
      `Please review: ${paper.title}`,
      `A draft is waiting for your approval in ${e.matter}: ${paper.title}.${due ? ` It has to be filed by ${day(due.dueAt)}.` : ''}`,
      at
    );
  return doc;
}

const patchDoc = (id: Id, documentId: Id, more: Partial<MatterDocument>): void =>
  void patch(id, (d) => {
    const doc = d.documents.find((x) => x.id === documentId);
    if (doc) Object.assign(doc, more);
    const task = d.tasks.find((x) => x.id === documentId);
    if (task && more.status && more.status !== 'waiting') task.doneAt ??= clock.now();
  });

export function approveDraft(
  id: Id,
  documentId: Id,
  at: Ms = clock.now()
): { ok: true } | { ok: false; message: string } {
  const e = law.get().engagements[id];
  const doc = e?.documents.find((x) => x.id === documentId);
  const file = caseOf(e?.caseId);
  if (!e || !doc || doc.status !== 'waiting') return { ok: false, message: 'This draft is no longer open.' };
  if (!file || !doc.filing) {
    patchDoc(id, documentId, { status: 'approved' });
    return { ok: true };
  }
  const result = submit(file.id, file.playerIs, {
    type: doc.filing.type,
    title: doc.name.replace(/\.pdf$/, ''),
    text: doc.text,
    replyTo: doc.filing.replyTo,
    at
  });
  if (!result.ok) {
    patchDoc(id, documentId, { status: 'changes' });
    return result;
  }
  patchDoc(id, documentId, { status: 'filed' });
  work(id, `Filing: ${doc.name.replace(/\.pdf$/, '')}`, 0.4, at);
  return { ok: true };
}

export function askForChanges(id: Id, documentId: Id, notes: string): void {
  const e = law.get().engagements[id];
  const lawyer = e && law.get().lawyers[e.lawyerId];
  if (!e || !lawyer || !notes.trim()) return;
  patchDoc(id, documentId, { status: 'changes' });
  patch(
    id,
    (d) =>
      void d.messages.push({
        id: newId('msg'),
        at: clock.now(),
        from: 'player',
        text: notes.trim(),
        documentId
      })
  );
  schedule(
    'law.revise',
    { engagementId: id, documentId, notes: notes.trim() },
    { in: wait(lawyer, 0.35), key: `law:revise:${documentId}` }
  );
}

async function revise(id: Id, documentId: Id, notes: string, at: Ms): Promise<void> {
  const e = law.get().engagements[id];
  const doc = e?.documents.find((x) => x.id === documentId);
  const lawyer = e && law.get().lawyers[e.lawyerId];
  const file = caseOf(e?.caseId);
  if (!e || !doc || !lawyer || !file || e.status !== 'active' || file.stage === 'closed') return;
  const title = doc.name.replace(/\.pdf$/, '');
  const text = await writePaper(file, {
    as: `${lawyer.name}, counsel for ${partyOf(file).name}`,
    what: `a new version of "${title}" that takes in what the client asked for, unless it would be untrue or harmful; then it stays out`,
    notes: `Current version:\n${doc.text}\n\nThe client wrote: ${notes}`,
    words: 220,
    quality: quality(lawyer)
  });
  patchDoc(id, documentId, { text: text.length < 60 ? doc.text : text, status: 'waiting', at });
  patch(id, (d) => {
    const task = d.tasks.find((x) => x.id === documentId);
    if (task) delete task.doneAt;
  });
  work(id, `Revision: ${title}`, 0.7, at);
  announce(
    e,
    `New version: ${title}`,
    `The changes you asked for are in. Please have another look at ${title}.`,
    at
  );
}

/** Before a date passes on the player's side: a reliable lawyer files what is ready, approved or not. */
export function rescue(file: LegalCase, d: Deadline, at: Ms): boolean {
  const e = engagementFor(file.id);
  const lawyer = e && law.get().lawyers[e.lawyerId];
  if (!e || !lawyer) return false;
  const doc = e.documents.findLast(
    ({ kind, status, filing }) => kind === 'draft' && status !== 'filed' && filing && filing.type === d.kind
  );
  if (doc && lawyer.diligence > 0.3) {
    patchDoc(e.id, doc.id, { status: 'waiting' });
    if (approveDraft(e.id, doc.id, at).ok) {
      lawyerSays(
        e.id,
        `The time ran out and I had no answer from you, so I filed "${doc.name.replace(/\.pdf$/, '')}" as it was.`,
        at
      );
      return true;
    }
  }
  if (d.kind === 'answer' && lawyer.diligence > 0.45) {
    const result = submit(file.id, file.playerIs, {
      type: 'answer',
      title: termsOf(courtOf(file).country).answer,
      text: `${partyOf(file).name} denies each allegation of the ${termsOf(courtOf(file).country).claim}, denies that anything is owed to ${opponentOf(file).name}, and asks that the claim be dismissed. The right to amend this answer is reserved.`,
      at
    });
    return result.ok;
  }
  return false;
}

/* ------------------------------------------------------ messages -------------------------------------------------- */

function lawyerSays(id: Id, text: string, at: Ms): void {
  const e = patch(id, (d) => void d.messages.push({ id: newId('msg'), at, from: 'lawyer', text }));
  const lawyer = e && law.get().lawyers[e.lawyerId];
  if (e && lawyer)
    announce(
      e,
      `New message from ${lawyer.name}`,
      `${lawyer.name} sent you a message about ${e.matter}:\n\n${text.slice(0, 400)}${text.length > 400 ? '...' : ''}`,
      at
    );
}

export function writeToLawyer(id: Id, text: string, files?: ClientFile[]): void {
  const e = law.get().engagements[id];
  const lawyer = e && law.get().lawyers[e.lawyerId];
  if (!e || !lawyer || (!text.trim() && !files?.length)) return;
  const at = clock.now();
  patch(id, (d) => {
    d.messages.push({
      id: newId('msg'),
      at,
      from: 'player',
      text: text.trim(),
      ...(files?.length && { files })
    });
    for (const file of files ?? [])
      d.documents.push({
        id: newId('mdoc'),
        at,
        name: file.name,
        text: '',
        url: file.url,
        mime: file.mime,
        sizeBytes: file.sizeBytes,
        kind: 'upload',
        status: 'none'
      });
  });
  if (e.status === 'ended') return;
  const minutes = (12 + chaos.float(0, 200)) * (1.7 - lawyer.diligence);
  schedule('law.reply', { engagementId: id }, { in: minutes * MINUTE, key: `law:reply:${id}` });
}

/** What the client sent, as somebody who opened it knows it. */
async function papersOf(e: Engagement): Promise<string> {
  const files = e.documents
    .filter(({ kind, url }) => kind === 'upload' && url)
    .slice(-5)
    .map(({ name, url = '', mime = '', sizeBytes = 0 }) => ({ name, url, mime, sizeBytes }));
  return files.length
    ? `The client's papers, which you have:\n${await readFiles(files, { each: 1800, all: 5000 })}`
    : '';
}

/** Where the two of them stand, said outright: what was still open before the engagement is in the memory too. */
const terms = (e: Engagement): string =>
  e.status === 'proposed'
    ? 'The engagement letter is not signed yet: be brief, no real work before that.'
    : `They have been your client since ${day(e.documents.find(({ kind }) => kind === 'engagement')?.signedAt ?? e.at)}: the engagement letter is signed${e.retainerCents > 0 ? `, the retainer of ${usd(e.retainerCents)} is paid` : ''}. ${
        e.contingency
          ? `You get ${Math.round(e.contingency * 100)}% of what is won and nothing else.`
          : `You bill ${usd(e.hourlyCents)} an hour; ${usd(e.trustCents)} of the retainer is left.`
      }`;

/** Mail to one's lawyer, or an answer to a notice of the portal, stands in the portal like everything else. */
function tendMailboxes(): void {
  const open = Object.values(law.get().engagements).filter(({ status }) => status !== 'ended');
  const wanted = new Set(
    open.flatMap(({ lawyerId }) => getActor(lawyerId)?.handles.email?.toLowerCase() ?? [])
  );
  if (Object.keys(law.get().engagements).length) wanted.add(`notifications@${PORTAL}`);
  for (const [address, stop] of mailboxes)
    if (!wanted.has(address)) {
      stop();
      mailboxes.delete(address);
    }
  for (const address of wanted) {
    if (mailboxes.has(address)) continue;
    mailboxes.set(
      address,
      handleMailTo(address, ({ threadId, to, text, attachments }) => {
        const all = Object.values(law.get().engagements).sort((a, b) => b.at - a.at);
        const addressed = new Set(to.map(({ email }) => email.toLowerCase()));
        const matter =
          all.find(({ id }) => threadId.startsWith(`law:matter:${id}`)) ??
          all.find(
            ({ lawyerId, status }) =>
              status !== 'ended' && addressed.has(getActor(lawyerId)?.handles.email?.toLowerCase() ?? '')
          ) ??
          all[0];
        if (matter) writeToLawyer(matter.id, withoutQuote(text), attachments);
      })
    );
  }
}
const mailboxes = new Map<string, () => void>();

async function reply(id: Id, at: Ms): Promise<void> {
  const e = law.get().engagements[id];
  const lawyer = e && law.get().lawyers[e.lawyerId];
  if (!e || !lawyer || e.status === 'ended' || e.messages.at(-1)?.from !== 'player') return;
  const file = caseOf(e.caseId);
  const { messages } = await converse({
    actorId: lawyer.id,
    channel: 'email',
    mustReply: true,
    transcript: e.messages.slice(-16).map(({ from, text, files, at: when }) => ({
      from: from === 'player' ? ('player' as const) : ('actor' as const),
      text: [text, files?.length ? `(sent: ${files.map(({ name }) => name).join(', ')})` : '']
        .filter(Boolean)
        .join('\n'),
      at: when
    })),
    situation: [
      `You are the player's lawyer in "${e.matter}" and answer in the client portal, not by formal letter. ${terms(e)} Quality of your judgement: ${quality(lawyer)}.`,
      file && recordOf(file, { for: file.playerIs, room: 2600 }),
      await papersOf(e),
      file &&
        openDeadlines(file, file.playerIs).length > 0 &&
        `Due: ${openDeadlines(file, file.playerIs)
          .map((d) => `${d.what} by ${day(d.dueAt)}`)
          .join('; ')}`
    ]
      .filter(Boolean)
      .join('\n')
  });
  if (!messages.length) return;
  patch(id, (d) => {
    for (const [i, text] of messages.entries())
      d.messages.push({ id: newId('msg'), at: at + i * MINUTE, from: 'lawyer', text });
  });
  if (e.status === 'active') work(id, 'Correspondence with client', 0.3, at);
  announce(
    e,
    `New message from ${lawyer.name}`,
    `${lawyer.name} answered in ${e.matter}:\n\n${messages[0].slice(0, 400)}`,
    at
  );
}

/* ------------------------------------------------------- powers -------------------------------------------------- */

const CLAIM = /^\s*(letter|court)\s*\|\s*([^|]{2,80})\|\s*([^|]{3,60})\|\s*([\s\S]{30,})$/i;
const FILING =
  /^\s*(answer|motion|response|documents|request|evidence|appeal)\s*\|\s*([^|]{4,90})\|\s*([\s\S]{60,})$/i;

/** What a lawyer can do in any conversation with the player: a mail, a call, across a desk. */
export function counselPowers(actor: Actor): Power[] {
  const lawyer = law.get().lawyers[actor.id];
  if (!lawyer) return [];
  const mine = engagementsWith(actor.id);
  const active = mine.find(({ status }) => status === 'active');
  const file = caseOf(active?.caseId);
  const cases = Object.values(law.get().cases).filter((c) => c.stage !== 'closed' && !engagementFor(c.id));
  const typical = lawyer.retainerCents / 100;
  const powers: Power[] = [];
  if (!active)
    powers.push({
      id: 'offer_engagement',
      when: 'talk',
      what: `Sends the player an engagement letter to sign in the client portal, once they want this lawyer and the matter is clear. Rate: ${usd(lawyer.hourlyCents)} an hour. amount: retainer in dollars, usually ${typical}; 0 with a contingency. text: the matter in one or two sentences${
        cases.length
          ? `; for a running case name it: ${cases
              .slice(0, 3)
              .map((c) => c.title)
              .join(' / ')}`
          : ''
      }; add "contingency 33%" if they only want a share of what is won (claims for money only).`,
      allow: ({ amount = 0, text = '' }) =>
        amount < 0 || amount > typical * 6
          ? `the retainer must be between 0 and ${typical * 6} dollars`
          : text.length < 8
            ? 'say what the matter is'
            : true,
      run: ({ amount = typical, text = '' }, moment) => {
        const share = /contingen\w*\D{0,12}(\d{1,2})\s*%/i.exec(text)?.[1];
        const about =
          cases.find((c) => text.toLowerCase().includes(c.title.toLowerCase())) ??
          (cases.length === 1 && /case|claim|lawsuit|sue|complaint|letter|defen/i.test(text)
            ? cases[0]
            : undefined);
        const e = proposeEngagement(actor.id, {
          about: text.trim().slice(0, 400),
          retainerCents: Math.round(amount * 100),
          contingency: share ? clamp(Number(share) / 100, 0.1, 0.5) : undefined,
          caseId: about?.id,
          at: moment?.at
        });
        return e
          ? `${actor.name} sent the player an engagement letter for "${e.matter}" with a retainer of ${usd(e.retainerCents)}.`
          : '';
      }
    });
  if (active && file && file.stage !== 'closed')
    powers.push(
      {
        id: 'draft_paper',
        what: `Writes a paper for ${file.title} and puts it into the portal for the client's approval. text: "type | title | the finished paper in Markdown"; types possible now: ${(['answer', 'motion', 'response', 'documents', 'request', 'evidence', 'appeal'] as FilingType[]).filter((t) => !objection(file, file.playerIs, t)).join(', ') || 'none'}.`,
        allow: ({ text = '' }) => {
          const match = FILING.exec(text);
          return !match
            ? 'type | title | text'
            : (objection(file, file.playerIs, match[1].toLowerCase() as FilingType) ?? true);
        },
        run: ({ text = '' }, moment) => {
          const match = FILING.exec(text);
          if (!match) return '';
          const at = moment?.at ?? clock.now();
          addDraft(
            active.id,
            { type: match[1].toLowerCase() as FilingType, title: match[2].trim(), text: match[3].trim() },
            at
          );
          work(active.id, `Drafting: ${match[2].trim()}`, 1.6, at);
          return `${actor.name} drafted "${match[2].trim()}" for the player.`;
        }
      },
      {
        id: 'put_offer_to_the_other_side',
        when: 'talk',
        what: `Makes the other side of ${file.title} a settlement offer the player has just agreed to. amount: dollars the defendant pays, up to ${file.demandCents / 100}. text: other terms, or nothing.`,
        allow: ({ amount }) =>
          amount === undefined || amount < 0 || amount * 100 > file.demandCents
            ? `an amount up to ${file.demandCents / 100}`
            : true,
        run: ({ amount = 0, text = '' }, moment) => {
          makeOffer(file.id, file.playerIs, {
            amountCents: Math.round(amount * 100),
            terms: text,
            at: moment?.at
          });
          work(active.id, 'Settlement offer to opposing counsel', 0.5, moment?.at ?? clock.now());
          return `${actor.name} offered the other side a settlement at ${usd(Math.round(amount * 100))} for the player.`;
        }
      }
    );
  if (active && !active.caseId)
    powers.push({
      id: 'sue_for_client',
      when: 'talk',
      what: `Goes to court for the player, once they told you to. text: "letter or court | who is to pay or do something, full name | cause of action in three words | the facts with dates, as the player told them"; amount: dollars claimed, 0 when only an order is wanted. "letter" demands first, "court" files at once and costs the filing fee.`,
      allow: ({ text = '' }) => CLAIM.test(text) || 'letter or court | name | cause | facts',
      run: async ({ amount = 0, text = '' }, moment) => {
        const match = CLAIM.exec(text);
        const defendant = match && (await findDefendant(match[2].trim()));
        if (!match || !defendant) return '';
        const at = moment?.at ?? clock.now();
        const file = open({
          kind: 'civil',
          cause: match[3].trim(),
          facts: match[4].trim(),
          demandCents: Math.round(amount * 100),
          relief: amount ? undefined : match[4].trim(),
          playerIs: 'plaintiff',
          companyId: active.companyId,
          actorId: defendant.id,
          immediately: /court/i.test(match[1]),
          at
        });
        change(
          file.id,
          (d) =>
            void (d.plaintiff.counsel = {
              firm: law.get().firms[lawyer.firmId]?.name ?? '',
              lawyer: lawyer.name,
              actorId: lawyer.id
            })
        );
        if (/letter/i.test(match[1]))
          submit(file.id, 'plaintiff', { type: 'letter', title: 'Demand letter', text: match[4].trim(), at });
        patch(active.id, (d) => Object.assign(d, { caseId: file.id, matter: file.title }));
        work(
          active.id,
          /court/i.test(match[1]) ? 'Drafting and filing the complaint' : 'Demand letter',
          3,
          at
        );
        return `${actor.name} ${/court/i.test(match[1]) ? `sued ${defendant.name} for the player` : `demanded ${usd(file.demandCents)} from ${defendant.name} for the player`}.`;
      }
    });
  if (active)
    powers.push(
      {
        id: 'send_document',
        when: 'talk',
        what: 'Writes a document for the client (a contract, a memo, a checklist, a letter to somebody) and puts it into the portal. text: first line the title, then the whole document in Markdown.',
        allow: ({ text = '' }) => text.length > 120 || 'the document itself is missing',
        run: ({ text = '' }, moment) => {
          const at = moment?.at ?? clock.now();
          const [title, ...rest] = text.trim().split('\n');
          const name = title.replace(/[#*]/g, '').trim().slice(0, 80);
          patch(
            active.id,
            (d) =>
              void d.documents.push({
                id: newId('mdoc'),
                at,
                name: `${name}.pdf`,
                text: rest.join('\n').trim(),
                kind: 'copy',
                status: 'none'
              })
          );
          work(active.id, `Drafting: ${name}`, clamp(text.length / 1200, 0.5, 5), at);
          announce(
            active,
            `New document: ${name}`,
            `${lawyer.name} added "${name}" to ${active.matter}.`,
            at
          );
          return `${actor.name} wrote "${name}" for the player.`;
        }
      },
      {
        id: 'withdraw_as_counsel',
        what: `Stops representing the player in ${active.matter}: unpaid, lied to, insulted, or asked for something illegal.`,
        run: (_, moment) => {
          endEngagement(active.id, 'withdrawn by the lawyer', moment?.at);
          return `${actor.name} no longer represents the player.`;
        }
      }
    );
  return powers;
}

/* ------------------------------------------------------- start --------------------------------------------------- */

const patience = async (
  task: Pick<Task, 'at' | 'since'>,
  run: () => Promise<void>
): Promise<void | { retryIn: Ms }> => {
  try {
    await run();
  } catch (error) {
    if (error instanceof BrainError && error.problem !== 'refused' && waitedFor(task) < 10 * DAY)
      return { retryIn: 45 * MINUTE };
    throw error;
  }
};

export function startCounsel(): Unsubscribe[] {
  tendMailboxes();
  return [
    law.subscribe((state, before) => {
      if (state.engagements !== before.engagements) tendMailboxes();
    }),
    onTask('law.reply', ({ engagementId }, task) => patience(task, () => reply(engagementId, task.at))),
    onTask('law.revise', ({ engagementId, documentId, notes }, task) =>
      patience(task, () => revise(engagementId, documentId, notes, task.at))
    ),
    onTask('law.bill', ({ engagementId, billId }, task) => billing(engagementId, billId, task.at)),
    bus.on('case.changed', ({ case: file, event }) => {
      const e = engagementFor(file.id);
      const lawyer = e && law.get().lawyers[e.lawyerId];
      if (!e || !lawyer) return;
      if (event === 'closed') {
        const at = file.outcome?.at ?? clock.now();
        const won =
          file.playerIs === 'plaintiff' &&
          (file.outcome?.result === 'won' || file.outcome?.result === 'settled');
        if (e.contingency && won && file.outcome?.amountCents)
          patch(
            e.id,
            (d) =>
              void d.time.push({
                at,
                what: `Contingency fee, ${Math.round((e.contingency ?? 0) * 100)}% of ${usd(file.outcome?.amountCents ?? 0)}`,
                hours: 0,
                cents: Math.round((file.outcome?.amountCents ?? 0) * (e.contingency ?? 0))
              })
          );
        endEngagement(e.id, 'the case is over', at);
        return;
      }
      const last = file.entries.at(-1);
      // Their own filings give them nothing new to think about.
      if (last && last.by !== file.playerIs)
        plan(file.id, 'counsel', last.at + wait(lawyer, last.kind === 'service' ? 2.5 : 1.2) + 2 * HOUR, {
          why: `New on the file: ${last.title}.`
        });
    })
  ];
}
