import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { noteAbout } from '@/world/actors';
import { currentCompany } from '@/world/company';
import { orgOf } from '@/world/orgs';
import { playerName } from '@/world/player';
import { grantPowers } from '@/world/powers';
import { joinPipeline, withdraw } from './candidates';
import { trueNumbers } from './facts';
import { commentFor, postFor } from './feed';
import { investable, openDeal, pass, putOffer, readRound, readSafe } from './investors';
import { confirmInterview, counterInterview } from './interviews';
import { receiveInvite } from './network';
import { acceptOffer, backOut, counterOffer, refuseOffer } from './offers';
import { whenText } from './situation';
import { askForLeave, resign, stay } from './staff';
import {
  applicationOf,
  candidateOf,
  editFile,
  employeeById,
  employeeOf,
  fileOf,
  hiring,
  isEmployed,
  linkedin,
  ME,
  memberOf,
  nameOf,
  PAGE,
  posts
} from './state';
import { recruiterPowers } from './recruiters';
import { salePowers } from './sale';
import { receive, threadOf } from './threads';
import { clarify, workOf } from './tasks';
import { parseDay } from './worktime';
import { usd } from './words';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Employee } from '@/contracts/company';
import type { Power } from '@/world/powers';
import type { Candidate } from './types';

const company = (): string => currentCompany()?.name ?? 'the company';
const needsText = ({ text }: { text?: string }): true | string => (text?.trim() ? true : 'say why, or what');

/* ------------------------------------------------------ applicants ------------------------------------------------ */

function candidatePowers(c: Candidate): Power[] {
  const list: Power[] = [
    {
      id: 'withdraw_application',
      weight: 0.2,
      what: `withdraw the application at ${company()}: another job, bad impression, too slow, too little money. text: the reason in one sentence.`,
      run: ({ text = '' }, moment) => withdraw(c.id, text, moment?.at)
    }
  ];
  const interview = c.interviews.at(-1);
  if (interview?.status === 'proposed' || interview?.status === 'countered')
    list.push({
      id: 'accept_interview',
      when: 'talk',
      weight: 0.1,
      what: `confirm the interview on ${whenText(interview.status === 'countered' ? (interview.counterAt ?? interview.at) : interview.at)}. It goes into both calendars.`,
      run: (_, moment) => confirmInterview(c.id, moment?.at)
    });
  if (interview?.status === 'proposed')
    list.push({
      id: 'propose_time',
      when: 'talk',
      weight: 0.1,
      what: `ask for another time than ${whenText(interview.at)}. amount: how many hours later (or earlier, negative): 24 is the same time a day later. Must end up in the daytime of a working day.`,
      allow: ({ amount }) =>
        amount && Math.abs(amount) <= 24 * 14 ? true : 'say how many hours later or earlier',
      run: ({ amount = 24 }) => counterInterview(c.id, amount)
    });
  const { offer } = c;
  if (offer && (offer.status === 'sent' || offer.status === 'countered')) {
    list.push(
      {
        id: 'accept_offer',
        weight: 0.5,
        what: `sign the offer: ${usd(offer.salaryCents)} a year, ${(offer.equityBps / 100).toFixed(2)}% equity. Binding for both.`,
        run: (_, moment) => {
          const now = candidateOf(c.id);
          return now ? acceptOffer(now, moment?.at) : '';
        }
      },
      {
        id: 'decline_offer',
        weight: 0.4,
        what: 'decline the offer for good. text: the reason in one sentence.',
        run: ({ text = '' }, moment) => refuseOffer(c, text.trim().slice(0, 240), moment?.at)
      }
    );
    if (offer.status === 'sent')
      list.push({
        id: 'counter_offer',
        weight: 0.25,
        what: `ask for better terms before signing. amount: the yearly salary in dollars they want (offered: ${offer.salaryCents / 100}); leave it out when it is about something else. text: what they ask for in one sentence.`,
        allow: ({ amount, text }) =>
          amount && (amount * 100 <= offer.salaryCents || amount * 100 > offer.salaryCents * 2)
            ? 'the amount is more than offered, and not absurd'
            : needsText({ text }),
        run: ({ amount, text = '' }, moment) =>
          counterOffer(
            c,
            amount ? Math.round(amount) * 100 : undefined,
            text.trim().slice(0, 240),
            moment?.at
          )
      });
  }
  if (c.stage === 'hired' && offer?.status === 'accepted' && offer.startsAt > clock.now())
    list.push({
      id: 'back_out',
      weight: 0.5,
      what: `not start at ${company()} after all, although they signed: a better offer elsewhere, cold feet, family. Burns the bridge. text: the reason.`,
      allow: needsText,
      run: ({ text = '' }, moment) => backOut(c, text.trim().slice(0, 240), moment?.at)
    });
  if (c.takeHome && (c.takeHome.status === 'sent' || c.takeHome.status === 'working'))
    list.push({
      id: 'refuse_task',
      when: 'talk',
      weight: 0.2,
      what: 'refuse the take-home task and leave the process. text: the reason.',
      allow: needsText,
      run: ({ text = '' }, moment) => withdraw(c.id, text, moment?.at)
    });
  return list;
}

