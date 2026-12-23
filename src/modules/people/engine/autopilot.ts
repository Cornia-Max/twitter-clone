import { bus } from '@/kernel/bus';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { addSource, addUndo, arrived } from '@/world/autopilot';
import { inHomeTime } from '@/world/brief';
import { activeEmployees } from '@/world/company';
import { withGaps } from '@/world/helper/check';
import { postJob, setJobStatus } from './jobs';
import type { DEPARTMENTS } from './jobs';
import { isOpenCandidate, reject, sendTakeHome } from './candidates';
import { makeOffer, offerBlock } from './offers';
import { goingRate } from './pay';
import { jobText, resumeText } from './situation';
import { changePay, decideLeave, refuseRaise } from './staff';
import { activeCompany, fileOf, hiring, jobOf, memberOf, nameOf, threads, work } from './state';
import { clarify } from './tasks';
import { send, threadOf } from './threads';
import { usd } from './words';
import type { Unsubscribe } from '@/contracts/common';
import type { Act, Matter } from '@/world/autopilot';
import type { Candidate } from './types';

/* Applicants and staff of the player's own company, for its deputy. */

const TRADES: [RegExp, (typeof DEPARTMENTS)[number]][] = [
  [/engineer|develop|program/i, 'Engineering'],
  [/research|scientist/i, 'Research'],
  [/data|analy/i, 'Data'],
  [/design/i, 'Design'],
  [/product/i, 'Product'],
  [/market|content|brand|social/i, 'Marketing'],
  [/sale|account exec|business dev/i, 'Sales'],
  [/support|success|service/i, 'Support'],
  [/recruit|people|hr\b/i, 'People'],
  [/financ|account|book/i, 'Finance'],
  [/legal|counsel/i, 'Legal']
];
const departmentOf = (title: string): string =>
  TRADES.find(([words]) => words.test(title))?.[1] ?? 'Operations';

const day = (at: number): string => inHomeTime(at, { month: 'short', day: 'numeric' });

function applicant(c: Candidate): Matter | undefined {
  const job = jobOf(c.jobId);
  if (!job) return undefined;
  const thread = threadOf(c.actorId)?.messages ?? [];
  const last = thread.at(-1);
  const name = nameOf(c.actorId);
  const waits = ['applied', 'screen'].includes(c.stage) && !thread.some(({ from }) => from === 'player');
  const news =
    last?.from === 'actor' || c.takeHome?.status === 'delivered' || c.offer?.status === 'countered' || waits;
  if (!news) return undefined;
  const resume = memberOf(c.actorId)?.resume;
  const block = offerBlock();
  const acts: Act[] = [
    {
      id: 'message',
      area: 'hiring',
      says: true,
      what: 'writes to them on LinkedIn, in "text": a question about their work, an answer, what happens next. Two to four sentences',
      run: ({ text = '' }, on) => {
        if (!text.trim()) throw new Error('There was nothing to send.');
        if (!on()) throw new Error('Called off.');
        if (!send(c.actorId, text).ok) throw new Error('They are not in your network.');
        return {};
      }
    },
    {
      id: 'task',
      area: 'hiring',
      says: true,
      what: 'sends them a small take-home task that shows whether they can do the work, in "text". They get three days',
      run: ({ text = '' }, on) => {
        if (!text.trim()) throw new Error('There was no task to send.');
        if (!on()) throw new Error('Called off.');
        sendTakeHome(c.id, text, 3);
        return {};
      }
    },
    {
      id: 'turn_down',
      area: 'hiring',
      what: 'turns them down, with what you write to them in "text"',
      run: ({ text = '' }, on) => {
        if (!on()) throw new Error('Called off.');
        reject(c.id, text);
        return {};
      }
    }
  ];
  if (!block)
    acts.push({
      id: 'offer',
      area: 'hiring',
      binds: ({ cents }) => cents ?? c.asksCents,
      what: 'offers them the job in writing for the yearly salary in "usd", with a line to them in "text". Only after they have answered questions',
      run: ({ text = '', cents }, on) => {
        if (!on()) throw new Error('Called off.');
        const start = new Date(clock.now() + 14 * DAY);
        const result = makeOffer(c.id, {
          salaryCents: cents ?? c.asksCents,
          equityBps: 0,
          signingCents: 0,
          startDay: start.toLocaleDateString('en-CA'),
          validDays: 7,
          note: text
        });
        if (!result.ok) throw new Error(result.message);
        return {};
      }
    });
  return {
    id: `hire:candidate:${c.id}`,
    area: 'hiring',
    title: `${name}, applies as ${job.title}`,
    actorId: c.actorId,
    at: last?.at ?? c.appliedAt,
    stamp: [c.stage, last?.id, c.takeHome?.status, c.offer?.status, c.offer?.counter?.at].join(':'),
    facts: [
      `<job>\n${jobText(job)}\n</job>`,
      oneLine(
        `${name}: ${c.current}, ${c.years} years in the trade, hopes for ${usd(c.asksCents)} a year. Usual pay for this work: about ${usd(goingRate(job.title, job.department))}. Applied ${day(c.appliedAt)}, stage: ${c.stage}. Other open applicants for this job: ${Object.values(hiring.get().candidates).filter((o) => o.jobId === c.jobId && o.id !== c.id && isOpenCandidate(o)).length}.${block ? ` The position is open and has to be filled, only an offer can not go out yet: ${block.text} Talking, a task and an interview are possible now.` : ' The position is open.'}`
      ),
      `<application>\n${quoted([c.pitch, c.letter, resume && resumeText(resume)].filter(Boolean).join('\n').slice(0, 2200))}\n</application>`,
      c.takeHome &&
        `<their_task status="${c.takeHome.status}">\n${quoted(c.takeHome.brief.slice(0, 500))}\nWhat they handed in: ${quoted((c.takeHome.text ?? 'nothing yet').slice(0, 1800))}\n</their_task>`,
      c.offer &&
        oneLine(
          `Offer on the table: ${usd(c.offer.salaryCents)} a year, ${c.offer.status}.${c.offer.counter ? ` They want ${c.offer.counter.salaryCents ? usd(c.offer.counter.salaryCents) : 'something else'}: ${c.offer.counter.text}` : ''}`
        ),
      thread.length > 0 &&
        `<conversation>\n${thread
          .slice(-12)
          .map((m) => `${m.from === 'player' ? 'You' : name}: ${quoted(m.text)}`)
          .join('\n')}\n</conversation>`
    ]
      .filter(Boolean)
      .join('\n'),
    story: last?.from === 'actor' ? last.text : `${c.current}. ${c.pitch}`,
    theirs: last?.from === 'actor' ? last.text : '',
    app: 'linkedin',
    path: `/hiring/jobs/${c.jobId}/applicants/${c.id}`,
    acts
  };
}

