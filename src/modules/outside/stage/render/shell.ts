import * as THREE from 'three';
import { FACE } from '../plan';
import type { Opening, Plan, Wall, WallMaterial } from '../plan';
import type { Kit } from './kit';
import type { MaterialName } from './materials';
import type { SurfaceName } from './surfaces';

/** The room itself: floor on its slab, the two walls one sees, windows, doors, skirting, curtains. */

export const THICK = 0.18;
const SLAB = 0.24;

export const FLOOR_SURFACE: Record<Plan['style']['floor'], SurfaceName> = {
  oak: 'planks',
  walnut: 'planks',
  herringbone: 'herringbone',
  concrete: 'concrete',
  terrazzo: 'terrazzo',
  marble: 'marble',
  carpet: 'carpet',
  tile: 'tiles',
  raised: 'raised',
  paving: 'paving'
};

const WALL_SURFACE: Record<WallMaterial, SurfaceName> = {
  plaster: 'plaster',
  brick: 'brick',
  concrete: 'concrete',
  panel: 'panels',
  wainscot: 'plaster',
  tile: 'wallTiles',
  metal: 'panels'
};

const FRAMES = ['#f1efe9', '#26282a', '#e9e6de', '#3a3d3f', '#7c5a3c'];

/** Cuts a wall into rectangles that leave the openings free. */
function wallPieces(span: number, height: number, holes: Opening[]): [number, number, number, number][] {
  const cuts = [
    ...new Set([-span / 2, span / 2, ...holes.flatMap((h) => [h.at - h.width / 2, h.at + h.width / 2])])
  ]
    .filter((c) => c >= -span / 2 && c <= span / 2)
    .sort((a, b) => a - b);
  const pieces: [number, number, number, number][] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [from, to] = [cuts[i], cuts[i + 1]];
    if (to - from < 0.001) continue;
    const middle = (from + to) / 2;
    const above = holes.filter((h) => Math.abs(h.at - middle) < h.width / 2).sort((a, b) => a.sill - b.sill);
    let y = 0;
    for (const hole of above) {
      if (hole.sill > y + 0.001) pieces.push([from, to, y, hole.sill]);
      y = hole.head;
    }
    if (y < height - 0.001) pieces.push([from, to, y, height]);
  }
  return pieces;
}

function rect(from: number, to: number, low: number, high: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const p = [from, low, 0, to, low, 0, to, high, 0, from, high, 0];
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  geometry.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute([from, low, to, low, to, high, from, high], 2)
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return geometry;
}

/** Puts the kit onto a wall: x along it, y up, z into the room. */
function onWall(kit: Kit, plan: Plan, wall: Wall): void {
  // Seen from inside, a wall's x runs to the right; along-coordinates follow the room axes instead.
  if (wall === 'back') kit.place(0, 0, -plan.d / 2, FACE.back);
  else kit.place(-plan.w / 2, 0, 0, FACE.left);
}

/** Room coordinate along a wall to the wall's own x. */
export const alongWall = (wall: Wall, at: number): number => (wall === 'left' ? -at : at);

