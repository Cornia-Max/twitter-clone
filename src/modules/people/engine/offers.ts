import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { getActor, noteAbout } from '@/world/actors';
import {
  agreements,
  declineAgreement,
  offerAgreement,
  signAgreement,
  withdrawAgreement
} from '@/world/agreements';
import { inHomeTime } from '@/world/brief';
import { companies, currentCompany, employ } from '@/world/company';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { credit, debit, money } from '@/world/money';
import { playerName } from '@/world/player';
import { logOn, moveTo } from './candidates';
import { grantOptions } from './captable';
import { businessCash } from './facts';
import { notice } from './notices';
import { goingRate, loadedCost, skillOf } from './pay';
import { openFile } from './staff';
import { activeCompany, candidateOf, editCandidate, fileOf, jobOf, nameOf, payroll } from './state';
import { askToRead, send } from './threads';
import { momentOf, OPENS, parseDay } from './worktime';
import { usd } from './words';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Employee } from '@/contracts/company';
import type { Candidate, JobOffer } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'people.start': { candidateId: Id };
    /** Nights to sleep over an offer: they look at it again. */
    'people.ponder': { candidateId: Id };
  }
}

const dayOf = (at: Ms): string => inHomeTime(at, { month: 'long', day: 'numeric', year: 'numeric' });

export interface OfferTerms {
  salaryCents: Cents;
  equityBps: number;
  signingCents: Cents;
  /** 'YYYY-MM-DD' */
  startDay: string;
  validDays: number;
  note: string;
}

/** Why no offer can go out right now, or null. A company has to exist, be able to pay, and have a way to do it. */
export function offerBlock(terms?: Pick<OfferTerms, 'salaryCents' | 'signingCents'>): {
  why: 'company' | 'payroll' | 'cash';
  text: string;
  path: string;
} | null {
  if (!activeCompany())
    return {
      why: 'company',
      text: 'You need a registered company before you can employ anybody.',
      path: 'https://stripe.com/atlas'
    };
  const { setup } = payroll.get();
  if (!setup || setup.suspended)
    return {
      why: 'payroll',
      text: setup
        ? 'Payroll is suspended until the last bounced debit is paid.'
        : 'Set up payroll first: new hires must be reported and paid through it.',
      path: 'gusto:/setup'
    };
  if (!terms) return null;
  const { accounts } = money.get();
  const needed = Math.round(loadedCost(terms.salaryCents) / 12) + terms.signingCents;
  const there = Math.max(businessCash(), accounts[setup.accountId]?.balanceCents ?? 0);
  if (there >= needed) return null;
  return {
    why: 'cash',
    text: `The first month costs about ${usd(needed)} and the business account holds ${usd(there)}. An offer you cannot pay would be a lie.`,
    path: 'gusto:/home'
  };
}

