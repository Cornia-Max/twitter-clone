import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { deliverEmail, notify } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { companyAddress } from '@/world/inname';
import { recall, record } from '@/world/journal';
import { usd } from '@/world/money';
import { byTheirNameIn, playerName } from '@/world/player';
import { grantPowers } from '@/world/powers';
import { knownFacts } from '@/world/public-facts';
import { activeSeat, editSeat, seats } from '@/world/seats';
import { levelsNow } from './books';
import { endSeat, offerContract, sizeOf } from './seat';
import { answersFor, insideOf, later } from './talk';
import { getFirm, getThread, openThread, put, runs } from './state';
import { tell } from './tell';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';
import type { BoardMember, BoardMinute, Seat } from '@/world/seats';
import type { Firm, Thread } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The board looks at how things go. */
    'seat.review': { companyId: Id };
    /** The meeting that was announced: who stays in the chair. */
    'seat.vote': { companyId: Id };
  }
}

const EVERY = 7 * DAY;
/** Between the announcement and the meeting there is time to talk to everybody. */
const NOTICE = 2 * DAY;

/** The board behind a seat, from the actor id of one of its members. */
export const boardOf = (actorId: Id): { seat: Seat; member: BoardMember } | undefined => {
  for (const seat of Object.values(seats.get().byId)) {
    const member = seat.status === 'active' && seat.board.find(({ id }) => id === actorId);
    if (member) return { seat, member };
  }
  return undefined;
};

export const boardThread = (firm: Firm, memberId: Id): Thread =>
  openThread({
    id: `board:${firm.id}:${memberId}`,
    firmId: firm.id,
    kind: 'board',
    withId: memberId,
    title: ''
  });

const minutesOf = (seat: Seat, n = 6): string =>
  seat.minutes
    .slice(0, n)
    .map((m) => `${new Date(m.at).toDateString()} (${m.kind}): ${oneLine(m.text)}`)
    .join('\n');
const boardLines = (seat: Seat): string =>
  seat.board
    .map(
      (m, i) =>
        `m${i + 1}: ${getActor(m.id)?.name}, ${m.role}. Wants: ${m.interest} Backs them ${Math.round(m.trust * 100)}/100. Thinks: ${m.view}`
    )
    .join('\n');

/** What members of a board can really do, wherever the player talks to them. */
export function boardPowers(actor: Actor): Power[] {
  const found = boardOf(actor.id);
  const firm = found && getFirm(found.seat.companyId);
  if (!found || !firm || !runs(firm.id)) return [];
  const { seat, member } = found;
  const chairs = seat.board[0]?.id === actor.id;
  return [
    {
      id: 'think_again',
      when: 'talk',
      what: `change how far they back ${playerName()} as ${seat.title} of ${seat.name}, because of what was said here. amount: -25 to 25 points, small numbers for small things; text: what they think of them now, in one sentence, in their own words`,
      weight: 0.1,
      allow: ({ amount, text }) => (amount && text ? true : 'amount and text are both needed'),
      run: ({ amount = 0, text = '' }) => {
        editSeat(seat.companyId, (s) => {
          const one = s.board.find(({ id }) => id === member.id);
          if (one)
            Object.assign(one, { trust: clamp(one.trust + clamp(amount, -25, 25) / 100, 0, 1), view: text });
        });
        return '';
      }
    },
    ...(chairs
      ? [
          {
            id: 'new_contract',
            when: 'talk' as const,
            what: `send ${playerName()} the contract with other terms, once both sides agree on them and the rest of the board could live with it. Now: ${usd(seat.salaryCents)} a year${seat.grant ? ` and ${(seat.grant * 100).toPrecision(2)}% of the company over four years` : ''}. amount: the new pay in dollars a year; text: a short note to go with it, starting with the shares as "1.5%: ..." when they change too`,
            weight: 0.2,
            allow: ({ amount }: { amount?: number }) =>
              !amount || amount < 1
                ? 'amount is the pay in dollars a year'
                : amount * 100 > Math.max(seat.salaryCents * 3, 50_000_000)
                  ? 'the board would never agree to that much'
                  : true,
            run: ({ amount = 0, text = '' }: { amount?: number; text?: string }) => {
              const share = /^\s*([\d.]+)\s*%\s*[:.,-]\s*/.exec(text);
              const grant = share ? clamp(Number(share[1]) / 100, 0, 0.1) : seat.grant;
              offerContract(
                seat.companyId,
                Math.round(amount * 100),
                grant,
                text.replace(share?.[0] ?? '', '') || 'As agreed.'
              );
              return `The board of ${seat.name} offered ${playerName()} a contract with ${usd(amount * 100)} a year.`;
            }
          }
        ]
      : [])
  ];
}

