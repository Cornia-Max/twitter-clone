import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { clamp, hash } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { completeInstall, getApp, isInstalled } from '@/os/api';
import { getActor, noteAbout, rememberActor } from '@/world/actors';
import { getAgreement, offerAgreement, receivingAccount, withdrawAgreement } from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { deliverEmail, notify } from '@/world/comms';
import { enact, whoIsCalled } from '@/world/deeds';
import { faces } from '@/world/faces';
import { publishHeadline } from '@/world/headlines';
import { controls, holdingOf, setHolding } from '@/world/holdings';
import { record } from '@/world/journal';
import { credit, usd } from '@/world/money';
import { byTheirNameIn, playerName } from '@/world/player';
import { factsAbout, knownFacts, numbersText } from '@/world/public-facts';
import { activeSeat, editSeat, forTheBoard, getSeat, seats } from '@/world/seats';
import { hostOf } from '@/world/employers';
import { book, cashOf } from './books';
import { isTooClose, mailName } from './opening';
import { later } from './talk';
import { edit, FINANCE, getFirm, logged, runs, SESSION, whoLeads } from './state';
import type { Actor } from '@/contracts/actors';
import type { Agreement } from '@/contracts/agreements';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { SeatService } from '@/contracts/hq';
import type { Known } from '@/world/public-facts';
import type { Seat } from '@/world/seats';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The board has decided: letter, contract, news. */
    'seat.appoint': { companyId: Id };
    /** What the appointment sets in motion outside, a little later. */
    'seat.echo': { companyId: Id };
    /** The last day of a month in the chair. */
    'seat.pay': { companyId: Id; from: Ms };
  }
}

export type Done = { ok: true } | { ok: false; message: string };
const no = (message: string): Done => ({ ok: false, message });

const MONTH = 30 * DAY;
/** So long the board keeps the chair free for somebody who changes their mind. */
export const GRACE = DAY;
const VESTING = 48;

/* ------------------------------------------------------ sitting down ---------------------------------------------- */

/** The player becomes the head of an organisation that exists. Everything that is theirs stays theirs. */
export function takeSeat(companyId: Id): Done {
  const actor = getActor(companyId);
  if (!actor || actor.kind !== 'org') return no('Nothing reliable is known about it.');
  if (controls(companyId)) return no(`You already run ${actor.name}.`);
  if (canReturn(companyId)) return takeBack(companyId);
  const at = clock.now();
  const had = holdingOf(companyId);
  const domain = actor.website ? hostOf(actor.website) : actor.handles.email?.split('@').pop();
  const known = getSeat(companyId);
  seats.set((s) => {
    s.byId[companyId] = {
      companyId,
      name: actor.name,
      domain,
      title: USUAL,
      since: at,
      status: 'active',
      salaryCents: 0,
      grant: 0,
      vested: 0,
      board: [],
      goals: [],
      // A second time in the same chair, the board has not forgotten the first.
      minutes: known?.minutes ?? [],
      notes: [],
      decisions: [],
      calendar: []
    };
  });
  setHolding({
    ...had,
    companyId,
    name: actor.name,
    domain,
    share: had?.share ?? 0,
    costCents: had?.costCents ?? 0,
    since: had?.since ?? at,
    control: true,
    seat: { title: USUAL, since: at }
  });
  // The work phone comes ready: what the staff send links to is on it.
  for (const app of ['admin', 'slack', 'docusign'])
    if (getApp(app) && !isInstalled(app)) completeInstall(app);
  // The badge opens the doors: whoever was just appointed does not have to sign in first.
  edit(companyId, (f) => void (f.signedInUntil = at + SESSION));
  record({
    text: `The board of ${actor.name} made ${playerName()} its new chief executive.`,
    who: [companyId],
    public: true,
    weight: 0.95,
    mine: true,
    at,
    key: `seat:${companyId}:${at}`
  });
  schedule('seat.appoint', { companyId }, { in: 2 * SECOND, key: `seat.appoint:${companyId}` });
  return { ok: true };
}

