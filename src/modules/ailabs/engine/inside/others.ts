import { clock, DAY, HOUR } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { headlines } from '@/world/headlines';
import { labEntry } from '../race/labs';
import { nameKey } from '../race/names';
import { liveModels } from '../race/state';
import type { Id, Ms } from '@/contracts/common';

/** What the others brought out, and what the press says is coming. Only from what exists: nothing here is guessed. */
export interface Rival {
  labId: Id;
  name: string;
  brand: string;
  out: { id: string; name: string; at: Ms; real: boolean; url: string }[];
  coming?: { title: string; url: string; real: boolean; at: Ms; source: string };
}

interface Item {
  title: string;
  url: string;
  source: string;
  at: Ms;
}
/** Real news of the day by lab, looked at while the page is open. */
export const press = createSlice(
  'ailabs_others',
  () => ({ byLab: {} as Record<Id, { at: Ms; items: Item[] }> }),
  { persist: false }
);

const AHEAD =
  /\b(plans?|planning|upcoming|expected|expects?|to (?:launch|release|unveil|debut)|will (?:launch|release|arrive)|set to|prepar\w+|soon|coming|teas\w+|rumou?r\w*|leak\w*|next[- ]gen\w*|roadmap|testing)\b/i;
/** Shares, courts and offices are not a line-up. */
const ABOUT =
  /\b(models?|gpt|gemini|claude|grok|llama|deepseek|kimi|qwen|mistral|glm|nemotron|assistant|chatbot|open[- ]weights?|open[- ]source)\b/i;

const newsOn = (query: string): string =>
  `https://www.google.com/search?tbm=nws&q=${encodeURIComponent(query)}`;

const LOOKED_AT = 7;
/** The labs that count today, the latest release first, without the player's own. */
export function rivalLabs(labId: Id): Id[] {
  const last = new Map<Id, Ms>();
  for (const model of liveModels())
    if (model.labId !== labId && model.releasedAt <= clock.now())
      last.set(model.labId, Math.max(last.get(model.labId) ?? 0, model.releasedAt));
  return [...last]
    .filter(([id]) => (labEntry(id)?.fame ?? 0) >= 0.45)
    .sort(([a], [b]) => (labEntry(b)?.fame ?? 0) - (labEntry(a)?.fame ?? 0))
    .slice(0, LOOKED_AT)
    .map(([id]) => id);
}

export async function lookAtPress(labId: Id): Promise<void> {
  await Promise.all(
    rivalLabs(labId).map(async (id) => {
      const known = press.get().byLab[id];
      if (known && clock.now() - known.at < 3 * HOUR) return;
      const name = labEntry(id)?.name ?? id;
      const items = await mirror.news({ query: `${name} new model release`, limit: 20 }).catch(() => []);
      press.set((s) => {
        s.byLab[id] = {
          at: clock.now(),
          items: items.map(({ title, url, source, publishedAt }) => ({ title, url, source, at: publishedAt }))
        };
      });
    })
  );
}

export function othersOf(labId: Id, now: Ms = clock.now()): Rival[] {
  const real = press.get().byLab;
  const models = liveModels();
  const world = headlines.get().items;
  return rivalLabs(labId).flatMap((id): Rival[] => {
    const lab = labEntry(id);
    if (!lab) return [];
    const items = real[id]?.items ?? [];
    const out = models
      .filter((model) => model.labId === id && model.releasedAt <= now && now - model.releasedAt < 120 * DAY)
      .sort((a, b) => b.releasedAt - a.releasedAt)
      .slice(0, 5)
      .map((model) => {
        const mirrored = model.provenance === 'mirrored';
        const told = mirrored
          ? items.find(({ title }) => nameKey(title).includes(nameKey(model.name)))
          : undefined;
        return {
          id: model.id,
          name: model.name,
          at: model.releasedAt,
          real: mirrored,
          url: told?.url ?? newsOn(`${lab.name} ${model.name}`)
        };
      });
    const word = lab.name.split(' ')[0].toLowerCase();
    const ours = world.find(
      (one) =>
        now - one.at < 45 * DAY &&
        one.at <= now &&
        one.kind !== 'model_release' &&
        one.tags.includes(id) &&
        AHEAD.test(one.title) &&
        ABOUT.test(one.title)
    );
    const theirs = items
      .filter(
        ({ title, at }) =>
          now - at < 45 * DAY &&
          at <= now &&
          title.toLowerCase().includes(word) &&
          AHEAD.test(title) &&
          ABOUT.test(title)
      )
      .sort((a, b) => b.at - a.at)[0];
    const coming =
      ours && (!theirs || ours.at > theirs.at)
        ? { title: ours.title, url: ours.url ?? newsOn(ours.title), real: false, at: ours.at, source: '' }
        : theirs && { ...theirs, real: true };
    return out.length || coming ? [{ labId: id, name: lab.name, brand: lab.brand, out, coming }] : [];
  });
}