/* ------------------------------------------------------- reviews -------------------------------------------------- */

const REVIEW = `You are the board of an organisation: the people listed, each with an own interest. Some time ago you put somebody at its top. You look at what they did since the last time and at the numbers, and decide what the board says to them now.
Judge only what is given. Nobody is impressed by activity. A board forgives a mistake that was explained and does not forgive being surprised, being lied to, a chief who helps themselves to the money, a scandal in the press, or months without a plan. It also praises, plainly, when something worked. Somebody who was only appointed days ago and has done little yet gets time, or a question.
verdict: "fine" nothing to say; "praise"; "question" they want something explained; "worry" they say what they do not like; "warning" the next thing of this kind costs the job, and what has to change until when; "meeting" the board will vote on whether they stay: only after a warning that was given before and not heeded, or after something no board can live with.
members: every one of them: change of trust in points, -30 to 30, mostly small; view: what they think now, one sentence in their own words.
writer: who writes to the player. message: what they write, under 120 words, in that person's voice, naming the things it is about. Empty for "fine".`;

const Verdict = z.object({
  verdict: z.enum(['fine', 'praise', 'question', 'worry', 'warning', 'meeting']),
  members: z.array(z.object({ who: z.string().describe('m1, m2...'), trust: z.number(), view: z.string() })),
  writer: z.string().describe('m1, m2...'),
  message: z.string()
});

function recordOf(seat: Seat, firm: Firm): string {
  const levels = levelsNow(firm);
  const start = firm.business;
  const since = seat.minutes.find(({ kind }) => kind !== 'appointment')?.at ?? seat.since;
  return [
    `In the chair since ${new Date(seat.since).toDateString()} (${Math.max(0, Math.round((clock.now() - seat.since) / DAY))} days).`,
    `Measured by: ${seat.goals.join(' / ')}`,
    levels &&
      start &&
      `Then and now. Revenue a month ${usd(start.revenueCents, { compact: true })}, ${usd(levels.revenue, { compact: true })}. Staff ${Math.round(start.headcount)}, ${Math.round(levels.headcount)}. Reputation ${Math.round(start.reputation * 100)}, ${Math.round(levels.reputation * 100)} of 100. Mood of the staff ${Math.round(start.mood * 100)}, ${Math.round(levels.mood * 100)} of 100.`,
    `What they did and what came of it:\n${[...new Set([...seat.notes.filter(({ at }) => at >= since).map(({ text }) => text), ...recall({ actorId: firm.id, about: playerName(), limit: 14 })])].slice(0, 20).join('\n') || 'Nothing the board has heard of.'}`,
    `In the company's own log:\n${firm.log
      .filter(({ at, sensitive }) => at >= since && !sensitive)
      .slice(0, 14)
      .map(({ by, what }) => `${by}: ${what}`)
      .join('\n')}`,
    `Earlier minutes:\n${minutesOf(seat)}`
  ]
    .filter(Boolean)
    .join('\n');
}

