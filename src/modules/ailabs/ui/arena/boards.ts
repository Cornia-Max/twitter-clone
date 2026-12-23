import { useEffect, useState } from 'react';
import { mirror } from '@/mirror';
import { useNow } from '@/kernel/clock';
import { ENOUGH_VOTES, onArena, placeOf } from '../../engine/race/board';
import { LICENSES } from '../../engine/inside/open';
import { nameKey } from '../../engine/race/names';
import { allModels, race } from '../../engine/race/state';
import { newsAbout } from '../../engine/race/artificial-analysis';
import { tests } from '../../engine/tests/state';
import { FIRM_AFTER } from '../../engine/tests/when';
import type { ArenaBoard, ArenaBoardId, DataCredit } from '@/contracts/mirror';
import type { LabModel } from '@/contracts/race';

export const BOARDS: { id: ArenaBoardId; name: string; text: string }[] = [
  { id: 'text', name: 'Text', text: 'Answers to anything people type' },
  { id: 'webdev', name: 'WebDev', text: 'Web pages and apps built from a prompt' },
  { id: 'vision', name: 'Vision', text: 'Questions about pictures' },
  { id: 'agent', name: 'Agent', text: 'Tasks of many steps' },
  { id: 'search', name: 'Search', text: 'Questions that need the web' },
  { id: 'document', name: 'Document', text: 'Questions about files' },
  { id: 'text_to_image', name: 'Text-to-Image', text: 'Pictures from a description' },
  { id: 'image_edit', name: 'Image Edit', text: 'Changes to a picture' },
  { id: 'text_to_video', name: 'Text-to-Video', text: 'Videos from a description' },
  { id: 'image_to_video', name: 'Image-to-Video', text: 'Videos from a picture' }
];
export const boardId = (name: string): ArenaBoardId | undefined =>
  BOARDS.find(({ id }) => id === name || id.replace(/_/g, '-') === name)?.id;

export interface Row {
  key: string;
  name: string;
  lab: string;
  licence: string;
  rating: number;
  low: number;
  high: number;
  votes: number;
  rank: number;
  /** Set for models that exist in this world alone. */
  sim?: LabModel;
  /** Too few votes so far to rely on its place. */
  preliminary?: boolean;
  /** What its maker says about it. */
  url?: string;
}

/** Categories of the text board in which this world's own models are voted on as well. */
const OWN = { overall: 'overall', coding: 'coding', math: 'math', creative_writing: 'writing' } as const;

export function useBoard(
  board: ArenaBoardId,
  category = 'overall'
): {
  rows: Row[];
  credit?: DataCredit;
  publishedAt?: number;
  categories: string[];
  state: 'loading' | 'ready' | 'offline';
} {
  const [loaded, setLoaded] = useState<{ key: string; data: ArenaBoard | null }>();
  const now = useNow(60_000);
  const { sims } = race.use((s) => ({ sims: s.sims, changes: s.changes }));
  tests.use((s) => ({ found: s.found, due: s.due }));
  const key = `${board}/${category}`;
  useEffect(() => {
    let alive = true;
    void mirror
      .arena(board, category)
      .catch(() => null)
      .then((data) => alive && setLoaded({ key, data }));
    return () => {
      alive = false;
    };
  }, [board, category, key]);
  if (loaded?.key !== key) return { rows: [], categories: [], state: 'loading' };
  const { data } = loaded;
  const mine = board === 'text' ? OWN[category as keyof typeof OWN] : undefined;
  // The published list cannot know whose weights were given away in this world.
  const termsOf = (name: string): string | undefined => {
    const key = nameKey(name.replace(/-?20\d{6}.*$/, ''));
    const opened = allModels().find((model) => model.license && nameKey(model.name) === key);
    return opened?.license && LICENSES[opened.license].name;
  };
  const own: Omit<Row, 'rank'>[] = mine
    ? sims
        .filter((model) => !model.retiredAt && onArena(model))
        .map((model) => placeOf(model, mine, now))
        .filter(({ votes }) => votes >= ENOUGH_VOTES * (mine === 'overall' ? 1 : 0.3))
        .map(({ model, elo, low, high, votes }) => ({
          key: model.id,
          name: model.name,
          lab: model.labId,
          licence: termsOf(model.name) ?? (model.openWeights ? 'Open weights' : 'Proprietary'),
          rating: elo,
          low,
          high,
          votes,
          sim: model,
          preliminary: now - model.releasedAt < FIRM_AFTER,
          url: newsAbout(model)
        }))
    : [];
  const all: Omit<Row, 'rank'>[] = [
    ...(data?.rows ?? []).map((row) => ({
      ...row,
      licence: termsOf(row.name) ?? row.licence,
      key: `${row.name}${row.rank}`
    })),
    ...own
  ].sort((a, b) => b.rating - a.rating);
  return {
    // As Arena counts: one more than the number of models that are better beyond doubt. Few votes leave everything in
    // doubt, so a preliminary rating would come first almost always: it gets the place its points give it.
    rows: all.map((row) => ({
      ...row,
      rank:
        1 + all.filter((other) => (row.preliminary ? other.rating > row.rating : other.low > row.high)).length
    })),
    credit: data?.credit,
    publishedAt: data?.publishedAt,
    categories: data?.categories ?? [],
    state: data ? 'ready' : 'offline'
  };
}
