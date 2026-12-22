import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { getPlayer } from '@/world/player';
import type { Cents, Id, Ms } from '@/contracts/common';

/** One paper that exists: printed once, kept, and sent as it is. */
export interface Paper {
  id: Id;
  companyId: Id;
  /** A kind of the cabinet ('good_standing'), or 'other' for whatever somebody asked for. */
  kind: string;
  title: string;
  at: Ms;
  /** After that nobody accepts it any more. */
  until?: Ms;
  /** Who issued it, when that was not the company itself. */
  issuer?: string;
  /** Number under which the issuer finds it. */
  number?: string;
  signed?: boolean;
  /** `vfs:` address of the PDF. */
  url: string;
  sizeBytes: number;
  /** What it was printed from. When that changes it is out of date. */
  made: string;
  /** The words of a paper somebody else issued: with them they recognise a copy that was tampered with. */
  text?: string;
}

/** Something on its way from somebody else. */
export interface PaperOrder {
  id: Id;
  companyId: Id;
  kind: string;
  title: string;
  issuer: string;
  /** What was asked for, in words. */
  brief: string;
  costCents: Cents;
  at: Ms;
  dueAt: Ms;
  /** Why it was turned down. */
  refused?: string;
}

/** What only the player could say. Asked once, then known. */
export interface Known {
  question: string;
  answer: string;
  at: Ms;
}

export const cabinet = createSlice(
  'papers',
  () => ({
    items: {} as Record<Id, Paper>,
    orders: {} as Record<Id, PaperOrder>,
    /** Per company. */
    known: {} as Record<Id, Known[]>
  }),
  {
    compact: (s) => ({
      ...s,
      items: Object.fromEntries(
        Object.entries(s.items)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 400)
      )
    })
  }
);

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** A paper was made, or came from whoever issues it. */
    'paper.made': Paper;
  }
}

export function keepPaper(input: Omit<Paper, 'id' | 'at'> & { at?: Ms }): Paper {
  const paper: Paper = { at: clock.now(), ...input, id: newId('ppr') };
  cabinet.set((s) => {
    // Of what the company prints itself only the newest is of any use.
    for (const old of Object.values(s.items))
      if (
        old.companyId === paper.companyId &&
        old.kind === paper.kind &&
        old.title === paper.title &&
        !old.issuer
      )
        delete s.items[old.id];
    s.items[paper.id] = paper;
  });
  bus.emit('paper.made', paper);
  return paper;
}

const same = (a: string, b: string): boolean =>
  a.trim().toLowerCase().replace(/\W+/g, ' ') === b.trim().toLowerCase().replace(/\W+/g, ' ');

export function tell(companyId: Id, question: string, answer: string): void {
  const text = answer.trim().slice(0, 600);
  if (!text) return;
  cabinet.set((s) => {
    const rest = (s.known[companyId] ?? []).filter((k) => !same(k.question, question));
    s.known[companyId] = [...rest, { question, answer: text, at: clock.now() }].slice(-60);
  });
}
export const known = (companyId: Id): Known[] => cabinet.get().known[companyId] ?? [];
export const answerTo = (companyId: Id, question: string): string | undefined =>
  known(companyId).find((k) => same(k.question, question))?.answer;

/* ----------------------------------------------- the signature ---------------------------------------------------- */

export interface Hand {
  name: string;
  /** Path in a box of 300 by 60. */
  strokes?: string;
}
let hand: (companyId: Id) => Hand | undefined = () => undefined;
/** The app in which companies are founded keeps the signature that was drawn there. */
export const keepsSignatures = (ask: typeof hand): void => void (hand = ask);
export const signatureOf = (companyId: Id): Hand | undefined => hand(companyId);

export const homeCountry = (): string => getPlayer()?.home.countryCode.toUpperCase() ?? 'US';
