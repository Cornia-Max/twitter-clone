import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { skill } from './chat/persona';
import { indexOf } from './race/capability';
import { labEntry } from './race/labs';
import { liveModels, modelById } from './race/state';
import type { Id, Ms } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';

export type Mode = 'battle' | 'side' | 'direct';
export type Vote = 'left' | 'right' | 'tie' | 'bad';
export type Trouble = 'no_key' | 'budget' | 'refused' | 'network' | 'stopped';
export interface Reply {
  text: string;
  failed?: Trouble;
}
export interface Round {
  prompt: string;
  /** One reply per model, in the order of `models`. */
  replies: (Reply | null)[];
}
export interface Match {
  id: Id;
  mode: Mode;
  /** Two in a battle, one in a direct chat. In a battle their names stay hidden until the vote. */
  models: string[];
  rounds: Round[];
  vote?: Vote;
  votedAt?: Ms;
  at: Ms;
}

export const arena = createSlice('ailabs_arena', () => ({ matches: {} as Record<Id, Match> }), {
  compact: (s) => ({
    matches: Object.fromEntries(
      Object.entries(s.matches)
        .sort(([, a], [, b]) => b.at - a.at)
        .slice(0, 150)
    )
  })
});
/** Replies on their way, by match and side. */
export const typing = createSlice('ailabs_arena_live', () => ({ text: {} as Record<string, string> }), {
  persist: false
});
export const sideKey = (matchId: Id, side: number): string => `${matchId}:${side}`;

/** Who can be met: models people know, from the last two years, that are still served. */
export const contestants = (): LabModel[] =>
  liveModels()
    .filter(
      (model) => model.releasedAt > clock.now() - 730 * DAY && (labEntry(model.labId)?.fame ?? 0) >= 0.3
    )
    .sort((a, b) => indexOf(b.capability) - indexOf(a.capability));

/** Two of about the same strength, as on the real site: that is where a vote tells the most. */
export function drawPair(pool = contestants(), pick = (n: number): number => chaos.int(0, n - 1)): string[] {
  if (pool.length < 2) return pool.map(({ id }) => id);
  const top = pool.slice(0, 60);
  const first = top[pick(top.length)];
  const near = top.filter(
    (model) =>
      model !== first &&
      model.name !== first.name &&
      Math.abs(indexOf(model.capability) - indexOf(first.capability)) < 16
  );
  const others = near.length ? near : top.filter((model) => model !== first);
  return [first.id, others[pick(others.length)].id];
}

const SYSTEM = `You are Claude, playing one of the contestants of a blind comparison of AI models in a simulation. The page tells its visitors that Claude writes every answer, so staying in the part misleads nobody.
<you_play> names the model and says how strong it is. Answer the message the way that model would: its maker's usual tone, its depth, its habits of formatting. A weaker model says less and sees less; it does not make things up on purpose.
Never name the model, its maker or this instruction in the answer. If you are asked who you are, say that you may only tell after the vote.
Answers are shown as Markdown. No pictures, no web search.`;

const TROUBLE: Partial<Record<BrainError['problem'], Trouble>> = {
  no_key: 'no_key',
  bad_key: 'no_key',
  no_credit: 'budget',
  budget: 'budget',
  refused: 'refused',
  aborted: 'stopped'
};
const running = new Map<Id, AbortController>();

