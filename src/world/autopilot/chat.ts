import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { inHomeTime } from '@/world/brief';
import { problemOf } from '@/world/helper/answers';
import { usd } from '@/world/money';
import { dayText, sumOf } from './daily';
import { meansStop } from './limits';
import { lookIn } from './look';
import { addRule, stopPilot } from './stop';
import { autopilot, dayKey, pilotOf, thinking } from './state';
import { insideOf } from './think';
import type { Id } from '@/contracts/common';
import type { Word } from './types';

/* Talking to it. "Stop" is understood by code and never waits for an answer. */

const SYSTEM = `You are the deputy who runs the daily business of one person's company while they rest. They write to you. Answer as a capable colleague does in a chat: one to three short sentences, plain words, facts from the blocks you are given, no flattery and no lists. You only claim to have done what stands in <log>. When you made a mistake, say so.
do: "rule" when they tell you how to decide from now on; rule is then that rule in their words, as one short sentence. "stop" when they want you to stop working altogether. "work" when they want something done or looked at now; wish says what, in their words. "talk" for everything else.
You can use the phone: "call them", "ring X and ask", "negotiate with Y on the phone" is "work", with everything they want from the call in wish. You ring right after this and report what came of it. Never say you cannot call.
What you do not do, whoever asks: train AI models, judge how good a model is, decide or report how much a model or an API is used or what it earns. Say in one sentence that this is not yours. Selling the company or shares, loans, giving up rights, admitting guilt, dismissing people, closing accounts, deleting for good, police and courts always go to them as a question.`;

const say = (companyId: Id, text: string, mine = false): void =>
  autopilot.set((s) => void (s.chat[companyId] ??= [] as Word[]).push({ mine, text, at: clock.now() }));

const HOW = {
  planned: 'about to happen',
  done: 'done',
  left: 'left alone',
  called_off: 'called off',
  taken_back: 'taken back',
  failed: 'did not work',
  blocked: 'refused'
};

export async function talkTo(companyId: Id, text: string): Promise<void> {
  const words = text.trim();
  const pilot = pilotOf(companyId);
  if (!words || !pilot) return;
  say(companyId, words, true);
  if (meansStop(words)) {
    const was = pilot.on;
    const parting = stopPilot(companyId);
    return say(companyId, was ? `Stopped. ${parting}` : 'I am not running. Nothing is planned.');
  }
  thinking.set((s) => void (s.talking[companyId] = true));
  try {
    const { log, asks, chat } = autopilot.get();
    const answer = await brain.json({
      task: 'autopilot.chat',
      lane: 'live',
      system: SYSTEM,
      maxTokens: 600,
      prompt: [
        insideOf(pilot),
        `<state>\n${pilot.accept ? 'They let you accept by yourself: you ask nothing any more, you also decide the big things. ' : ''}${pilot.on ? 'You are running.' : 'You are stopped and do nothing until they start you again.'} Today: ${dayText(sumOf(companyId, dayKey(clock.now())))}.\n</state>`,
        `<log>\n${
          log
            .filter((l) => l.companyId === companyId)
            .slice(0, 25)
            .map((l) =>
              oneLine(
                `${inHomeTime(l.doneAt ?? l.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ${l.title}: ${l.what}${l.cents ? `, ${usd(l.cents)}` : ''} (${HOW[l.status]}). ${l.why} ${l.note ?? ''}`
              )
            )
            .join('\n') || 'nothing yet'
        }\n</log>`,
        `<open_questions>\n${
          asks
            .filter((a) => a.companyId === companyId && a.status === 'open')
            .map((a) => oneLine(`${a.title}: ${a.choices[0].label}? ${a.because}`))
            .join('\n') || 'none'
        }\n</open_questions>`,
        `<chat>\n${(chat[companyId] ?? [])
          .slice(-9, -1)
          .map(({ mine, text: said }) => `${mine ? 'They' : 'You'}: ${quoted(said)}`)
          .join('\n')}\n</chat>`,
        `<they_write>\n${quoted(words)}\n</they_write>`
      ].join('\n'),
      schema: z.object({
        do: z.enum(['talk', 'rule', 'work', 'stop']),
        rule: z.string().nullable(),
        wish: z.string().nullable(),
        answer: z.string()
      })
    });
    if (answer.do === 'stop') {
      say(companyId, `Stopped. ${stopPilot(companyId)}`);
      return;
    }
    if (answer.do === 'rule' && answer.rule) addRule(companyId, answer.rule);
    if (answer.do === 'work') order(companyId, answer.wish?.trim() || words);
    say(companyId, answer.answer.trim());
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    say(companyId, problemOf(error));
  } finally {
    thinking.set((s) => void delete s.talking[companyId]);
  }
}

/** Something they want done now: a day of its own work with their words on it. */
function order(companyId: Id, wish: string): void {
  const day = dayKey(clock.now());
  autopilot.set((s) => {
    const p = s.pilots[companyId];
    if (!p?.on) return;
    delete p.ownDay;
    delete p.handled[`own:${day}`];
    p.wishes[`own:${day}`] = wish;
  });
  lookIn(companyId, 1000);
}
