import { oneLine, quoted } from '@/brain/quote';
import { brainAvailable } from '@/brain';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { clockWaits } from '@/kernel/time';
import { addSource, addUndo, arrived, autopilot, pilotOf, running, talkMatter } from '@/world/autopilot';
import { localHour } from '@/world/autopilot/calls';
import { getActor } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { readTalk } from '@/world/helper';
import { usd } from '@/world/money';
import { activeSeat, seats } from '@/world/seats';
import { offerJob, postOpening, rejectCandidate } from './crew';
import { answered, freshDesk } from './desk';
import { handleIncident } from './money';
import { activePeople, appPath, getFirm, getThread, hq, nameOf, runs, talks } from './state';
import { approve, daysOf, drop, giveOrder, say, threadPath } from './talk';
import { LONGEST, mentionsFor, publish, replyAs, savePost, xAccountOf } from './voice';
import type { Unsubscribe } from '@/contracts/common';
import type { Act, Matter } from '@/world/autopilot';
import type { Firm, Thread } from './state';

/* A company from the inside, for its deputy: plans that wait for a yes, decisions on the desk, staff, its voice on X. */

const day = (at: number): string => inHomeTime(at, { month: 'short', day: 'numeric' });
const CALLED_OFF = 'Called off.';

const writes = (thread: Thread, what: string): Act => ({
  id: 'answer',
  area: 'desk',
  says: true,
  what,
  run: ({ text = '' }, on) => {
    if (!text.trim()) throw new Error('There was nothing to say.');
    if (!on()) throw new Error(CALLED_OFF);
    say(thread.id, text);
    return {};
  }
});

const heard = (thread: Thread): string =>
  thread.messages
    .filter(({ from, text }) => from !== 'note' && text.trim())
    .slice(-8)
    .map((m) => `${m.from === 'player' ? 'You' : nameOf(m.from)}: ${quoted(m.text)}`)
    .join('\n');

function plans(firm: Firm): Matter[] {
  return Object.values(talks.get().byId)
    .filter((t) => t.firmId === firm.id && t.order?.stage === 'proposed' && !!t.order.plan)
    .slice(-6)
    .map((t): Matter => {
      const plan = t.order!.plan!;
      return {
        id: `firm:plan:${t.id}`,
        area: 'desk',
        title: `${nameOf(t.withId)}: ${t.title}`,
        actorId: t.withId,
        at: t.movedAt,
        stamp: `${plan.cents}:${plan.days}:${t.messages.at(-1)?.id}`,
        facts: `${oneLine(`${nameOf(t.withId)} has a plan for "${t.order!.text}" and waits for a yes. Costs ${usd(plan.cents)}, takes ${daysOf(plan.days)}.`)}\n<plan>\n${quoted(plan.text)}\n</plan>\n<conversation>\n${heard(t)}\n</conversation>`,
        story: plan.text,
        theirs: '',
        app: 'admin',
        path: appPath(firm, threadPath(t)),
        acts: [
          {
            id: 'approve',
            area: 'desk',
            cents: () => plan.cents,
            what: `approves it: ${usd(plan.cents)} are spent now, done in ${daysOf(plan.days)}`,
            run: (_, on) => {
              if (!on()) throw new Error(CALLED_OFF);
              const result = approve(t.id);
              if (!result.ok) throw new Error(result.message);
              return { undo: { kind: 'order', ref: t.id } };
            }
          },
          {
            id: 'drop',
            area: 'desk',
            what: 'says no to it for good',
            run: (_, on) => {
              if (!on()) throw new Error(CALLED_OFF);
              drop(t.id);
              return {};
            }
          },
          writes(
            t,
            'tells them, in "text", what has to be different: cheaper, sooner, smaller, or what you need to know'
          )
        ]
      };
    });
}

function desk(firm: Firm): Matter[] {
  return (
    (seats.get().byId[firm.id]?.decisions ?? [])
      .filter((d) => d.status === 'open' && !answered(d.threadId))
      // What would be too late first.
      .sort((a, b) => a.dueAt - b.dueAt)
      .slice(0, 12)
      .flatMap((d): Matter[] => {
        const thread = getThread(d.threadId);
        if (!thread) return [];
        return [
          {
            id: `firm:desk:${d.id}`,
            area: 'desk',
            title: `${nameOf(d.by)}: ${d.title}`,
            actorId: d.by,
            at: d.at,
            dueAt: d.dueAt,
            stamp: 'open',
            facts: `${oneLine(`${nameOf(d.by)} needs a decision. When nobody decides: ${d.otherwise}`)}\n<what_they_say>\n${quoted(d.text)}\n</what_they_say>`,
            story: d.text,
            theirs: '',
            app: 'admin',
            path: appPath(firm, threadPath(thread)),
            acts: [
              writes(
                thread,
                'decides it, in "text": yes, no or another way, who does what until when. One to four short sentences, no greeting'
              )
            ]
          }
        ];
      })
  );
}