function applyPower(actor: Actor): Power[] {
  const open = Object.values(hiring.get().jobs)
    .filter(({ status }) => status === 'open')
    .slice(-3);
  const waiting = Object.values(hiring.get().candidates).some(
    (c) => c.actorId === actor.id && clock.now() - c.appliedAt < 60 * DAY
  );
  if (!open.length || waiting || actor.kind !== 'persona') return [];
  return [
    {
      id: 'apply_for_job',
      weight: 0.35,
      what: `apply for a job at ${company()}, when it is really something for them. amount: ${open.map((j, i) => `${i + 1} = ${j.title}`).join(', ')}. text: what they write with it.`,
      allow: ({ amount = 1 }) => (open[Math.round(amount) - 1] ? true : 'there is no such job'),
      run: ({ amount = 1, text = '' }, moment) => {
        const job = open[Math.round(amount) - 1];
        const c = joinPipeline(actor.id, job.id, text.trim().slice(0, 600), moment?.at);
        return c ? `${actor.name} applied for ${job.title} at ${company()}.` : '';
      }
    }
  ];
}

/* --------------------------------------------------------- staff -------------------------------------------------- */

const isRange = (text: string): { from: string; to: string } | null => {
  const [from, to] = text.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  return from && parseDay(from) ? { from, to: to && parseDay(to) && to >= from ? to : from } : null;
};

function staffPowers(e: Employee): Power[] {
  const file = fileOf(e.id);
  const now = (): Employee | undefined => {
    const current = employeeById(e.id);
    return isEmployed(current) ? current : undefined;
  };
  const blocked = workOf(e.id).find(({ status }) => status === 'blocked');
  const list: Power[] = [];
  if (blocked)
    list.push({
      id: 'continue_work',
      when: 'talk',
      weight: 0.05,
      what: `go on with "${blocked.title}", now that the player has answered the open question. text: the answer as they understood it.`,
      allow: needsText,
      run: ({ text = '' }) => {
        clarify(blocked.id, text);
        return `${nameOf(e.actorId)} goes on with "${blocked.title}".`;
      }
    });
  if (file?.notice)
    list.push({
      id: 'stay_after_all',
      weight: 0.4,
      what: `take back the notice and stay at ${company()}, when what made them leave has really changed.`,
      run: () => {
        const current = now();
        return current ? stay(current) : '';
      }
    });
  else
    list.push({
      id: 'resign',
      weight: 0.6,
      what: `quit the job at ${company()}. They earn ${usd(e.salaryCents)}${file ? `; elsewhere people like them get about ${usd(file.marketCents)}` : ''}. amount: days of notice, usually 14, 0 to walk out at once. text: the reason in one or two sentences.`,
      allow: needsText,
      run: ({ amount = 14, text = '' }, moment) => {
        const current = now();
        return current
          ? resign(current, text, Math.min(60, Math.max(0, Math.round(amount))), moment?.at)
          : '';
      }
    });
  if (!file?.request)
    list.push({
      id: 'ask_for_raise',
      weight: 0.25,
      what: `ask for more money officially, in Gusto. amount: the yearly salary in dollars they want (now ${e.salaryCents / 100}). text: why they are worth it.`,
      allow: ({ amount }) =>
        amount && amount * 100 > e.salaryCents && amount * 100 < e.salaryCents * 2
          ? true
          : 'more than now, and less than double',
      run: ({ amount = 0, text = '' }, moment) => {
        editFile(
          e.id,
          (f) =>
            void (f.request = {
              cents: Math.round(amount) * 100,
              text: text.trim().slice(0, 400),
              at: moment?.at ?? clock.now()
            })
        );
        return `${nameOf(e.actorId)} asked for a raise from ${usd(e.salaryCents)} to ${usd(Math.round(amount) * 100)} a year.`;
      }
    });
  list.push(
    {
      id: 'request_time_off',
      weight: 0.1,
      what: 'ask for vacation or other time off. text: "2026-08-03 to 2026-08-14: reason".',
      allow: ({ text = '' }) => (isRange(text) ? true : 'name the days like 2026-08-03 to 2026-08-14'),
      run: ({ text = '' }, moment) => {
        const range = isRange(text)!;
        askForLeave(
          e.id,
          { kind: 'vacation', ...range, note: text.split(':').slice(1).join(':').trim() || undefined },
          moment?.at
        );
        return `${nameOf(e.actorId)} asked for time off from ${range.from} to ${range.to}.`;
      }
    },
    {
      id: 'review_company',
      when: 'alone',
      public: true,
      announces: true,
      weight: 0.35,
      what: `write a public review of ${company()} as an employer on LinkedIn. amount: 1 to 5 stars. text: headline on the first line, then two to six honest sentences.`,
      allow: ({ amount, text }) =>
        amount && amount >= 1 && amount <= 5 ? needsText({ text }) : 'give 1 to 5 stars',
      run: ({ amount = 3, text = '' }, moment) => review(e.actorId, amount, text, e.title, false, moment?.at)
    }
  );
  const open = Object.values(hiring.get().jobs)
    .filter(({ status }) => status === 'open')
    .slice(-3);
  if (open.length)
    list.push({
      id: 'recommend_friend',
      weight: 0.15,
      what: `recommend somebody they know for an open job. amount: ${open.map((j, i) => `${i + 1} = ${j.title}`).join(', ')}. text: who it is and why, in one sentence.`,
      allow: ({ amount = 1, text }) =>
        open[Math.round(amount) - 1] ? needsText({ text }) : 'there is no such job',
      run: ({ amount = 1, text = '' }, moment) => {
        const job = open[Math.round(amount) - 1];
        schedule(
          'people.bring',
          {
            jobId: job.id,
            by: e.actorId,
            count: 1,
            hint: `${nameOf(e.actorId)} recommends: ${text.slice(0, 300)}`
          },
          { at: (moment?.at ?? clock.now()) + DAY / 3 }
        );
        return `${nameOf(e.actorId)} recommended a friend for ${job.title}.`;
      }
    });
  return list;
}

