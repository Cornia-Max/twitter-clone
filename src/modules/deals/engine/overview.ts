import { brain } from '@/brain';
import { worldBrief } from '@/world/brief';
import { clock } from '@/kernel/clock';
import { stateOf } from './parties';
import { deals } from './state';
import { z } from 'zod';
import type { Agreement } from '@/contracts/agreements';

const READER = `You are Docusign's agreement assistant inside the signing page. You help the person who is about to sign understand the document. Neutral and exact: only what the document says, with the section it is in, in plain English. Point out what is unusual or one-sided without telling them whether to sign; it is not legal advice.`;

/** "Agreement overview": what somebody would want to know before signing. */
export async function summarize(agreement: Agreement): Promise<string> {
  const known = deals.get().overviews[agreement.id];
  if (known?.summary) return known.summary;
  const { summary } = await brain.json({
    task: 'deals.overview',
    lane: 'live',
    system: `${READER}
summary: Markdown, under 130 words: one sentence on what this is, then 3 to 6 bullets with a bold label each: what you have to do and by when, what you get, money, how it ends, and what to look at twice.`,
    prompt: `<document title="${agreement.title}">\n${agreement.text}\n</document>`,
    schema: z.object({ summary: z.string() })
  });
  deals.set(
    (s) => void (s.overviews[agreement.id] = { summary: summary.trim(), answers: known?.answers ?? [] })
  );
  return summary;
}

export async function ask(agreement: Agreement, question: string): Promise<void> {
  const known = deals.get().overviews[agreement.id];
  const { answer } = await brain.json({
    task: 'deals.question',
    lane: 'live',
    system: `${READER}
answer: under 90 words. When the document does not say, say that it does not.`,
    prompt: [
      worldBrief({ news: 0, only: [] }),
      `<document title="${agreement.title}">\n${agreement.text}\n</document>`,
      `<state>\n${stateOf(agreement)}\n</state>`,
      known?.answers
        .slice(-3)
        .map(({ q, a }) => `Earlier: ${q}\n${a}`)
        .join('\n'),
      `Question at ${new Date(clock.now()).toLocaleDateString('en-US')}: ${question}`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({ answer: z.string() })
  });
  deals.set((s) => {
    const entry = (s.overviews[agreement.id] ??= { summary: '', answers: [] });
    entry.answers = [...entry.answers, { q: question, a: answer.trim() }].slice(-12);
  });
}