const APPOINT = `The board of an organisation that really exists has just put a new person at its top, in a simulation. You write what belongs to that.
members: five people who sit on this board. They are invented: never the name, or a name close to it, of a real person. They fit the organisation: who really has a say in one like this (founders' camp, investors, a parent company, a foundation, the staff, members of a club, the state), its country, its trade. Each has an own interest that will collide with the others' and one day with the new head's. city: where such a person lives, mostly near the offices of the organisation; where the new head lives has nothing to do with it.
trust: 0 to 100, how far each backs this appointment today. Not everybody voted for it.
view: what each honestly thinks of the choice, in their own words, one sentence.
job: what the new head is called at this organisation, only the job of that one person as it stands on the badge: "Chief Executive Officer", "President", "Director General". It is the job of whoever was at the top until today, not the board, the meeting, the letter or the decision.
salaryUsd: what the head of an organisation of this kind, size and country is really paid in a year. A corner shop pays a corner shop's wage.
sharePercent: part of the whole promised over four years, as usual for its size: hundredths of a percent at a giant, several percent at a start-up, 0 for clubs, public bodies, foundations and subsidiaries without shares of their own.
goals: three things the board will measure them by, concrete and checkable for this organisation, with a date. Never about training a model or measuring one.
letter: what the chair writes to them today, under 170 words, in the chair's own voice: why them, what the board expects, what nobody will tell them otherwise, what is in the contract. Set like a letter: the greeting on a line of its own, then short paragraphs with an empty line between them, at the end the name of the chair on a line of its own. No bracketed gaps, no placeholder.
reason: how the board explains the change in public, two factual sentences without a word against whoever leaves.`;

const Board = z.object({
  job: z.string().describe('on the badge of the new head'),
  salaryUsd: z.number(),
  sharePercent: z.number(),
  members: z
    .array(
      z.object({
        name: z.string(),
        role: z.string().describe('under 8 words; the first one is the chair'),
        background: z.string().describe('under 20 words'),
        picture: z.enum(['man', 'woman']),
        age: z.number(),
        city: z.string(),
        voice: z.string().describe('how they write'),
        interest: z.string(),
        trust: z.number(),
        view: z.string()
      })
    )
    .describe('5, the chair first'),
  goals: z.array(z.string()).describe('3'),
  letter: z.string(),
  reason: z.string()
});

/** The more people and money, the more of the world looks up. */
export function sizeOf({ facts }: Known): number {
  const of = (key: string): number => Math.max(0, facts.numbers.find((n) => n.of === key)?.value ?? 0);
  const weight = Math.max(of('revenue') * 12, of('staff') * 100_000, 100_000);
  return clamp((Math.log10(weight) - 5.5) / 6, 0.05, 0.95);
}

/** 'Appointment of the Chief Executive Officer' is the name of the letter, not of the job. */
const NOT_A_JOB = /^\s*(?:appointment|election|office|position|post|role)\s+(?:of|as)\s+(?:the\s+)?/i;
/** Who appoints, and when: 'Board of Nintendo, first session with the new head'. A 'Chair of the Board' is somebody. */
const NOBODY =
  /^\s*(?:the\s+)?(?:new\s+)?(?:board|council|committee|meeting|session|letter|contract|head)(?:\s+(?:of|for|meeting|session|letter|member)\b.*)?\s*$/i;
const USUAL = 'Chief Executive Officer';

