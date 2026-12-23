import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { frontParts } from '@/world/console-sections';
import { playerName } from '@/world/player';
import { siteOf, sites, undoSiteChange } from '@/world/sites';
import { getFirm, logged, runs } from './state';
import type { BrainProblem } from '@/brain';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The web team goes on with what the end of the page cut off. */
    'hq.front': { id: Id };
  }
}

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
  /** 'asked': the web team wants to know something first. What is said next is the answer. */
  state: 'busy' | 'done' | 'failed' | 'undone' | 'asked';
  /** What the web team is at right now, what it asks, or why it did not work. */
  note: string;
  pieces: FrontPiece[];
  /** How often it was taken up again after the phone was closed. */
  resumed?: number;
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

const SORT = `The head of a company says in one go what should be different about its public face. You run its web team and sort that into jobs, one for each place that was really named or plainly meant, and none for any other place. An order about the app is no order about the website, and one about the website none about the app: nothing is done on the side, nothing is announced that nobody asked to announce.
where: the place, one of these or of <places>.
- website: a page that exists on the company's website. path is that page, "/" the home page. what is the brief for whoever changes it: exactly what shall be different on it, as one would brief a designer, with every word, colour and order that was given and the exact new words where they were left to you (a headline you write yourself fits the company and is not a slogan everybody has). One job for everything on one page.
- new_page: a page that does not exist yet, only when the head asks for a new page. what: what it is about, its title, what stands on it. Only what the head said and what is known about the company; where facts are missing the page says plainly what is planned instead of inventing numbers or names.
- any id of <places>: only when the words are about that place. what is the new text itself, as its rule says, without quotation marks and without a word about it.
instead: true only when the words turn down the last job itself ("no, bigger", "in blue then", "shorter"). It stands there now: for the website what is then the brief for what has to become different about it, naming the element and what was wanted, and everything else of the last job stays. For a new page it is the whole last brief with that change worked in, because it is written again. False for everything new.
undo: true when the head only wants the last one taken back.
question: empty, or one short question when nobody could know what is meant. Then jobs is empty. "Bigger" is clear: clearly bigger than now. When <you_asked> is there, the head answers that question now: the order is what was said first together with the answer, and it is carried out at the place that was meant, without a second question. The word of the head is enough: never ask for permission, a signature, a review or a confirmation, and never explain what you do.`;

const sorted = (places: string[]) =>
  z.object({
    jobs: z
      .array(
        z.object({
          where: z.enum(['website', 'new_page', ...places]),
          path: z.string().describe('only for website, otherwise empty'),
          what: z.string()
        })
      )
      .describe('one for each place the words are about, usually one'),
    instead: z.boolean(),
    undo: z.boolean(),
    question: z.string()
  });

/** A brief says what to do. A bare label ('Claude app', 'banner') is a slip, and would be built as if it were an order. */
export const isBrief = (what: string): boolean => (what.match(/[\p{L}\p{N}]+/gu) ?? []).length >= 4;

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

/**
 * Something newer stands in that place by now, and it stays. Whoever takes that one back later gets what was there
 * before this one, which is gone from here on.
 */
function passOn(order: FrontOrder, { id, before }: Extract<FrontPiece, { kind: 'part' }>): boolean {
  const { items } = front.get();
  // Newest first: the one right after this order is the last of those above it.
  const later = items
    .slice(
      0,
      items.findIndex((one) => one.id === order.id)
    )
    .findLast(
      (one) =>
        one.companyId === order.companyId &&
        one.state === 'done' &&
        one.pieces.some((piece) => piece.kind === 'part' && piece.id === id)
    );
  if (!later) return false;
  edit(later.id, (one) => {
    for (const piece of one.pieces) if (piece.kind === 'part' && piece.id === id) piece.before = before;
  });
  return true;
}

