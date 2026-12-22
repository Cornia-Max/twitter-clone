import { afterEach, describe, expect, it } from 'vitest';
import { clock, DAY, MINUTE, WEEK } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { actors } from '@/world/actors';
import { headlines } from '@/world/headlines';
import { announceTrouble, declareIncident, failuresIn, PAGES, startStatus, updateIncident } from '../status';
import { estimateAll, indexOf, scoreOn, shifted, testCurves, toIndex, toScale } from './capability';
import { afterVote, expected, margin, measured, ratingLine, votesAfter } from './elo';
import { apiId, isSideline, lineOf, nameKey, slugOf } from './names';
import { frontierPace, lineUp, nextCandidate, usualGap } from './pipeline';
import { leaderboard } from './board';
import { rivalsOf } from './newcomer';
import { capabilityOf, importanceOf } from './releases';
import { raceService } from './service';
import { allModels, changeModel, liveModels, race } from './state';
import type { AiBenchmarks, AiModelItem, ArenaBoard } from '@/contracts/mirror';
import type { LabModel } from '@/contracts/race';
import type { Headline } from '@/world/headlines';

const NOW = Date.UTC(2026, 11, 22);
const flat = (value: number): LabModel['capability'] => ({
  reasoning: value,
  coding: value,
  math: value,
  knowledge: value,
  writing: value,
  chat: value,
  safety: value,
  multilingual: value
});
const model = (
  id: string,
  index: number,
  daysAgo: number,
  price = 10,
  more: Partial<LabModel> = {}
): LabModel => ({
  id,
  labId: id.split('/')[0] === 'x-ai' ? 'xai' : id.split('/')[0],
  name: id.split('/')[1],
  releasedAt: NOW - daysAgo * DAY,
  capability: flat(toScale(index)),
  contextLength: 200_000,
  inputPerMUsd: price / 5,
  outputPerMUsd: price,
  openWeights: false,
  blurb: '',
  provenance: 'mirrored',
  ...more
});

afterEach(() => race.reset());

describe('ratings', () => {
  it('gives equal models even chances and 400 points a factor of ten', () => {
    expect(expected(1500, 1500)).toBe(0.5);
    expect(expected(1900, 1500)).toBeCloseTo(10 / 11, 6);
    expect(expected(1510, 1490) + expected(1490, 1510)).toBeCloseTo(1, 9);
  });

  it('moves less the more votes a rating rests on, and never backwards', () => {
    const early = afterVote(1500, 1500, 1, 20) - 1500;
    const late = afterVote(1500, 1500, 1, 20_000) - 1500;
    expect(early).toBeGreaterThan(late);
    expect(late).toBeGreaterThan(0);
    expect(afterVote(1500, 1500, 0.5, 100)).toBe(1500);
    expect(afterVote(1700, 1500, 0.5, 100)).toBeLessThan(1700);
  });

  it('shrinks the interval with the root of the votes, like the published list', () => {
    expect(margin(5008)).toBeCloseTo(10.8, 0);
    expect(margin(44_426)).toBeCloseTo(4, 0);
    expect(votesAfter(0, 500)).toBe(0);
    expect(votesAfter(20, 500)).toBeGreaterThan(votesAfter(10, 500));
  });

  it('settles on the real strength', () => {
    const off = (votes: number): number =>
      Array.from({ length: 60 }, (_, i) => Math.abs(measured(1500, votes, `m${i}`).rating - 1500)).reduce(
        (a, b) => a + b
      ) / 60;
    expect(off(60_000)).toBeLessThan(4);
    expect(off(700)).toBeGreaterThan(off(60_000));
    expect(measured(1500, 5000, 'a')).toEqual(measured(1500, 5000, 'a'));
  });

  it('is monotone in strength', () => {
    const line = ratingLine(Array.from({ length: 30 }, (_, i) => ({ index: 140 + i, rating: 1380 + i * 5 })));
    expect(line(170)).toBeGreaterThan(line(160));
    expect(ratingLine([])(170)).toBeGreaterThan(ratingLine([])(160));
  });
});

