import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { frontParts } from '@/world/console-sections';
import { playerName } from '@/world/player';
import { siteOf, sites, undoSiteChange } from '@/world/sites';
import { getFirm, logged, runs } from './state';
import type { BrainProblem } from '@/brain';
import type { Id, Ms } from '@/contracts/common';

/** One thing that became different, so that it can be taken back again. */
export type FrontPiece =
  | { kind: 'site'; id: Id; text: string; path: string }
  | { kind: 'page'; url: string; text: string }
  | { kind: 'part'; id: string; label: string; before: string; after: string };

/** What the head said about the company's public face, and what came of it. */
export interface FrontOrder {
  id: Id;
  companyId: Id;
  at: Ms;
  words: string;
  state: 'busy' | 'done' | 'failed' | 'undone';
  /** What the web team is at right now, or why it did not work. */
  note: string;
  pieces: FrontPiece[];
}

export const front = createSlice('hq_front', () => ({ items: [] as FrontOrder[] }), {
  compact: (s) => ({ items: s.items.slice(0, 80) })
});
const edit = (id: Id, change: (order: FrontOrder) => void): void =>
  front.set((s) => {
    const order = s.items.find((one) => one.id === id);
    if (order) change(order);
  });
export const ordersFor = (companyId: Id, items: FrontOrder[]): FrontOrder[] =>
  items.filter((one) => one.companyId === companyId);

const SORT = `The head of a company says in one go what should be different about its public face. You run its web team and sort that into jobs.
site: a brief for whoever changes a page that exists on the website: exactly what shall be different on it, as one would brief a designer, with every word, colour and order that was given and the exact new words where they were left to you (a headline you write yourself fits the company and is not a slogan everybody has). One brief for everything on one page. path is that page: "/" is the home page. Empty when nothing on the website changes.
page: a brief for a new page on the website, empty when none is asked for: what it is about, its title, what stands on it. Only what the head said and what is known about the company; where facts are missing the page says plainly what is planned instead of inventing numbers or names.
parts: the other places listed in <places>, only when the words are about them, with the new text as its rule says.
instead: true only when the words turn down the last job itself ("no, bigger", "in blue then", "shorter"). It stands there now: site is then the brief for what has to become different about it, naming the element and what was wanted, and everything else of the last job stays. For a page it is the whole last brief with that change worked in, because it is written again. False for everything new.
undo: true when the head only wants the last one taken back.
question: empty, or one short question when nobody could know what is meant. Then the rest is empty. Never ask for permission and never explain what you do.`;

const Sorted = z.object({
  site: z.string(),
  path: z.string(),
  page: z.string(),
  parts: z.array(z.object({ id: z.string(), text: z.string() })),
  instead: z.boolean(),
  undo: z.boolean(),
  question: z.string()
});

const REASONS: Partial<Record<BrainProblem, string>> = {
  no_key: 'The web team is played by Claude. Add a key in Settings.',
  bad_key: 'Claude does not accept the key. Look at it in Settings.',
  budget: "Today's budget for Claude is used up. Raise it in Settings or come back tomorrow.",
  no_credit: 'The Claude account has no credit left.',
  network: 'There is no connection. Nothing was changed.'
};
export const reasonOf = (error: unknown): string =>
  (error instanceof BrainError && REASONS[error.problem]) ||
  'The web team did not get it done. Say it again.';

const withoutPage = (url: string): void =>
  sites.set((s) => {
    for (const [key, page] of Object.entries(s.pages)) if (page.url === url) delete s.pages[key];
  });

/** Everything an order did is taken back, on the website and in the app. */
export function takeBackFront(id: Id): void {
  const order = front.get().items.find((one) => one.id === id);
  if (order?.state !== 'done') return;
  for (const piece of order.pieces) {
    if (piece.kind === 'site') undoSiteChange(piece.id);
    if (piece.kind === 'page') withoutPage(piece.url);
    if (piece.kind === 'part')
      frontParts(order.companyId)
        .find((part) => part.id === piece.id)
        ?.put(piece.before);
  }
  edit(id, (one) => {
    one.state = 'undone';
    one.note = 'Taken back';
  });
  logged(order.companyId, playerName(), `Took back: ${order.words.slice(0, 90)}`);
}

export const isBusyFront = (companyId: Id): boolean =>
  front.get().items.some((one) => one.companyId === companyId && one.state === 'busy');