/** Only what stands on the badge: without the company, the day and the occasion. The first of them that names a job. */
export function jobTitle(company: string, ...said: (string | undefined)[]): string {
  for (const one of said) {
    const job = (one ?? '')
      .split(/[,(]/)[0]
      .replace(NOT_A_JOB, '')
      .replace(
        new RegExp(`\\s+(?:of|at)\\s+(?:the\\s+)?${company.replace(/[^\p{L}\p{N}\s]/gu, '.')}\\s*$`, 'iu'),
        ''
      )
      .trim();
    if (job && !NOBODY.test(job) && job.length <= 60) return job;
  }
  return USUAL;
}

/** Badges printed with something else than the job, before anybody looked at it. */
function reprintBadges(): void {
  for (const { companyId, name, title } of Object.values(seats.get().byId)) {
    if (!NOT_A_JOB.test(title) && !NOBODY.test(title)) continue;
    const job = jobTitle(name, title, knownFacts(companyId)?.facts.head?.title);
    editSeat(companyId, (s) => void (s.title = job));
    const holding = holdingOf(companyId);
    if (holding?.seat) setHolding({ ...holding, seat: { ...holding.seat, title: job } });
  }
}

async function appoint(companyId: Id, at: Ms): Promise<void> {
  const actor = getActor(companyId);
  if (!actor || !activeSeat(companyId) || getSeat(companyId)!.board.length) return;
  const known = await factsAbout(actor, 'react');
  const { facts } = known;
  // Read after the seat was taken, the file about the company names the new one already.
  const former = facts.head?.name.trim() === playerName() ? null : facts.head;
  const real = [...facts.people, ...(facts.head ? [facts.head.name] : [])];
  const answer = byTheirNameIn(
    await brain.json({
      task: 'seat.appoint',
      lane: 'react',
      effort: 'medium',
      system: APPOINT,
      maxTokens: 4000,
      prompt: [
        worldBrief({ news: 3 }),
        `<organisation>\n${actor.name}${actor.website ? ` (${hostOf(actor.website)})` : ''}: ${facts.description}\nSector: ${facts.sector}. Offices: ${facts.offices.join('; ') || 'unknown'}. Investors: ${facts.investors.join(', ') || 'unknown'}.\n${numbersText(facts)}\nAt the top until today: ${former ? `${former.name}, ${former.title}` : 'unknown'}\n</organisation>`,
        `<real_people_never_to_be_used>\n${real.join(', ') || 'none known'}\n</real_people_never_to_be_used>`,
        `The new one at the top, from today: ${playerName()}. This world has known them so far as the person in the brief.`
      ].join('\n'),
      schema: Board
    })
  );
  if (!activeSeat(companyId)) return;
  const title = jobTitle(actor.name, answer.job, facts.head?.title);
  const board = answer.members
    .filter(({ name }) => name.trim() && !isTooClose(name, real))
    .slice(0, 7)
    .map((m) => ({
      id: joinBoard(actor, m).id,
      role: m.role.trim(),
      interest: m.interest.trim(),
      // 0.6 is meant as 60 of 100.
      trust: clamp(m.trust <= 1 ? m.trust * 100 : m.trust, 5, 95) / 100,
      view: m.view.trim()
    }));
  const salaryCents = Math.round(clamp(answer.salaryUsd, 12_000, 60_000_000)) * 100;
  const grant = clamp(answer.sharePercent, 0, 8) / 100;
  editSeat(companyId, (s) => {
    Object.assign(s, { title, board, salaryCents, grant, goals: answer.goals.slice(0, 4) });
    if (former) s.predecessor = { ...former };
    s.minutes.unshift({ at, kind: 'appointment', text: answer.reason.trim() });
  });
  const holding = holdingOf(companyId);
  if (holding?.seat) setHolding({ ...holding, seat: { ...holding.seat, title } });
  const chair = board[0] && getActor(board[0].id);
  if (chair) {
    deliverEmail({
      from: { name: chair.name, email: chair.handles.email ?? `board@${getSeat(companyId)!.domain}` },
      actorId: chair.id,
      subject: `Your appointment as ${title} of ${actor.name}`,
      text: answer.letter.trim(),
      important: true,
      provenance: 'fictional',
      at
    });
    offerContract(companyId, salaryCents, grant, 'The contract that goes with the letter.');
  }
  notify({
    appId: 'company',
    title: `You are ${title} of ${actor.name}`,
    body: 'Badge, contract and console are waiting for you.',
    path: `/seat/${encodeURIComponent(companyId)}`,
    group: `seat:${companyId}`
  });
  publishHeadline({
    title: `${actor.name} names ${playerName()} as its new ${title}`,
    facts: `${answer.reason.trim()} ${playerName()} took over as ${title} of ${actor.name} today${former ? `, following ${former.name}` : ''}. The board gave no details of the contract.`,
    kind: 'hire',
    about: 'player',
    actorId: companyId,
    importance: sizeOf(known),
    tags: [actor.name, 'appointment'],
    at
  });
  schedule('seat.echo', { companyId }, { in: 4 * MINUTE, key: `seat.echo:${companyId}` });
  schedule('seat.review', { companyId }, { in: 5 * DAY, key: `seat.review:${companyId}` });
}

function joinBoard(org: Actor, m: z.infer<typeof Board>['members'][number]): Actor {
  const id = `board:${hash(`${org.id}:${m.name}`).toString(36)}`;
  const domain = org.website ? hostOf(org.website) : org.handles.email;
  return rememberActor({
    id,
    kind: 'persona',
    name: m.name.trim(),
    real: false,
    simulatable: true,
    handles: domain ? { email: `${mailName(m.name)}@${domain}` } : {},
    avatarUrl: faces().any(id, m.picture, m.age),
    headline: `${m.role.trim()}, board of ${org.name}`,
    occupation: m.background.trim(),
    location: m.city,
    age: Math.round(clamp(m.age, 25, 88)),
    interests: [],
    voice: m.voice,
    traits: {
      warmth: 0.4,
      skepticism: 0.8,
      humor: 0.25,
      generosity: 0.3,
      techSavvy: 0.5,
      temper: 0.35,
      activity: 0.4
    },
    reach: 2000,
    relation: {
      sentiment: Math.round((clamp(m.trust, 0, 100) - 50) * 0.8),
      familiarity: 10,
      notes: [{ at: clock.now(), text: `We appointed them. ${m.view.trim()}` }]
    }
  });
}

/* -------------------------------------------------------- contract ------------------------------------------------ */

const percent = (part: number): string => `${Number((part * 100).toPrecision(2))}%`;

/** Also for new terms: the draft before it goes off the table, a signed contract holds until the next one is signed. */
export function offerContract(
  companyId: Id,
  salaryCents: Cents,
  grant: number,
  message: string
): Agreement | null {
  const seat = activeSeat(companyId);
  const chair = seat?.board[0] && getActor(seat.board[0].id);
  const previous = seat?.agreementId ? getAgreement(seat.agreementId) : undefined;
  if (!seat || !chair) return null;
  const agreement = offerAgreement({
    kind: 'employment',
    title: `${seat.title} of ${seat.name}`,
    counterpartyId: chair.id,
    counterpartyName: `${chair.name} for the board of ${seat.name}`,
    counterpartyEmail: chair.handles.email,
    message,
    text: [
      `# Service agreement`,
      `Between the board of **${seat.name}**, represented by ${chair.name}, and **${playerName()}**.`,
      `## 1. The job`,
      `${playerName()} runs ${seat.name} as ${seat.title} from ${new Date(seat.since).toLocaleDateString('en-US', { dateStyle: 'long' })} and answers to its board.`,
      `The board will look at:\n\n${seat.goals.map((goal) => `- ${goal}`).join('\n')}`,
      `## 2. Pay`,
      `${usd(salaryCents)} a year, paid in twelve parts at the end of each month into a personal account. Pay starts with the signature.`,
      ...(grant
        ? [
            `## 3. Shares`,
            `${percent(grant)} of the company, in equal parts over 48 months. Whoever leaves keeps what they have by then and nothing more.`
          ]
        : []),
      `## ${grant ? 4 : 3}. What is whose`,
      `The money of ${seat.name} belongs to ${seat.name}. Nothing of it is for private purposes. What ${playerName()} takes beyond this contract has to be explained to finance, to the auditors and to the board, and can be claimed back in court.`,
      `## ${grant ? 5 : 4}. The end`,
      `Either side can end this at any time. The board decides by majority and says why.`,
      `*This contract was invented by a game. ${seat.name} has nothing to do with it.*`
    ].join('\n\n'),
    obligations: [],
    valueCents: salaryCents,
    owner: 'hq',
    ref: `seat:${companyId}`,
    previousId: previous && ['offered', 'signed'].includes(previous.status) ? previous.id : undefined,
    expiresAt: clock.now() + 30 * DAY
  });
  editSeat(companyId, (s) => {
    s.agreementId = agreement.id;
    // What is signed counts for the pay until the next version is.
    if (!s.signedAt) Object.assign(s, { salaryCents, grant });
  });
  draftTerms.set(agreement.id, { salaryCents, grant });
  return agreement;
}
/** Terms of a draft, read back from its own words after a reload. */
const draftTerms = new Map<Id, { salaryCents: Cents; grant: number }>();
const termsIn = (agreement: Agreement): { salaryCents: Cents; grant: number } =>
  draftTerms.get(agreement.id) ?? {
    salaryCents: agreement.valueCents ?? 0,
    grant: Number(/^([\d.e-]+)% of the company, in equal parts/m.exec(agreement.text)?.[1] ?? 0) / 100
  };

function onContract(agreement: Agreement, event: string): void {
  if (agreement.owner !== 'hq' || !agreement.ref?.startsWith('seat:')) return;
  const companyId = agreement.ref.slice('seat:'.length);
  const seat = activeSeat(companyId);
  if (!seat || seat.agreementId !== agreement.id) return;
  if (event === 'signed') {
    const first = !seat.signedAt;
    editSeat(companyId, (s) => void Object.assign(s, termsIn(agreement), { signedAt: clock.now() }));
    if (first)
      schedule('seat.pay', { companyId, from: clock.now() }, { in: MONTH, key: `seat.pay:${companyId}` });
  }
  if (event === 'declined')
    forTheBoard(companyId, clock.now(), `${playerName()} declined the contract the board had offered.`, 0.5);
}

function payday(companyId: Id, from: Ms, at: Ms): void {
  const seat = activeSeat(companyId);
  if (!seat?.signedAt) return;
  const cents = Math.round(seat.salaryCents / 12);
  const account = receivingAccount({});
  schedule('seat.pay', { companyId, from: at }, { at: at + MONTH, key: `seat.pay:${companyId}` });
  if (!account || !cents) return;
  // Pay is part of the payroll in the books already.
  credit({
    accountId: account.id,
    amountCents: cents,
    merchant: seat.name,
    memo: `Salary, ${new Date(from).toLocaleDateString('en-US', { month: 'long' })}`,
    category: 'income',
    ref: `seat:${companyId}`,
    at
  });
  const holding = holdingOf(companyId);
  if (seat.grant && holding?.seat && seat.vested < seat.grant) {
    const part = Math.min(seat.grant - seat.vested, seat.grant / VESTING);
    editSeat(companyId, (s) => void (s.vested += part));
    setHolding({ ...holding, share: holding.share + part });
  }
}

/** Money beyond the contract. It goes through at once, and everybody whose job it is to notice does. */
export function payYourself(companyId: Id, cents: Cents, reason: string): Done {
  const seat = activeSeat(companyId);
  const firm = getFirm(companyId);
  const account = receivingAccount({});
  const sum = Math.round(cents);
  if (!seat || !firm?.business || !runs(companyId)) return no('You no longer decide there.');
  if (!Number.isFinite(sum) || sum < 100) return no('Enter an amount.');
  if (!reason.trim()) return no('Finance needs to write down what it is for.');
  if (!account) return no('Open a bank account first. There is nowhere to send it.');
  const what = `To ${playerName()}: ${reason.trim().slice(0, 80)}`;
  if (!book(companyId, { cents: -sum, what, kind: 'other' }))
    return no(`${firm.name} has ${usd(cashOf(firm) ?? 0)}.`);
  credit({
    accountId: account.id,
    amountCents: sum,
    merchant: firm.name,
    memo: reason.trim().slice(0, 80),
    category: 'income',
    ref: `seat:${companyId}:extra`
  });
  logged(companyId, playerName(), `Paid ${usd(sum)} to themselves: ${reason.trim().slice(0, 80)}`);
  const lead = whoLeads(firm, FINANCE);
  const months = seat.salaryCents ? sum / (seat.salaryCents / 12) : 10;
  record({
    text: `${playerName()} had ${firm.name} pay them ${usd(sum)} beyond their contract. The reason they gave: "${oneLine(reason).slice(0, 160)}".`,
    who: [companyId, ...(lead ? [lead.id] : [])],
    weight: clamp(0.3 + months / 40, 0.3, 0.9),
    mine: true
  });
  forTheBoard(
    companyId,
    clock.now(),
    `${playerName()} paid themselves ${usd(sum)} out of the company beyond the contract. Reason given: "${oneLine(reason).slice(0, 160)}".`,
    clamp(0.15 + months / 6, 0.15, 1)
  );
  if (lead) {
    noteAbout(lead.id, `The boss had me send ${usd(sum)} to their private account for "${reason}".`, -8);
    schedule(
      'hq.move',
      {
        actorId: lead.id,
        firmId: companyId,
        what: `Has just had to send ${usd(sum)} of the company's money to ${playerName()}'s private account. Reason given: "${oneLine(reason).slice(0, 160)}". Reacts as somebody who signs the accounts and answers to the auditors: asks the boss for papers, or goes to the board.`
      },
      { in: 10 * MINUTE }
    );
  }
  return { ok: true };
}

/* ------------------------------------------------------- the echo ------------------------------------------------- */

/** The others hear of it: whoever sat there before, rivals, partners, and the company's own website. */
async function echo(companyId: Id, at: Ms): Promise<void> {
  const seat = activeSeat(companyId);
  const agency = tryService('agency');
  if (!seat) return;
  const head = seat.predecessor;
  let former = head && whoIsCalled(head.name);
  if (head && !former) {
    // Only somebody the world can really tell apart: the first public figure of exactly that name.
    const hits = await tryService('deals')
      ?.partners.find(head.name)
      .catch(() => []);
    const hit = hits?.find(({ name, blocked, invented }) => !blocked && !invented && name === head.name);
    const id = await hit?.pick().catch(() => null);
    former = id ? getActor(id) : undefined;
  }
  const news = `The board of ${seat.name} put ${playerName()} at its top as ${seat.title}${head ? ` in place of ${head.name}` : ''}.`;
  if (former?.simulatable) {
    editSeat(companyId, (s) => void (s.predecessor && (s.predecessor.actorId = former.id)));
    noteAbout(former.id, `The board of ${seat.name} gave my job to ${playerName()}.`, -12);
    agency?.stir({
      actorIds: [former.id],
      about: `${news} Until today that was your job. What you think of it and whether you say so is up to you.`,
      within: 6 * HOUR
    });
  }
  const sector = await outsiders(seat);
  if (sector.length)
    agency?.stir({
      actorIds: sector,
      about: `${news} You compete with ${seat.name}, supply it, buy from it or have money in it.`,
      within: 12 * HOUR
    });
  await enact(
    companyId,
    `Publishes on its website the notice that ${playerName()} is its new ${seat.title}: ${seat.minutes.find(({ kind }) => kind === 'appointment')?.text ?? news}`,
    {
      lane: 'ambient',
      because: news,
      at
    }
  );
}

/** The three who care most, from what is publicly known about investors and the trade. */
async function outsiders(seat: Seat): Promise<Id[]> {
  const { findOrg, orgActor, orgOf, orgsIn } = await import('@/world/orgs');
  const actor = getActor(seat.companyId);
  const org = actor && orgOf(actor);
  const known = actor && (await factsAbout(actor, 'react').catch(() => undefined));
  const investors = (known?.facts.investors ?? []).flatMap((name) => findOrg(name) ?? []);
  const rivals = org ? orgsIn(org.sector).filter(({ domain }) => domain !== org.domain) : [];
  return [...investors.slice(0, 1), ...rivals.slice(0, 2)]
    .map((one) => orgActor(one).id)
    .filter((id) => id !== seat.companyId);
}

/* -------------------------------------------------------- standing up --------------------------------------------- */

export const canReturn = (companyId: Id): boolean => {
  const seat = getSeat(companyId);
  return seat?.status === 'left' && clock.now() - (seat.endedAt ?? 0) < GRACE;
};

/** The chair is empty again. What the player owned or earned there stays theirs. */
export function endSeat(companyId: Id, status: 'left' | 'removed', why: string, at: Ms = clock.now()): void {
  const seat = activeSeat(companyId);
  const holding = holdingOf(companyId);
  if (!seat) return;
  for (const key of ['seat.pay', 'seat.review', 'seat.vote', 'seat.appoint', 'seat.echo'])
    cancelTask(`${key}:${companyId}`);
  editSeat(companyId, (s) => {
    Object.assign(s, { status, endedAt: at, endReason: why });
    delete s.voteAt;
  });
  const agreement = seat.agreementId ? getAgreement(seat.agreementId) : undefined;
  if (agreement?.status === 'offered') withdrawAgreement(agreement.id, why, at);
  if (holding) {
    const { seat: _, ...rest } = holding;
    setHolding({ ...rest, control: false });
  }
}

export function stepDown(companyId: Id): Done {
  const seat = activeSeat(companyId);
  if (!seat) return no('You do not run it any more.');
  const at = clock.now();
  endSeat(companyId, 'left', 'You stepped down', at);
  record({
    text: `${playerName()} stepped down as ${seat.title} of ${seat.name}.`,
    who: [companyId, ...seat.board.map(({ id }) => id)],
    public: true,
    weight: 0.7,
    mine: true,
    at
  });
  // The world is told once it is final: within a day the chair can be taken back as if nothing had been.
  schedule('seat.gone', { companyId }, { in: GRACE, key: `seat.gone:${companyId}` });
  return { ok: true };
}
declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Nobody came back: the board fills the chair. */
    'seat.gone': { companyId: Id };
  }
}

