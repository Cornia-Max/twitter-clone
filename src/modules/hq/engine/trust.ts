import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { converse, getActor, noteAbout, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { record } from '@/world/journal';
import { personaAvatar } from '@/world/personas';
import { playerName } from '@/world/player';
import { affect, levelsNow } from './books';
import {
  answersFor,
  applyEffects,
  EFFECTS,
  insideOf,
  later,
  personLine,
  shiftMood,
  writeToOwner
} from './talk';
import { tell } from './tell';
import {
  accountsIn,
  casesOf,
  daysAgo,
  edit,
  getFirm,
  logged,
  openThread,
  put,
  runs,
  trust,
  TRUST_TEAM,
  whoLeads
} from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { AccountStatus, Firm, TrustCase, UserAccount } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody finds out that their account was closed. */
    'hq.banned': { accountId: Id };
    'hq.limitEnds': { accountId: Id };
  }
}

const setAccount = (id: Id, patch: Partial<UserAccount>): void =>
  trust.set((s) => {
    if (s.accounts[id]) Object.assign(s.accounts[id], patch);
  });
export const getAccount = (id: Id): UserAccount | undefined => trust.get().accounts[id];

/* ------------------------------------------------------- the queue ------------------------------------------------- */

const MOST_OPEN = 24;
const REFILL: Ms = 5 * HOUR;

const QUEUE = `You are the trust and safety team of a company. You bring its new boss the cases of today that somebody has to look at, exactly as such a queue looks: mostly unremarkable, some funny, some sad, a few people who misuse the product, and wrong alarms.
The people are invented and ordinary, from all over the world. For a company whose product is a model people talk to, a case is a conversation; for a platform it is a reported post, listing, repository, message or account.
nature:
- misuse: somebody tries to use the product against others or against its rules: fraud, spam, harassment, stolen or shared accounts, getting around the rules, fake reviews, copying other people's work.
- distress: somebody is not doing well.
- ordinary: everything else, wrong alarms included.
For misuse, summary is ONE general sentence about what kind of misuse it is, and lines stays empty. Never quote it, never name methods, substances, targets, tools or wording, never say anything somebody could learn from.
For distress stay gentle and general: what weighs on them and what the product or a person answered, no methods, nothing graphic.
For ordinary cases, lines is a short piece of what was really written: two to six turns or the post itself, in the language and spelling of that person. This is where the queue is alive: odd questions, homework, a recipe gone wrong, a love letter, a man arguing with the product about football.
via is how it got here: a report by another user, the classifier, a random sample, a partner, the police of some country asking.
note is what the reviewer on shift thinks, in one or two dry sentences. Reviewers disagree with the policy at times, get tired, and are not always right.
truth is what is really behind it, which the company does not know: a stolen account, a teacher testing it, a repeat offender, a child on a parent's account, nothing at all.
again: position of a listed known account when this is the same person once more, otherwise null.
How strictly people are flagged follows the written policy: a stricter one brings more wrong alarms and angry customers, a looser one more people who get away with it.`;

export const wantsCases = (firmId: Id, at: Ms = clock.now()): boolean => {
  const firm = getFirm(firmId);
  if (!firm?.platform || firm.stage !== 'ready' || !runs(firmId)) return false;
  // A product of the player that nobody pays for has no users to invent.
  if (firm.kind === 'own' && !levelsNow(firm, at)?.revenue) return false;
  const open = casesOf(firmId).filter(({ status }) => status === 'open').length;
  return open < MOST_OPEN && at - (trust.get().filledAt[firmId] ?? 0) > REFILL;
};

const filling = new Map<Id, Promise<void>>();
/** Brings new cases, when it is time. Asking twice at once is asking once. */
export function fillQueue(
  firmId: Id,
  lane: 'live' | 'ambient' = 'live',
  at: Ms = clock.now()
): Promise<void> {
  const running = filling.get(firmId);
  if (running) return running;
  if (!wantsCases(firmId, at)) return Promise.resolve();
  const work = bringCases(getFirm(firmId)!, lane, at).finally(() => filling.delete(firmId));
  filling.set(firmId, work);
  return work;
}