function talksWith(firm: Firm, seat: Seat): string {
  return seat.board
    .flatMap((m) => {
      const lines = getThread(`board:${firm.id}:${m.id}`)?.messages.slice(-6) ?? [];
      return lines.length
        ? [
            `With ${getActor(m.id)?.name}: ${lines.map((l) => `${l.from === 'player' ? playerName() : 'they'}: ${oneLine(l.text).slice(0, 220)}`).join(' / ')}`
          ]
        : [];
    })
    .join('\n');
}

const KIND: Record<Exclude<z.infer<typeof Verdict>['verdict'], 'fine'>, BoardMinute['kind']> = {
  praise: 'praise',
  question: 'question',
  worry: 'worry',
  warning: 'warning',
  meeting: 'notice'
};

/** One of them writes to the player: into the board room of the console and by mail. */
function writes(
  firm: Firm,
  memberId: Id,
  subject: string,
  text: string,
  at: Ms,
  /** The mailbox at the company ends with the chair: the letter about that goes to the private address. */
  { farewell = false } = {}
): void {
  const member = getActor(memberId);
  put(boardThread(firm, memberId).id, memberId, text, at);
  if (member?.handles.email)
    deliverEmail({
      to: (!farewell && companyAddress(firm.id)) || undefined,
      from: { name: member.name, email: member.handles.email },
      actorId: memberId,
      subject,
      text,
      important: true,
      provenance: 'fictional',
      at
    });
  tell(firm, { title: `${member?.name ?? 'The board'}, board`, body: text, path: '/board', at });
}

export async function review(companyId: Id, at: Ms): Promise<void> {
  const seat = activeSeat(companyId);
  const firm = getFirm(companyId);
  if (!seat?.board.length || !firm || !runs(companyId) || seat.voteAt) return;
  const said = talksWith(firm, seat);
  const answer = byTheirNameIn(
    await brain.json({
      task: 'seat.review',
      lane: 'react',
      effort: 'medium',
      system: REVIEW,
      maxTokens: 2500,
      prompt: [
        worldBrief({ news: 4 }),
        `<company>\n${insideOf(firm)}\n</company>`,
        `<board>\n${boardLines(seat)}\n</board>`,
        `<person_at_the_top name="${playerName()}" title="${seat.title}">\n${recordOf(seat, firm)}\n</person_at_the_top>`,
        said && `<talks_with_members>\n${said}\n</talks_with_members>`,
        seat.warnedAt
          ? `The board warned them on ${new Date(seat.warnedAt).toDateString()}.`
          : 'The board has never warned them.'
      ]
        .filter(Boolean)
        .join('\n'),
      schema: Verdict
    })
  );
  const indexOf = (ref: string): number => Number(/\d+/.exec(ref)?.[0] ?? 0) - 1;
  const heavy = seat.notes.some(({ weight, at: when }) => weight >= 0.9 && at - when < 14 * DAY);
  // Nobody is voted out who could not see it coming.
  const verdict =
    answer.verdict === 'meeting' && !(seat.warnedAt && at - seat.warnedAt > DAY) && !heavy
      ? 'warning'
      : answer.verdict;
  editSeat(companyId, (s) => {
    for (const { who, trust, view } of answer.members) {
      const one = s.board[indexOf(who)];
      if (one) Object.assign(one, { trust: clamp(one.trust + clamp(trust, -30, 30) / 100, 0, 1), view });
    }
    if (verdict !== 'fine')
      s.minutes.unshift({ at, kind: KIND[verdict], text: answer.message.trim() || 'No words were found.' });
    if (verdict === 'warning') s.warnedAt = at;
    if (verdict === 'meeting') s.voteAt = at + NOTICE;
  });
  const writer = seat.board[indexOf(answer.writer)] ?? seat.board[0];
  if (verdict !== 'fine' && answer.message.trim())
    writes(
      firm,
      writer.id,
      verdict === 'meeting' ? `Board meeting about you, ${seat.name}` : `${seat.name}: from the board`,
      answer.message.trim(),
      at
    );
  if (verdict === 'meeting') {
    schedule('seat.vote', { companyId }, { at: at + NOTICE, key: `seat.vote:${companyId}` });
    record({
      text: `The board of ${seat.name} called a meeting to decide whether ${playerName()} stays its ${seat.title}.`,
      who: [companyId, ...seat.board.map(({ id }) => id)],
      weight: 0.6,
      mine: true,
      at
    });
  }
}

