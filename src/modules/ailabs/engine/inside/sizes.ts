import { DAY } from '@/kernel/clock';
import { liveModels } from '../race/state';
import { nameProblem } from './launch';
import type { Id } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';

/* The sizes a lab sells today, and what the next one of each would be called: read off its own list of models. */

/** A purpose to tap. */
export interface Start {
  id: string;
  label: string;
  purpose: string;
  /** The model of the lab it would stand next to. */
  next: LabModel;
  inputPerMUsd: number;
  outputPerMUsd: number;
  /** The word a name gets, 'Law'. */
  word?: string;
  /** What a size of the lab would be called next, likeliest first. Empty for a trade. */
  names: string[];
}

const SMALL = /^(flash|flashx|lite|mini|small|nano|air|haiku|turbo|micro|luna|lightning|edge|fast)$/i;
const BIG = /^(pro|max|ultra|prime|plus|large|heavy)$/i;
/** Made for one kind of work: neither a size nor a name to go on with. */
const TRADE = /\b(code|coder|codestral|devstral|math|search|research|reasoning|guard|tars)\b/i;
/** What a listing says about one edition of a model, and nobody carries on into the next name. */
const EDITION = /^(exp|experimental|preview|instruct|it|vision|vl|multi-agent|terminus|open|beta|latest)$/i;

/** 'DeepSeek V4 Pro 0813' → 'DeepSeek V4 Pro', 'Qwen4 35B A3B' → 'Qwen4', 'Command R (08-2024)' → 'Command R'. */
export function plainName(name: string): string {
  const words = name
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/-(?=\d+(?:\.\d+)?B\b)/g, ' ')
    .trim()
    .split(/\s+/);
  return words
    .filter(
      (word, i) =>
        i === 0 || !(EDITION.test(word) || /^\d{4}$/.test(word) || /^A?\d+(\.\d+)?[BT]$/i.test(word))
    )
    .join(' ');
}

interface Named {
  model: LabModel;
  /** 'GPT-', '6.3', ' Astra' */
  before: string;
  version: string;
  after: string;
}
function parse(model: LabModel): Named {
  const name = plainName(model.name);
  const found = /\d{1,2}(?:\.\d{1,2})?(?![\d.]|[a-z])/i.exec(name);
  if (!found) return { model, before: name, version: '', after: '' };
  return {
    model,
    before: name.slice(0, found.index),
    version: found[0],
    after: name.slice(found.index + found[0].length)
  };
}
/** As the labs count: 'Grok 4.7' came after 'Grok 4.20'. */
const value = ({ version }: Pick<Named, 'version'>): number => Number(version) || 0;
const familyOf = (name: string): string => name.split(/[\s-]|(?<=[a-z])(?=\d)/i)[0].toLowerCase();
const lastWord = (text: string): string => text.split(/[\s-]+/).at(-1) ?? '';
const sizeWord = (one: Named): string => lastWord(one.after || one.before);

/** 'Grok 4.7', 'DeepSeek V4.1': the name of the family and a number, without a size. */
const isBase = ({ before, after }: Named): boolean => !after && /^\S+(\s[A-Z])?\s?$/i.test(before);

