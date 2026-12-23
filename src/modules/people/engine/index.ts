import { startHelping } from './helper';
import { clock } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { contributeBrief } from '@/world/brief';
import { activeEmployees } from '@/world/company';
import { money } from '@/world/money';
import { bankName } from '@/world/pay';
import { plural } from '@/ui/format';
import { startAutopilotStaff } from './autopilot';
import { startCandidates } from './candidates';
import { startPageTalk } from './about-pages';
import { whatThereIs } from './facts';
import { startFanLetters } from './fans';
import { startFeed } from './feed';
import { startHandsWork } from './hands';
import { startHouse } from './house';
import { startInterviews } from './interviews';
import { planUpdates, startInvestors } from './investors';
import { startJobs } from './jobs';
import { startNetwork } from './network';
import { startOffers } from './offers';
import { nextRun, onTimeInARow, startPayroll, unpaidWages } from './payroll';
import { grantPeoplePowers } from './powers';
import { fileOf, funding, hiring, nameOf, payroll, work } from './state';
import { letGo, planMorning, startStaff } from './staff';
import { assign, clarify, startTasks } from './tasks';
import { startSales } from './sale';
import { startSupport, unanswered } from './support';
import { startThreads } from './threads';
import { startVerdicts } from './verdict';
import { mindOf, startWeek } from './week';
import { startPremium } from './premium';
import { startRecruiters } from './recruiters';
import { startRooms } from './rooms';
import { usd } from './words';
import { dayAt, dayText, parseDay } from './worktime';
import type { Unsubscribe } from '@/contracts/common';

/** What only the people of the company know, until one of them tells. */
function insideBrief(): string[] {
  const { since, cents, arrivesAt } = unpaidWages();
  const leaving = activeEmployees().filter((e) => fileOf(e.id)?.notice);
  if (!activeEmployees().length) return [];
  return [
    whatThereIs(unanswered()),
    wages(),
    since !== undefined &&
      `The company owes its people ${usd(cents)} in wages that were due on ${dayText(dayAt(since), { weekday: true })}. ${arrivesAt ? `The money was sent now and reaches their accounts on ${dayText(dayAt(arrivesAt), { weekday: true })}` : 'Nothing has been sent so far'}.`,
    leaving.length > 0 && `Leaving soon: ${leaving.map((e) => nameOf(e.actorId)).join(', ')}.`
  ].filter((line): line is string => !!line);
}

/** How people are paid. How much is in the account they only know if somebody tells them. */
function wages(): string {
  const { setup, runs } = payroll.get();
  const bank = setup && money.get().accounts[setup.accountId];
  const payday = parseDay(nextRun()?.payday ?? '');
  if (!bank) return 'Payroll is not set up yet: nobody has been told how they get paid.';
  // Everybody knows what is in their own account, whatever was said about it in the meantime.
  const last = runs.findLast(({ status, paidAt }) => status === 'paid' && paidAt);
  const due = last && parseDay(last.payday);
  const came = last && dayText(dayAt(last.paidAt!), { weekday: true });
  const late = due && came !== dayText(due, { weekday: true });
  const onTime = onTimeInARow().map((day) => dayText(day));
  return `Wages come through Gusto from the company's account at ${bankName(bank.institution)}${payday ? `, next on ${dayText(payday, { weekday: true })}` : ''}.${came ? ` The last ones are in everybody's account since ${came}${late ? `, due on ${dayText(due, { weekday: true })}` : ''}.${unpaidWages().since === undefined ? ' Nobody is owed anything.' : ''}` : ''}${onTime.length > 1 ? ` On the day itself, ${onTime.length} times in a row now: ${onTime.slice(-4).join(', ')}; everybody has the pay stubs with date and amount in Gusto and by mail.` : ''}`;
}

/** What anybody can see on LinkedIn. */
function brief(): string[] {
  const team = activeEmployees();
  const open = Object.values(hiring.get().jobs).filter(({ status }) => status === 'open');
  const closed = funding.get().deals.filter(({ status }) => status === 'closed');
  return [
    team.length > 0 &&
      `Staff: ${team
        .slice(0, 8)
        .map((e) => `${nameOf(e.actorId)} (${e.title})`)
        .join(
          ', '
        )}${team.length > 8 ? ` and ${team.length - 8} more.` : '. Apart from them and the player nobody works there.'}`,
    open.length > 0 && `Open jobs on LinkedIn: ${open.map(({ title }) => title).join(', ')}.`,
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
    mindOf,
    unpaidWages
  });
  contributeBrief('people', brief);
  contributeBrief('workplace', insideBrief);
  const waiting = new Set(
    [...pendingTasks('people.day'), ...pendingTasks('people.investorUpdate')].map(({ key }) => key)
  );
  if (!waiting.has('people:day')) planMorning(clock.now());
  if (!waiting.has('people:investorUpdate')) planUpdates(clock.now());
  const stops = [
    ...startStaff(),
    ...startThreads(),
    startHelping(),
    ...startRooms(),
    ...startJobs(),
    ...startCandidates(),
    ...startAutopilotStaff(),
    ...startInterviews(),
    ...startOffers(),
    ...startRecruiters(),
    ...startTasks(),
    ...startSupport(),
    ...startWeek(),
    ...startHandsWork(),
    ...startHouse(),
    ...startPayroll(),
    ...startInvestors(),
    ...startSales(),
    ...startVerdicts(),
    ...startNetwork(),
    ...startFeed(),
    startFanLetters(),
    ...startPremium(),
    startPageTalk(),
    ...grantPeoplePowers()
  ];
  return () => stops.forEach((stop) => stop());
}