describe('capability', () => {
  const dice = rng('estimates');
  const items: AiModelItem[] = Array.from({ length: 40 }, (_, i) => ({
    id: `openai/m-${i}`,
    name: `M ${i}`,
    vendor: 'OpenAI',
    createdAt: NOW - (40 - i) * 15 * DAY,
    contextLength: 200_000,
    inputPerMUsd: 1,
    outputPerMUsd: 5 + (i % 5),
    description: '',
    modalities: ['text']
  }));
  const strength = (i: number): number => 120 + i;
  const percent = (index: number, hard: number): number =>
    Math.round(1000 / (1 + Math.exp(-(index - hard) / 12))) / 10;
  const tests: AiBenchmarks = {
    credit: { text: '', url: '', licence: '' },
    newestAt: NOW,
    benchmarks: [
      { id: 'gpqa-diamond', name: 'GPQA Diamond', about: 'x', unit: 'percent', models: 30 },
      { id: 'terminal-bench', name: 'Terminal Bench', unit: 'percent', models: 30 }
    ],
    models: items.slice(0, 34).map(({ name, createdAt }, i) => ({
      name,
      lab: 'OpenAI',
      releasedAt: createdAt,
      openWeights: false,
      index: { score: strength(i), low: strength(i) - 3, high: strength(i) + 3 },
      scores: {
        'gpqa-diamond': { score: percent(strength(i) + dice.gauss(0, 1), 130) },
        'terminal-bench': { score: percent(strength(i) + dice.gauss(0, 1), 145) }
      }
    }))
  };

  it('keeps the order of the measured ones and places the rest by age and price', () => {
    const found = estimateAll(items, tests, {});
    const at = (i: number): number => indexOf(found[`openai/m-${i}`].capability);
    expect(at(30)).toBeGreaterThan(at(20));
    expect(at(20)).toBeGreaterThan(at(5));
    expect(found['openai/m-39'].measured).toBe(false);
    expect(at(39)).toBeGreaterThan(at(25));
  });

  it('takes a variant for what it is a variant of', () => {
    const pro = { ...items[30], id: 'openai/m-30-pro', name: 'M 30 Pro', outputPerMUsd: 90 };
    const found = estimateAll([...items, pro], tests, {});
    const gap = indexOf(found[pro.id].capability) - indexOf(found['openai/m-30'].capability);
    expect(gap).toBeGreaterThan(0.5);
    expect(gap).toBeLessThan(3);
  });

  it('uses the Arena lists for how somebody writes', () => {
    const board = {
      rows: items
        .slice(0, 30)
        .map(({ name }, i) => ({ name, rating: 1300 + (i === 10 ? 400 : i * 5), votes: 9000 }))
    } as unknown as ArenaBoard;
    const found = estimateAll(items, tests, { creative_writing: board });
    expect(found['openai/m-10'].capability.writing).toBeGreaterThan(found['openai/m-12'].capability.writing);
    expect(found['openai/m-10'].capability.coding).toBeLessThan(found['openai/m-12'].capability.coding);
  });

  it('reads test scores off the same curve it learnt them from', () => {
    const [gpqa] = testCurves(tests);
    expect(gpqa.name).toBe('GPQA Diamond');
    expect(scoreOn(gpqa, 150)).toBeGreaterThan(scoreOn(gpqa, 130));
    expect(scoreOn(gpqa, 150)).toBeCloseTo(percent(150, 130), -1);
  });

  it('turns scores into points and back', () => {
    expect(toIndex(toScale(151))).toBeCloseTo(151, 0);
    expect(indexOf(shifted(flat(80), 3)) - indexOf(flat(80))).toBeCloseTo(3, 0);
  });
});

describe('names', () => {
  it('recognises a model however a source writes it', () => {
    expect(nameKey('Claude Opus 5.6 (Max)')).toBe(nameKey('claude-opus-5-6'));
    expect(slugOf('GPT-6.2 Astra')).toBe('gpt-6.2-astra');
    expect(apiId({ id: 'anthropic/claude-opus-5.6' })).toBe('claude-opus-5-6');
    expect(apiId({ id: 'openai/gpt-6.2-sol' })).toBe('gpt-6.2-sol');
    expect(lineOf('Claude Opus 5.6')).toEqual({ line: 'claude opus', version: 5.6 });
    expect(isSideline('google/nano-banana', 'Nano Banana 3')).toBe(true);
    expect(isSideline('anthropic/claude-opus-5.6', 'Claude Opus 5.6')).toBe(false);
  });
});