export function buildShell(kit: Kit, plan: Plan): void {
  const { w, d, h, style, outdoor } = plan;
  const frame = FRAMES[Math.floor(Math.abs(Math.sin(plan.w * 91.7)) * FRAMES.length)];

  // Floor on a slab whose cut edge shows, like a drawing one can walk through.
  kit.place(0, 0, 0, 0);
  const floor = new THREE.PlaneGeometry(w, d);
  floor.rotateX(-Math.PI / 2);
  kit.add(floor, 0, 0, 0, { mat: FLOOR_SURFACE[style.floor], color: style.floorTint });
  const cut = outdoor ? '#8d8a84' : '#d9d5cd';
  if (!outdoor) {
    kit.box(w + THICK, SLAB - 0.03, d + THICK, -THICK / 2, -SLAB, -THICK / 2, {
      mat: 'concrete',
      color: cut,
      r: 0.006
    });
    kit.box(w, 0.026, 0.004, 0, -0.03, d / 2 + 0.001, { color: style.floorTint, rough: 0.6, r: 0.001 });
    kit.box(0.004, 0.026, d, w / 2 + 0.001, -0.03, 0, { color: style.floorTint, rough: 0.6, r: 0.001 });
  } else {
    kit.box(w + THICK, SLAB, d + THICK, -THICK / 2, -SLAB - 0.13, -THICK / 2, {
      mat: 'concrete',
      color: cut,
      r: 0.006
    });
  }

  for (const wall of ['back', 'left'] as const) {
    const span = wall === 'back' ? w : d;
    const accent = style.accentWall?.wall === wall ? style.accentWall : undefined;
    const material = accent?.material ?? style.wall;
    const color = accent?.tint ?? style.wallTint;
    const holes = plan.openings
      .filter((o) => o.wall === wall)
      .map((o) => ({ ...o, at: alongWall(wall, o.at) }));
    onWall(kit, plan, wall);
    const mat: MaterialName = WALL_SURFACE[material];
    for (const [from, to, low, high] of wallPieces(span, h, holes)) {
      if (material === 'metal')
        kit.add(rect(from, to, low, high), 0, 0, 0, { mat, color, rough: 0.5, metal: 0.4 }, true);
      else kit.add(rect(from, to, low, high), 0, 0, 0, { mat, color }, true);
    }
    // Reveals of the openings, then the cut top of the wall.
    for (const hole of holes) {
      const { at, width, sill, head } = hole;
      const side = { color: outdoor ? '#d8d2c6' : '#eceae4', rough: 0.85, r: 0.001 };
      const depth = THICK;
      kit.box(0.012, head - sill, depth, at - width / 2 - 0.004, sill, -depth / 2, side);
      kit.box(0.012, head - sill, depth, at + width / 2 + 0.004, sill, -depth / 2, side);
      kit.box(width, 0.012, depth, at, head - 0.004, -depth / 2, side);
      if (sill > 0.02) kit.box(width, 0.012, depth, at, sill - 0.006, -depth / 2, side);
      if (hole.kind === 'door' || hole.kind === 'lift') buildDoor(kit, plan, hole, frame);
      else if (hole.kind !== 'arch') buildWindow(kit, plan, hole, frame, wall);
    }
    const corner = wall === 'back' ? THICK / 2 : 0;
    kit.box(span + (wall === 'back' ? THICK : 0), 0.02, THICK, -corner, h - 0.002, -THICK / 2 + 0.001, {
      color: '#f4f2ee',
      rough: 0.9,
      r: 0.003
    });
    // The cut ends towards the viewer.
    const end = wall === 'back' ? span / 2 : -span / 2;
    kit.box(0.02, h, THICK, end + (wall === 'back' ? 0.009 : -0.009), 0, -THICK / 2, {
      color: '#f4f2ee',
      rough: 0.9,
      r: 0.003
    });

    if (!outdoor) buildTrim(kit, plan, wall, span, holes, material);
    else {
      kit.box(span, 0.42, 0.05, 0, 0, 0.02, { mat: 'concrete', color: '#a5a199', r: 0.01 });
      kit.box(span, 0.16, 0.1, 0, 2.95, 0.045, { color: '#d9d3c7', rough: 0.85, r: 0.012 });
    }
  }
}

/** Strips along a wall, interrupted by whatever reaches down that far. */
function strips(span: number, holes: Opening[], low: number, high: number): [number, number][] {
  const out: [number, number][] = [];
  let x = -span / 2;
  const blocking = holes.filter((h) => h.sill < high && h.head > low).sort((a, b) => a.at - b.at);
  for (const hole of blocking) {
    const from = hole.at - hole.width / 2 - (hole.kind === 'door' ? 0.07 : 0);
    if (from - x > 0.03) out.push([x, from]);
    x = hole.at + hole.width / 2 + (hole.kind === 'door' ? 0.07 : 0);
  }
  if (span / 2 - x > 0.03) out.push([x, span / 2]);
  return out;
}

