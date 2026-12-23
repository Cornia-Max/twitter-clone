import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { homeOf } from './cast';
import { caseOf, law } from './state';
import type {} from '@/contracts/events';
import type { Id, Ms } from '@/contracts/common';
import type { CaseEntry, CaseParty, Deadline, LegalCase, Side } from '@/contracts/law';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A date in a case has come. */
    'law.due': { caseId: Id; deadlineId: Id };
  }
}

/* The only place where a case changes. Everything here is bookkeeping: who decides what stands elsewhere. */

export const other = (side: Side): Side => (side === 'plaintiff' ? 'defendant' : 'plaintiff');
export const theirSide = (file: LegalCase): Side => other(file.playerIs);
export const opponentOf = (file: LegalCase): CaseParty => file[theirSide(file)];
export const partyOf = (file: LegalCase): CaseParty => file[file.playerIs];
export const isAuthority = (file: LegalCase): boolean => file.track === 'authority';
/** Whether outsiders can read it. */
export const isPublic = (file: LegalCase): boolean =>
  !!file.filedAt && file.track !== 'arbitration' && file.track !== 'authority';

export const openDeadlines = (file: LegalCase, side?: Side): Deadline[] =>
  file.deadlines
    .filter((d) => !d.metAt && !d.missedAt && (!side || d.side === side))
    .sort((a, b) => a.dueAt - b.dueAt);

/** What the player sees as "do this next". */
export function nextFor(file: LegalCase): LegalCase['next'] {
  if (file.stage === 'closed') return undefined;
  const mine = openDeadlines(file, file.playerIs).find(({ kind }) => kind !== 'appeal');
  const heard = file.entries.some(({ kind, at }) => kind === 'minutes' && at >= (file.hearingAt ?? 0));
  const hearing =
    file.hearingAt && !heard && file.stage !== 'judgment' && file.hearing?.mode !== 'papers'
      ? { what: 'Hearing', dueAt: file.hearingAt }
      : undefined;
  if (mine && (!hearing || mine.dueAt <= hearing.dueAt)) return { what: mine.what, dueAt: mine.dueAt };
  return hearing;
}

/** Changes a case and tells the world when something happened that others can notice. */
export function change(
  id: Id,
  recipe: (draft: LegalCase) => void,
  event: 'opened' | 'moved' | 'closed' | null = null
): LegalCase {
  law.set((s) => {
    const draft = s.cases[id];
    if (!draft) return;
    recipe(draft);
    draft.next = nextFor(draft);
  });
  const file = law.get().cases[id];
  if (file && event) bus.emit('case.changed', { case: file, event });
  return file;
}

export type NewEntry = Omit<CaseEntry, 'id' | 'number'> & {
  /** Between the parties only. */
  unfiled?: boolean;
};

/** Puts a paper into the file. Once a case is filed, everything that goes to the court gets the next number. */
export function enter(id: Id, { unfiled, ...entry }: NewEntry, event: 'moved' | null = 'moved'): CaseEntry {
  const full: CaseEntry = { ...entry, id: newId('doc') };
  change(
    id,
    (draft) => {
      if (draft.filedAt && !unfiled)
        full.number = draft.entries.reduce((most, { number = 0 }) => Math.max(most, number), 0) + 1;
      draft.entries.push(full);
    },
    event
  );
  return full;
}

export const dueKey = (deadlineId: Id): string => `law:due:${deadlineId}`;

export function setDeadline(id: Id, input: Omit<Deadline, 'id'>): Deadline {
  const deadline: Deadline = { ...input, id: newId('dl') };
  change(id, (draft) => void draft.deadlines.push(deadline));
  schedule(
    'law.due',
    { caseId: id, deadlineId: deadline.id },
    { at: deadline.dueAt, key: dueKey(deadline.id) }
  );
  return deadline;
}

/** Done in time: what would have followed does not. */
export function meet(
  id: Id,
  match: Partial<Pick<Deadline, 'kind' | 'side' | 'id' | 'entryId'>>,
  at: Ms = clock.now()
): boolean {
  const file = caseOf(id);
  if (!file) return false;
  const hits = openDeadlines(file).filter((d) =>
    Object.entries(match).every(([key, value]) => value === undefined || d[key as keyof Deadline] === value)
  );
  hits.forEach((d) => cancelTask(dueKey(d.id)));
  if (hits.length)
    change(id, (draft) => {
      for (const d of draft.deadlines) if (hits.some((h) => h.id === d.id)) d.metAt = at;
    });
  return hits.length > 0;
}

export function miss(id: Id, deadlineId: Id, at: Ms): void {
  change(id, (draft) => {
    const d = draft.deadlines.find((item) => item.id === deadlineId);
    if (d) d.missedAt = at;
  });
}

export function postpone(id: Id, deadlineId: Id, dueAt: Ms): void {
  const file = change(id, (draft) => {
    const d = draft.deadlines.find((item) => item.id === deadlineId);
    if (d) d.dueAt = dueAt;
  });
  if (file) schedule('law.due', { caseId: id, deadlineId }, { at: dueAt, key: dueKey(deadlineId) });
}

/** Nothing of this case comes due any more. */
export function dropDeadlines(id: Id, at: Ms, kinds?: Deadline['kind'][]): void {
  const file = caseOf(id);
  if (!file) return;
  const gone = openDeadlines(file).filter(({ kind }) => !kinds || kinds.includes(kind));
  gone.forEach((d) => cancelTask(dueKey(d.id)));
  if (gone.length)
    change(id, (draft) => {
      draft.deadlines = draft.deadlines.map((d) =>
        gone.some((g) => g.id === d.id) ? { ...d, metAt: at } : d
      );
    });
}

/** Whether the courts and offices where the player lives are shut all day: a weekend or a public holiday. */
export const isShut = (at: Ms, timeZone = homeOf().timezone): boolean =>
  /Sat|Sun/.test(new Date(at).toLocaleDateString('en-US', { weekday: 'short', timeZone })) ||
  !!tryService('calendar')?.holiday(homeOf().countryCode, at, timeZone);

/** Moves a date that falls on a weekend or a holiday to the next working day, as the rules of every court do. */
export function courtDay(at: Ms, hour = 17, timeZone = 'UTC'): Ms {
  const clockOnTheWall = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23'
  });
  const read = (time: Ms): Record<string, string> =>
    Object.fromEntries(clockOnTheWall.formatToParts(time).map(({ type, value }) => [type, value]));
  let day = at;
  while (isShut(day, timeZone)) day += DAY;
  const parts = read(day);
  const now = Number(parts.hour) + Number(parts.minute) / 60;
  return Math.floor((day + (hour - now) * HOUR) / MINUTE + 0.01) * MINUTE;
}
