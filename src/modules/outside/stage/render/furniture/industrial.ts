import { DARK, STEEL } from './make';
import type { Maker } from './make';

/** A wooden pallet, bare or with cartons under a strap. `h` is the height of everything. */
const pallet: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const wood = { color: s.r.pick(['#b69a70', '#a48a63', '#c0a67c']), rough: 0.9 };
  for (let j = 0; j < 7; j++) k.box(w / 7 - 0.03, 0.02, d, ((j + 0.5) / 7 - 0.5) * w, 0.124, 0, wood);
  for (const z of [-1, 0, 1]) {
    k.box(w, 0.02, 0.1, 0, 0, (z * (d - 0.1)) / 2, wood);
    for (const x of [-1, 0, 1])
      k.box(0.13, 0.104, 0.1, (x * (w - 0.13)) / 2, 0.02, (z * (d - 0.1)) / 2, wood);
  }
  const layers = Math.round((h - 0.144) / 0.45);
  if (layers < 1) return;
  const high = (h - 0.144) / layers;
  const carton = s.r.pick(['#b58f60', '#ab8557', '#c09c6c']);
  for (let y = 0; y < layers; y++)
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        if (y === layers - 1 && layers > 1 && s.r.chance(0.3)) continue;
        const at = 0.144 + y * high;
        const [cw, cd] = [w / 2 - s.r.float(0.012, 0.04), d / 2 - s.r.float(0.012, 0.04)];
        k.box(cw, high - 0.004, cd, (x * w) / 4, at, (z * d) / 4, { color: carton, rough: 0.92, r: 0.006 });
        k.box(cw + 0.002, 0.002, 0.05, (x * w) / 4, at + high - 0.004, (z * d) / 4, {
          color: '#cdb48a',
          rough: 0.5
        });
        k.box(0.12, 0.08, 0.002, (x * w) / 4 + 0.08, at + high * 0.3, (z * d) / 4 + cd / 2, {
          color: '#efece3',
          rough: 0.8
        });
      }
};

/** An H-beam with its foot plate and a yellow guard painted at the bottom. */
const steelColumn: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const paint = { ...s.metal, metal: 0.2, rough: 0.5 };
  for (const z of [-1, 1]) k.box(w, h, 0.02, 0, 0, z * (d / 2 - 0.01), paint);
  k.box(0.016, h, d - 0.04, 0, 0, 0, paint);
  k.box(w + 0.12, 0.024, d + 0.12, 0, 0, 0, paint);
  for (const z of [-1, 1])
    for (let j = 0; j < 4; j++)
      k.box(w + 0.004, 0.14, 0.022, 0, 0.06 + j * 0.28, z * (d / 2 - 0.0095), {
        color: '#d9a520',
        rough: 0.6
      });
};

/** A closed shutter of steel slats in its rails, with the box it rolls into. */
const rollerDoor: Maker = (k, i, s) => {
  const { w, h } = i;
  const slat = { color: s.r.pick(['#c9cdce', '#b7c0c5', '#d8d5cb']), rough: 0.45, metal: 0.35 };
  const box = 0.42;
  for (const x of [-1, 1]) k.box(0.1, h - box, 0.1, x * (w / 2 - 0.05), 0, 0, DARK);
  const count = Math.round((h - box) / 0.105);
  const high = (h - box) / count;
  for (let j = 0; j < count; j++)
    k.box(w - 0.18, high - 0.008, 0.028, 0, j * high + 0.004, -0.01, { ...slat, r: 0.01, fine: true });
  k.box(w - 0.18, 0.09, 0.05, 0, 0, 0, DARK);
  k.box(0.22, 0.03, 0.05, 0, 0.55, 0.02, STEEL);
  k.box(w, box, 0.36, 0, h - box, 0.12, { ...slat, r: 0.02 });
  for (const x of [-1, 1])
    for (let j = 0; j < 5; j++)
      k.box(0.104, 0.11, 0.104, x * (w / 2 - 0.05), j * 0.22, 0, { color: '#d9a520', rough: 0.6 });
};

/** A grey switch cabinet with a warning sign and the pipes that feed it. */
const breakerBox: Maker = (k, i) => {
  const { w, d, h } = i;
  const grey = { color: '#a9aeb0', rough: 0.45, metal: 0.25 };
  k.box(w, h - 0.3, d, 0, 0, 0, { ...grey, r: 0.012 });
  for (const x of [-1, 1]) {
    k.box(w / 2 - 0.02, h - 0.36, 0.012, (x * w) / 4, 0.03, d / 2 + 0.002, { ...grey, color: '#b8bcbd' });
    k.box(0.02, 0.12, 0.03, x * 0.04, (h - 0.3) / 2, d / 2 + 0.012, DARK);
  }
  k.box(0.18, 0.16, 0.004, -w / 4, h - 0.6, d / 2 + 0.01, { color: '#e2b51d', rough: 0.6 });
  k.box(0.02, 0.09, 0.005, -w / 4, h - 0.565, d / 2 + 0.012, DARK);
  for (let j = 0; j < 3; j++)
    k.box(0.05, 0.3, 0.05, (j - 1) * 0.16, h - 0.3, -d / 2 + 0.05, {
      color: '#8d9193',
      rough: 0.4,
      metal: 0.5
    });
};

export const INDUSTRIAL = { pallet, steelColumn, rollerDoor, breakerBox };