/** One entry for every line the lab keeps up, by its highest version, dearest first. */
function linesOf(own: LabModel[]): Named[] {
  const newest = own[0];
  if (!newest) return [];
  const all = own
    .filter(({ name, provenance }) => !TRADE.test(name) && (provenance === 'mirrored' || /\d/.test(name)))
    .map(parse);
  const lines = new Map<string, Named>();
  for (const one of all) {
    const key = `${one.before} ${one.after}`
      .toLowerCase()
      .split(/[\s-]+/)
      .filter(Boolean)
      .join(' ');
    const known = lines.get(key);
    if (!known || value(one) > value(known)) lines.set(key, one);
  }
  const young = [...lines.values()].filter(({ model }) => newest.releasedAt - model.releasedAt < 200 * DAY);
  const list = young.length ? young : all.slice(0, 1);
  // A side family with names of its own, such as the small open ones, has its own numbers.
  const main = list.filter(({ model }) => familyOf(model.name) === familyOf(list[0].model.name));
  const top = Math.max(...main.map(value));
  const kept = main
    // The large one of the generation before: 'GPT-5.6 Pro' has had its day since there are ones of GPT-6.
    .filter(
      (one) =>
        !BIG.test(lastWord(one.after)) ||
        !main.some(
          (other) => other.before === one.before && Math.floor(value(other)) > Math.floor(value(one))
        )
    )
    // 'Kimi K3' is what 'Kimi K3.1 Pro' has overtaken. A smaller sister does not overtake it.
    .filter(
      (one) =>
        one.after ||
        !main.some(
          (other) =>
            other.after &&
            value(other) > value(one) &&
            !SMALL.test(lastWord(other.after)) &&
            other.before.trim() === one.before.trim()
        )
    )
    // 'GPT-6.2 Astra Pro' next to 'GPT-6.3 Astra' is the same model with more time to think.
    .filter(
      (one) =>
        !(
          BIG.test(lastWord(one.after)) &&
          main.some(
            (other) =>
              other !== one &&
              value(other) >= value(one) &&
              other.before === one.before &&
              one.after.startsWith(other.after) &&
              other.after !== one.after &&
              other.after
          )
        )
    );
  return (kept.length ? kept : main).toSorted(
    (a, b) =>
      b.model.outputPerMUsd - a.model.outputPerMUsd || Number(value(b) === top) - Number(value(a) === top)
  );
}

/** The versions that come next for a line. One that lags behind its sisters goes to where they are. */
function versionsAfter(one: Named, all: Named[]): string[] {
  const steps = (version: number): string[] => {
    const whole = Math.floor(version);
    const part = Math.round((version - whole) * 10);
    return [part + 1, 10, part + 2].flatMap((next) =>
      next === 10 ? [String(whole + 1)] : next < 10 ? [`${whole}.${next}`] : []
    );
  };
  // Only where one number stands for the whole generation: 'GPT-6.3 Astra', not 'Claude Haiku 5.5'.
  const ahead = one.after
    ? all.filter((other) => other.before === one.before && value(other) > value(one))
    : [];
  const top = ahead.toSorted((a, b) => value(b) - value(a))[0]?.version;
  return top ? [top, ...steps(Number(top))] : steps(value(one));
}

/** `other`: another ending than the line has, for a size the lab does not have yet. */
function namesAfter(one: Named, all: Named[], other?: string): string[] {
  const tail = other ?? one.after;
  const { before, version } = one;
  if (version) return versionsAfter(one, all).map((next) => `${before}${next}${tail}`);
  // 'Command A+' is followed by a 'Command B'.
  const letter = /^(.*\s)([A-Y])\+?$/.exec(before);
  if (letter) {
    const next = `${letter[1]}${String.fromCharCode(letter[2].charCodeAt(0) + 1)}`;
    return tail ? [`${next}${tail}`, `${before}${tail}`] : [next, `${next}+`];
  }
  // 'Sonar Pro' without its size is 'Sonar'.
  const plain =
    other === undefined || !BIG.test(lastWord(before)) ? before : before.replace(/[\s-]+\S+$/, '');
  const decimals = all.some((other) => other.version.includes('.'));
  return (decimals ? ['1.1', '2', '1.2'] : ['2', '3']).map((next) => `${plain} ${next}${tail}`);
}

const nice = (usd: number): number => Number(usd.toPrecision(2));