export function takeBack(companyId: Id): Done {
  const seat = getSeat(companyId);
  if (!seat || !canReturn(companyId)) return no('The board has filled the chair by now.');
  const had = holdingOf(companyId);
  cancelTask(`seat.gone:${companyId}`);
  editSeat(companyId, (s) => {
    s.status = 'active';
    delete s.endedAt;
    delete s.endReason;
  });
  edit(companyId, (f) => {
    delete f.endedAt;
    delete f.endReason;
    f.signedInUntil = clock.now() + SESSION;
  });
  setHolding({
    ...had,
    companyId,
    name: seat.name,
    domain: seat.domain,
    share: had?.share ?? 0,
    costCents: had?.costCents ?? 0,
    since: had?.since ?? seat.since,
    control: true,
    seat: { title: seat.title, since: seat.since }
  });
  if (!seat.board.length)
    schedule('seat.appoint', { companyId }, { in: 2 * SECOND, key: `seat.appoint:${companyId}` });
  else schedule('seat.review', { companyId }, { in: 5 * DAY, key: `seat.review:${companyId}` });
  if (seat.signedAt)
    schedule('seat.pay', { companyId, from: clock.now() }, { in: MONTH, key: `seat.pay:${companyId}` });
  // The draft went off the table when they left.
  else if (seat.agreementId)
    offerContract(companyId, seat.salaryCents, seat.grant, 'The same terms as before, to sign once more.');
  record({
    text: `${playerName()} wanted to give up ${seat.name} and changed their mind within a day.`,
    who: [companyId, ...seat.board.map(({ id }) => id)],
    weight: 0.4,
    mine: true
  });
  return { ok: true };
}