function buildTrim(
  kit: Kit,
  plan: Plan,
  wall: Wall,
  span: number,
  holes: Opening[],
  material: WallMaterial
): void {
  const { style, h } = plan;
  const white = '#f0eee8';
  const skirting = material === 'panel' ? style.wood : style.floor === 'concrete' ? '#8f8d88' : white;
  for (const [a, b] of style.vehicle ? [] : strips(span, holes, 0, 0.09))
    kit.box(b - a, 0.085, 0.014, (a + b) / 2, 0, 0.007, { color: skirting, rough: 0.55 });
  if (material === 'wainscot') {
    const top = 1.02;
    const paint =
      plan.kind === 'court' || plan.kind === 'notary'
        ? { mat: 'wood' as const, color: style.wood }
        : { color: white, rough: 0.5 };
    for (const [a, b] of strips(span, holes, 0.1, top)) {
      kit.box(b - a, top - 0.08, 0.02, (a + b) / 2, 0.08, 0.01, paint);
      kit.box(b - a, 0.045, 0.045, (a + b) / 2, top, 0.022, { ...paint, r: 0.012 });
      const n = Math.max(1, Math.round((b - a) / 0.62));
      const each = (b - a) / n;
      for (let i = 0; i < n; i++) {
        const x = a + (i + 0.5) * each;
        const [pw, ph] = [each - 0.16, top - 0.36];
        if (pw < 0.1) continue;
        for (const s of [-1, 1]) {
          kit.box(pw, 0.024, 0.014, x, 0.22 + (s > 0 ? ph : 0), 0.026, { ...paint, r: 0.006 });
          kit.box(0.024, ph, 0.014, x + (s * pw) / 2, 0.23, 0.026, { ...paint, r: 0.006 });
        }
      }
    }
    kit.box(span, 0.09, 0.07, 0, h - 0.11, 0.034, { color: white, rough: 0.6, r: 0.02 });
  }
}