/** The head says it, the web team does it, everybody sees it. */
export async function sayFront(companyId: Id, words: string): Promise<void> {
  const firm = getFirm(companyId);
  const text = words.trim().slice(0, 2000);
  if (!firm || !text || !runs(companyId) || isBusyFront(companyId)) return;
  const host = siteOf(companyId) ?? firm.domain;
  const parts = frontParts(companyId);
  const last = front.get().items.find((one) => one.companyId === companyId && one.state === 'done');
  const id = newId('front');
  front.set((s) => {
    s.items.unshift({
      id,
      companyId,
      at: clock.now(),
      words: text,
      state: 'busy',
      note: 'The web team reads it',
      pieces: []
    });
  });
  const pieces: FrontPiece[] = [];
  const fail = (note: string): void =>
    edit(id, (one) => {
      one.state = pieces.length ? 'done' : 'failed';
      one.note = note;
      one.pieces = pieces;
    });
  try {
    const plan = await brain.json({
      task: 'hq.front',
      lane: 'live',
      system: SORT,
      maxTokens: 1600,
      prompt: [
        `<company>${firm.name}, ${host ?? 'without a website'}. ${oneLine(firm.about.description).slice(0, 400)} Products: ${firm.about.products.map(({ name }) => name).join(', ')}</company>`,
        parts.length &&
          `<places>\n${parts.map((part) => `${part.id}: ${part.what}. ${part.rule}. Now: ${oneLine(part.now) || 'as usual'}`).join('\n')}\n</places>`,
        last &&
          `<last_job said="${oneLine(last.words).replace(/"/g, "'")}">\n${last.pieces.map((piece) => (piece.kind === 'part' ? `${piece.id}: ${piece.after}` : piece.text)).join('\n')}\n</last_job>`,
        `<what_the_head_says>\n    ${quoted(text)}\n</what_the_head_says>`
      ]
        .filter(Boolean)
        .join('\n\n'),
      schema: Sorted
    });
    if (plan.undo && last) {
      takeBackFront(last.id);
      return front.set((s) => void (s.items = s.items.filter((one) => one.id !== id)));
    }
    // Whoever asks back has not understood, whatever else stands in the answer: nothing goes online on a guess.
    if (plan.question.trim()) return fail(plan.question.trim());
    for (const { id: partId, text: value } of plan.parts) {
      const part = parts.find((one) => one.id === partId);
      if (!part) continue;
      const after = oneLine(value).slice(0, 240);
      part.put(after);
      pieces.push({ kind: 'part', id: part.id, label: part.label, before: part.now, after });
    }
    const team = tryService('sites');
    if (host && team && plan.site.trim()) {
      edit(id, (one) => void (one.note = 'Changing the page'));
      const path = plan.path.trim().startsWith('/') ? plan.path.trim() : '/';
      const done = await team.change({ host, path, byId: companyId, brief: plan.site.trim() });
      if (done) pieces.push({ kind: 'site', id: done.id, text: plan.site.trim(), path });
      else if (!plan.page.trim())
        return fail('The web team could not make that work on this page. Say it a little differently.');
    }
    if (host && team && plan.page.trim()) {
      edit(id, (one) => void (one.note = 'Writing the new page'));
      const page = await team.announce({ host, byId: companyId, brief: plan.page.trim(), kind: 'page' });
      if (page) {
        pieces.push({ kind: 'page', url: page.url, text: plan.page.trim() });
        // The page it was written again for goes, whatever address the new one got.
        if (plan.instead)
          for (const piece of last?.pieces ?? [])
            if (piece.kind === 'page' && piece.url !== page.url) withoutPage(piece.url);
      }
    }
    if (!pieces.length)
      return fail(
        host ? 'Nothing came of it. Say what should be different.' : `${firm.name} has no website yet.`
      );
    edit(id, (one) => {
      one.state = 'done';
      one.note = 'Online for everybody';
      one.pieces = pieces;
    });
    logged(companyId, playerName(), `Website: ${text.slice(0, 90)}`);
  } catch (error) {
    fail(reasonOf(error));
    if (!(error instanceof BrainError)) throw error;
  }
}

/** Work that was cut off by a reload is not going on any more. */
export const settleFront = (): void =>
  front.set((s) => {
    for (const one of s.items)
      if (one.state === 'busy') {
        one.state = 'failed';
        one.note = 'The phone was closed in the middle of it. Say it again.';
      }
  });
