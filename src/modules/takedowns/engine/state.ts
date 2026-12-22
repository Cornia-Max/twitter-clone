import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import type { SitePage } from '@/contracts/sites';
import type { Id, Ms } from '@/contracts/common';
import type { Evidence, TakedownCase, TakedownEntry, TakedownStage } from '@/contracts/takedowns';

/** A copy somebody made of something the player published. The player has to find it. */
export interface Copy {
  id: Id;
  at: Ms;
  byId: Id;
  /** What was copied: its address and title. */
  of: { url: string; title: string; ref: string; platform: string };
  /** Where the copy is. */
  url: string;
  title: string;
  /** What the copier said to themselves about it. It is how they answer when somebody asks. */
  why: string;
  goneAt?: Ms;
}

export const takedowns = createSlice(
  'takedowns',
  () => ({
    /** Newest first. */
    cases: [] as TakedownCase[],
    evidence: [] as Evidence[],
    /** Versions of published things that were compared already: platform:ref to version. */
    looked: {} as Record<string, string>,
    copies: [] as Copy[],
    /** Picture address to hash; '' when it has none. */
    pictures: {} as Record<string, string>,
    /** Removals that stand against a login of the player, by platform. */
    strikes: [] as { platform: string; accountId: Id; caseId: Id; at: Ms }[],
    /** Pages of invented sites that their host switched off, as they were. */
    pages: {} as Record<string, SitePage>
  }),
  {
    compact: (s) => ({
      ...s,
      cases: [
        ...s.cases.slice(0, 160),
        ...s.cases.slice(160).filter((c) => c.playerIs && !isOver(c.stage))
      ].map((c, i) =>
        i < 60 ? c : { ...c, entries: c.entries.map((e) => ({ ...e, text: e.text && e.text.slice(0, 600) })) }
      ),
      evidence: s.evidence.slice(0, 120),
      copies: s.copies.slice(0, 80),
      looked: Object.fromEntries(Object.entries(s.looked).slice(-600)),
      pictures: Object.fromEntries(Object.entries(s.pictures).slice(-400))
    })
  }
);

const OVER: TakedownStage[] = ['restored', 'refused', 'withdrawn', 'settled', 'closed'];
export const isOver = (stage: TakedownStage): boolean => OVER.includes(stage);
/** The material is offline. */
export const isDown = (stage: TakedownStage): boolean =>
  stage === 'removed' || stage === 'countered' || stage === 'court';

export const allCases = (): TakedownCase[] => takedowns.get().cases;
export const caseById = (id: Id | undefined): TakedownCase | undefined =>
  id ? allCases().find((c) => c.id === id) : undefined;
export const useCases = (): TakedownCase[] => takedowns.use((s) => ({ cases: s.cases })).cases;
export const openCaseOn = (platform: string, ref: string): TakedownCase | undefined =>
  allCases().find((c) => c.platform === platform && c.material.ref === ref && !isOver(c.stage));

export function addCase(input: Omit<TakedownCase, 'id' | 'entries'>, entry: NewEntry): TakedownCase {
  const created: TakedownCase = { ...input, id: newId('td'), entries: [] };
  created.entries.push({ ...entry, id: newId('tde') });
  takedowns.set((s) => void s.cases.unshift(created));
  const stored = caseById(created.id) ?? created;
  bus.emit('takedown.changed', { case: stored });
  return stored;
}

export type NewEntry = Omit<TakedownEntry, 'id'>;

/** Changes a case, writes down what happened and tells everybody. Null when the case is gone. */
export function move(
  id: Id,
  patch: Partial<Omit<TakedownCase, 'id' | 'entries'>>,
  entry?: NewEntry
): TakedownCase | null {
  const before = caseById(id);
  if (!before) return null;
  const from = before.stage;
  takedowns.set((s) => {
    const target = s.cases.find((c) => c.id === id);
    if (!target) return;
    Object.assign(target, patch);
    if (patch.stage && isOver(patch.stage)) target.endedAt ??= entry?.at ?? clock.now();
    if (entry) target.entries.push({ ...entry, id: newId('tde') });
  });
  const after = caseById(id)!;
  bus.emit('takedown.changed', { case: after, from });
  return after;
}

/** Removals against one login that still count. Half a year without another one, and an old one is forgotten. */
export const strikesAgainst = (accountId: Id, now: Ms = clock.now()): number =>
  takedowns.get().strikes.filter((strike) => strike.accountId === accountId && now - strike.at < 180 * DAY)
    .length;