function buildDoor(kit: Kit, plan: Plan, door: Opening, frame: string): void {
  const { at, width, head, panes, sill } = door;
  const { style } = plan;
  if (door.kind === 'lift') {
    kit.box(width + 0.24, head + 0.12, 0.05, at, 0, 0.02, {
      color: '#8d8a84',
      rough: 0.35,
      metal: 0.9,
      r: 0.008
    });
    for (const s of [-1, 1])
      kit.box(width / 2 - 0.006, head, 0.02, at + (s * width) / 4, 0, 0.045, {
        color: '#c3c3c1',
        rough: 0.3,
        metal: 1,
        r: 0.004
      });
    kit.box(0.09, 0.2, 0.015, at + width / 2 + 0.28, 1.02, 0.008, { color: '#b9b8b4', rough: 0.3, metal: 1 });
    kit.cyl(0.018, 0.018, 0.012, at + width / 2 + 0.28, 1.12, 0.02, {
      mat: 'glow',
      color: '#ffd9a0',
      rough: 1.6,
      rx: Math.PI / 2
    });
    kit.box(0.3, 0.07, 0.01, at, head + 0.02, 0.05, { color: '#101112', rough: 0.2 });
    return;
  }
  const kind = plan.kind;
  const glass =
    panes[0] === 2 ||
    ['cafe', 'shop', 'restaurant', 'street'].includes(kind) ||
    (kind === 'office' && plan.w % 1 > 0.4);
  const dark = ['cafe', 'shop', 'restaurant', 'street', 'office', 'bank', 'airport'].includes(kind)
    ? frame
    : style.wood;
  const casing =
    kind === 'court' || kind === 'notary'
      ? { mat: 'wood' as const, color: style.wood }
      : { color: glass ? dark : '#f0eee8', rough: 0.45 };
  for (const s of [-1, 1])
    kit.box(0.07, head - sill + 0.05, 0.05, at + s * (width / 2 + 0.03), sill, 0.02, { ...casing, r: 0.006 });
  kit.box(width + 0.13, 0.07, 0.05, at, head, 0.02, { ...casing, r: 0.006 });
  const leaves = panes[0] === 2 ? 2 : 1;
  const each = width / leaves;
  for (let i = 0; i < leaves; i++) {
    const x = at - width / 2 + each * (i + 0.5);
    const handle = leaves === 2 ? (i ? -1 : 1) : 1;
    const z = -0.05;
    if (glass) {
      const bar = 0.075;
      const look = { color: dark, rough: 0.4, metal: 0.2, r: 0.005 };
      for (const s of [-1, 1])
        kit.box(bar, head - sill - 0.02, 0.045, x + s * (each / 2 - bar / 2 - 0.004), sill + 0.01, z, look);
      kit.box(each - 0.02, bar, 0.045, x, head - bar - 0.01, z, look);
      kit.box(each - 0.02, 0.2, 0.045, x, sill + 0.01, z, look);
      kit.card(each - 2 * bar, head - sill - 0.3, x, (head + sill) / 2 + 0.06, z, {
        mat: 'glass',
        color: '#dfe9ea',
        rough: 0.05
      });
      kit.bar(
        [x + handle * (each / 2 - 0.11), 0.85, z + 0.06],
        [x + handle * (each / 2 - 0.11), 1.3, z + 0.06],
        0.012,
        { color: '#b9b6ae', metal: 1, rough: 0.3 }
      );
    } else {
      const look =
        kind === 'datacenter'
          ? { color: '#7f8487', rough: 0.5, metal: 0.3 }
          : style.wall === 'wainscot' || r2(plan)
            ? { mat: 'wood' as const, color: style.wood }
            : { color: '#ebe8e1', rough: 0.5 };
      kit.box(each - 0.008, head - sill - 0.01, 0.045, x, sill + 0.005, z, { ...look, r: 0.004 });
      if (kind !== 'datacenter')
        for (const [low, high] of [
          [0.2, 0.85],
          [1.02, head - 0.16]
        ])
          for (const s of [-1, 1]) {
            kit.box(each - 0.28, 0.016, 0.014, x, s < 0 ? low : high, z + 0.026, { ...look, r: 0.005 });
            kit.box(0.016, high - low, 0.014, x + (s * (each - 0.28)) / 2, low, z + 0.026, {
              ...look,
              r: 0.005
            });
          }
      const hx = x + handle * (each / 2 - 0.075);
      kit.cyl(0.024, 0.024, 0.01, hx, 1.0, z + 0.024, {
        color: '#b9b2a2',
        metal: 1,
        rough: 0.28,
        rx: Math.PI / 2
      });
      kit.tube(
        [
          [hx, 1.0, z + 0.03],
          [hx, 1.0, z + 0.07],
          [hx - handle * 0.03, 1.0, z + 0.078],
          [hx - handle * 0.12, 1.0, z + 0.078]
        ],
        0.009,
        { color: '#b9b2a2', metal: 1, rough: 0.28 }
      );
    }
  }
}

const r2 = (plan: Plan): boolean => (plan.w * 13) % 1 > 0.45;