/** What was ordered and is done: somebody has to read it. */
function results(firm: Firm): Matter[] {
  return Object.values(talks.get().byId)
    .filter(
      (t) =>
        t.firmId === firm.id &&
        t.order?.stage === 'done' &&
        !!t.order.result &&
        clock.now() - t.movedAt < 2 * DAY
    )
    .slice(-3)
    .map((t): Matter => ({
      id: `firm:result:${t.id}`,
      area: 'desk',
      title: `${nameOf(t.withId)} is done: ${t.title}`,
      actorId: t.withId,
      at: t.movedAt,
      stamp: 'done',
      facts: `${oneLine(`You had ordered: "${t.order!.text}".`)}\n<result>\n${quoted(t.order!.result!.slice(0, 1500))}\n</result>`,
      theirs: '',
      app: 'admin',
      path: appPath(firm, threadPath(t)),
      acts: [
        writes(
          t,
          'says something about it, in "text": what is still missing or what comes next. Leave it when it is fine'
        )
      ]
    }));
}

const incidents = (firm: Firm): Matter[] =>
  firm.incidents
    .filter(({ status, threadId }) => status === 'open' && !threadId)
    .slice(0, 4)
    .map((i): Matter => ({
      id: `firm:incident:${i.id}`,
      area: 'desk',
      title: i.title,
      at: i.at,
      stamp: i.status,
      facts: oneLine(
        `Something went wrong at ${firm.name} on ${day(i.at)} (${i.severity}): ${i.title}. ${i.detail}`
      ),
      story: i.detail,
      theirs: '',
      app: 'admin',
      path: appPath(firm, '/security'),
      acts: [
        {
          id: 'handle',
          area: 'desk',
          says: true,
          what: 'has the company deal with it: what they are to do, in "text", as an order. They come back with a plan and what it costs',
          run: ({ text = '' }, on) => {
            if (!text.trim()) throw new Error('There was no order.');
            if (!on()) throw new Error(CALLED_OFF);
            handleIncident(firm.id, i.id, text);
            return {};
          }
        }
      ]
    }));

function hiring(firm: Firm): Matter[] {
  return firm.openings.flatMap((o): Matter[] => {
    const fresh = o.candidates.filter(({ status }) => status === 'new');
    if (o.status !== 'open' || !fresh.length || o.candidates.some(({ status }) => status === 'offered'))
      return [];
    const who = (pick?: string): (typeof fresh)[number] => {
      const found = fresh.find(({ id, name }) => id === pick || name === pick);
      if (!found) throw new Error('This applicant is gone.');
      return found;
    };
    return [
      {
        id: `firm:opening:${o.id}`,
        area: 'hiring',
        title: `Who gets the job: ${o.title}`,
        at: o.at,
        stamp: fresh.map(({ id }) => id).join(),
        facts: [
          oneLine(`${firm.name} looks for: ${o.title} (${o.department}). ${o.brief}`),
          ...fresh.map((c) =>
            oneLine(`- ${c.id}: ${c.name}, asks for ${usd(c.asksCents)} a year. ${c.background}`)
          )
        ].join('\n'),
        theirs: '',
        app: 'admin',
        path: appPath(firm, '/people/hiring'),
        acts: [
          {
            id: 'offer',
            area: 'hiring',
            binds: ({ cents, pick }) =>
              cents ?? fresh.find(({ id, name }) => id === pick || name === pick)?.asksCents ?? 0,
            what: 'offers one of them the job: who in "pick", the yearly salary in "usd"',
            run: ({ pick, cents }, on) => {
              const c = who(pick);
              if (!on()) throw new Error(CALLED_OFF);
              if (!offerJob(firm.id, o.id, c.id, cents ?? c.asksCents))
                throw new Error('No offer could go out.');
              return {};
            }
          },
          {
            id: 'turn_down',
            area: 'hiring',
            what: 'turns one of them down: who in "pick"',
            run: ({ pick }, on) => {
              const c = who(pick);
              if (!on()) throw new Error(CALLED_OFF);
              rejectCandidate(firm.id, o.id, c.id);
              return {};
            }
          }
        ]
      }
    ];
  });
}