function review(
  actorId: string,
  stars: number,
  text: string,
  job: string,
  former: boolean,
  at = clock.now()
): string {
  const [title, ...rest] = text.trim().split('\n');
  const body = rest.join('\n').trim() || title;
  const points = Math.round(Math.min(5, Math.max(1, stars)));
  hiring.set(
    (s) =>
      void s.reviews.push({
        id: newId('rev'),
        at,
        actorId,
        stars: points,
        title: title.slice(0, 120),
        text: body.slice(0, 1200),
        job,
        former
      })
  );
  return `A ${former ? 'former' : 'current'} employee of ${company()} gave it ${points} of 5 stars as an employer: "${title.slice(0, 120)}"`;
}

/* ------------------------------------------------------- investors ------------------------------------------------ */

function investorPowers(actor: Actor): Power[] {
  const investor = memberOf(actor.id)?.investor;
  if (!investor) return [];
  const obstacle = investable();
  const running = openDeal(actor.id);
  const range = `${usd(investor.minCents, { compact: true })} to ${usd(investor.maxCents, { compact: true })}`;
  // Nobody shows a stranger the books. They are open to those who are already in or in real talks.
  const talked = (threadOf(actor.id)?.messages ?? []).filter(({ from }) => from !== 'actor').length;
  const books =
    talked > 1 || running || investor.status === 'invested'
      ? `What the data room of ${company()} shows: ${trueNumbers()}`
      : `They have not seen the books of ${company()}; ${playerName()} has not told them more than what they can read in public.`;
  const within = (amount: number | undefined): true | string =>
    amount && amount * 100 >= investor.minCents * 0.5 && amount * 100 <= investor.maxCents * 1.2
      ? true
      : `${investor.firm} writes checks from ${range}`;
  const list: Power[] = salePowers(actor);
  if (investor.status !== 'passed' && investor.status !== 'invested')
    list.push({
      id: 'pass_on_investment',
      weight: 0.3,
      what: `decide not to invest in ${company()}. It is what they do in nineteen of twenty cases, politely, often without a reason. text: the honest reason.`,
      run: ({ text = '' }) => pass(actor.id, text.trim())
    });
  if (running?.status !== 'signed') {
    if (investor.kind !== 'venture capital')
      list.push({
        id: 'offer_safe',
        weight: 0.6,
        what: `send a SAFE for signature (DocuSign), only after they have asked what they need to know and like what the numbers say. ${books} amount: dollars, ${range}. text: "cap $6M, discount 20%. Conditions: ..." with a cap that fits the traction: a few million for an idea and a good founder, more only for real revenue or users.`,
        allow: ({ amount, text = '' }) => {
          const fits = obstacle ?? within(amount);
          const terms = readSafe(amount, text);
          return fits !== true ? fits : typeof terms === 'string' ? terms : true;
        },
        run: ({ amount, text = '' }, moment) => putOffer(actor.id, 'safe', amount, text, moment?.at)
      });
    if (investor.kind === 'venture capital' || investor.kind === 'seed fund')
      list.push({
        id: 'offer_priced_round',
        weight: 0.7,
        what: `send a term sheet and purchase agreement for preferred stock, after several conversations and a look at the books. ${books} amount: dollars, ${range}. text: "pre-money $12M, pool 10%, board seat. Conditions: ...". The valuation follows revenue, growth and how much others want in; for less than the last one when things went badly.`,
        allow: ({ amount, text = '' }) => {
          const fits = obstacle ?? within(amount);
          const terms = readRound(amount, text);
          return fits !== true ? fits : typeof terms === 'string' ? terms : true;
        },
        run: ({ amount, text = '' }, moment) => putOffer(actor.id, 'priced', amount, text, moment?.at)
      });
  }
  if (actor.relation.sentiment > 5 || investor.status === 'invested')
    list.push({
      id: 'introduce_investor',
      weight: 0.25,
      what: `introduce ${playerName()} to another investor they know and trust. text: what they tell them about the company.`,
      allow: needsText,
      run: ({ text = '' }, moment) => {
        schedule(
          'people.investorHears',
          { about: text.slice(0, 400), count: 1, by: actor.id },
          { at: (moment?.at ?? clock.now()) + DAY }
        );
        return `${actor.name} promised to introduce ${playerName()} to another investor.`;
      }
    });
  return list;
}

