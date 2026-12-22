import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { deliverEmail } from '@/world/comms';
import { playerName } from '@/world/player';
import { forceHere } from './calls';
import { fileOf, fileText, justice } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Office } from '@/contracts/justice';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'justice.copy': { copyId: Id };
    'justice.correct': { entryId: Id; since: Ms };
  }
}

/* Everybody may see what is written about them, and say that it is wrong. It takes the time offices take. */

/** Where the police answers such requests. */
export const recordsLink = (): string => `https://${forceHere().domain}/records`;

const write = (subject: string, text: string, at: Ms): void => {
  const force = forceHere();
  deliverEmail({
    from: { name: `${force.name}, Records`, email: `records@${force.domain}` },
    subject,
    text: `${playerName()}\n\n${text}\n\nRecords Office\n${force.name}`,
    category: 'primary',
    provenance: 'simulated',
    at
  });
};

export function askForCopy(office: Office = 'police'): void {
  const at = clock.now();
  if (justice.get().copies.some((copy) => copy.office === office && copy.readyAt > at)) return;
  const copy = { id: newId('copy'), at, office, readyAt: at + chaos.float(4, 16) * DAY };
  justice.set((s) => void s.copies.unshift(copy));
  schedule('justice.copy', { copyId: copy.id }, { at: copy.readyAt, key: `justice:copy:${copy.id}` });
  write(
    'Your request for access to your record',
    'We have received your request for a copy of what is held about you. The law gives us thirty days. You will hear from us when the copy is ready. Names of officers and of people who gave information are blacked out.',
    at
  );
}

export function sayItIsWrong(entryId: Id, text: string): void {
  const at = clock.now();
  if (!text.trim()) return;
  justice.set((s) => {
    s.corrections = [
      { entryId, at, text: text.trim().slice(0, 600) },
      ...s.corrections.filter((one) => one.entryId !== entryId)
    ];
  });
  schedule(
    'justice.correct',
    { entryId, since: at },
    { in: chaos.float(1, 6) * DAY, key: `justice:correct:${entryId}` }
  );
}

const CLERK = `You work in the records office of a police force in a simulated world and decide one request to correct an entry about the person who asks. You compare the entry with the rest of the file and with what they write. Wrong facts, a mix-up, or an accusation nobody proved are corrected or struck out; what is unpleasant but true stays, with their objection added. Being convinced takes an argument, not anger. answer: your letter, two to four plain sentences. text: the entry as it reads from now on, or null when it stays as it was.`;

async function correct(entryId: Id, since: Ms, at: Ms): Promise<void | { retryIn: Ms }> {
  const entry = fileOf().find(({ id }) => id === entryId);
  const wish = justice.get().corrections.find((one) => one.entryId === entryId);
  if (!entry || !wish || wish.answer) return;
  if (!brainAvailable('react')) return clock.now() - since > 40 * DAY ? undefined : { retryIn: 6 * HOUR };
  try {
    const decision = await brain.json({
      task: 'justice.correct',
      lane: 'react',
      system: CLERK,
      schema: z.object({ granted: z.boolean(), answer: z.string(), text: z.string().nullable() }),
      prompt: `<entry>\n${entry.by}: ${entry.text}\n</entry>\n<file>\n${fileText(entry.office, 12)}\n</file>\n<request>\n${wish.text}\n</request>`
    });
    justice.set((s) => {
      const open = s.corrections.find((one) => one.entryId === entryId);
      if (open) Object.assign(open, { answer: decision.answer.trim(), granted: decision.granted });
      const target = s.file.find(({ id }) => id === entryId);
      if (target && decision.granted)
        target.text =
          decision.text?.trim().slice(0, 500) || 'Entry struck out at the request of the person concerned.';
    });
    write(`Your request for correction (${entry.ref})`, `${decision.answer.trim()}\n\n${recordsLink()}`, at);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem !== 'refused') return { retryIn: 30 * MINUTE };
  }
}

export const startCopies = (): Unsubscribe[] => [
  onTask('justice.copy', ({ copyId }, task) => {
    if (!justice.get().copies.some(({ id }) => id === copyId)) return;
    write(
      'Your record is ready',
      `The copy of what is held about you can be read here until you ask for a new one:\n${recordsLink()}\n\nIf something in it is wrong, say so next to the entry and tell us why.`,
      task.at
    );
  }),
  onTask('justice.correct', ({ entryId, since }, task) => correct(entryId, since, task.at))
];
