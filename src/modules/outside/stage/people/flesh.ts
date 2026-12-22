import * as THREE from 'three';

/** Builds one skinned mesh out of tubes with changing cross-sections. */

export const BONES = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'jaw',
  'lids',
  'eyeL',
  'eyeR',
  'shoulderL',
  'upperArmL',
  'foreArmL',
  'handL',
  'fingersL',
  'indexL',
  'shoulderR',
  'upperArmR',
  'foreArmR',
  'handR',
  'fingersR',
  'indexR',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR'
] as const;
export type BoneName = (typeof BONES)[number];

/** Who moves a point, and how much. Weights need not add up to one. */
export type Weights = readonly (readonly [BoneName, number])[];

export type V3 = readonly [number, number, number];

export interface Skin {
  color: string | ((x: number, y: number, z: number) => THREE.Color);
  rough?: number;
  metal?: number;
  /** 1 skin, 2 cloth, 3 hair, 4 smooth. */
  part: 1 | 2 | 3 | 4;
}

export interface Ring {
  at: V3;
  /** Half width to the side and to the front. */
  w: number;
  d: number;
  /** 2 is an ellipse, higher is boxier. */
  e?: number;
  bones: Weights | ((x: number, y: number, z: number) => Weights);
  color?: string;
  /** Half of the angle left open in front. */
  gap?: number;
  /** Extra distance at an angle (0 in front, a quarter turn at the left side of the body, +x). */
  bulge?: (angle: number) => number;
}

const tint = new THREE.Color();

export class Flesh {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly surface: number[] = [];
  private readonly part: number[] = [];
  private readonly skinIndex: number[] = [];
  private readonly skinWeight: number[] = [];
  private readonly index: number[] = [];

