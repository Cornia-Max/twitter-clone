import { usd } from '@/world/money';
import { inHomeTime } from '@/world/brief';
import { seats } from '@/world/seats';
import { helpIn } from '@/world/helper';
import { cashOf } from './books';
import { appPath, getFirm, getThread, nameOf, personOf, runs, talks } from './state';
import { approve, daysOf, drop, insideOf, say, threadPath } from './talk';
import type { Unsubscribe } from '@/contracts/common';
import type { Step } from '@/world/helper';

/** The console of a company for the player's assistant: whoever writes there, and what waits for a decision. */
export const startHelping = (): Unsubscribe =>
  helpIn('console', {
    read: (ref) => {
      const thread = getThread(ref);
      const firm = thread && getFirm(thread.firmId);
      if (!thread || !firm) return undefined;
      const lines = thread.messages.filter(({ from, text }) => from !== 'note' && text.trim()).slice(-30);
      const person = personOf(thread.withId);
      const decision = seats.get().byId[firm.id]?.decisions.find(({ threadId }) => threadId === ref);
      const plan = thread.order?.stage === 'proposed' ? thread.order.plan : undefined;
      const cash = cashOf(firm);
      const when = (at: number): string =>
        inHomeTime(at, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit'
        });
      const steps: Step[] = plan
        ? [
            {
              id: 'approve',
              label: `Approve ${usd(plan.cents)}`,
              what: `approves the plan: ${usd(plan.cents)} of the company are spent now, done in ${daysOf(plan.days)}`,
              run: () => {
                const result = approve(ref);
                if (!result.ok) throw new Error(result.message);
                return 'Approved.';
              }
            },
            {
              id: 'drop',
              label: 'Do not do it',
              what: 'stops this plan for good',
              run: () => {
                drop(ref);
                return 'Stopped.';
              }
            }
          ]
        : [];
      return {
        app: 'console',
        companyId: firm.id,
        ref,
        with: nameOf(thread.withId),
        actorId: thread.withId,
        subject: thread.title,
        lines: lines.map((m) => ({
          mine: m.from === 'player',
          name: m.from === 'player' ? undefined : nameOf(m.from),
          text: m.text,
          at: m.at
        })),
        stamp: `${lines.at(-1)?.id ?? 'new'}${plan ? ':plan' : ''}`,
        place:
          thread.kind === 'contact' || thread.kind === 'appeal'
            ? `A message from ${firm.name} to somebody outside: two to four short sentences.`
            : `The boss of ${firm.name} answers somebody who works there: one to four short sentences, a decision, who does what until when. No greeting.`,
        facts: [
          insideOf(firm),
          person && `${nameOf(thread.withId)} is ${person.title} there.`,
          cash !== null && `The company has ${usd(cash)}.`,
          decision &&
            `Has to be decided by ${when(decision.dueAt)}. When nobody decides: ${decision.otherwise}`,
          plan &&
            thread.order?.text &&
            thread.messages[0]?.from === 'player' &&
            `You ordered this yourself: "${thread.order.text.slice(0, 400)}". They only carry it out; it is not their wish, and what you called final needs no second round.`,
          plan &&
            `The plan that waits for a yes: ${plan.text} Costs ${usd(plan.cents)}, takes ${daysOf(plan.days)}.`
        ]
          .filter(Boolean)
          .join('\n'),
        closed: !runs(firm.id) || ['done', 'dropped', 'failed'].includes(thread.order?.stage ?? ''),
        steps
      };
    },
    send: (ref, text) => {
      say(ref, text);
      return undefined;
    },
    path: (ref) => {
      const thread = getThread(ref);
      const firm = thread && getFirm(thread.firmId);
      if (!thread || !firm) return '/';
      return appPath(firm, threadPath(thread));
    },
    // Only talk is answered here for the player. A plan or a decision is what they are in the console for.
    hears: (ref) => getThread(ref)?.kind === 'person',
    listen: (arrived) =>
      talks.subscribe(({ byId }, before) => {
        for (const t of Object.values(byId)) {
          const last = t.messages.at(-1);
          if (t.kind !== 'person' || !last || last.from === 'player' || last.from === 'note') continue;
          if (before.byId[t.id]?.messages.at(-1)?.id !== last.id) arrived(t.id);
        }
      })
  });