function letter(c: Candidate, terms: OfferTerms, startsAt: Ms, expiresAt: Ms): string {
  const company = currentCompany()!;
  const job = jobOf(c.jobId);
  const name = nameOf(c.actorId);
  const at = company.address ?? '';
  return [
    `# Offer of employment`,
    `${company.name}${at ? `  \n${at}` : ''}`,
    `${dayOf(clock.now())}`,
    `Dear ${name.split(' ')[0]},`,
    terms.note.trim() || `${company.name} is pleased to offer you the position of ${job?.title}.`,
    `## Position\n\n${job?.title}, ${job?.department}. ${job?.workplace}${job?.location && job.workplace !== 'Remote' ? `, ${job.location}` : ''}. Your first day is ${dayOf(startsAt)}.`,
    `## Pay\n\nA salary of ${usd(terms.salaryCents)} a year, paid every two weeks through Gusto, less the usual withholdings.${terms.signingCents ? ` A signing bonus of ${usd(terms.signingCents)} is paid with your first paycheck. If you leave by your own choice within twelve months, you pay back the part for the rest of that year.` : ''}`,
    terms.equityBps > 0 &&
      `## Equity\n\nAn option to buy ${(terms.equityBps / 100).toFixed(2)}% of the fully diluted capital of the company as of today. It vests over four years: nothing in the first year, 25% on its last day, then 1/48 of the total each month.`,
    `## At will\n\nEither side may end the employment at any time, with or without a reason. The company may change duties and benefits.`,
    `## What belongs to whom\n\nWork you do for the company belongs to the company. What you learn about its business stays confidential after you leave.`,
    `## How to accept\n\nSign this letter by ${dayOf(expiresAt)}. The offer depends on proof that you may work in the country you live in.`,
    `${playerName()}  \n${company.name}`
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function makeOffer(candidateId: Id, terms: OfferTerms): { ok: true } | { ok: false; message: string } {
  const c = candidateOf(candidateId);
  const job = c && jobOf(c.jobId);
  const company = activeCompany();
  const day = parseDay(terms.startDay);
  if (!c || !job) return { ok: false, message: 'This application no longer exists.' };
  const block = offerBlock(terms);
  if (block || !company) return { ok: false, message: block?.text ?? '' };
  const now = clock.now();
  const startsAt = day ? momentOf(day, OPENS) : 0;
  if (startsAt < now) return { ok: false, message: 'The first day has to be in the future.' };
  if (terms.salaryCents < 1_500_000) return { ok: false, message: 'That is below what the law allows.' };
  const expiresAt = Math.min(now + terms.validDays * DAY, startsAt);
  const old = c.offer;
  const agreement = offerAgreement({
    kind: 'employment',
    title: `Offer of employment: ${nameOf(c.actorId)}, ${job.title}`,
    counterpartyId: c.actorId,
    counterpartyName: nameOf(c.actorId),
    counterpartyEmail: getActor(c.actorId)?.handles.email,
    sentBy: 'player',
    companyId: company.id,
    text: letter(c, terms, startsAt, expiresAt),
    obligations: [
      { by: 'player', text: `Pay a salary of ${usd(terms.salaryCents)} a year, every two weeks` }
    ],
    noticeMs: 0,
    owner: 'people',
    ref: candidateId,
    expiresAt,
    previousId:
      old && agreements.get().items[old.agreementId]?.status === 'offered' ? old.agreementId : undefined
  });
  const offer: JobOffer = {
    salaryCents: terms.salaryCents,
    equityBps: terms.equityBps,
    signingCents: terms.signingCents,
    startsAt,
    sentAt: now,
    expiresAt,
    status: 'sent',
    agreementId: agreement.id,
    note: terms.note.trim() || undefined
  };
  editCandidate(candidateId, (d) => void (d.offer = offer));
  moveTo(candidateId, 'offer', `Offer sent: ${usd(terms.salaryCents)}`);
  if (old) logOn(candidateId, `New offer: ${usd(terms.salaryCents)}`);
  record({
    text: `${playerName()} offered ${nameOf(c.actorId)} the job of ${job.title} at ${company.name} for ${usd(terms.salaryCents)} a year.`,
    who: [c.actorId],
    weight: 0.3,
    mine: true
  });
  const usual = goingRate(job.title, job.department, getActor(c.actorId)?.location);
  send(
    c.actorId,
    `${terms.note.trim() || `We would like you to join ${company.name}.`}\n\nThe offer letter is in your DocuSign: ${job.title}, ${usd(terms.salaryCents)} a year${terms.equityBps ? `, ${(terms.equityBps / 100).toFixed(2)}% equity` : ''}, starting ${dayOf(startsAt)}.`,
    {
      cue: `The player has just sent a written offer. People like them usually get about ${usd(Math.round(usual * (0.75 + c.skill * 0.5)))}. They read it as somebody whose life it changes: money, risk, the people, what else they have. They accept (accept_offer), ask for something specific (counter_offer), decline (decline_offer), or thank and ask for time; most sleep on it. Asking for more once is normal; haggling forever is not.`
    }
  );
  schedule(
    'people.ponder',
    { candidateId },
    { at: now + Math.min((expiresAt - now) * 0.55, 2.4 * DAY), key: `ponder:${candidateId}` }
  );
  return { ok: true };
}

export function retractOffer(candidateId: Id): void {
  const c = candidateOf(candidateId);
  if (!c?.offer || (c.offer.status !== 'sent' && c.offer.status !== 'countered')) return;
  withdrawAgreement(c.offer.agreementId, 'The offer was taken back');
  editCandidate(candidateId, (d) => void (d.offer!.status = 'withdrawn'));
  moveTo(candidateId, 'references', 'Offer taken back');
  noteAbout(c.actorId, `${currentCompany()?.name} made me an offer and then took it back.`, -22);
  askToRead(c.actorId, 'The player has just taken back the written offer they had made.');
}

/* ------------------------------------------------------- answers -------------------------------------------------- */

export function acceptOffer(c: Candidate, at: Ms = clock.now()): string {
  const { offer } = c;
  const job = jobOf(c.jobId);
  if (!offer || !signAgreement(offer.agreementId, nameOf(c.actorId), at)) return '';
  cancelTask(`ponder:${c.id}`);
  editCandidate(c.id, (d) => void (d.offer!.status = 'accepted'));
  moveTo(c.id, 'hired', 'Signed the offer', at);
  schedule(
    'people.start',
    { candidateId: c.id },
    { at: Math.max(offer.startsAt, at + HOUR), key: `start:${c.id}` }
  );
  notice({
    kind: 'applicant',
    actorId: c.actorId,
    text: `signed your offer for ${job?.title ?? 'the job'}`,
    path: `/hiring/jobs/${c.jobId}/applicants/${c.id}`,
    title: 'Offer signed',
    push: true,
    at
  });
  return `${nameOf(c.actorId)} signed the offer of ${currentCompany()?.name}: ${job?.title}, ${usd(offer.salaryCents)} a year, starting ${dayOf(offer.startsAt)}.`;
}
export function refuseOffer(c: Candidate, why: string, at: Ms = clock.now()): string {
  if (!c.offer) return '';
  declineAgreement(c.offer.agreementId, why || undefined, at);
  cancelTask(`ponder:${c.id}`);
  editCandidate(c.id, (d) => {
    d.offer!.status = 'declined';
    d.offer!.note = why || d.offer!.note;
  });
  moveTo(c.id, 'withdrawn', why ? `Declined the offer: ${why}` : 'Declined the offer', at);
  notice({
    kind: 'applicant',
    actorId: c.actorId,
    text: 'declined your offer',
    path: `/hiring/jobs/${c.jobId}/applicants/${c.id}`,
    push: true,
    at
  });
  return `${nameOf(c.actorId)} declined the job offer of ${currentCompany()?.name}${why ? `: ${why}` : ''}.`;
}
export function counterOffer(
  c: Candidate,
  salaryCents: Cents | undefined,
  text: string,
  at: Ms = clock.now()
): string {
  editCandidate(c.id, (d) => {
    if (!d.offer) return;
    d.offer.status = 'countered';
    d.offer.counter = { salaryCents, text, at };
  });
  logOn(c.id, `Asked for ${salaryCents ? usd(salaryCents) : text}`, at);
  return `${nameOf(c.actorId)} asked for ${salaryCents ? `${usd(salaryCents)} a year` : text} instead of the ${usd(c.offer!.salaryCents)} offered.`;
}
/** Signed, and then something better came along before the first day. */
export function backOut(c: Candidate, why: string, at: Ms = clock.now()): string {
  cancelTask(`start:${c.id}`);
  editCandidate(c.id, (d) => void (d.offer!.status = 'declined'));
  moveTo(c.id, 'withdrawn', `Will not start after all${why ? `: ${why}` : ''}`, at);
  notice({
    kind: 'applicant',
    actorId: c.actorId,
    text: 'will not start after all',
    path: `/hiring/jobs/${c.jobId}/applicants/${c.id}`,
    push: true,
    at
  });
  return `${nameOf(c.actorId)} had signed with ${currentCompany()?.name} but will not start${why ? `: ${why}` : ''}.`;
}

/* ------------------------------------------------------ first day ------------------------------------------------- */

function begin(c: Candidate, at: Ms): void {
  const job = jobOf(c.jobId);
  const { offer } = c;
  const actor = getActor(c.actorId);
  const company = activeCompany();
  if (!job || !offer || !actor || offer.status !== 'accepted') return;
  if (!company) {
    noteAbout(c.actorId, 'On my first day the company did not exist any more.', -40);
    return;
  }
  const main = skillOf(job.title, job.department);
  const id = newId('emp');
  const side = rng(`${c.id}:side`);
  const extra: Record<string, number> = {};
  if (side.chance(0.7))
    extra[side.pick(['data', 'support', 'marketing', 'frontend', 'design', 'finance'])] = side.float(
      0.12,
      0.4
    );
  const employee: Employee = {
    id,
    actorId: c.actorId,
    title: job.title,
    department: job.department,
    skills: { ...extra, [main]: c.skill },
    salaryCents: offer.salaryCents,
    equityBps: offer.equityBps,
    hiredAt: at,
    startsAt: offer.startsAt,
    status: 'active',
    morale: 0.78
  };
  openFile(employee, {
    state: c.state,
    candidateId: c.id,
    signingCents: offer.signingCents || undefined,
    at
  });
  employ(employee);
  if (offer.equityBps > 0) {
    const { holders } = grantOptions(company.holders, actor.name, offer.equityBps);
    companies.set((s) => void (s.items[company.id].holders = holders));
    bus.emit('company.changed', { company: companies.get().items[company.id], event: 'updated' });
  }
  if (c.feePart && c.broughtBy) recruiterFee(c, offer, at);
  record({
    text: `${actor.name} started as ${job.title} at ${company.name}.`,
    who: [c.actorId],
    public: true,
    weight: 0.35,
    mine: true,
    at
  });
  if (Object.values(companies.get().employees).length === 1)
    publishHeadline({
      title: `${company.name} hires its first employee`,
      facts: `${actor.name} joins ${company.name} as ${job.title}.`,
      kind: 'hire',
      about: 'player',
      actorId: c.actorId,
      importance: 0.03,
      tags: ['jobs'],
      at
    });
}
function recruiterFee(c: Candidate, offer: JobOffer, at: Ms): void {
  const by = getActor(c.broughtBy!);
  const { setup } = payroll.get();
  if (!by || !setup || !c.feePart) return;
  const cents = Math.round(offer.salaryCents * c.feePart);
  debit({
    accountId: setup.accountId,
    amountCents: cents,
    merchant: by.name,
    memo: `Placement fee: ${nameOf(c.actorId)}`,
    category: 'other',
    ref: `fee:${c.id}`,
    at
  });
  logOn(c.id, `Placement fee of ${usd(cents)} paid to ${by.name}`, at);
}

/** Whoever leaves within a year by their own choice pays a part of the signing bonus back, as the letter says. */
function returnBonus(e: Employee, at: Ms): void {
  const { setup } = payroll.get();
  const file = fileOf(e.id);
  const bonus = file?.candidateId ? (candidateOf(file.candidateId)?.offer?.signingCents ?? 0) : 0;
  const left = 1 - (at - e.startsAt) / (365 * DAY);
  // Still in the file: it was never paid.
  if (!setup || !bonus || file?.signingCents || left <= 0) return;
  credit({
    accountId: setup.accountId,
    amountCents: Math.round(bonus * left),
    merchant: nameOf(e.actorId),
    memo: 'Signing bonus returned',
    category: 'refund',
    at
  });
}

export const startOffers = (): Unsubscribe[] => [
  bus.on('employee.left', ({ employee, reason }) => {
    if (reason === 'resigned') returnBonus(employee, employee.endedAt ?? clock.now());
  }),
  bus.on('agreement.changed', ({ agreement, event }) => {
    if (agreement.owner !== 'people' || agreement.kind !== 'employment' || event !== 'expired') return;
    const c = agreement.ref ? candidateOf(agreement.ref) : undefined;
    if (c?.offer?.agreementId !== agreement.id) return;
    editCandidate(c.id, (d) => void (d.offer!.status = 'expired'));
    logOn(c.id, 'The offer ran out without an answer', agreement.endedAt);
  }),
  onTask('people.ponder', ({ candidateId }) => {
    const c = candidateOf(candidateId);
    if (c?.offer?.status !== 'sent' && c?.offer?.status !== 'countered') return;
    askToRead(
      c.actorId,
      `They have slept on the offer and talked to the people close to them. ${c.offer.status === 'countered' ? 'The player has not changed the offer. ' : ''}Now they decide: accept_offer or decline_offer, and say so. Only if something essential is still open they ask once more.`,
      true
    );
  }),
  onTask('people.start', ({ candidateId }, task) => {
    const c = candidateOf(candidateId);
    if (c?.stage === 'hired') begin(c, task.at);
  })
];
