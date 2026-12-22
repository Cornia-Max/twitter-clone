import { brainAvailable, BrainError } from '@/brain';
import { clock, HOUR, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { handleSmsTo, receiveSms, sms } from '@/world/comms';
import {
  EVERY_CRISIS_LINE,
  EVERY_EMERGENCY_NUMBER,
  showRealHelp,
  soundsReal,
  textHelp
} from '@/world/emergency-numbers';
import { caseForText, caseOfCall, forTheFile, line, refusal, respond, roomActor, settleCall } from './call';
import { customsOf } from './customs';
import { caseOf, change } from './state';
import { country } from './where';
import type { Id, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'emergency.text': { number: string; threadId: Id };
  }
}

/** Texts to an emergency number: where a centre reads them it answers, elsewhere the network says that it does not. */
async function read(number: string, threadId: Id): Promise<void> {
  const history = sms
    .get()
    .messages.filter(({ thread, at }) => thread === number && clock.now() - at < 3 * HOUR);
  const last = history.at(-1);
  if (last?.direction !== 'out') return;
  if (soundsReal(last.body)) showRealHelp(textHelp(number));
  const { texts } = customsOf(country());
  if (!line(number)) return void receiveSms({ thread: number, threadName: number, body: refusal(number) });
  if (!texts.ok) return void receiveSms({ thread: number, threadName: number, body: texts.bounce });
  const say = (body: string): void =>
    void receiveSms({ thread: number, threadName: number, body, actorId: roomActor(number) });
  if (!brainAvailable('live')) return;
  const known = caseOfCall(threadId);
  const one = known?.status === 'open' ? known : caseForText(threadId, number);
  const lines = history.slice(-20).map(({ direction, body, at }) => ({
    from: direction === 'out' ? ('player' as const) : ('actor' as const),
    text: body,
    at
  }));
  try {
    const says: string[] = [];
    const { over, settle } = await respond(
      one,
      { id: threadId, number, direction: 'out', lines },
      { hear: (sentence) => void says.push(sentence) }
    );
    settle();
    const now = caseOfCall(threadId);
    if (now) change(now.id, (open) => void (open.lines = forTheFile(open, lines)));
    if (says.length) say(says.join(' '));
    if (over && now) settleCall(caseOf(now.id) ?? now);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem === 'refused') say('Please make a voice call if you need help.');
  }
}

export function startTexts(): Unsubscribe[] {
  // All of them: the player may be in another country by the time they write.
  const numbers = [...new Set([...EVERY_EMERGENCY_NUMBER, ...EVERY_CRISIS_LINE])];
  const threads = new Map(numbers.map((number) => [number, newId('emgtext')]));
  return [
    onTask('emergency.text', ({ number, threadId }) => read(number, threadId)),
    ...numbers.map((number) =>
      handleSmsTo(
        number,
        () =>
          void schedule(
            'emergency.text',
            { number, threadId: threads.get(number)! },
            { in: 3 * SECOND, key: `emergency:text:${number}` }
          )
      )
    )
  ];
}
