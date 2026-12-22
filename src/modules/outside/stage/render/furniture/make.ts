import type { Rng } from '@/kernel/rng';
import type { Item, Style } from '../../plan';
import type { Kit, Look } from '../kit';

export interface Workshop {
  style: Style;
  /** Same thing, same details. */
  r: Rng;
  /** How high the ceiling hangs that is not drawn. */
  ceiling: number;
  /** A light source at a point of the thing. Power 1 is a table lamp. */
  lamp(x: number, y: number, z: number, power: number, reach?: number, warmth?: number): void;
  wood: Look;
  metal: Look;
  cloth: Look;
  cloth2: Look;
}

/** Draws one thing in its own coordinates: origin on the floor in the middle of its footprint, front towards +z. */
export type Maker = (k: Kit, i: Item, s: Workshop) => void;

export const BLACK: Look = { color: '#1b1c1e', rough: 0.5 };
export const DARK: Look = { color: '#2b2d30', rough: 0.45 };
export const WHITE: Look = { color: '#f0eee9', rough: 0.45 };
export const STEEL: Look = { color: '#c2c3c3', rough: 0.3, metal: 1 };
export const CHROME: Look = { color: '#d9dadb', rough: 0.14, metal: 1 };
export const BRASS: Look = { color: '#c39a55', rough: 0.28, metal: 1 };
export const PAPER: Look = { color: '#f4f2ec', rough: 0.9 };

export const BOOKS = [
  '#7a2f2a',
  '#2f4858',
  '#c9b58a',
  '#3d5240',
  '#d8d2c4',
  '#8c5a34',
  '#23262b',
  '#a68a4d',
  '#5a6b7d',
  '#b5533c',
  '#e6dfd0',
  '#4a3550'
];

/** Four straight or splayed legs. */
export function legs(k: Kit, w: number, d: number, h: number, thick: number, look: Look, splay = 0): void {
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      k.bar([x * (w / 2 + splay), 0, z * (d / 2 + splay)], [(x * w) / 2, h, (z * d) / 2], thick * 0.72, {
        ...look,
        end: thick
      });
}
