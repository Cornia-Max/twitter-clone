import { BrainError } from '@/brain';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { notify } from '@/world/comms';
import { askDesk, carryOut, openDesk } from '@/world/desks';
import { usd } from '@/world/money';
import { me, SERVICE, team } from './account';
import { costOf, instances, liveInstances } from './instances';
import { startup } from './startup';
import type { DeskAction, Desk } from '@/world/desks';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'spheron.support.ask': null;
    'spheron.support.answer': { messages: string[]; actions: DeskAction[] };
  }
}

export interface ChatMessage {
  id: Id;
  from: 'player' | 'agent';
  text: string;
  at: Ms;
}
export const support = createSlice(
  'spheron_support',
  () => ({
    messages: [] as ChatMessage[],
    readAt: 0 as Ms,
    /** The next answer is due then; shortly before it somebody is seen typing. */
    dueAt: null as Ms | null
  }),
  { compact: (s) => ({ ...s, messages: s.messages.slice(-200) }) }
);

export const unread = (s: ReturnType<typeof support.get>): number =>
  s.messages.filter((m) => m.from === 'agent' && m.at > s.readAt).length;
export const markRead = (): void => support.set((s) => void (s.readAt = clock.now()));

/** Engineers in Dubai and Bengaluru: weekdays, 04:00 to 18:00 UTC. */
export function deskIsOpen(at: Ms): boolean {
  const date = new Date(at);
  const day = date.getUTCDay();
  const hour = date.getUTCHours();
  return day > 0 && day < 6 && hour >= 4 && hour < 18;
}

function facts(): string {
  const account = me();
  if (!account) return 'The writer has no Spheron account.';
  const { members, name } = team.get();
  const live = liveInstances();
  const now = clock.now();
  const ended = Object.values(instances.get().byId)
    .filter((r) => r.endedAt && now - r.endedAt < 14 * 24 * 60 * MINUTE)
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
    .slice(0, 4);
  return [
    `Account ${account.displayName} <${account.email}>, since ${new Date(account.createdAt).toDateString()}, team "${name}" with ${members.length} member(s).`,
    account.restriction &&
      `The account is ${account.restriction.kind} since ${new Date(account.restriction.since).toUTCString()}: ${account.restriction.reason}`,
    tryService('cloud')?.support(SERVICE).facts,
    ...live.map((m) => {
      const run = startup.get().runs[m.id];
      return `${m.name}: id ${m.id}, ${m.vm?.operator} ${m.vm?.cluster}, ${m.status}, ${m.vm?.os}, login ${m.ssh.user}@${m.ssh.host}, ${usd(Math.round(m.hourlyCents))}/hr, ${usd(Math.round(costOf(m.id)))} so far, ${m.vm?.canStop ? 'can be stopped' : 'cannot be stopped'}, minimum runtime ${m.vm?.minimumMinutes} minutes${run?.finishedAt ? `, startup script ended with code ${run.exitCode}` : ''}.`;
    }),
    ended.length &&
      `Ended lately: ${ended.map((r) => `${r.machine.name} (${r.endReason ?? 'terminated'}, ${usd(Math.round(costOf(r.machine.id)))})`).join('; ')}.`
  ]
    .filter(Boolean)
    .join('\n');
}

const DESK: Desk = {
  id: 'spheron.support',
  org: 'Spheron',
  service: SERVICE,
  addresses: ['info@spheron.ai', 'support@spheron.ai', 'spheron.ai'],
  role: 'the support team of Spheron AI, a marketplace that rents out GPU machines of several data centre operators. A handful of engineers, friendly, short and concrete, who know SSH, CUDA and PyTorch, look at the account before they answer and ask for the instance id when it is unclear. Credits are not refundable and the minimum runtime of 20 minutes is charged by the operators, so neither is waived; real outages can be credited. Data of a terminated instance is gone and nobody can bring it back.',
  facts,
  abilities: () => tryService('cloud')?.support(SERVICE).abilities ?? []
};

export function say(text: string): void {
  const clean = text.trim();
  if (!clean) return;
  support.set((s) => {
    s.messages.push({ id: newId('chat'), from: 'player', text: clean, at: clock.now() });
  });
  // Several messages in a row are one question.
  schedule('spheron.support.ask', null, { in: 8 * SECOND, key: 'spheron.support.ask' });
}

async function ask(): Promise<{ retryIn: number } | void> {
  const { messages } = support.get();
  if (messages.at(-1)?.from !== 'player') return;
  const now = clock.now();
  const open = deskIsOpen(now);
  try {
    const answer = await askDesk(DESK, {
      channel: 'support_chat',
      transcript: messages
        .slice(-30)
        .map((m) => ({ from: m.from === 'player' ? 'player' : 'actor', text: m.text, at: m.at })),
      situation: `The player writes in the chat window of the Spheron console. It is ${new Date(now).toUTCString()}; ${
        open
          ? 'the team is online and usually answers within a few minutes'
          : 'the team is offline (weekdays, 04:00 to 18:00 UTC) and only somebody on call looks in now and then'
      }. Chat style: short messages, no letter form.`,
      mustReply: true
    });
    if (!answer.messages.length) return;
    const delay = Math.min(Math.max(answer.delayMs, open ? 20 * SECOND : 25 * MINUTE), 14 * 60 * MINUTE);
    support.set((s) => void (s.dueAt = now + delay));
    schedule(
      'spheron.support.answer',
      { messages: answer.messages, actions: answer.actions },
      { in: delay, key: 'spheron.support.answer' }
    );
  } catch (error) {
    if (error instanceof BrainError) return { retryIn: 10 * MINUTE };
    throw error;
  }
}

export const startSupport = (): Unsubscribe[] => [
  openDesk(DESK),
  onTask('spheron.support.ask', ask),
  onTask('spheron.support.answer', async ({ messages: [first, ...rest], actions }, { at }) => {
    await carryOut(actions);
    support.set((s) => {
      s.messages.push({ id: newId('chat'), from: 'agent', text: first, at });
      s.dueAt = rest.length ? at + 6 * SECOND : null;
    });
    notify({
      appId: 'spheron',
      title: 'Spheron support',
      body: first,
      path: '/support',
      group: 'spheron:support',
      at
    });
    if (rest.length)
      schedule(
        'spheron.support.answer',
        { messages: rest, actions: [] },
        { at: at + 6 * SECOND, key: 'spheron.support.answer' }
      );
  })
];