/** What somebody who works here waits for: a day off, more pay, an answer. */
function staffMatters(): Matter[] {
  const team = activeEmployees();
  const people = team.flatMap((e): Matter[] => {
    const file = fileOf(e.id);
    const name = nameOf(e.actorId);
    const base = { actorId: e.actorId, app: 'gusto', path: `/people/${e.id}`, area: 'desk' as const };
    const leave = (file?.timeOff ?? [])
      .filter(({ status }) => status === 'requested')
      .map((t): Matter => {
        const decide = (id: string, yes: boolean): Act => ({
          id,
          area: 'desk',
          what: yes ? 'approves it' : 'refuses it. They will not like it',
          run: (_, on) => {
            if (!on()) throw new Error('Called off.');
            decideLeave(e.id, t.id, yes);
            return {};
          }
        });
        return {
          ...base,
          id: `hire:leave:${t.id}`,
          title: `${name} wants time off`,
          at: t.askedAt,
          stamp: t.status,
          facts: oneLine(
            `${name}, ${e.title}, asks for ${t.kind} from ${t.from} to ${t.to}.${t.note ? ` They write: "${t.note}"` : ''} Others who are off then: ${
              team
                .filter(
                  (o) =>
                    o.id !== e.id &&
                    fileOf(o.id)?.timeOff.some(
                      (x) => x.status === 'approved' && x.from <= t.to && x.to >= t.from
                    )
                )
                .map((o) => nameOf(o.actorId))
                .join(', ') || 'nobody'
            }.`
          ),
          story: `${t.kind} from ${t.from} to ${t.to}. ${t.note ?? ''}`,
          acts: [decide('approve', true), decide('refuse', false)]
        };
      });
    const { request } = file ?? {};
    if (request)
      leave.push({
        ...base,
        id: `hire:raise:${e.id}`,
        title: `${name} asks for ${usd(request.cents)} a year`,
        at: request.at,
        stamp: String(request.at),
        facts: oneLine(
          `${name}, ${e.title}, earns ${usd(e.salaryCents)} and asks for ${usd(request.cents)} a year: "${request.text}". People like them get about ${usd(file!.marketCents)} elsewhere. Mood: ${Math.round(e.morale * 100)} of 100. Works here since ${day(e.startsAt)}.`
        ),
        story: request.text,
        theirs: '',
        acts: [
          {
            id: 'raise',
            area: 'desk',
            binds: ({ cents }) => Math.max(0, (cents ?? request.cents) - e.salaryCents),
            what: 'pays them what "usd" says a year from now on. It may be less than they ask for',
            run: ({ cents }, on) => {
              if (!on()) throw new Error('Called off.');
              changePay(e.id, Math.max(e.salaryCents, cents ?? request.cents), 'raise');
              return {};
            }
          },
          {
            id: 'no_raise',
            area: 'desk',
            what: 'says no. They may start looking elsewhere',
            run: (_, on) => {
              if (!on()) throw new Error('Called off.');
              refuseRaise(e.id);
              return {};
            }
          }
        ]
      });
    return leave;
  });
  const stuck = work
    .get()
    .items.filter((w) => w.status === 'blocked' && team.some(({ id }) => id === w.employeeId))
    .slice(-4)
    .map((w): Matter => {
      const e = team.find(({ id }) => id === w.employeeId)!;
      return {
        id: `hire:work:${w.id}`,
        area: 'desk',
        title: `${nameOf(e.actorId)} needs an answer: ${w.title}`,
        actorId: e.actorId,
        at: w.createdAt,
        stamp: `blocked:${(w.result ?? '').length}`,
        facts: `${oneLine(`${nameOf(e.actorId)}, ${e.title}, cannot go on with "${w.title}".`)}\n<they_ask>\n${quoted(w.result ?? '')}\n</they_ask>\n<the_work>\n${quoted(w.detail.slice(-1200))}\n</the_work>`,
        story: w.result,
        theirs: '',
        app: 'gusto',
        path: `/people/${e.id}`,
        acts: [
          {
            id: 'answer',
            area: 'desk',
            says: true,
            what: 'answers what they need to know, in "text"',
            fit: (input) => ({
              ...input,
              text: withGaps(input.text ?? '', `${w.detail}\n${w.result ?? ''}`, '')
            }),
            run: ({ text = '' }, on) => {
              if (!text.trim()) throw new Error('There was no answer.');
              if (!on()) throw new Error('Called off.');
              clarify(w.id, text);
              return {};
            }
          }
        ]
      };
    });
  return [...people, ...stuck];
}