function buildWindow(kit: Kit, plan: Plan, window: Opening, frame: string, wall: Wall): void {
  const { at, width, sill, head, panes, kind, dress } = window;
  const look = {
    color: plan.outdoor ? '#e6e1d7' : frame,
    rough: 0.45,
    metal: frame === '#26282a' || frame === '#3a3d3f' ? 0.3 : 0,
    r: 0.005
  };
  const bar = kind === 'glazing' ? 0.05 : 0.058;
  const z = -0.09;
  const high = head - sill;
  for (const s of [-1, 1]) {
    kit.box(bar, high, 0.06, at + s * (width / 2 - bar / 2), sill, z, look);
    kit.box(width, bar, 0.06, at, s < 0 ? sill : head - bar, z, look);
  }
  const [across, down] = panes;
  for (let i = 1; i < across; i++)
    kit.box(bar * 0.8, high, 0.05, at - width / 2 + (width * i) / across, sill, z, look);
  for (let i = 1; i < down; i++)
    kit.box(width, bar * 0.7, 0.05, at, sill + (high * i) / down - bar * 0.35, z, look);
  if (plan.outdoor) {
    kit.box(width + 0.14, 0.05, 0.16, at, sill - 0.05, 0.03, { color: '#d9d3c7', rough: 0.85, r: 0.01 });
    if (kind === 'window')
      kit.box(width + 0.2, 0.12, 0.08, at, head, 0.02, { color: '#d9d3c7', rough: 0.85, r: 0.01 });
    return;
  }
  if (sill > 0.3 && !plan.style.vehicle)
    kit.box(width + 0.1, 0.03, 0.2, at, sill - 0.026, 0.0, { color: '#f3f1ec', rough: 0.35, r: 0.008 });
  if (sill > 0.75 && sill < 1.6 && !plan.style.vehicle && plan.kind !== 'court' && wall === 'back')
    radiator(kit, at, Math.min(1.2, width * 0.7), sill);
  if (dress === 'blind') {
    // Slats half drawn, slightly tilted.
    const drop = high * (0.18 + ((plan.d * 7) % 1) * 0.3);
    const n = Math.floor(drop / 0.032);
    kit.box(width - 0.04, 0.045, 0.05, at, head - 0.05, -0.02, { color: '#e9e7e2', rough: 0.5 });
    for (let i = 0; i < n; i++)
      kit.box(width - 0.07, 0.0025, 0.026, at, head - 0.07 - i * 0.032, -0.02, {
        color: '#e6e3dc',
        rough: 0.55,
        rx: 0.5,
        r: 0.0008
      });
    for (const s of [-1, 1])
      kit.bar(
        [at + s * width * 0.35, head - 0.05, -0.02],
        [at + s * width * 0.35, head - 0.07 - n * 0.032, -0.02],
        0.0012,
        { color: '#d8d5cd' }
      );
  }
  if (dress === 'curtain') {
    const rail = head + 0.16;
    kit.bar([at - width / 2 - 0.34, rail, 0.075], [at + width / 2 + 0.34, rail, 0.075], 0.011, {
      color: plan.style.metal,
      metal: 0.8,
      rough: 0.35
    });
    for (const s of [-1, 1])
      kit.ball(0.02, at + s * (width / 2 + 0.35), rail, 0.075, {
        color: plan.style.metal,
        metal: 0.8,
        rough: 0.35,
        sides: 12
      });
    for (const s of [-1, 1])
      curtain(
        kit,
        at + s * (width / 2 + 0.1),
        0.44,
        rail - 0.01,
        0.03,
        plan.style.fabric2 === '#46292a' ? '#8d7f6a' : lighten(plan.style.fabric2)
      );
  }
}

const lighten = (hex: string): string =>
  `#${new THREE.Color(hex).lerp(new THREE.Color('#e9e1d2'), 0.55).getHexString()}`;

/** Cloth hanging in folds. */
export function curtain(
  kit: Kit,
  x: number,
  wide: number,
  top: number,
  bottom: number,
  color: string,
  z = 0.075
): void {
  const cols = 44;
  const rows = 6;
  const geometry = new THREE.PlaneGeometry(wide, top - bottom, cols, rows);
  const p = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) / wide;
    const down = 0.5 - p.getY(i) / (top - bottom);
    const phase = t * 44 + Math.sin(down * 2.4 + x * 5) * 0.5;
    p.setZ(i, Math.sin(phase) * (0.022 + down * 0.012) + Math.sin(phase * 0.37 + 1) * 0.012);
    p.setX(i, p.getX(i) * (0.92 + down * 0.1));
  }
  geometry.computeVertexNormals();
  kit.add(geometry, x, (top + bottom) / 2, z, { mat: 'fabric', color });
}