const VOTE = `The board of an organisation votes on whether the person at its top stays. Each of the people listed decides for themselves, from their own interest, from what happened, and from what that person told them since the meeting was called. Nobody votes with the majority to be polite, and somebody may have been won over.
votes: every member: stays true or false, why in one sentence in their own words. Whoever wants the person gone says false. More than half against means removed, at once; a tie means that the person stays.
statement: how the chair puts the result that follows from these votes to the public, two factual sentences. The number of votes is published next to it, so it is not in the statement or the message.
message: what the chair writes to the person, under 90 words, in the chair's voice.`;

export async function vote(companyId: Id, at: Ms): Promise<void> {
  const seat = activeSeat(companyId);
  const firm = getFirm(companyId);
  if (!seat?.board.length || !firm || !runs(companyId)) return;
  const answer = byTheirNameIn(
    await brain.json({
      task: 'seat.vote',
      lane: 'react',
      effort: 'medium',
      system: VOTE,
      maxTokens: 2500,
      prompt: [
        worldBrief({ news: 4 }),
        `<board>\n${boardLines(seat)}\n</board>`,
        `<person_at_the_top name="${playerName()}" title="${seat.title}">\n${recordOf(seat, firm)}\n</person_at_the_top>`,
        `<talks_with_members>\n${talksWith(firm, seat) || 'They spoke to nobody.'}\n</talks_with_members>`
      ].join('\n'),
      schema: z.object({
        votes: z.array(z.object({ who: z.string(), stays: z.boolean(), why: z.string() })),
        statement: z.string(),
        message: z.string()
      })
    })
  );
  const votes = seat.board.map((member, i) => {
    const mine = answer.votes.find(({ who }) => Number(/\d+/.exec(who)?.[0] ?? 0) === i + 1);
    return { id: member.id, stays: mine?.stays ?? member.trust > 0.4, why: mine?.why ?? member.view };
  });
  const against = votes.filter(({ stays }) => !stays).length;
  const out = against > votes.length / 2;
  const count = `${against} of ${votes.length} voted against you`;
  editSeat(companyId, (s) => {
    s.votes = votes;
    s.minutes.unshift({
      at,
      kind: 'vote',
      text: `${out ? 'Removed' : 'Stays'}: ${votes.length - against} for, ${against} against. ${answer.statement.trim()}`
    });
    delete s.voteAt;
    delete s.warnedAt;
  });
  const chair = getActor(seat.board[0].id);
  writes(
    firm,
    seat.board[0].id,
    out ? `The board has decided, ${seat.name}` : `You stay, ${seat.name}`,
    answer.message.trim(),
    at,
    { farewell: out }
  );
  if (!out) return;
  const known = knownFacts(companyId);
  endSeat(companyId, 'removed', `The board removed you: ${count}`, at);
  notify({
    appId: 'company',
    title: `The board of ${seat.name} removed you`,
    body: `${count}. Your access has ended.`,
    path: `/seat/${encodeURIComponent(companyId)}`,
    group: `seat:${companyId}`,
    at
  });
  record({
    text: `The board of ${seat.name} removed ${playerName()} as ${seat.title}. ${answer.statement.trim()}`,
    who: [companyId, ...seat.board.map(({ id }) => id)],
    public: true,
    weight: 0.9,
    mine: true,
    at
  });
  if (chair) noteAbout(chair.id, `We removed them as ${seat.title}.`, -10);
  publishHeadline({
    title: `Board of ${seat.name} removes ${playerName()} as ${seat.title}`,
    facts: `${answer.statement.trim()} ${against} of ${votes.length} members voted for the removal. It takes effect at once.`,
    kind: 'controversy',
    about: 'player',
    actorId: companyId,
    importance: known ? sizeOf(known) : 0.5,
    tags: [seat.name, 'board'],
    at
  });
  // The search for somebody new makes its own news a day later.
  schedule('seat.gone', { companyId }, { at: at + DAY, key: `seat.gone:${companyId}` });
}

