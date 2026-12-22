import { clock } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { contributeBrief } from '@/world/brief';
import { activeEmployees } from '@/world/company';
import { plural } from '@/ui/format';
import { startCandidates } from './candidates';
import { startFeed } from './feed';
import { startHandsWork } from './hands';
import { startInterviews } from './interviews';
import { planUpdates, startInvestors } from './investors';
import { startJobs } from './jobs';
import { startNetwork } from './network';
import { startOffers } from './offers';
import { startPayroll, unpaidWages } from './payroll';
import { grantPeoplePowers } from './powers';
import { fileOf, funding, hiring, nameOf, work } from './state';
import { letGo, planMorning, startStaff } from './staff';
import { assign, clarify, startTasks } from './tasks';
import { startThreads } from './threads';
import { startPremium } from './premium';
import { startRecruiters } from './recruiters';
import { usd } from './words';
import type { Unsubscribe } from '@/contracts/common';

/** What everybody close to the company knows. */
function brief(): string[] {
  const team = activeEmployees();
  const open = Object.values(hiring.get().jobs).filter(({ status }) => status === 'open');
  const { since, cents } = unpaidWages();
  const leaving = team.filter((e) => fileOf(e.id)?.notice);
  const closed = funding.get().deals.filter(({ status }) => status === 'closed');
  return [
    team.length > 0 &&
      `Staff: ${team
        .slice(0, 8)
        .map((e) => `${nameOf(e.actorId)} (${e.title})`)
        .join(', ')}${team.length > 8 ? ` and ${team.length - 8} more` : ''}.`,
    open.length > 0 && `Open jobs on LinkedIn: ${open.map(({ title }) => title).join(', ')}.`,
    since !== undefined && `The company owes its people ${usd(cents)} in unpaid wages.`,
    leaving.length > 0 && `Leaving soon: ${leaving.map((e) => nameOf(e.actorId)).join(', ')}.`,
    closed.length > 0 &&
      `${plural(closed.length, 'investor')}: ${closed.map((d) => `${d.investorName} (${usd(d.investCents, { compact: true })})`).join(', ')}.`
  ].filter((line): line is string => !!line);
}

export function startPeople(): Unsubscribe {
  provide('workforce', {
    employees: activeEmployees,
    work: () => work.get().items,
    assign,
    clarify,
    terminate: letGo,
    unpaidWages
  });
  contributeBrief('people', brief);
  const waiting = new Set(
    [...pendingTasks('people.day'), ...pendingTasks('people.investorUpdate')].map(({ key }) => key)
  );
  if (!waiting.has('people:day')) planMorning(clock.now());
  if (!waiting.has('people:investorUpdate')) planUpdates(clock.now());
  const stops = [
    ...startStaff(),
    ...startThreads(),
    ...startJobs(),
    ...startCandidates(),
    ...startInterviews(),
    ...startOffers(),
    ...startRecruiters(),
    ...startTasks(),
    ...startHandsWork(),
    ...startPayroll(),
    ...startInvestors(),
    ...startNetwork(),
    ...startFeed(),
    ...startPremium(),
    ...grantPeoplePowers()
  ];
  return () => stops.forEach((stop) => stop());
}
