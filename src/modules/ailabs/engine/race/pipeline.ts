import { DAY } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { indexOf } from './capability';
import { lineOf } from './names';
import type { Id, Ms } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';

/**
 * When a lab has something ready, and how good it turned out. Training runs do not follow anybody's wishes: they take the
 * time this lab usually takes, sometimes fail, sometimes surprise. Whether, when and how it is released is up to the lab.
 */

export interface Candidate {
  labId: Id;
  readyAt: Ms;
  /** The model whose place it could take. */
  basedOn: string;
  /** Index points better than that one. */
  gain: number;
  luck: 'flop' | 'normal' | 'surprise';
  seed: string;
}

/** Days on which a lab shipped something; several sizes on one day are one release. */
export function releaseDays(models: LabModel[]): Ms[] {
  const days = [...new Set(models.map((model) => Math.floor(model.releasedAt / DAY)))].sort((a, b) => a - b);
  return days.filter((day, i) => i === 0 || day - days[i - 1] > 2).map((day) => day * DAY);
}

const FALLBACK = 70 * DAY;
/** The usual pause between a lab's releases lately. */
export function usualGap(models: LabModel[]): Ms {
  const days = releaseDays(models).slice(-9);
  const gaps = days
    .slice(1)
    .map((day, i) => day - days[i])
    .sort((a, b) => a - b);
  return gaps.length >= 2 ? clamp(gaps[Math.floor(gaps.length / 2)], 14 * DAY, 130 * DAY) : FALLBACK;
}

/** Reality keeps shipping too. This world adds to it, it does not double it. */
const UNHURRIED = 1.7;

/** Index points a month by which the best model of the world got better over the last year and a half. */
export function frontierPace(models: LabModel[], now: Ms): number {
  const recent = models
    .filter((model) => model.provenance === 'mirrored' && model.releasedAt > now - 540 * DAY)
    .sort((a, b) => a.releasedAt - b.releasedAt);
  if (recent.length < 10) return 1.4;
  let best = 0;
  const steps = recent.flatMap((model) => {
    const index = indexOf(model.capability);
    if (index <= best) return [];
    best = index;
    return [{ at: model.releasedAt, index }];
  });
  if (steps.length < 3) return 1.4;
  const [first, last] = [steps[0], steps[steps.length - 1]];
  const months = Math.max(3, (last.at - first.at) / (30 * DAY));
  return clamp((last.index - first.index) / months, 0.6, 2.6);
}

const alive = (model: LabModel): boolean => !model.retiredAt;

/** A line nobody has touched since then has been given up. */
const GIVEN_UP = 240 * DAY;
/** The newest model of every line a lab keeps up. 'Pro' and 'Multi-Agent' next to a model of the same day are that model. */
export function lineUp(own: LabModel[]): LabModel[] {
  const newest = Math.max(...own.map((model) => model.releasedAt));
  const lines = new Map<string, LabModel>();
  for (const model of [...own].sort((a, b) => b.releasedAt - a.releasedAt)) {
    const { line } = lineOf(model.name);
    const variant = own.some(
      (other) =>
        other !== model &&
        model.name.startsWith(`${other.name} `) &&
        Math.abs(other.releasedAt - model.releasedAt) < 3 * DAY
    );
    if (!variant && !lines.has(line) && newest - model.releasedAt < GIVEN_UP) lines.set(line, model);
  }
  return lines.size ? [...lines.values()] : own.slice(0, 1);
}

/** No single training run gets further than this. */
export const FURTHEST = 10;

/** The next thing this lab will have ready. The same past always leads to the same future. */
export function nextCandidate(
  labId: Id,
  models: LabModel[],
  { from, pace, attempt = 0 }: { from: Ms; pace: number; attempt?: number }
): Candidate | null {
  const own = models
    .filter((model) => model.labId === labId && alive(model))
    .sort((a, b) => b.releasedAt - a.releasedAt);
  const newest = own[0];
  if (!newest) return null;
  const seed = `${labId}:${newest.id}:${attempt}`;
  const dice = rng(seed);
  const gap = clamp(usualGap(own) * UNHURRIED * Math.exp(dice.gauss(0, 0.4)), 12 * DAY, 260 * DAY);
  // A lab that has been silent for longer than usual is somewhere in the middle of something.
  const readyAt = Math.max(
    newest.releasedAt + gap,
    attempt ? from + gap * 0.3 : from + gap * dice.float(0.12, 0.8)
  );

  const lines = lineUp(own);
  const strongest = lines.reduce((a, b) => (indexOf(b.capability) > indexOf(a.capability) ? b : a));
  // What has waited longest is most likely next, and the flagship always has the most people working on it.
  const basedOn = dice.weighted(
    lines.map((model) => ({
      item: model,
      weight: (20 + (newest.releasedAt - model.releasedAt) / DAY) * (model === strongest ? 2.5 : 1)
    }))
  );

  const roll = dice.next();
  const luck = roll < 0.13 ? 'flop' : roll > 0.94 ? 'surprise' : 'normal';
  const factor =
    luck === 'flop'
      ? dice.float(-0.15, 0.35)
      : luck === 'surprise'
        ? dice.float(1.8, 2.4)
        : dice.float(0.7, 1.4);
  const strongestBy = (at: Ms): number =>
    Math.max(...models.filter((model) => model.releasedAt <= at).map((model) => indexOf(model.capability)));
  const frontier = strongestBy(Number.MAX_SAFE_INTEGER);
  // A successor lands about as far behind the front as its predecessor did in its day, and the front does not wait.
  const behind = strongestBy(basedOn.releasedAt) - indexOf(basedOn.capability);
  const front = frontier + (pace * Math.max(0, readyAt - from) * 0.6) / (30 * DAY);
  const step = clamp(front - behind - indexOf(basedOn.capability), 0.8, 9);
  const room = frontier + (luck === 'surprise' ? 5 : 2.6) - indexOf(basedOn.capability);
  const gain = Math.round(Math.min(step * factor, Math.max(0.3, room), FURTHEST) * 10) / 10;
  return { labId, readyAt, basedOn: basedOn.id, gain, luck, seed };
}