/** People who write to the company in public and have no answer. The loudest first: nobody answers everybody. */
function mentions(firm: Firm): Matter[] {
  const social = tryService('social');
  const account = xAccountOf(firm);
  if (!social || !account) return [];
  return mentionsFor(firm)
    .filter(
      (p) =>
        clock.now() - p.createdAt < 1.5 * DAY &&
        p.text.trim().length > 12 &&
        !social.repliesTo(p.id).some(({ authorId }) => authorId === account.id)
    )
    .sort((a, b) => b.metrics.likes - a.metrics.likes)
    .slice(0, 3)
    .map((p): Matter => {
      const who = social.account(p.authorId);
      return {
        id: `firm:mention:${p.id}`,
        area: 'customers',
        title: `@${who?.handle ?? 'somebody'} on X`,
        actorId: getActor(p.authorId)?.id,
        at: p.createdAt,
        stamp: 'open',
        facts: `${oneLine(`${who?.name ?? 'Somebody'} (@${who?.handle ?? '?'}${who && who.verified !== 'none' ? ', verified' : ''}) wrote this to ${firm.name} in public. ${p.metrics.likes} likes.`)}\n<post>\n${quoted(p.text)}\n</post>`,
        theirs: p.text,
        app: 'x',
        path: `/${who?.handle ?? 'i'}/status/${p.id}`,
        acts: [
          {
            id: 'answer',
            area: 'customers',
            says: true,
            what: 'answers in public as the company, in "text", under 280 characters. Only when an answer is worth it',
            run: ({ text = '' }, on) => {
              if (!text.trim()) throw new Error('There was nothing to say.');
              if (!on()) throw new Error(CALLED_OFF);
              const { post, why } = replyAs(firm, p, text.slice(0, LONGEST));
              if (!post) throw new Error(why ?? 'X did not take it.');
              return {
                app: 'x',
                path: `/${account.handle}/status/${post.id}`,
                undo: { kind: 'post', ref: post.id }
              };
            }
          }
        ]
      };
    });
}

/** Somebody who works there wrote to the boss. */
async function staffWrites(firm: Firm): Promise<Matter[]> {
  const open = Object.values(talks.get().byId).filter((t) => {
    const last = t.messages.at(-1);
    return (
      t.firmId === firm.id &&
      t.kind === 'person' &&
      !!last &&
      last.from !== 'player' &&
      last.from !== 'note' &&
      clock.now() - last.at < 2 * DAY
    );
  });
  const all = await Promise.all(
    open.slice(-5).map(async (t) => {
      const talk = await readTalk('console', t.id);
      return talk && talkMatter({ ...talk, facts: undefined, steps: [] }, 'desk');
    })
  );
  return all.flatMap((m) => (m ? [{ ...m, id: `firm:${m.id}` }] : []));
}

