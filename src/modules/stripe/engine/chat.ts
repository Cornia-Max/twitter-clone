import { BrainError } from '@/brain';
import { chaos } from '@/kernel/rng';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { notify } from '@/world/comms';
import { askDesk, carryOut } from '@/world/desks';
import { DESK } from './desk';
import { stripe } from './state';
import type { DeskAction } from '@/world/desks';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'stripe.chatAsk': null;
    'stripe.chatAnswer': { messages: string[]; actions: DeskAction[] };
  }
}

/** The chat window of support.stripe.com. Answers arrive like in a real one: after a while, also when it is closed. */
export function writeToSupport(text: string): void {
  const clean = text.trim().slice(0, 4000);
  if (!clean) return;
  stripe.set((s) => void s.support.push({ from: 'me', text: clean, at: clock.now() }));
  schedule('stripe.chatAsk', null, { in: 6 * SECOND, key: 'stripe.chatAsk' });
}

async function ask(): Promise<{ retryIn: number } | void> {
  const { support } = stripe.get();
  if (support.at(-1)?.from !== 'me') return;
  try {
    const answer = await askDesk(DESK, {
      channel: 'support_chat',
      transcript: support
        .slice(-30)
        .map((m) => ({ from: m.from === 'me' ? 'player' : 'actor', text: m.text, at: m.at })),
      situation: `The player writes in the support chat of the Stripe Dashboard. It is ${new Date(clock.now()).toUTCString()}. Chat style: short, clear messages.`,
      mustReply: true
    });
    if (!answer.messages.length) return;
    schedule(
      'stripe.chatAnswer',
      { messages: answer.messages, actions: answer.actions },
      {
        in: Math.min(Math.max(answer.delayMs, chaos.int(25, 90) * SECOND), 45 * MINUTE),
        key: 'stripe.chatAnswer'
      }
    );
  } catch (error) {
    if (error instanceof BrainError) return { retryIn: 5 * MINUTE };
    throw error;
  }
}

export const startChat = (): (() => void)[] => [
  onTask('stripe.chatAsk', ask),
  onTask('stripe.chatAnswer', async ({ messages: [first, ...rest], actions }, { at }) => {
    await carryOut(actions);
    stripe.set((s) => void s.support.push({ from: 'stripe', text: first, at }));
    notify({
      appId: 'stripe',
      title: 'Stripe Support',
      body: first,
      path: '/support',
      group: 'stripe:support',
      at
    });
    if (rest.length)
      schedule(
        'stripe.chatAnswer',
        { messages: rest, actions: [] },
        { at: at + 5 * SECOND, key: 'stripe.chatAnswer' }
      );
  })
];
