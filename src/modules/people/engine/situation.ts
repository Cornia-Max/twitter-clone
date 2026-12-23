import { oneLine } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { inHomeTime } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { playerName } from '@/world/player';
import { publicFacts, seesBooks, trueNumbers } from './facts';
import { payOf } from './payroll';
import { applicationOf, employeeOf, fileOf, hiring, jobOf, linkedin, memberOf, threads, work } from './state';
import { usd } from './words';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { Candidate, Job, Resume } from './types';

export const whenText = (at: Ms): string =>
  inHomeTime(at, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const jobText = (job: Job): string =>
  [
    `${job.title} (${job.department}) at ${currentCompany()?.name ?? "the player's company"}, ${job.type}, ${job.workplace}${job.location ? `, ${job.location}` : ''}, ${job.salaryMaxCents ? `${usd(job.salaryMinCents)} to ${usd(job.salaryMaxCents)} a year` : 'pay not stated'}.`,
    oneLine(job.description).slice(0, 700),
    job.skills.length > 0 && `Asked for: ${job.skills.join(', ')}.`
  ]
    .filter(Boolean)
    .join('\n');

export const resumeText = (r: Resume): string =>
  [
    r.about,
    ...r.experience.map(
      (p) => `${p.from} to ${p.to ?? 'now'}: ${p.title}, ${p.company}${p.text ? ` (${p.text})` : ''}`
    ),
    ...r.education.map((e) => `${e.degree}, ${e.school}, ${e.to}`)
  ]
    .map(oneLine)
    .join('\n');

/** An applicant, from the inside: what they know about themselves and where the process stands. */
export function candidateText(c: Candidate): string {
  const job = jobOf(c.jobId);
  const interview = c.interviews.at(-1);
  const { offer, takeHome } = c;
  const resume = memberOf(c.actorId)?.resume;
  return [
    `They applied for a job at the player's company${c.source === 'sourced' ? ' after the player had contacted them' : ''}.`,
    job && `<job>\n${jobText(job)}\n</job>`,
    `<them>\nNow: ${c.current}. ${c.years} years in the trade. Hopes for ${usd(c.asksCents)} a year.\nThe truth about them, which they would not volunteer: ${c.truth}${resume ? `\nResume:\n${resumeText(resume)}` : ''}\n</them>`,
    `Stage: ${c.stage}.`,
    interview &&
      `Interview ${whenText(interview.at)}: ${interview.status}${interview.status === 'done' ? '. What they felt during it is in their memory.' : ''}.`,
    takeHome && `Take-home task (${takeHome.status}): ${oneLine(takeHome.brief).slice(0, 300)}`,
    offer &&
      `Offer on the table (${offer.status}): ${usd(offer.salaryCents)} a year, ${(offer.equityBps / 100).toFixed(2)}% equity${offer.signingCents ? `, ${usd(offer.signingCents)} signing bonus` : ''}, start ${inHomeTime(offer.startsAt, { month: 'long', day: 'numeric' })}, valid until ${inHomeTime(offer.expiresAt, { month: 'long', day: 'numeric' })}.`,
    `What they could find out about the company:\n${publicFacts()}`
  ]
    .filter(Boolean)
    .join('\n');
}

export function staffText(actorId: Id): string | null {
  const employee = employeeOf(actorId);
  if (!employee) return null;
  const file = fileOf(employee.id);
  const open = work
    .get()
    .items.filter((w) => w.employeeId === employee.id && (w.status === 'doing' || w.status === 'blocked'));
  const mood = employee.morale;
  return [
    `They work for the player: ${employee.title}, ${employee.department}, ${usd(employee.salaryCents)} a year${file ? ` (people like them get about ${usd(file.marketCents)} elsewhere)` : ''}, ${(employee.equityBps / 100).toFixed(2)}% options, since ${inHomeTime(employee.startsAt, { month: 'long', day: 'numeric', year: 'numeric' })}.`,
    `Mood at work: ${mood < 0.25 ? 'miserable' : mood < 0.42 ? 'unhappy' : mood < 0.6 ? 'so-so' : mood < 0.8 ? 'good' : 'great'}.${
      file?.mood.shocks.length
        ? ` On their mind: ${file.mood.shocks
            .slice(-4)
            .map(({ why }) => why)
            .join('; ')}.`
        : ''
    }`,
    (file?.slowUntil ?? 0) > clock.now() && 'They get little done these days, and know it.',
    file?.notice &&
      `They have given notice; last day ${whenText(file.notice.until)}. Reason: ${file.notice.reason}`,
    file?.request && `They asked for ${usd(file.request.cents)} a year and have no answer yet.`,
    open.length > 0
      ? `Working on: ${open.map((w) => `"${w.title}"${w.status === 'blocked' ? ` (waiting for an answer: ${w.result ?? ''})` : ''}`).join('; ')}.`
      : 'Nothing on their desk right now.',
    payOf(employee.id),
    `What they see of the business: ${trueNumbers()}`
  ]
    .filter(Boolean)
    .join('\n');
}

/** An investor in talks has the papers themselves. Whoever has asked their questions knows what they think. */
function booksText(actorId: Id): string {
  const messages = threads.get().byId[actorId]?.messages ?? [];
  const asked = messages.filter(({ from }) => from === 'actor').length;
  const verdict = pendingTasks('people.verdict').find(({ key }) => key === `verdict:${actorId}`);
  const days = Math.round((clock.now() - (messages[0]?.at ?? clock.now())) / DAY);
  return [
    `The data room of ${currentCompany()?.name} is open in front of them, every deposit of the bank statement with its date and payer, invoices, customers. This is what it says as of today:`,
    trueNumbers(),
    'So nothing of this is missing, late or still to be sent, also when they remember waiting for it: they have it and have done the sums. Founders round and mix up which month a fee belongs to; the days of the deposits settle that. Where the player said something else, they can name the difference and what they make of it.',
    memberOf(actorId)?.investor?.status !== 'invested' &&
      asked > 3 &&
      `They have been talking for ${days} days, and the questions are asked: what was asked for and has come is done with.${verdict ? ` They sit down and decide about it on ${inHomeTime(verdict.at, { weekday: 'long', month: 'long', day: 'numeric' })}, yes with terms or no; until then they need nothing more, and say so when somebody presses them.` : ''}`
  ]
    .filter(Boolean)
    .join('\n');
}

/** Everything somebody brings into a conversation on LinkedIn. */
export function situationOf(actor: Actor): string {
  const application = applicationOf(actor.id);
  const member = memberOf(actor.id);
  const connected = linkedin.get().connections[actor.id];
  const { me } = linkedin.get();
  if (actor.kind === 'org')
    return `The player wrote to the company page of ${actor.name} on LinkedIn. The social media team reads it; most such messages get no answer.`;
  const past = Object.values(hiring.get().candidates).find((c) => c.actorId === actor.id);
  return [
    `LinkedIn. ${connected ? 'They are connected with the player.' : 'They are not connected with the player.'} The player's profile: ${playerName()}, ${me?.headline || 'no headline'}.`,
    staffText(actor.id),
    application && candidateText(application),
    !application &&
      past?.stage === 'rejected' &&
      `The player turned them down for ${jobOf(past.jobId)?.title}.`,
    member?.investor &&
      `They invest: ${member.investor.role} at ${member.investor.firm} (${member.investor.kind}), checks from ${usd(member.investor.minCents, { compact: true })} to ${usd(member.investor.maxCents, { compact: true })}. ${member.investor.thesis}`,
    member?.investor && seesBooks(actor.id) && booksText(actor.id),
    member?.recruiter &&
      `They are a recruiter at ${member.recruiter.agency} and live off placement fees; the usual one is ${Math.round(member.recruiter.feePart * 100)}% of the first yearly salary. They send nobody before the player has accepted a fee.`,
    !employeeOf(actor.id) &&
      !application &&
      `What they find when they look the player up:\n${publicFacts()}${member?.openToWork ? '\nThey are looking for a new job.' : member?.skills ? '\nThey have a job and get messages from recruiters every week. Only something concrete, for them, makes them curious: the work, the pay, the people, the risk.' : ''}`
  ]
    .filter(Boolean)
    .join('\n');
}
