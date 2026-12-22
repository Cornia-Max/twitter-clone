import { numberAt, type Entry, type Sources } from './sources';

/** What the page's script knows about the models of its charts. */
export type Lists = Partial<Record<keyof Sources, List>>;
export interface List {
  labs: [name: string, logo: string][];
  models: Listed[];
}
/** The last two are 1 for yes: whether it is one of the usual choice, and whether it takes the switch of its charts. */
export type Listed = [model: string, name: string, lab: number, isUsual: number, isExtra: number];

const scoreOf = ({ record }: Entry): number =>
  numberAt(record, 'score') ?? numberAt(record, 'indexScore') ?? numberAt(record, 'intelligenceIndex') ?? -1;

/** Lab by lab, the one with the best model first. */
export function listOf(entries: Entry[]): List {
  const sorted = [...entries].sort((a, b) => scoreOf(b) - scoreOf(a));
  const labs = new Map<string, string>();
  for (const { lab, logos } of sorted) if (!labs.has(lab)) labs.set(lab, logos[1] ?? logos[0]);
  const places = [...labs.keys()];
  const models = sorted.map(({ model, fullName, lab, hidden, extra }): Listed => [
    model,
    fullName,
    places.indexOf(lab),
    hidden ? 0 : 1,
    extra ? 1 : 0
  ]);
  return { labs: [...labs], models: models.sort((a, b) => a[2] - b[2]) };
}