/* ------------------------------------------------------- everybody ------------------------------------------------ */

function memberPowers(actor: Actor): Power[] {
  const { me, connections, invites } = linkedin.get();
  if (!me) return [];
  const org = actor.kind === 'org' ? orgOf(actor) : undefined;
  if (actor.kind !== 'persona' && !org) return [];
  const known = memberOf(actor.id) || employeeOf(actor.id) || org || actor.relation.familiarity > 15;
  if (!known) return [];
  const list: Power[] = [
    {
      id: 'post_on_linkedin',
      when: 'alone',
      public: true,
      announces: true,
      weight: 0.2,
      what: `publish a post on LinkedIn, ${org ? 'as the social media team would' : 'under their own name, for everybody who knows them professionally'}. text: the complete post.`,
      allow: needsText,
      run: ({ text = '' }, moment) => {
        postFor(actor.id, text.slice(0, 2600), moment?.at);
        return `${actor.name} posted on LinkedIn: "${text.replace(/\s+/g, ' ').slice(0, 200)}"`;
      }
    }
  ];
  if (org) return list;
  if (!connections[actor.id] && !invites.some((i) => i.actorId === actor.id))
    list.push({
      id: 'connect_on_linkedin',
      toPlayer: true,
      when: 'alone',
      weight: 0.08,
      what: `send ${playerName()} an invitation to connect on LinkedIn. text: a note of one or two sentences, or empty.`,
      run: ({ text = '' }, moment) => {
        receiveInvite(actor.id, text.trim().slice(0, 300) || undefined, moment?.at);
        return `${actor.name} invited ${playerName()} to connect on LinkedIn.`;
      }
    });
  if (connections[actor.id] || memberOf(actor.id)?.investor)
    list.push({
      id: 'write_on_linkedin',
      toPlayer: true,
      when: 'alone',
      weight: 0.15,
      what: `send ${playerName()} a private message on LinkedIn. text: the message.`,
      allow: needsText,
      run: ({ text = '' }, moment) => {
        receive(actor.id, text.slice(0, 1500), moment?.at);
        return `${actor.name} wrote to ${playerName()} on LinkedIn: "${text.replace(/\s+/g, ' ').slice(0, 160)}"`;
      }
    });
  const last = posts
    .get()
    .items.find(
      (p) => (p.authorId === ME || p.authorId === PAGE) && !p.deleted && clock.now() - p.at < 4 * DAY
    );
  if (connections[actor.id] && last)
    list.push({
      id: 'comment_on_linkedin',
      when: 'alone',
      public: true,
      announces: true,
      weight: 0.12,
      what: `comment on the LinkedIn post of ${playerName()}: "${last.text.replace(/\s+/g, ' ').slice(0, 160)}". text: the comment.`,
      allow: needsText,
      run: ({ text = '' }, moment) => {
        commentFor(actor.id, last.id, text.slice(0, 900), moment?.at);
        return `${actor.name} commented on a LinkedIn post of ${playerName()}: "${text.replace(/\s+/g, ' ').slice(0, 160)}"`;
      }
    });
  return list;
}

