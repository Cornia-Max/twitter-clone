import { contributeKnowledge } from '@/brain/knowledge';
import { oneLine } from '@/brain/quote';
import { HOUR, MINUTE } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { foundBy } from '../tests/state';
import { LABS } from './labs';
import { lineOf, nameKey } from './names';
import { dollars } from './price';
import { allModels } from './state';
import type { LabModel } from '@/contracts/race';

const MOST_MODELS = 6;
const MOST_LABS = 3;

const month = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const contextOf = (tokens: number): string =>
  tokens >= 950_000 ? `${Number((tokens / 1e6).toFixed(1))}M` : `${Math.round(tokens / 1000)}K`;
const plain = (text: string): string =>
  oneLine(text)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim();

function firstSentences(text: string, room = 230): string {
  const line = plain(text);
  if (line.length <= room) return line;
  const cut = line.slice(0, room);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
  return end > 60 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** One letter wrong, missing, too many, or two swapped: 'mytos', 'myhos', 'sonet', 'gemnii'. */
export function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const restA = a.slice(i);
  const restB = b.slice(i);
  return (
    restA.slice(1) === restB.slice(1) ||
    restA.slice(1) === restB ||
    restA === restB.slice(1) ||
    (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2))
  );
}

/** Words that say which size or edition it is, not which family. */
const EDITION =
  /^(pro|max|mini|nano|lite|flash|fast|preview|instruct|chat|code|coder|codex|plus|large|small|medium|ultra|turbo|thinking|reasoning|base|open|latest|air|next|edge|deep|research|build|agent|multi)$/;
/** Families called like something people also say every day: only with their maker or a version beside them. */
const EVERYDAY =
  /^(command|nova|phi|palm|solar|step|seed|sonar|granite|hermes|arctic|mercury|opus|fable|spark|aurora|horizon)$/;
/** These stand beside a whole number in every script and every list: 'seed 0', 'step 2'. Theirs has a point in it. */
const COUNTED = /^(command|step|seed)$/;

interface Line {
  /** What gives it away: 'mythos' of 'claude mythos', 'gpt' of 'gpt'. */
  key: string;
  models: LabModel[];
}

let cached: { from: LabModel[]; lines: Line[] } | undefined;
/** Every family there is, newest model first. */
function linesOf(models: LabModel[]): Line[] {
  if (cached?.from === models) return cached.lines;
  const byKey = new Map<string, LabModel[]>();
  for (const model of models) {
    const key = lineOf(model.name)
      .line.split(' ')
      .filter((word) => word.length > 2 && !EDITION.test(word))
      .at(-1);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), model]);
  }
  const lines = [...byKey].map(([key, found]) => ({
    key,
    models: found.toSorted((a, b) => b.releasedAt - a.releasedAt)
  }));
  cached = { from: models, lines };
  return lines;
}

const NAMES = LABS.map(({ id, name, domain, chatHost, xHandle }) => ({
  id,
  names: [name, domain, chatHost, xHandle].flatMap((one) => (one ? [one.toLowerCase()] : []))
}));

/** Which models and makers a text is about, also when their names are misspelled. */
export function mentioned(text: string, models: LabModel[]): { models: LabModel[]; labs: string[] } {
  const low = text.toLowerCase();
  const words = low.match(/[a-z]{3,}|\d{1,2}(?:\.\d{1,2})?/g) ?? [];
  const spoken = new Set(words);
  const makers = NAMES.filter(({ names }) =>
    names.some((name) => (/\W/.test(name) ? low.includes(name) : spoken.has(name)))
  ).map(({ id }) => id);
  const found: { model: LabModel; exact: boolean; at: number }[] = [];
  for (const { key, models: family } of linesOf(models)) {
    let at = -1;
    const versions = new Set<number>();
    words.forEach((word, i) => {
      if (!near(word, key)) return;
      const version = words
        .slice(i + 1, i + 3)
        .find((next) => (COUNTED.test(key) ? /^\d+\.\d/ : /^\d/).test(next));
      const known = version !== undefined || makers.includes(family[0].labId) || spoken.has('claude');
      if (EVERYDAY.test(key) && !known) return;
      at = i;
      if (version) versions.add(Number(version));
    });
    if (at < 0) continue;
    const exact = family.filter(({ name }) => versions.has(lineOf(name).version)).slice(0, 4);
    const others = family.filter((model) => !exact.includes(model)).slice(0, exact.length ? 2 : 3);
    found.push(
      ...exact.map((model) => ({ model, exact: true, at })),
      ...others.map((model) => ({ model, exact: false, at }))
    );
  }
  // Named with its version first, then what was said last.
  const wanted = found
    .toSorted((a, b) => Number(b.exact) - Number(a.exact) || b.at - a.at)
    .slice(0, MOST_MODELS)
    .map(({ model }) => model);
  return {
    models: wanted,
    labs: [...new Set([...wanted.map(({ labId }) => labId), ...makers])].slice(0, MOST_LABS)
  };
}

