import { brainAvailable, BrainError } from '@/brain';
import { clock, HOUR, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { handleSmsTo, receiveSms, sms } from '@/world/comms';
import { EVERY_EMERGENCY_NUMBER, showRealHelp, soundsReal } from '@/world/emergency-numbers';
import { caseForText, caseOfCall, line, refusal, respond, roomActor, settleCall } from './call';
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
  if (soundsReal(last.body)) showRealHelp(threadId);
  const { texts } = customsOf(country());
  if (!line(number)) return void receiveSms({ thread: number, threadName: number, body: refusal(number) });
  if (!texts.ok) return void receiveSms({ thread: number, threadName: number, body: texts.bounce });
  const say = (body: string): void =>
    void receiveSms({ thread: number, threadName: number, body, actorId: roomActor(number) });
  if (!brainAvailable('live')) return;
  const one = caseOfCall(threadId) ?? caseForText(threadId, number);
  const lines = history.slice(-20).map(({ direction, body, at }) => ({
    from: direction === 'out' ? ('player' as const) : ('actor' as const),
    text: body,
    at
  }));
  change(one.id, (open) => void (open.lines = lines));
  try {
    const says: string[] = [];
    const { over, settle } = await respond(
      caseOf(one.id) ?? one,
      { id: threadId, number, direction: 'out', lines },
      { hear: (sentence) => void says.push(sentence) }
    );
    settle();
    if (says.length) say(says.join(' '));
    if (over) settleCall(caseOf(one.id) ?? one);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem === 'refused') say('Please make a voice call if you need help.');
  }
}

export function startTexts(): Unsubscribe[] {
  // All of them: the player may be in another country by the time they write.
  const numbers = EVERY_EMERGENCY_NUMBER;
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