describe('what labs have ready next', () => {
  const field = [
    ...[10, 60, 105, 160, 220].map((days, i) => model(`openai/a${i}`, 172 - i * 3, days)),
    ...[20, 130, 260].map((days, i) => model(`cohere/c${i}`, 140 - i * 4, days)),
    ...Array.from({ length: 20 }, (_, i) => model(`x-ai/g${i}`, 170 - i * 1.6, 5 + i * 27))
  ];
  const pace = frontierPace(field, NOW);

  it('is the same however often one asks', () => {
    const ask = (): unknown => nextCandidate('openai', field, { from: NOW, pace });
    expect(ask()).toEqual(ask());
    expect(nextCandidate('openai', field, { from: NOW, pace, attempt: 1 })).not.toEqual(ask());
    expect(nextCandidate('nobody', field, { from: NOW, pace })).toBeNull();
  });

  it('takes weeks to months, never hours', () => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const next = nextCandidate('openai', field, { from: NOW, pace, attempt });
      const wait = ((next?.readyAt ?? 0) - NOW) / DAY;
      expect(wait).toBeGreaterThan(1);
      expect(wait).toBeLessThan(260);
    }
    expect(usualGap(field.filter(({ labId }) => labId === 'openai')) / DAY).toBeGreaterThan(30);
  });

  it('goes on with the newest of each line, not with a variant or something given up', () => {
    const own = [
      ['Grok 4.7', 90],
      ['Grok 4.6', 130],
      ['Grok 4.20', 260],
      ['Grok 4.20 Multi-Agent', 260],
      ['Grok Mini 4', 100],
      ['Grok Code 3', 500]
    ].map(([name, days], i) => model(`x-ai/${i}`, 170 - i * 4, days as number, 5, { name: name as string }));
    expect(lineUp(own).map(({ name }) => name)).toEqual(['Grok 4.7', 'Grok Mini 4']);
    expect(lineUp([own[5]])).toEqual([own[5]]);
    for (let attempt = 0; attempt < 40; attempt++)
      expect(['x-ai/0', 'x-ai/4']).toContain(
        nextCandidate('xai', own, { from: NOW, pace, attempt })?.basedOn
      );
  });

  it('moves the frontier at a sane pace, with flops and surprises', () => {
    expect(pace).toBeGreaterThanOrEqual(0.6);
    expect(pace).toBeLessThanOrEqual(2.6);
    const many = Array.from({ length: 300 }, (_, attempt) =>
      nextCandidate('openai', field, { from: NOW, pace, attempt })
    );
    const front = Math.max(...field.map(({ capability }) => indexOf(capability)));
    for (const next of many) {
      const base = field.find(({ id }) => id === next?.basedOn);
      expect(indexOf(base?.capability ?? flat(0)) + (next?.gain ?? 0)).toBeLessThan(front + 5.5);
    }
    const share = (luck: string): number => many.filter((next) => next?.luck === luck).length / many.length;
    expect(share('flop')).toBeGreaterThan(0.06);
    expect(share('flop')).toBeLessThan(0.22);
    expect(share('surprise')).toBeLessThan(0.13);
  });

  it('gives the finished model the strength it was planned with', () => {
    const next = nextCandidate('openai', field, { from: NOW, pace });
    const base = field.find(({ id }) => id === next?.basedOn);
    if (!next || !base) throw new Error('nothing planned');
    const gained = indexOf(capabilityOf(next, base)) - indexOf(base.capability);
    expect(Math.abs(gained - next.gain)).toBeLessThan(2.5);
  });

  it('is news in proportion to who ships and how far it goes', () => {
    const leap = importanceOf(model('openai/new', 178, 0), field);
    const crumb = importanceOf(model('cohere/new', 142, 0), field);
    expect(leap).toBeGreaterThan(0.6);
    expect(crumb).toBeLessThan(0.3);
  });
});