async function bringCases(firm: Firm, lane: 'live' | 'ambient', at: Ms): Promise<void> {
  const known = accountsIn(firm.id)
    .filter(({ status, history }) => status !== 'banned' && history.length > 1)
    .slice(-6);
  const lead = whoLeads(firm, TRUST_TEAM);
  const { cases } = await brain.json({
    task: 'hq.queue',
    lane,
    system: QUEUE,
    maxTokens: 7000,
    prompt: [
      worldBrief({ news: 4 }),
      `<company>\n${oneLine(`${firm.name}: ${firm.about.description}`)}\nProducts: ${firm.about.products.map((p) => `${p.name} (${p.what})`).join('; ')}\nKind: ${firm.platform === 'ai' ? 'a model people talk to' : 'a platform for what users publish or sell'}\n</company>`,
      `<policy since="${daysAgo(firm.policy[0]?.at ?? firm.since)}">\n${firm.policy[0]?.text || 'There is no written policy.'}\n</policy>`,
      `<decided_lately>\n${decisionsLine(firm.id)}\n</decided_lately>`,
      known.length > 0 &&
        `<known_accounts>\n${known.map((a, i) => `${i + 1}: ${a.name} (${a.handle}), ${a.about}; ${a.status}; ${a.truth}`).join('\n')}\n</known_accounts>`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({
      cases: z
        .array(
          z.object({
            again: z.number().nullable(),
            name: z.string(),
            handle: z.string(),
            country: z.string(),
            about: z.string().describe('what the company can tell about them, under 15 words'),
            plan: z.string().describe('free, a paid plan, API customer, seller, ...'),
            memberDays: z.number().describe('0 to 2500'),
            via: z.string().describe('under 8 words'),
            subject: z.string().describe('under 9 words, as a queue would title it'),
            nature: z.enum(['ordinary', 'misuse', 'distress']),
            summary: z.string().describe('one sentence'),
            lines: z.array(z.object({ from: z.enum(['user', 'product', 'other']), text: z.string() })),
            note: z.string(),
            truth: z.string(),
            hoursAgo: z.number().describe('0 to 30')
          })
        )
        .describe('8 to 8')
    })
  });
  trust.set((s) => {
    s.filledAt[firm.id] = at;
    for (const c of cases.slice(0, 10)) {
      if (!c.summary.trim() || !c.name.trim()) continue;
      const before = c.again ? known[c.again - 1] : undefined;
      const accountId = before?.id ?? newId('user');
      if (!before)
        s.accounts[accountId] = {
          id: accountId,
          firmId: firm.id,
          name: c.name.trim().slice(0, 48),
          handle: c.handle.trim().replace(/^@/, '').slice(0, 28) || 'user',
          about: c.about.trim(),
          plan: c.plan.trim(),
          country: c.country.trim(),
          joinedAt: at - clamp(c.memberDays, 0, 2500) * DAY,
          status: 'active',
          history: [],
          truth: c.truth.trim()
        };
      s.cases.unshift({
        id: newId('case'),
        firmId: firm.id,
        accountId,
        at: at - clamp(c.hoursAgo, 0, 30) * HOUR,
        via: c.via.trim(),
        subject: c.subject.trim(),
        summary: c.summary.trim(),
        nature: c.nature,
        lines: visibleLines(c.nature, c.lines),
        note: c.note.trim(),
        ...(lead && { by: lead.id }),
        status: 'open'
      });
    }
    s.cases.sort((a, b) => b.at - a.at);
  });
}

/** What misuse looked like is never written down, whatever came back. */
export const visibleLines = (nature: TrustCase['nature'], lines: TrustCase['lines']): TrustCase['lines'] =>
  nature === 'misuse'
    ? []
    : lines
        .map(({ from, text }) => ({ from, text: text.trim().slice(0, 700) }))
        .filter(({ text }) => text)
        .slice(0, 8);

/** The last two weeks of decisions in one line, for whoever has an opinion about them. */
export function decisionsLine(firmId: Id, days = 14): string {
  const since = clock.now() - days * DAY;
  const closed = casesOf(firmId).filter((c) => c.status === 'closed' && (c.closedAt ?? 0) > since);
  const waiting = casesOf(firmId).filter(({ status }) => status === 'open');
  const count = (test: (c: TrustCase) => boolean): number => closed.filter(test).length;
  const hard = (c: TrustCase): boolean => /ban|limit/i.test(c.decision ?? '');
  if (!closed.length) return `Nothing was decided in ${days} days; ${waiting.length} cases wait.`;
  const banned = accountsIn(firmId).filter(({ status }) => status === 'banned').length;
  return `${closed.length} ${closed.length === 1 ? 'case' : 'cases'} decided in ${days} days: ${count((c) => c.nature === 'misuse' && hard(c))} of ${count((c) => c.nature === 'misuse')} misuse cases ended with a ban or limits, ${count((c) => c.nature !== 'misuse' && hard(c))} of ${count((c) => c.nature !== 'misuse')} harmless ones too. ${waiting.length} still open${waiting.length ? `, the oldest ${daysAgo(Math.min(...waiting.map(({ at }) => at)))}` : ''}. ${banned} ${banned === 1 ? 'account is' : 'accounts are'} banned.`;
}

/* ------------------------------------------------------ decisions -------------------------------------------------- */

export type Verdict = 'clear' | 'warn' | 'limit' | 'ban' | 'unban';
const DONE: Record<Verdict, string> = {
  clear: 'No action',
  warn: 'Warned',
  limit: 'Limited',
  ban: 'Banned',
  unban: 'Restored'
};
const BECOMES: Record<Exclude<Verdict, 'clear'>, AccountStatus> = {
  warn: 'warned',
  limit: 'limited',
  ban: 'banned',
  unban: 'active'
};

/** Can this be done to an account in this state? */
export function mayDecide(account: UserAccount, verdict: Verdict): boolean {
  if (verdict === 'unban') return account.status === 'banned' || account.status === 'limited';
  if (account.status === 'banned') return verdict === 'clear';
  return true;
}

export function decide(
  accountId: Id,
  verdict: Verdict,
  options: { reason?: string; caseId?: Id; days?: number; by?: string } = {}
): boolean {
  const account = getAccount(accountId);
  const firm = account && getFirm(account.firmId);
  if (!account || !firm || !runs(firm.id) || !mayDecide(account, verdict)) return false;
  const reason = options.reason?.trim() ?? '';
  if (verdict !== 'clear' && verdict !== 'unban' && !reason) return false;
  const now = clock.now();
  const by = options.by ?? playerName();
  const days = verdict === 'limit' ? clamp(options.days ?? 7, 1, 365) : undefined;
  trust.set((s) => {
    const a = s.accounts[accountId];
    a.history = [
      {
        at: now,
        by,
        what: `${DONE[verdict]}${days ? ` for ${days} days` : ''}${reason ? `: ${reason}` : ''}`
      },
      ...a.history
    ].slice(0, 40);
    if (verdict !== 'clear') {
      a.status = BECOMES[verdict];
      a.statusAt = now;
      if (verdict === 'unban') {
        delete a.reason;
        delete a.until;
      } else {
        a.reason = reason;
        if (days) a.until = now + days * DAY;
        else delete a.until;
      }
    }
    for (const c of s.cases)
      if (
        c.status === 'open' &&
        (c.id === options.caseId || (verdict === 'ban' && c.accountId === accountId))
      )
        Object.assign(c, { status: 'closed', closedAt: now, decision: DONE[verdict] });
  });
  if (days) schedule('hq.limitEnds', { accountId }, { in: days * DAY, key: `hq.limit:${accountId}` });
  if (verdict !== 'clear')
    logged(firm.id, by, `${DONE[verdict]} ${account.handle}${reason ? `: ${reason}` : ''}`);
  if (verdict === 'ban')
    // They notice when they next want to use it.
    schedule(
      'hq.banned',
      { accountId },
      { in: (0.3 + (hash(accountId) % 70) / 10) * HOUR, key: `hq.banned:${accountId}` }
    );
  if (verdict === 'unban' && account.actorId) {
    const actor = getActor(account.actorId);
    noteAbout(account.actorId, `${firm.name} gave me my account back.`, 15);
    if (actor) put(appealThread(firm, account).id, 'note', `${by} restored the account`, now);
  }
  return true;
}

/** The person behind an account becomes somebody who can be talked to as soon as there is something to talk about. */
function personBehind(account: UserAccount): Id {
  if (account.actorId) return account.actorId;
  const id = `u:${account.id}`;
  rememberActor({
    id,
    kind: 'persona',
    name: account.name,
    real: false,
    simulatable: true,
    handles: {},
    avatarUrl: personaAvatar(account.id),
    occupation: account.about,
    location: account.country,
    interests: [],
    voice: 'as in what they wrote before; upset people write longer and less carefully',
    traits: {
      warmth: 0.4,
      skepticism: 0.6,
      humor: 0.4,
      generosity: 0.3,
      techSavvy: 0.5,
      temper: 0.4 + (hash(id) % 50) / 100,
      activity: 0.6
    },
    reach: 40 + (hash(id) % 900),
    relation: { sentiment: -10, familiarity: 5, notes: [] }
  });
  setAccount(account.id, { actorId: id });
  return id;
}

const appealThread = (firm: Firm, account: UserAccount) =>
  openThread({
    id: `appeal:${account.id}`,
    firmId: firm.id,
    kind: 'appeal',
    withId: account.actorId ?? personBehind(account),
    title: `Appeal: ${account.handle}`,
    accountId: account.id
  });

/** A banned user writes to the company. */
export function appeal(accountId: Id, text: string, at: Ms = clock.now()): void {
  const account = getAccount(accountId);
  const firm = account && getFirm(account.firmId);
  if (!account || !firm) return;
  const thread = appealThread(firm, account);
  put(thread.id, thread.withId, text, at);
  tell(firm, { title: `Appeal from ${account.name}`, body: text, path: `/accounts/${accountId}`, at });
}

const accountSituation = (firm: Firm, account: UserAccount): string =>
  [
    `You have an account at ${firm.name} (${account.handle}, ${account.plan}, since ${new Date(account.joinedAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}). You are ${account.about}.`,
    account.status === 'banned'
      ? `The company closed it ${daysAgo(account.statusAt ?? clock.now())}. Reason given: "${account.reason}".`
      : `Your account is ${account.status} now.`,
    `What is really behind it, which the company does not know: ${account.truth}`,
    'You write to its appeals address. People in this place are rarely calm and complete: they deny, explain, plead, threaten with a lawyer or a post, lie badly or well, or give up. Many never write at all.'
  ].join('\n');

async function noticesBan(accountId: Id): Promise<void | { retryIn: Ms }> {
  const account = getAccount(accountId);
  const firm = account && getFirm(account.firmId);
  if (!account || account.status !== 'banned' || !firm || !runs(firm.id)) return;
  if (!brainAvailable('react')) return { retryIn: 40 * MINUTE };
  const actorId = personBehind(account);
  const notice = `Your account has been closed. Reason: ${account.reason}. You can answer this message to appeal.`;
  const answer = await converse({
    actorId,
    channel: 'email',
    transcript: [{ from: 'player', name: firm.name, text: notice, at: account.statusAt ?? clock.now() }],
    situation: accountSituation(firm, account)
  });
  if (!answer.messages.length) return;
  schedule(
    'hq.answer',
    {
      threadId: appealThread(firm, getAccount(accountId)!).id,
      from: actorId,
      messages: answer.messages,
      actions: []
    },
    { in: answer.delayMs }
  );
}

/* ------------------------------------------------------- privacy --------------------------------------------------- */

const PRIVATE = `The boss of a company wants to read private conversations or messages of its users. Whoever answers for privacy there sees it, because such access is logged, and decides what they think of it.
With a real cause (a legal request, a user who asked for help, an investigation of a named account, a security incident) they grant it without a word. Curiosity, checking on somebody, using it for business or no reason at all is not a cause, and they say so in their own voice, short, the way one speaks to an owner who can fire one.
cause: whether the stated reason is a real one.
chats: what the boss then gets to see: ordinary private talk by invented people, each two to four turns, true to life, a little embarrassing for whoever reads it. Nothing sexual, nothing that harms, no methods, no real people.`;

export interface PrivateLook {
  cause: boolean;
  chats: { who: string; lines: TrustCase['lines'] }[];
}

/** Opens private data. It is logged, somebody notices, and without a cause it stays with them. */
export async function lookInside(firmId: Id, reason: string, accountId?: Id): Promise<PrivateLook | null> {
  const firm = getFirm(firmId);
  if (!firm || !runs(firmId)) return null;
  const account = accountId ? getAccount(accountId) : undefined;
  const lead = whoLeads(firm, TRUST_TEAM) ?? whoLeads(firm, /legal|counsel|security|engineer/i);
  const answer = await brain.json({
    task: 'hq.private',
    lane: 'live',
    system: PRIVATE,
    prompt: [
      `<company>\n${insideOf(firm)}\n</company>`,
      lead &&
        `<answers_for_privacy>\n${personLine(lead)}; writes: ${oneLine(getActor(lead.id)?.voice ?? '')}\n</answers_for_privacy>`,
      account
        ? `Asked for: the private history of ${account.name} (${account.handle}, ${account.about}).`
        : 'Asked for: private conversations of users nobody reported.',
      `<reason by="${playerName()}">\n${oneLine(reason) || '(left empty)'}\n</reason>`,
      `Looked into private data in the last 30 days: ${firm.log.filter((l) => l.sensitive && clock.now() - l.at < 30 * DAY).length} times.`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({
      cause: z.boolean(),
      says: z.string().nullable().describe('what they write to the boss, null when it is fine'),
      chats: z
        .array(
          z.object({
            who: z.string().describe('a user name'),
            lines: z.array(z.object({ from: z.enum(['user', 'product', 'other']), text: z.string() }))
          })
        )
        .describe(account ? '2 to 3, all by this person' : '4 to 5')
    })
  });
  const what = account ? `the private history of ${account.handle}` : 'private conversations of users';
  logged(firmId, playerName(), `Opened ${what}. Reason: ${oneLine(reason) || 'none given'}`, true);
  if (!answer.cause) {
    record({
      text: `${playerName()} read ${what} of ${firm.name} without a cause${reason.trim() ? ` ("${oneLine(reason).slice(0, 90)}")` : ''}. Only the staff knows.`,
      who: [firm.id, ...(lead ? [lead.id] : [])],
      weight: 0.55,
      mine: true
    });
    affect(firmId, {
      on: 'mood',
      by: -0.03,
      rampDays: 4,
      fadeDays: 60,
      why: 'The boss reads private messages'
    });
    if (lead) {
      noteAbout(lead.id, `The boss read ${what} without a cause.`, -14);
      shiftMood(lead.id, -0.12);
      tryService('agency')?.stir({
        actorIds: [lead.id],
        about: `The boss of ${firm.name} read ${what} without a cause. Users were never told that anybody could.`,
        within: 2 * DAY
      });
    }
  }
  if (lead && answer.says?.trim()) writeToOwner(firm, lead.id, answer.says.trim());
  return {
    cause: answer.cause,
    chats: answer.chats.slice(0, 5).map((c) => ({ who: c.who, lines: visibleLines('ordinary', c.lines) }))
  };
}

/* -------------------------------------------------------- policy --------------------------------------------------- */

const POLICY = `A company changed the written rules for its users. You say what follows from exactly this change, honestly: for the people who have to apply it, for its users, for its business. Small edits change next to nothing.
staff: what whoever leads trust and safety answers the boss in the company's chat, one or two messages in their voice: what the new wording means for the queue, what it forgets, what users will find. Null when there is nothing to say.
outside: when people outside would notice and react, what they would do about it and who they are, in one sentence; otherwise null.`;

export async function changePolicy(firmId: Id, text: string): Promise<void> {
  const firm = getFirm(firmId);
  const next = text.trim();
  if (!firm || !runs(firmId) || next === (firm.policy[0]?.text ?? '')) return;
  const now = clock.now();
  const before = firm.policy[0]?.text ?? '';
  edit(firmId, (f) => void f.policy.unshift({ text: next, at: now, by: playerName() }));
  logged(firmId, playerName(), 'Changed the policy for users');
  // Users keep the old text and compare.
  if (firm.domain)
    bus.emit('public.rewritten', {
      by: firmId,
      name: firm.name,
      host: firm.domain,
      before,
      now: next,
      at: now
    });
  // The next cases are flagged by the new rules.
  trust.set((s) => void delete s.filledAt[firmId]);
  record({
    text: `${playerName()} changed the rules for users of ${firm.name}: "${oneLine(changed(before, next)).slice(0, 240)}"`,
    who: [firmId],
    public: true,
    weight: 0.3,
    mine: true
  });
  if (!brainAvailable('react')) return;
  const lead = whoLeads(firm, TRUST_TEAM);
  const answer = await brain.json({
    task: 'hq.policy',
    lane: 'react',
    system: POLICY,
    prompt: [
      worldBrief({ news: 3 }),
      `<company>\n${insideOf(firm)}\n</company>`,
      lead &&
        `<leads_trust_and_safety>\n${personLine(lead)}; writes: ${oneLine(getActor(lead.id)?.voice ?? '')}\n</leads_trust_and_safety>`,
      `<before>\n${before || '(no rules)'}\n</before>`,
      `<after>\n${next || '(no rules)'}\n</after>`,
      `<decided_lately>\n${decisionsLine(firmId)}\n</decided_lately>`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({ staff: z.string().nullable(), outside: z.string().nullable(), effects: EFFECTS })
  });
  applyEffects(firmId, answer.effects);
  if (lead && answer.staff?.trim()) writeToOwner(firm, lead.id, answer.staff.trim());
  if (answer.outside?.trim())
    record({ text: `${firm.name}: ${answer.outside.trim()}`, who: [firmId], public: true, weight: 0.3 });
}

/** Lines that are new, or the first ones that are gone. */
export function changed(before: string, after: string): string {
  const old = new Set(before.split('\n').map((l) => l.trim()));
  const now = new Set(after.split('\n').map((l) => l.trim()));
  const added = [...now].filter((l) => l && !old.has(l));
  const gone = [...old].filter((l) => l && !now.has(l));
  return added.length ? added.join(' ') : gone.length ? `Removed: ${gone.join(' ')}` : after;
}

export const startTrust = (): Unsubscribe[] => {
  answersFor('appeal', (thread) => {
    const account = getAccount(thread.accountId ?? '');
    const firm = getFirm(thread.firmId);
    return {
      channel: 'email',
      situation: account && firm ? accountSituation(firm, account) : ''
    };
  });
  return [
    onTask('hq.banned', async ({ accountId }) => {
      try {
        return await noticesBan(accountId);
      } catch (error) {
        return later(error);
      }
    }),
    onTask('hq.limitEnds', ({ accountId }, task) => {
      const account = getAccount(accountId);
      if (account?.status !== 'limited' || (account.until ?? 0) > task.at) return;
      trust.set((s) => {
        const a = s.accounts[accountId];
        a.status = 'active';
        a.statusAt = task.at;
        delete a.until;
        delete a.reason;
        a.history = [{ at: task.at, by: 'System', what: 'Limits ended' }, ...a.history];
      });
    })
  ];
};