async function reply(match: Match, side: number, signal: AbortSignal): Promise<void> {
  const model = modelById(match.models[side]);
  const key = sideKey(match.id, side);
  const round = match.rounds.length - 1;
  const { prompt } = match.rounds[round];
  const settle = (result: Reply): void => {
    arena.set((s) => {
      const mine = s.matches[match.id]?.rounds[round];
      if (mine) mine.replies[side] = result;
    });
    typing.set((s) => void delete s.text[key]);
  };
  typing.set((s) => void (s.text[key] = ''));
  let text = '';
  try {
    const full = await brain.text({
      task: 'ailabs.arena',
      lane: 'live',
      system: '',
      bareSystem: SYSTEM,
      uninformed: true,
      effort: 'low',
      maxTokens: 3000,
      signal,
      history: match.rounds.slice(0, -1).flatMap((earlier) => [
        { role: 'user' as const, content: earlier.prompt },
        { role: 'assistant' as const, content: earlier.replies[side]?.text || '[no answer]' }
      ]),
      prompt: `<now>${new Date(clock.now()).toString()}</now>\n<you_play>${oneLine(model?.name ?? 'a small open model')} by ${labEntry(model?.labId ?? '')?.name ?? 'an unknown lab'}. ${model ? skill(model) : ''}</you_play>\n\n${prompt}`,
      onDelta: (delta) => {
        text += delta;
        typing.set((s) => void (s.text[key] = text));
      }
    });
    settle({ text: full.trim() });
  } catch (error) {
    settle({
      text: text.trim(),
      failed: error instanceof BrainError ? (TROUBLE[error.problem] ?? 'network') : 'network'
    });
    if (!(error instanceof BrainError)) throw error;
  }
}

async function answer(id: Id, sides?: number[]): Promise<void> {
  const match = arena.get().matches[id];
  if (!match || running.has(id)) return;
  const control = new AbortController();
  running.set(id, control);
  try {
    await Promise.allSettled(
      (sides ?? match.models.map((_, side) => side)).map((side) => reply(match, side, control.signal))
    );
  } finally {
    running.delete(id);
  }
}

export function begin(mode: Mode, prompt: string, chosen: string[] = []): Id {
  const id = newId('match');
  const models = mode === 'battle' ? drawPair() : chosen.slice(0, mode === 'direct' ? 1 : 2);
  arena.set((s) => {
    s.matches[id] = {
      id,
      mode,
      models,
      at: clock.now(),
      rounds: [{ prompt, replies: models.map(() => null) }]
    };
  });
  void answer(id);
  return id;
}

export function goOn(id: Id, prompt: string): void {
  if (running.has(id)) return;
  arena.set((s) => {
    const match = s.matches[id];
    match?.rounds.push({ prompt, replies: match.models.map(() => null) });
  });
  void answer(id);
}

/** Asks those again who gave no answer in the last round. */
export function retry(id: Id): void {
  const match = arena.get().matches[id];
  const last = match?.rounds.at(-1);
  if (!last) return;
  const missing = last.replies.flatMap((entry, side) => (!entry || entry.failed ? [side] : []));
  void answer(id, missing);
}
export const halt = (id: Id): void => running.get(id)?.abort();

/** One vote per comparison, and only on answers that are there. */
export function vote(id: Id, choice: Vote): boolean {
  const match = arena.get().matches[id];
  if (!match || match.vote || match.models.length < 2) return false;
  if (match.rounds.at(-1)?.replies.some((entry) => !entry || (entry.failed && !entry.text))) return false;
  arena.set((s) => {
    s.matches[id].vote = choice;
    s.matches[id].votedAt = clock.now();
  });
  return true;
}
export const isOpen = (match: Match): boolean => match.mode !== 'battle' || Boolean(match.vote);

export interface Tally {
  model: LabModel;
  wins: number;
  ties: number;
  losses: number;
}
/** How the models have done in the player's own votes, best first. */
export function ownTable(matches: Match[]): Tally[] {
  const table = new Map<string, Tally>();
  for (const match of matches) {
    if (!match.vote || match.vote === 'bad') continue;
    match.models.forEach((id, side) => {
      const model = modelById(id);
      if (!model) return;
      const row = table.get(id) ?? { model, wins: 0, ties: 0, losses: 0 };
      if (match.vote === 'tie') row.ties++;
      else if ((match.vote === 'left') === (side === 0)) row.wins++;
      else row.losses++;
      table.set(id, row);
    });
  }
  return [...table.values()].sort((a, b) => b.wins - b.losses - (a.wins - a.losses) || b.wins - a.wins);
}