const makerOf = (labId: string): string => LABS.find(({ id }) => id === labId)?.name ?? labId;

function about(model: LabModel): string {
  const facts = [
    `${plain(model.name)} (${makerOf(model.labId)}): out since ${month(model.releasedAt)}`,
    `${dollars(model.inputPerMUsd)} in and ${dollars(model.outputPerMUsd)} out per million tokens`,
    model.contextLength >= 1000 && `${contextOf(model.contextLength)} tokens of context`,
    model.openWeights && 'open weights',
    model.retiredAt && `switched off in ${month(model.retiredAt)}`
  ].filter(Boolean);
  return `- ${facts.join(', ')}. ${firstSentences(model.blurb)}`.trim();
}

/** What a maker sells today, newest first, so nobody denies a sibling either. */
function lineUp(labId: string, models: LabModel[]): string {
  const own = new Map<string, LabModel>();
  for (const model of models
    .filter((one) => one.labId === labId && !one.retiredAt)
    .toSorted((a, b) => b.releasedAt - a.releasedAt))
    if (!own.has(nameKey(model.name))) own.set(nameKey(model.name), model);
  const list = [...own.values()]
    .slice(0, 9)
    .map(({ name, releasedAt }) => `${plain(name)} (${month(releasedAt)})`);
  return list.length ? `- ${makerOf(labId)}'s models today, newest first: ${list.join(', ')}.` : '';
}

/* The leaderboard everybody quotes, as it stands on its own page in this phone. The mirror keeps it, nothing is saved. */
let board: { name: string; index: number }[] = [];
let askedAt = 0;
export function readBoard(): void {
  if (Date.now() - askedAt < (board.length ? 12 * HOUR : 5 * MINUTE)) return;
  askedAt = Date.now();
  void mirror
    .aiIndex?.()
    .then((found) => void (board = found?.models ?? board))
    .catch(() => {});
}

const COMPARES =
  /\b(benchmarks?|leaderboards?|rank(?:s|ed|ing|ings)?|scor(?:e|es|ed|ing)|smart(?:er|est)|best|better|strong(?:er|est)|top|vs|versus|compar\w+|artificial ?analysis|intelligence index|sota|ahead)\b/i;

/** The published figures. A model of this world has one when the site has tested it here. */
export function leaderboardLines(wanted: LabModel[], models: LabModel[], real = board): string {
  if (!real.length) return '';
  const own = models.flatMap((model) => {
    const index = model.provenance === 'simulated' ? foundBy(model.id, 'aa')?.index : undefined;
    return index === undefined || model.retiredAt
      ? []
      : [{ name: plain(model.name), index: Math.round(index) }];
  });
  const all = [...real, ...own].sort((a, b) => b.index - a.index);
  const top = all.slice(0, 10);
  const named = wanted.flatMap(({ name }) => all.find((one) => nameKey(one.name) === nameKey(name)) ?? []);
  const list = [...top, ...named.filter((one) => !top.includes(one))];
  return `- Artificial Analysis Intelligence Index today (0 to 100, artificialanalysis.ai/leaderboards/models): ${[...new Set(list)].map(({ name, index }) => `${name} ${index}`).join(', ')}. Who is asked for scores names these; a model that is not listed has none there.`;
}

/** What somebody has to know who talks about AI models. '' when the text is about something else. */
export function knownModels(text: string, models = allModels()): string {
  const { models: wanted, labs } = mentioned(text, models);
  const compares =
    (wanted.length || labs.length || /\b(ai|llms?) models?\b/i.test(text)) && COMPARES.test(text);
  if (compares) readBoard();
  return [
    ...wanted.map(about),
    ...labs.map((labId) => lineUp(labId, models)),
    compares && leaderboardLines(wanted, models)
  ]
    .filter(Boolean)
    .join('\n');
}

export const startKnowledge = (): void => {
  contributeKnowledge('ai_models', knownModels);
  // Who is asked first already knows it. Not in the first moments: the phone has more urgent things to load.
  if (typeof window !== 'undefined') setTimeout(readBoard, 25_000);
};