/** Cheap look every few minutes: something the board cannot let lie brings its next meeting forward. */
export function watchBoards(now: Ms): void {
  for (const seat of Object.values(seats.get().byId)) {
    if (seat.status !== 'active') continue;
    if (!seat.board.length) {
      // The phone was put away each time they sat down to write: they sit down again.
      if (!pendingTasks('seat.appoint').some((t) => t.payload.companyId === seat.companyId))
        schedule(
          'seat.appoint',
          { companyId: seat.companyId },
          { in: 2 * MINUTE, key: `seat.appoint:${seat.companyId}` }
        );
      continue;
    }
    if (seat.voteAt) continue;
    const last = seat.minutes[0]?.at ?? seat.since;
    const weight = seat.notes.filter(({ at }) => at > last).reduce((sum, n) => sum + n.weight, 0);
    if (weight >= 0.8 && now - last > 6 * HOUR)
      schedule(
        'seat.review',
        { companyId: seat.companyId },
        { in: 20 * MINUTE, key: `seat.review:${seat.companyId}` }
      );
  }
}

const roomFor = (thread: Thread): { situation: string; channel: 'email' | 'x_dm' | 'work_chat' } => {
  const found = boardOf(thread.withId);
  const firm = getFirm(thread.firmId);
  if (!found || !firm) return { situation: '', channel: 'work_chat' };
  const { seat, member } = found;
  return {
    channel: 'work_chat',
    situation: [
      `This is the board room of ${seat.name}: private messages between a board member and ${playerName()}, ${seat.title}, whom the board appointed and can remove. A board member is nobody's employee and nobody's friend here: polite, short, with an own interest, hard to hurry. They do not run the company and send questions of daily business back.`,
      `<company>\n${insideOf(firm)}\n</company>`,
      `<board>\n${boardLines(seat)}\n</board>`,
      `You are ${getActor(member.id)?.name}, ${member.role}.`,
      `<record>\n${recordOf(seat, firm)}\n</record>`,
      seat.voteAt &&
        `The board votes on ${new Date(seat.voteAt).toUTCString()} on whether ${playerName()} stays. You have not made up your mind for good.`
    ]
      .filter(Boolean)
      .join('\n')
  };
};

export const startBoard = (): Unsubscribe[] => {
  answersFor('board', roomFor);
  return [
    grantPowers('hq-board', boardPowers),
    onTask('seat.review', async ({ companyId }, task) => {
      if (!activeSeat(companyId)) return;
      if (!brainAvailable('react')) return { retryIn: 2 * HOUR };
      try {
        await review(companyId, Math.max(task.at, clock.now()));
      } catch (error) {
        const again = later(error);
        if (again) return again;
      }
      if (activeSeat(companyId) && !pendingTasks('seat.vote').some((t) => t.payload.companyId === companyId))
        schedule('seat.review', { companyId }, { in: EVERY, key: `seat.review:${companyId}` });
    }),
    onTask('seat.vote', async ({ companyId }, task) => {
      if (!activeSeat(companyId)) return;
      if (!brainAvailable('react')) return { retryIn: 2 * HOUR };
      try {
        await vote(companyId, Math.max(task.at, clock.now()));
      } catch (error) {
        return later(error) ?? { retryIn: 6 * HOUR };
      }
      if (activeSeat(companyId))
        schedule('seat.review', { companyId }, { in: EVERY, key: `seat.review:${companyId}` });
    })
  ];
};