  /** Any surface. Corners lying on each other share their normals. */
  add(
    geometry: THREE.BufferGeometry,
    skin: Skin,
    bones: Weights | ((x: number, y: number, z: number) => Weights),
    keepNormals = false
  ): this {
    if (!keepNormals) smoothNormals(geometry);
    const p = geometry.getAttribute('position');
    const n = geometry.getAttribute('normal');
    const uv = geometry.getAttribute('uv');
    const c = geometry.getAttribute('color');
    const start = this.position.length / 3;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      this.position.push(x, y, z);
      this.normal.push(n.getX(i), n.getY(i), n.getZ(i));
      this.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      const color = c
        ? tint.setRGB(c.getX(i), c.getY(i), c.getZ(i))
        : typeof skin.color === 'function'
          ? skin.color(x, y, z)
          : tint.set(skin.color);
      this.color.push(color.r, color.g, color.b);
      this.surface.push(skin.rough ?? 0.8, skin.metal ?? 0);
      this.part.push(skin.part);
      this.weigh(typeof bones === 'function' ? bones(x, y, z) : bones);
    }
    const index = geometry.getIndex();
    if (index) for (let i = 0; i < index.count; i++) this.index.push(start + index.getX(i));
    else for (let i = 0; i < p.count; i++) this.index.push(start + i);
    geometry.dispose();
    return this;
  }

  private weigh(weights: Weights): void {
    const best = [...weights]
      .filter(([, w]) => w > 0.001)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const sum = best.reduce((total, [, w]) => total + w, 0) || 1;
    for (let i = 0; i < 4; i++) {
      this.skinIndex.push(best[i] ? BONES.indexOf(best[i][0]) : 0);
      this.skinWeight.push(best[i] ? best[i][1] / sum : 0);
    }
  }

  /** A tube through rings; its direction follows their centres. */
  loft(
    rings: readonly Ring[],
    skin: Skin,
    o: { sides?: number; caps?: [boolean, boolean]; upright?: boolean } = {}
  ): this {
    const sides = o.sides ?? 18;
    const open = rings.some((ring) => ring.gap !== undefined);
    const cols = sides + 1;
    const position: number[] = [];
    const uv: number[] = [];
    const color: number[] = [];
    const index: number[] = [];
    const weights: Weights[] = [];
    const centres = rings.map((ring) => new THREE.Vector3(...ring.at));
    const base = new THREE.Color(typeof skin.color === 'string' ? skin.color : '#ffffff');
    for (const [i, ring] of rings.entries()) {
      const along = o.upright
        ? new THREE.Vector3(0, 1, 0)
        : centres[Math.min(rings.length - 1, i + 1)]
            .clone()
            .sub(centres[Math.max(0, i - 1)])
            .normalize();
      const up = along.y < 0 ? along.clone().negate() : along;
      const front = new THREE.Vector3(0, 0, 1);
      if (Math.abs(up.z) > 0.92) front.set(0, -Math.sign(up.z), 0);
      front.addScaledVector(up, -front.dot(up)).normalize();
      const side = new THREE.Vector3().crossVectors(up, front).normalize();
      const shape = 2 / (ring.e ?? 2.2);
      const gap = ring.gap ?? 0;
      tint.copy(ring.color ? new THREE.Color(ring.color) : base);
      for (let s = 0; s < cols; s++) {
        const angle = gap + (s / sides) * (Math.PI * 2 - 2 * gap);
        const [c, q] = [Math.cos(angle), Math.sin(angle)];
        const more = ring.bulge?.(angle) ?? 0;
        const a = Math.sign(q) * Math.pow(Math.abs(q), shape) * (ring.w + more);
        const b = Math.sign(c) * Math.pow(Math.abs(c), shape) * (ring.d + more);
        const p = centres[i].clone().addScaledVector(side, a).addScaledVector(front, b);
        position.push(p.x, p.y, p.z);
        uv.push(s / sides, i / (rings.length - 1));
        if (typeof skin.color === 'function' && !ring.color) tint.copy(skin.color(p.x, p.y, p.z));
        color.push(tint.r, tint.g, tint.b);
        weights.push(typeof ring.bones === 'function' ? ring.bones(p.x, p.y, p.z) : ring.bones);
      }
    }
    const rising = centres[centres.length - 1].y >= centres[0].y;
    for (let i = 0; i < rings.length - 1; i++)
      for (let s = 0; s < sides; s++) {
        const [a, b, c, d] = [i * cols + s, i * cols + s + 1, (i + 1) * cols + s, (i + 1) * cols + s + 1];
        if (rising) index.push(a, b, c, b, d, c);
        else index.push(a, c, b, b, c, d);
      }
    for (const [k, capped] of (o.caps ?? [true, true]).entries()) {
      if (!capped || open) continue;
      const i = k ? rings.length - 1 : 0;
      const at = position.length / 3;
      position.push(...rings[i].at);
      uv.push(0.5, k);
      tint.fromArray(color, i * cols * 3);
      color.push(tint.r, tint.g, tint.b);
      weights.push(weights[i * cols]);
      for (let s = 0; s < sides; s++) {
        const [a, b] = [i * cols + s, i * cols + s + 1];
        if (rising === !!k) index.push(a, b, at);
        else index.push(b, a, at);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geometry.setIndex(index);
    let at = 0;
    return this.add(geometry, skin, () => weights[at++]);
  }

  /** A sheet: u runs to the wearer's left, v upwards. */
  patch(
    cols: number,
    rows: number,
    at: (u: number, v: number) => V3,
    skin: Skin,
    bones: Weights | ((x: number, y: number, z: number) => Weights)
  ): this {
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        position.push(...at(i / cols, j / rows));
        uv.push(i / cols, j / rows);
        if (i === cols || j === rows) continue;
        const [a, b, c, d] = [
          j * (cols + 1) + i,
          j * (cols + 1) + i + 1,
          (j + 1) * (cols + 1) + i,
          (j + 1) * (cols + 1) + i + 1
        ];
        index.push(a, b, c, b, d, c);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    return this.add(geometry, skin, bones);
  }

  ball(radius: number, at: V3, skin: Skin, bones: Weights, scale: V3 = [1, 1, 1], detail = 12): this {
    const geometry = new THREE.SphereGeometry(radius, detail, Math.ceil(detail * 0.75));
    geometry.scale(...scale);
    geometry.translate(...at);
    return this.add(geometry, skin, bones);
  }

  /** A bar bent through points. */
  wire(
    points: readonly V3[],
    radius: number,
    skin: Skin,
    bones: Weights | ((x: number, y: number, z: number) => Weights),
    steps = 12,
    sides = 6
  ): this {
    const curve = new THREE.CatmullRomCurve3(
      points.map((p) => new THREE.Vector3(...p)),
      false,
      'centripetal'
    );
    return this.add(new THREE.TubeGeometry(curve, steps, radius, sides), skin, bones);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    const set = (name: string, data: number[], size: number): void =>
      void geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    set('position', this.position, 3);
    set('normal', this.normal, 3);
    set('uv', this.uv, 2);
    set('color', this.color, 3);
    set('aSurface', this.surface, 2);
    set('aPart', this.part, 1);
    set('skinWeight', this.skinWeight, 4);
    geometry.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(this.skinIndex, 4));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** Normals across seams: corners at the same place count as one. */
function smoothNormals(geometry: THREE.BufferGeometry): void {
  geometry.computeVertexNormals();
  const p = geometry.getAttribute('position');
  const n = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const sums = new Map<string, [number, number, number]>();
  const keys: string[] = [];
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
    keys.push(key);
    const sum = sums.get(key);
    if (sum) {
      sum[0] += n.getX(i);
      sum[1] += n.getY(i);
      sum[2] += n.getZ(i);
    } else sums.set(key, [n.getX(i), n.getY(i), n.getZ(i)]);
  }
  for (const [i, key] of keys.entries()) {
    const [x, y, z] = sums.get(key)!;
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(i, x / l, y / l, z / l);
  }
}

/** Follows a list of [position, value] pairs smoothly. */
export function profile(points: readonly (readonly [number, number])[], x: number): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++)
    if (x <= points[i][0]) {
      const [a, b] = [points[i - 1], points[i]];
      const t = (x - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * (t * t * (3 - 2 * t));
    }
  return points[points.length - 1][1];
}

export const smooth = (from: number, to: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