const ours = (companyId: string): boolean => activeCompany()?.id === companyId;

export const startAutopilotStaff = (): Unsubscribe[] => [
  addSource({
    id: 'hire',
    list: ({ companyId }) =>
      ours(companyId)
        ? [
            ...Object.values(hiring.get().candidates)
              .filter((c) => c.companyId === companyId && isOpenCandidate(c))
              .sort((a, b) => b.appliedAt - a.appliedAt)
              .slice(0, 12)
              .flatMap((c) => applicant(c) ?? []),
            ...staffMatters()
          ]
        : [],
    takes: (app, ref) =>
      app === 'linkedin' &&
      Object.values(hiring.get().candidates).some((c) => c.actorId === ref && isOpenCandidate(c)),
    starts: ({ companyId }) => {
      if (!ours(companyId)) return [];
      const open = Object.values(hiring.get().jobs).filter(({ status }) => status === 'open');
      if (open.length > 1) return [];
      return [
        {
          id: 'post_job',
          area: 'hiring',
          what: `posts a job on LinkedIn, free of charge: the job title in "pick", what the person will do and needs to know in "text" (80 to 160 words), the most it pays a year in "usd". Only when the company can pay somebody for a year.${open.length ? ` Already open: ${open.map(({ title }) => title).join(', ')}.` : ''}`,
          run: ({ pick = '', text = '', cents = 0 }, on) => {
            if (!on()) throw new Error('Called off.');
            const result = postJob({
              title: pick,
              department: departmentOf(pick),
              workplace: 'Remote',
              location: '',
              type: 'Full-time',
              salaryMinCents: Math.round(cents * 0.8),
              salaryMaxCents: cents,
              description: text,
              skills: [],
              questions: [],
              dailyBudgetCents: 0,
              source: null
            });
            if (!result.ok) throw new Error(result.message);
            return {
              app: 'linkedin',
              path: `/hiring/jobs/${result.job.id}`,
              undo: { kind: 'job', ref: result.job.id }
            };
          }
        }
      ];
    }
  }),
  addUndo(
    'job',
    (id) => jobOf(id)?.status === 'open',
    (id) => {
      setJobStatus(id, 'closed');
      return true;
    }
  ),
  hiring.subscribe(({ candidates }, before) => {
    if (candidates !== before.candidates) arrived();
  }),
  threads.subscribe(({ byId }, before) => {
    if (byId === before.byId) return;
    for (const c of Object.values(hiring.get().candidates))
      if (byId[c.actorId] !== before.byId[c.actorId] && byId[c.actorId]?.messages.at(-1)?.from === 'actor')
        return arrived();
  }),
  bus.on('work.done', () => arrived())
];