/** Everything an order did is taken back, on the website and in the app. */
export function takeBackFront(id: Id): void {
  const order = front.get().items.find((one) => one.id === id);
  if (order?.state !== 'done') return;
  for (const piece of order.pieces) {
    if (piece.kind === 'site') undoSiteChange(piece.id);
    if (piece.kind === 'page') withoutPage(piece.url);
    if (piece.kind === 'part' && !passOn(order, piece))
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
  const mine = front.get().items.filter((one) => one.companyId === companyId);
  // Only what was asked last waits for an answer.
  const asked = mine[0]?.state === 'asked' ? mine[0] : undefined;
  const id = newId('front');
  front.set((s) => {
    if (asked) s.items = s.items.filter((one) => one.id !== asked.id);
    s.items.unshift({
      id,
      companyId,
      at: clock.now(),
      words: asked ? `${asked.words}\n${text}` : text,
      state: 'busy',
      note: 'The web team reads it',
      pieces: []
    });
  });
  await carryOutFront(id, asked);
}

/** Does what an order says. What is there already, from before the phone was closed, is not done a second time. */
async function carryOutFront(id: Id, asked?: FrontOrder): Promise<void> {
  const { items } = front.get();
  const place = items.findIndex((one) => one.id === id);
  const order = items[place];
  const firm = order && getFirm(order.companyId);
  if (!firm || order.state !== 'busy') return;
  const companyId = firm.id;
  const text = asked ? order.words.slice(asked.words.length + 1) : order.words;
  const host = siteOf(companyId) ?? firm.domain;
  const parts = frontParts(companyId);
  const last = items.slice(place + 1).find((one) => one.companyId === companyId && one.state === 'done');
  const pieces: FrontPiece[] = [...order.pieces];
  // Noted at once: it can only be taken back when it is known, also after the phone was closed in the middle.
  const did = (piece: FrontPiece): void => {
    pieces.push(piece);
    edit(id, (one) => void (one.pieces = [...pieces]));
  };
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
          `<last_job said="${oneLine(last.words).replace(/"/g, "'")}">\n${last.pieces.map((piece) => (piece.kind === 'part' ? `${piece.id}: ${piece.after}` : piece.kind === 'site' ? `website, ${piece.path}: ${piece.text}` : `new_page: ${piece.text}`)).join('\n')}\n</last_job>`,
        asked &&
          `<you_asked after="${oneLine(asked.words).replace(/"/g, "'")}">${oneLine(asked.note)}</you_asked>`,
        `<what_the_head_says>\n    ${quoted(text)}\n</what_the_head_says>`
      ]
        .filter(Boolean)
        .join('\n\n'),
      schema: sorted(parts.map((part) => part.id))
    });
    if (plan.undo && last) {
      takeBackFront(last.id);
      return front.set((s) => void (s.items = s.items.filter((one) => one.id !== id)));
    }
    // Whoever asks back has not understood, whatever else stands in the answer: nothing goes online on a guess.
    if (plan.question.trim())
      return edit(id, (one) => {
        one.state = 'asked';
        one.note = plan.question.trim();
      });
    let already = false;
    for (const { where, what } of plan.jobs) {
      const part = parts.find((one) => one.id === where);
      if (!part || pieces.some((piece) => piece.kind === 'part' && piece.id === where)) continue;
      const after = oneLine(what)
        .replace(/^["“”]+|["“”]+$/g, '')
        .slice(0, 240);
      // The rest of the last job comes along when only one thing of it was meant.
      if (
        after === oneLine(part.now) ||
        last?.pieces.some((piece) => piece.kind === 'part' && piece.id === where && piece.after === after)
      ) {
        already = true;
        continue;
      }
      const shown = part.put(after) || after;
      did({ kind: 'part', id: part.id, label: part.label, before: part.now, after: shown });
    }
    const team = tryService('sites');
    const page = plan.jobs.find(({ where, what }) => where === 'new_page' && isBrief(what))?.what.trim();
    // Two jobs on one page are one brief, or the second would be drawn over the first.
    const pages = new Map<string, string[]>();
    for (const { where, path, what } of plan.jobs) {
      if (where !== 'website' || !isBrief(what)) continue;
      const at = path.trim().startsWith('/') ? path.trim() : '/';
      pages.set(at, [...(pages.get(at) ?? []), what.trim()]);
    }
    let missed = false;
    for (const [path, briefs] of host && team ? [...pages].slice(0, 3) : []) {
      if (pieces.some((piece) => piece.kind === 'site' && piece.path === path)) continue;
      edit(id, (one) => void (one.note = 'Changing the page'));
      const brief = briefs.join('\n');
      const done = await team!.change({ host: host!, path, byId: companyId, brief, lane: 'live' });
      if (done) did({ kind: 'site', id: done.id, text: brief, path });
      else missed = true;
    }
    if (host && team && page && !pieces.some(({ kind }) => kind === 'page')) {
      edit(id, (one) => void (one.note = 'Writing the new page'));
      const made = await team.announce({ host, byId: companyId, brief: page, kind: 'page', lane: 'live' });
      if (made) {
        did({ kind: 'page', url: made.url, text: page });
        // The page it was written again for goes, whatever address the new one got.
        if (plan.instead)
          for (const piece of last?.pieces ?? [])
            if (piece.kind === 'page' && piece.url !== made.url) withoutPage(piece.url);
      } else missed = true;
    }
    if (missed)
      return fail(
        pieces.length
          ? 'Only part of it worked. The page itself stays as it was: say that part a little differently.'
          : 'The web team could not make that work on this page. Say it a little differently.'
      );
    if (!pieces.length)
      return fail(
        already
          ? 'It stands there like that already.'
          : host
            ? 'Nothing came of it. Say what should be different, and where.'
            : `${firm.name} has no website yet.`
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

/** An order that never comes to an end is given up on after this many times. */
const RESUMES = 3;

/** Work that was cut off when the phone was closed goes on, as it would in any company. */
export const settleFront = (): void => {
  front.set((s) => {
    for (const one of s.items) {
      if (one.state !== 'busy') continue;
      one.resumed = (one.resumed ?? 0) + 1;
      one.note = 'The web team goes on with it';
      if (one.resumed <= RESUMES) continue;
      one.state = one.pieces.length ? 'done' : 'failed';
      one.note = 'The phone was closed in the middle of it. Say it again.';
    }
  });
  for (const { id, state } of front.get().items)
    if (state === 'busy') schedule('hq.front', { id }, { in: 0, key: `hq.front:${id}` });
};

export const startFront = (): Unsubscribe[] => {
  settleFront();
  return [onTask('hq.front', ({ id }) => carryOutFront(id))];
};