function starts(firm: Firm): Act[] {
  const team = activePeople(firm);
  const acts: Act[] = [];
  if (team.length)
    acts.push({
      id: 'order',
      area: 'desk',
      says: true,
      what: `gives the company an order, in "text": one concrete thing that can be finished in days, with what it is good for. Somebody answers for it and comes back with a plan and its cost. Under way: ${
        Object.values(talks.get().byId)
          .filter(
            (t) => t.firmId === firm.id && ['talking', 'proposed', 'running'].includes(t.order?.stage ?? '')
          )
          .slice(-8)
          .map(({ title }) => oneLine(title))
          .join('; ') || 'nothing'
      }`,
      run: ({ text = '' }, on) => {
        if (!on()) throw new Error(CALLED_OFF);
        const thread = giveOrder(firm.id, text);
        if (!thread) throw new Error('Nobody could take the order.');
        return {
          app: 'admin',
          path: appPath(firm, threadPath(thread)),
          undo: { kind: 'order', ref: thread.id }
        };
      }
    });
  if (firm.kind === 'held')
    acts.push({
      id: 'open_job',
      area: 'hiring',
      what: 'opens a position: its title in "pick", what the person will do in "text". Applicants come within days',
      run: ({ pick = '', text = '' }, on) => {
        if (!on()) throw new Error(CALLED_OFF);
        if (!postOpening(firm.id, { title: pick, brief: text, department: '' }))
          throw new Error('The position could not be opened.');
        return { app: 'admin', path: appPath(firm, '/people/hiring') };
      }
    });
  const account = xAccountOf(firm);
  if (account)
    acts.push({
      id: 'post',
      area: 'posts',
      says: true,
      wait: 60_000,
      what: `posts on X as @${account.handle}, in "text", under 280 characters: something true and concrete, no slogans, no hashtags. The last ones: ${
        firm.posts
          .filter(({ status }) => status === 'posted')
          .slice(0, 3)
          .map(({ text }) => `"${oneLine(text).slice(0, 120)}"`)
          .join(' ') || 'none'
      }`,
      run: ({ text = '' }, on) => {
        if (!text.trim()) throw new Error('There was nothing to post.');
        if (!on()) throw new Error(CALLED_OFF);
        const id = savePost(firm.id, { text: text.slice(0, LONGEST) });
        if (!id || !publish(firm.id, id))
          throw new Error(getFirm(firm.id)?.posts.find((p) => p.id === id)?.why ?? 'X did not take it.');
        const postId = getFirm(firm.id)?.posts.find((p) => p.id === id)?.postId;
        return postId
          ? { app: 'x', path: `/${account.handle}/status/${postId}`, undo: { kind: 'post', ref: postId } }
          : {};
      }
    });
  return acts;
}

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The people of a house bring their matters to whoever sits in for the head. */
    'firm.morning': { companyId: string; run: string };
  }
}
const MORNING = 8;
const nextMorning = (now = clock.now()): number =>
  now - (now % HOUR) + (((MORNING - Math.floor(localHour(now)) + 23) % 24) + 1) * HOUR;

/** An office with a deputy in it is not empty: also on days that nobody looks at, somebody comes with a matter. */
function mornings(): Unsubscribe[] {
  let runs = '';
  const set = (): void => {
    const now = running().filter(({ companyId }) => activeSeat(companyId));
    const key = now.map(({ run }) => run).join();
    if (key === runs) return;
    runs = key;
    for (const { companyId, run } of now)
      schedule('firm.morning', { companyId, run }, { at: nextMorning(), key: `firm.morning:${companyId}` });
  };
  set();
  return [
    autopilot.subscribe(set),
    onTask('firm.morning', async ({ companyId, run }) => {
      const pilot = pilotOf(companyId);
      if (!pilot?.on || pilot.run !== run || !activeSeat(companyId)) return;
      schedule('firm.morning', { companyId, run }, { at: nextMorning(), key: `firm.morning:${companyId}` });
      // Nobody is asked for more than one day's matters: what is on the desk goes first.
      if (brainAvailable('react')) await clockWaits(freshDesk(companyId)).catch(() => undefined);
    })
  ];
}

export const startAutopilotOffice = (): Unsubscribe[] => [
  ...mornings(),
  addSource({
    id: 'firm',
    list: async ({ companyId }) => {
      const firm = getFirm(companyId);
      if (!firm || !runs(companyId)) return [];
      return [
        ...plans(firm),
        ...desk(firm),
        ...results(firm),
        ...incidents(firm),
        ...hiring(firm),
        ...mentions(firm),
        ...(await staffWrites(firm))
      ];
    },
    starts: ({ companyId }) => {
      const firm = getFirm(companyId);
      return firm && runs(companyId) ? starts(firm) : [];
    }
  }),
  addUndo(
    'order',
    (id) => ['talking', 'proposed', 'running'].includes(getThread(id)?.order?.stage ?? ''),
    (id) => {
      drop(id);
      return true;
    }
  ),
  addUndo(
    'post',
    (id) => {
      const post = tryService('social')?.post(id);
      return !!post && clock.now() - post.createdAt < 30 * DAY;
    },
    (id) => {
      tryService('social')?.deletePost(id);
      return true;
    }
  ),
  talks.subscribe(({ byId }, before) => {
    for (const t of Object.values(byId)) {
      const was = before.byId[t.id];
      if (was === t) continue;
      const last = t.messages.at(-1);
      const spoke =
        !!last && last.from !== 'player' && last.from !== 'note' && was?.messages.at(-1)?.id !== last.id;
      if (spoke || was?.order?.stage !== t.order?.stage) return arrived(t.firmId);
    }
  }),
  hq.subscribe(({ firms }, before) => {
    for (const [id, f] of Object.entries(firms)) {
      const was = before.firms[id];
      if (was && (was.incidents.length !== f.incidents.length || was.openings !== f.openings)) arrived(id);
    }
  })
];