/** Labs and big companies take good people from small ones. */
function poachPowers(actor: Actor): Power[] {
  const org = actor.kind === 'org' ? orgOf(actor) : undefined;
  if (!org || !['ai', 'chips', 'cloud', 'platform'].includes(org.sector)) return [];
  const team = staffWorthTaking();
  if (!team.length) return [];
  return [
    {
      id: 'poach_employee',
      when: 'alone',
      weight: 0.4,
      what: `offer a job to somebody who works for ${playerName()}: ${team.map((e) => `${nameOf(e.actorId)} (${e.title})`).join(', ')}. Only people one would really want. amount: yearly salary in dollars. text: the name.`,
      allow: ({ amount, text = '' }) =>
        !team.some((e) => text.toLowerCase().includes(nameOf(e.actorId).toLowerCase()))
          ? 'name one of these people'
          : amount && amount > 40_000 && amount < 2_000_000
            ? true
            : 'name a yearly salary',
      run: ({ amount = 0, text = '' }) => {
        const e = team.find((one) => text.toLowerCase().includes(nameOf(one.actorId).toLowerCase()))!;
        noteAbout(
          e.actorId,
          `${actor.name} offered me a job for ${usd(Math.round(amount) * 100)} a year.`,
          0
        );
        tryService('agency')?.stir({
          actorIds: [e.actorId],
          about: `${actor.name} offers them a job for ${usd(Math.round(amount) * 100)} a year. At ${company()} they earn ${usd(e.salaryCents)}.`,
          within: 2 * DAY
        });
        return `${actor.name} offered ${nameOf(e.actorId)} of ${company()} a job.`;
      }
    }
  ];
}
const staffWorthTaking = (): Employee[] =>
  Object.keys(linkedin.get().connections)
    .flatMap((id) => employeeOf(id) ?? [])
    .filter((e) => Math.max(0, ...Object.values(e.skills)) > 0.72)
    .slice(0, 5);

const formerReview = (actor: Actor): Power[] => {
  const past =
    memberOf(actor.id)?.openToWork &&
    actor.relation.notes.some(({ text }) => /let me go from|did not pay my salary/.test(text));
  const done = hiring.get().reviews.some((r) => r.actorId === actor.id);
  if (!past || done) return [];
  return [
    {
      id: 'review_company',
      when: 'alone',
      public: true,
      announces: true,
      weight: 0.35,
      what: `write a public review of ${company()}, their former employer, on LinkedIn. amount: 1 to 5 stars. text: headline on the first line, then two to six honest sentences.`,
      allow: ({ amount, text }) =>
        amount && amount >= 1 && amount <= 5 ? needsText({ text }) : 'give 1 to 5 stars',
      run: ({ amount = 2, text = '' }, moment) =>
        review(actor.id, amount, text, 'Former employee', true, moment?.at)
    }
  ];
};

export function grantPeoplePowers(): Unsubscribe[] {
  return [
    grantPowers(
      'people.role',
      (actor) => {
        const employee = employeeOf(actor.id);
        const application = applicationOf(actor.id);
        const signed = Object.values(hiring.get().candidates).find(
          (c) => c.actorId === actor.id && c.stage === 'hired'
        );
        return [
          ...(employee ? staffPowers(employee) : []),
          ...(application
            ? candidatePowers(application)
            : signed && !employee
              ? candidatePowers(signed)
              : []),
          ...investorPowers(actor),
          ...recruiterPowers(actor)
        ];
      },
      { always: true }
    ),
    grantPowers('people', (actor) => [
      ...memberPowers(actor),
      ...(employeeOf(actor.id) ? [] : applyPower(actor)),
      ...poachPowers(actor),
      ...formerReview(actor)
    ])
  ];
}