describe('the race', () => {
  it('keeps what changes about a model, and retired ones for the record', () => {
    race.set((s) => {
      s.real = [
        model('openai/big', 172, 10, 40),
        model('openai/small', 150, 10, 2),
        model('x-ai/mid', 160, 10, 9)
      ];
    });
    changeModel('openai/big', { retiredAt: NOW, at: NOW });
    expect(liveModels().map(({ id }) => id)).toEqual(['openai/small', 'x-ai/mid']);
    changeModel('x-ai/mid', { outputPerMUsd: 1, at: NOW });
    expect(raceService.model('x-ai/mid')?.outputPerMUsd).toBe(1);
    expect(allModels()).toHaveLength(3);
  });

  it('lists published ratings as they are and adds releases of this world once they have votes', () => {
    const real = Array.from({ length: 20 }, (_, i) => model(`openai/r${i}`, 170 - i, 30));
    race.set((s) => {
      s.real = real;
      s.arena = {
        perDay: 500,
        credit: null,
        points: real.map(({ id }, i) => ({
          id,
          rating: 1540 - i * 5,
          low: 1535 - i * 5,
          high: 1545 - i * 5,
          votes: 9000
        }))
      };
      s.sims = [
        { ...model('x-ai/new', 176, 0), provenance: 'simulated', releasedAt: Date.now() - 30 * DAY },
        { ...model('x-ai/today', 176, 0), provenance: 'simulated', releasedAt: Date.now() }
      ];
    });
    const list = leaderboard();
    expect(list.find((entry) => entry.model.id === 'openai/r3')?.elo).toBe(1525);
    expect(list.some((entry) => entry.model.id === 'x-ai/today')).toBe(false);
    expect(list.findIndex((entry) => entry.model.id === 'x-ai/new')).toBeLessThan(4);
    expect(list.map(({ rank }) => rank)).toEqual(list.map((_, i) => i + 1));
  });
});

describe('failures', () => {
  it('happen now and then, last minutes to hours, and are the same for everyone', () => {
    const page = PAGES[0];
    const weeks = Array.from({ length: 200 }, (_, i) => failuresIn(page, 2900 + i)).flat();
    expect(weeks.length / 200).toBeGreaterThan(page.perWeek * 0.75);
    expect(weeks.length / 200).toBeLessThan(page.perWeek * 1.25);
    expect(weeks.filter(({ impact }) => impact === 'critical').length / weeks.length).toBeLessThan(0.08);
    for (const { from, to } of weeks) expect(to - from).toBeLessThan(WEEK / 7);
    expect(failuresIn(page, 2950)).toEqual(failuresIn(page, 2950));
  });

  it('are told once, and the news says when one is over', () => {
    startStatus();
    const host = 'status.openai.com';
    const id = declareIncident(host, {
      title: 'ChatGPT is unavailable',
      impact: 'critical',
      components: ['ChatGPT'],
      text: 'We are looking into it.'
    });
    const start = clock.now();
    const told = (): string[] =>
      headlines
        .get()
        .items.filter(({ kind }) => kind === 'outage')
        .map(({ title, facts }) => `${title}. ${facts}`);
    announceTrouble(start + 20 * MINUTE);
    expect(told()).toEqual([expect.stringContaining('it was still going on.')]);
    updateIncident(id!, 'resolved', 'Fixed.');
    announceTrouble(start + 60 * MINUTE);
    announceTrouble(start + 90 * MINUTE);
    expect(told()).toEqual([
      expect.stringMatching(/^OpenAI works again after.*It was resolved after/),
      expect.stringMatching(/^ChatGPT is unavailable, now resolved.*It was resolved after/)
    ]);
  });
});

describe('the player as a competitor', () => {
  const news = (facts: string, importance: number): Headline => ({
    id: 'n',
    at: NOW,
    title: 'Mangrove releases a speech model',
    facts,
    kind: 'model_release',
    about: 'player',
    importance,
    tags: ['ai']
  });
  it('is noticed by those it beats, and hardly ever by anybody when it is small', () => {
    const dice = rng(7);
    const times = (headline: Headline): string[][] =>
      Array.from({ length: 200 }, () => rivalsOf(headline, dice).map(({ id }) => id));
    const big = times(news('It is better than the speech model of OpenAI.', 0.4));
    expect(big.filter((ids) => ids.includes('openai')).length).toBeGreaterThan(180);
    expect(Math.max(...big.map((ids) => ids.length))).toBeLessThanOrEqual(3);
    const small = times(news('Files: 3.', 0.02));
    expect(small.filter((ids) => ids.length > 0).length).toBeLessThan(30);
  });
  it('is not what a lab has to say about itself', () => {
    actors.set(
      (s) => void (s.byId.x_mistralai = { ...s.byId.player, id: 'x_mistralai', name: 'Mistral AI' })
    );
    expect(rivalsOf({ ...news('Ahead of OpenAI.', 1), actorId: 'x_mistralai' }, rng(7))).toEqual([]);
  });
  it('is no business of theirs outside of their field', () => {
    expect(
      rivalsOf({ ...news('Google Maps shows it.', 0.5), title: 'A bakery opens', tags: ['food'] })
    ).toEqual([]);
  });
});
