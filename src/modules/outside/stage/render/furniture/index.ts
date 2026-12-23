import * as THREE from 'three';
import { rng } from '@/kernel/rng';
import { CIVIC } from './civic';
import { FIXTURES } from './fixtures';
import { GREEN } from './green';
import { INDUSTRIAL } from './industrial';
import { LAMPS } from './lamps';
import { MACHINES } from './machines';
import { SEATS } from './seats';
import { SMALL } from './small';
import { STORAGE } from './storage';
import { TABLES } from './tables';
import type { Plan } from '../../plan';
import type { Kit } from '../kit';
import type { Lamp } from '../volume';
import type { Maker, Workshop } from './make';

const MAKERS: Record<string, Maker> = {
  ...SEATS,
  ...TABLES,
  ...STORAGE,
  ...SMALL,
  ...LAMPS,
  ...GREEN,
  ...FIXTURES,
  ...MACHINES,
  ...CIVIC,
  ...INDUSTRIAL
};

export const canMake = (kind: string): boolean => kind in MAKERS;

/** Chairs around a table and lamps in a row are of one kind: what comes in sets shares its details. */
const SETS = new Set([
  'chair',
  'bentwood',
  'shellChair',
  'metalChair',
  'dinerChair',
  'armChairWood',
  'meetingChair',
  'officeChair',
  'stackChair',
  'stool',
  'pendant',
  'linearLamp',
  'setting',
  'candle',
  'queuePost',
  'curtain'
]);

/** Builds everything that stands in the room and tells where light comes from. */
export function furnish(kit: Kit, plan: Plan): Lamp[] {
  const { style } = plan;
  const lamps: Lamp[] = [];
  const shared = new Map<string, number>();
  const metallic = style.metal === '#9b9c9d' || style.metal === '#a98a55';
  for (const item of plan.items) {
    const make = MAKERS[item.kind];
    if (!make) continue;
    let { variant } = item;
    if (SETS.has(item.kind) && variant !== 90) {
      if (!shared.has(item.kind)) shared.set(item.kind, variant);
      variant = shared.get(item.kind)!;
    }
    const s: Workshop = {
      style,
      ceiling: plan.outdoor ? 3 : plan.h,
      r: rng(`${plan.seed}:${item.kind}:${variant}:${SETS.has(item.kind) ? '' : item.x.toFixed(2)}`),
      wood: { mat: 'wood', color: style.wood },
      metal: { color: style.metal, rough: metallic ? 0.3 : 0.45, metal: metallic ? 1 : 0.25 },
      cloth: { mat: 'fabric', color: style.fabric },
      cloth2: { mat: 'fabric', color: style.fabric2 },
      lamp(x, y, z, power, reach = 3.2, warmth = style.lampWarmth) {
        const at = new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), item.rot);
        lamps.push({
          at: [item.x + at.x, item.y + at.y, item.z + at.z],
          color: new THREE.Color(warmth <= 0 ? '#cfe0ff' : '#fff2e0').lerp(
            new THREE.Color('#ffb768'),
            Math.max(0, warmth) * 0.75
          ),
          power: warmth <= 0 ? power * 0.8 : power,
          reach
        });
      }
    };
    kit.place(item.x, item.y, item.z, item.rot, item.variant);
    make(kit, { ...item, variant }, s);
  }
  return lamps;
}