export function startsOf(labId: Id): Start[] {
  const own = liveModels()
    .filter((model) => model.labId === labId)
    .toSorted((a, b) => b.releasedAt - a.releasedAt);
  const lines = linesOf(own);
  if (!lines.length) return [];
  /** How this lab itself calls its smaller and its larger ones. */
  const usual = (which: RegExp, other: string): string =>
    own.flatMap(({ name }) => plainName(name).split(/[\s-]+/)).find((word) => which.test(word)) ?? other;
  type Size = Pick<Start, 'next' | 'inputPerMUsd' | 'outputPerMUsd' | 'names'>;
  const as = (one: Named): Size => ({
    next: one.model,
    inputPerMUsd: one.model.inputPerMUsd,
    outputPerMUsd: one.model.outputPerMUsd,
    names: namesAfter(one, lines)
  });
  /** A size it does not have yet, next to one that it has. */
  const beside = (one: Named, word: string, times: number): Size => ({
    next: one.model,
    inputPerMUsd: nice(one.model.inputPerMUsd * times),
    outputPerMUsd: nice(one.model.outputPerMUsd * times),
    names: namesAfter(one, lines, word && ` ${word}`)
  });
  const [first] = lines;
  const last = lines.findLast((one) => SMALL.test(sizeWord(one))) ?? lines[lines.length - 1];
  const bigger = (one: Named): Size => beside(one, usual(BIG, 'Pro'), 2);
  const smaller = (one: Named): Size => beside(one, usual(SMALL, 'Mini'), 0.25);
  let big: Size;
  let middle: Size;
  let small: Size;
  if (lines.length > 2) {
    const between = lines.filter((one) => one !== first && one !== last);
    [big, middle, small] = [as(first), as(between[Math.floor((between.length - 1) / 2)]), as(last)];
  } else if (lines.length === 2) {
    const other = last === first ? lines[1] : first;
    if (isBase(other)) [big, middle, small] = [bigger(other), as(other), as(last)];
    else [big, middle, small] = [as(other), other.after ? beside(other, '', 0.5) : as(other), as(last)];
  } else if (BIG.test(sizeWord(first)))
    [big, middle, small] = [as(first), beside(first, '', 0.5), smaller(first)];
  else if (SMALL.test(sizeWord(first)))
    [big, middle, small] = [bigger(first), beside(first, '', 2), as(first)];
  else [big, middle, small] = [bigger(first), as(first), smaller(first)];
  const trade = { names: [] };
  return [
    {
      id: 'big',
      label: 'The big one',
      purpose: 'Hard work that takes long: research, large code bases, plans with many steps.',
      ...big
    },
    {
      id: 'everyday',
      label: 'The everyday one',
      purpose: 'Everyday work for everybody: writing, questions, code, tables.',
      ...middle
    },
    {
      id: 'small',
      label: 'The fast, cheap one',
      purpose: 'Short answers at once, for apps that ask it thousands of small things.',
      ...small
    },
    {
      id: 'law',
      label: 'For lawyers',
      purpose: 'Contracts, case files and letters for law firms, with a source for every claim.',
      ...middle,
      ...trade,
      word: 'Law'
    },
    {
      id: 'medicine',
      label: 'For doctors',
      purpose: 'Doctors’ letters, findings and guidelines, for clinics and practices.',
      ...middle,
      ...trade,
      word: 'Med'
    },
    {
      id: 'phone',
      label: 'On the phone',
      purpose: 'Runs on a phone without a network: messages, notes, translations.',
      ...small,
      ...trade,
      word: 'Edge'
    }
  ];
}

/** 'Claude Opus 5.6' → 'Claude Opus 5.7' and 'Claude Opus 6'; for a trade 'Claude Law' and 'Claude Opus 5.6 Law'. */
export function namesFor(labId: Id, { next, word, names }: Start, about?: string): string[] {
  const plain = plainName(next.name);
  // 'Qwen4 Max' belongs to 'Qwen'.
  const family = plain.split(/[\s-]/)[0].replace(/(?<=[a-z])\d.*$/i, '');
  const list = word
    ? [
        // A second one only makes sense after the first.
        `${family} ${word}${nameProblem(`${family} ${word}`, labId, about) ? ' 2' : ''}`,
        `${plain} ${word}`,
        `${family} for ${word === 'Edge' ? 'Phones' : word === 'Med' ? 'Medicine' : word}`
      ]
    : names;
  return [...new Set(list)].filter((name) => !nameProblem(name, labId, about)).slice(0, 3);
}