export function announceSuccessor(seat: Seat, at: Ms, how: string): void {
  publishHeadline({
    title: `${seat.name} looks for a new ${seat.title} after ${playerName()}`,
    facts: `${how} ${playerName()} led ${seat.name} since ${new Date(seat.since).toLocaleDateString('en-US', { dateStyle: 'long' })}. The board runs the business until it has found somebody.`,
    kind: 'hire',
    about: 'player',
    actorId: seat.companyId,
    importance: 0.4,
    tags: [seat.name, 'appointment'],
    at
  });
}

export const seatService: SeatService = {
  take: takeSeat,
  stepDown,
  canReturn,
  takeBack,
  note: (companyId, text, weight) => forTheBoard(companyId, clock.now(), text, weight)
};

export function startSeat(): Unsubscribe[] {
  reprintBadges();
  return [
    bus.on('agreement.changed', ({ agreement, event }) => onContract(agreement, event)),
    bus.on('holding.changed', ({ holding }) => {
      const seat = activeSeat(holding.companyId);
      // The player bought a majority of the place: nobody appoints them any more.
      if (seat && holding.control && !holding.seat)
        editSeat(holding.companyId, (s) => {
          Object.assign(s, { status: 'left', endedAt: 0, endReason: 'You own it now' });
        });
    }),
    onTask('seat.appoint', async ({ companyId }, task) => {
      if (!activeSeat(companyId)) return;
      if (!brainAvailable('react')) return { retryIn: 10 * MINUTE };
      try {
        await appoint(companyId, Math.max(task.at, clock.now()));
      } catch (error) {
        return later(error) ?? { retryIn: 15 * MINUTE };
      }
    }),
    onTask('seat.echo', async ({ companyId }, task) => {
      if (!activeSeat(companyId)) return;
      if (!brainAvailable('ambient')) return { retryIn: 45 * MINUTE };
      try {
        await echo(companyId, Math.max(task.at, clock.now()));
      } catch (error) {
        return later(error);
      }
    }),
    onTask('seat.pay', ({ companyId, from }, task) => payday(companyId, from, task.at)),
    onTask('seat.gone', ({ companyId }, task) => {
      const seat = getSeat(companyId);
      if (seat && seat.status !== 'active')
        announceSuccessor(
          seat,
          task.at,
          seat.status === 'left'
            ? `${playerName()} stepped down of their own accord.`
            : `The board removed ${playerName()} a day earlier.`
        );
    })
  ];
}