function radiator(kit: Kit, at: number, wide: number, sill: number): void {
  const high = Math.min(0.55, sill - 0.24);
  const white = { color: '#eeece6', rough: 0.4 };
  kit.box(wide, high, 0.02, at, 0.13, 0.08, white);
  const n = Math.round(wide / 0.05);
  for (let i = 0; i < n; i++)
    kit.box(0.032, high - 0.03, 0.02, at + ((i + 0.5) / n - 0.5) * wide, 0.145, 0.09, { ...white, r: 0.008 });
  kit.box(wide, 0.012, 0.07, at, 0.13 + high, 0.06, white);
  kit.bar([at + wide / 2 - 0.05, 0, 0.06], [at + wide / 2 - 0.05, 0.14, 0.06], 0.009, {
    color: '#d9d6cf',
    metal: 0.5,
    rough: 0.4
  });
}

/** What keeps the sun out where the model is open: a ceiling and the two near walls, with their windows. Never seen. */
export function shadowBox(plan: Plan): THREE.BufferGeometry {
  const { w, d, h } = plan;
  const position: number[] = [];
  const index: number[] = [];
  const quad = (a: number[], b: number[], c: number[], e: number[]): void => {
    const at = position.length / 3;
    position.push(...a, ...b, ...c, ...e);
    index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  };
  const t = 0.5;
  quad(
    [-w / 2 - t, h, -d / 2 - t],
    [w / 2 + t, h, -d / 2 - t],
    [w / 2 + t, h, d / 2 + t],
    [-w / 2 - t, h, d / 2 + t]
  );
  for (const wall of ['front', 'right'] as const) {
    const span = wall === 'front' ? w : d;
    const holes = plan.openings.filter((o) => o.wall === wall);
    const [end, far] = [span / 2, span / 2 + 0.4];
    // Past the corners and into the ground, so that no light slips in along the edges.
    const pieces = [
      ...wallPieces(span, h, holes),
      [-far, -end, 0, h],
      [end, far, 0, h],
      [-far, far, -0.5, 0]
    ];
    for (const [from, to, low, high] of pieces)
      if (wall === 'front')
        quad(
          [from, low, d / 2 + 0.05],
          [to, low, d / 2 + 0.05],
          [to, high, d / 2 + 0.05],
          [from, high, d / 2 + 0.05]
        );
      else
        quad(
          [w / 2 + 0.05, low, from],
          [w / 2 + 0.05, low, to],
          [w / 2 + 0.05, high, to],
          [w / 2 + 0.05, high, from]
        );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The panes, seen from inside: a bright, blurred outside whose picture moves with the viewer. */
export function buildPanes(plan: Plan): THREE.BufferGeometry {
  const parts: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const wall of ['back', 'left'] as const)
    for (const o of plan.openings) {
      if (o.wall !== wall || o.kind === 'door' || o.kind === 'lift') continue;
      const out = o.kind === 'arch' ? 0.17 : 0.1;
      const at = parts.length / 3;
      const [a, b] = [o.at - o.width / 2, o.at + o.width / 2];
      if (wall === 'back') {
        const z = -plan.d / 2 - out;
        parts.push(a, o.sill, z, b, o.sill, z, b, o.head, z, a, o.head, z);
      } else {
        const x = -plan.w / 2 - out;
        parts.push(x, o.sill, b, x, o.sill, a, x, o.head, a, x, o.head, b);
      }
      const inside = o.kind === 'arch' || plan.outdoor ? 1 : 0;
      for (let i = 0; i < 4; i++) uv.push(inside, o.at * 0.37 + o.sill);
      index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(parts, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}
