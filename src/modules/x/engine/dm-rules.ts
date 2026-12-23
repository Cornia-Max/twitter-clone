import { clamp } from '@/kernel/rng';
import type { Actor } from '@/contracts/actors';

/**
 * How likely somebody opens a message at all. Friends nearly always; a stranger's request to an account with millions
 * of followers almost never. Whether they then answer is their own decision.
 */
export function chanceOfRead(input: {
  /** They have written back before. */
  accepted: boolean;
  /** They follow the player. */
  follows: boolean;
  reach: number;
  kind: Actor['kind'];
  familiarity: number;
  sentiment: number;
  playerFollowers: number;
  playerVerified: boolean;
  buzz: number;
}): number {
  const { reach, familiarity } = input;
  if (input.accepted)
    return clamp(
      (input.kind === 'org' ? 0.95 : 0.8) + familiarity / 200 + (input.sentiment < -40 ? -0.5 : 0),
      0.15,
      1
    );
  const crowded = clamp(1.05 - Math.log10(reach + 10) * 0.155, 0.03, 0.9);
  const known =
    familiarity * 0.012 +
    Math.min(0.25, Math.log10(input.playerFollowers + 1) * 0.045) +
    input.buzz * 0.3 +
    (input.playerVerified ? 0.05 : 0) +
    (input.follows ? 0.4 : 0);
  // Organisations have somebody whose job it is to look.
  const desk = input.kind === 'org' || input.kind === 'service' ? 0.22 : 0;
  return clamp(crowded + known * (0.4 + crowded) + desk, 0.02, 0.98);
}
