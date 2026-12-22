import * as THREE from 'three';
import type { MaterialName } from './materials';

/** Measured, bevelled shapes for everything that is built, collected by material and merged into a few meshes. */

export interface Look {
  mat?: MaterialName;
  color?: string;
  rough?: number;
  metal?: number;
  /** Euler angles. */
  rx?: number;
  ry?: number;
  rz?: number;
  /** Bevel in metres. */
  r?: number;
  /** Fibres run across instead of along the longest side. */
  turn?: boolean;
  /** Too small to throw a shadow anybody would see. Decided by size when left out. */
  fine?: boolean;
}

interface Batch {
  position: number[];
  normal: number[];
  uv: number[];
  color: number[];
  surface: number[];
  index: number[];
  /** Triangles that throw no shadow. */
  fine: number[];
}

const v = new THREE.Vector3();
const n = new THREE.Vector3();
const euler = new THREE.Euler();
const local = new THREE.Matrix4();
const full = new THREE.Matrix4();
const normals = new THREE.Matrix3();
const tint = new THREE.Color();

/** A box whose edges are cut and shaded round: 26 corners per direction would be waste, light needs only this. */
function bevelBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const half = [w / 2, h / 2, d / 2];
  const b = Math.max(0.0005, Math.min(r, ...half.map((side) => side * 0.98)));
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const at = new Map<string, number>();
  for (let axis = 0; axis < 3; axis++)
    for (const s of [-1, 1])
      for (const a of [-1, 1])
        for (const c of [-1, 1]) {
          const p = [0, 0, 0];
          const m = [0, 0, 0];
          const signs = [0, 0, 0];
          signs[axis] = s;
          signs[(axis + 1) % 3] = a;
          signs[(axis + 2) % 3] = c;
          for (let i = 0; i < 3; i++) p[i] = signs[i] * (i === axis ? half[i] : half[i] - b);
          m[axis] = s;
          at.set(`${axis}|${signs.join()}`, position.length / 3);
          position.push(...p);
          normal.push(...m);
        }
  const quad = (a: number, b2: number, c: number, e: number): void => {
    // Turn every face outwards whatever order its corners came in.
    const P = (i: number): THREE.Vector3 =>
      new THREE.Vector3(...(position.slice(i * 3, i * 3 + 3) as [number, number, number]));
    const face = P(b2)
      .sub(P(a))
      .cross(P(c).sub(P(a)));
    const out = P(a).add(P(b2)).add(P(c)).add(P(e));
    if (face.dot(out) > 0) index.push(a, b2, c, a, c, e);
    else index.push(a, c, b2, a, e, c);
  };
  const get = (axis: number, signs: number[]): number => at.get(`${axis}|${signs.join()}`)!;
  for (let axis = 0; axis < 3; axis++) {
    const [i, j] = [(axis + 1) % 3, (axis + 2) % 3];
    const signs = (s: number, a: number, c: number): number[] => {
      const out = [0, 0, 0];
      out[axis] = s;
      out[i] = a;
      out[j] = c;
      return out;
    };
    for (const s of [-1, 1])
      quad(
        get(axis, signs(s, -1, -1)),
        get(axis, signs(s, 1, -1)),
        get(axis, signs(s, 1, 1)),
        get(axis, signs(s, -1, 1))
      );
    // The cut edges running along this axis.
    for (const a of [-1, 1])
      for (const c of [-1, 1])
        quad(
          get(i, signs(-1, a, c)),
          get(i, signs(1, a, c)),
          get(j, signs(1, a, c)),
          get(j, signs(-1, a, c))
        );
  }
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) {
        const [a, b2, c] = [0, 1, 2].map((axis) => get(axis, [x, y, z]));
        if (x * y * z > 0) index.push(a, b2, c);
        else index.push(a, c, b2);
      }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
}

export class Kit {
  private readonly batches = new Map<MaterialName, Batch>();
  private base = new THREE.Matrix4();
  private shift = 0;

  /** All following parts belong to something standing here. */
  place(x: number, y: number, z: number, rot: number, variant = 0): this {
    this.base = new THREE.Matrix4().makeRotationY(rot).setPosition(x, y, z);
    this.shift = (variant % 97) * 0.137;
    return this;
  }

  /** Draws with a local turn and move added, for things made of turned parts. */
  within(x: number, y: number, z: number, ry: number, draw: () => void, rx = 0, rz = 0): void {
    const before = this.base;
    this.base = before
      .clone()
      .multiply(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z)
      );
    draw();
    this.base = before;
  }

  /** Any geometry. Without coordinates of its own the texture is laid on in metres from the closest side. */
  add(geometry: THREE.BufferGeometry, x: number, y: number, z: number, look: Look = {}, ownUv = false): this {
    const { mat = 'solid', color = '#ffffff', rough = mat === 'solid' ? 0.6 : 1, metal = 0 } = look;
    let batch = this.batches.get(mat);
    if (!batch)
      this.batches.set(
        mat,
        (batch = { position: [], normal: [], uv: [], color: [], surface: [], index: [], fine: [] })
      );
    const p = geometry.getAttribute('position');
    const m = geometry.getAttribute('normal');
    const own = ownUv ? geometry.getAttribute('uv') : undefined;
    local
      .makeRotationFromEuler(euler.set(look.rx ?? 0, look.ry ?? 0, look.rz ?? 0, 'YXZ'))
      .setPosition(x, y, z);
    full.multiplyMatrices(this.base, local);
    normals.getNormalMatrix(full);
    tint.set(color);
    let lengthwise = 0;
    geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(v);
    const [thin, middle] = size.toArray().sort((a, b) => a - b);
    const fine = look.fine ?? (middle < 0.022 || (thin < 0.007 && middle < 0.09));
    if (!own) {
      lengthwise = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
    }
    const start = batch.position.length / 3;
    const offset = this.shift + start * 0.0137;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      n.fromBufferAttribute(m, i);
      if (own) batch.uv.push(own.getX(i), own.getY(i));
      else {
        const [ax, ay, az] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
        const axis = ay >= ax && ay >= az ? 1 : ax >= az ? 0 : 2;
        const c = [v.x, v.y, v.z];
        let [a, b] = [0, 1, 2].filter((k) => k !== axis);
        if (axis === 0) [a, b] = [2, 1];
        if ((lengthwise === b) !== !!look.turn && lengthwise !== axis) [a, b] = [b, a];
        batch.uv.push(c[a] + offset, c[b] + offset * 0.7);
      }
      v.applyMatrix4(full);
      n.applyMatrix3(normals).normalize();
      batch.position.push(v.x, v.y, v.z);
      batch.normal.push(n.x, n.y, n.z);
      batch.color.push(tint.r, tint.g, tint.b);
      batch.surface.push(rough, metal);
    }
    const index = geometry.getIndex();
    const list = fine ? batch.fine : batch.index;
    if (index) for (let i = 0; i < index.count; i++) list.push(start + index.getX(i));
    else for (let i = 0; i < p.count; i++) list.push(start + i);
    geometry.dispose();
    return this;
  }

  /** Middle of the box at x, z; its underside at y. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, look: Look = {}): this {
    return this.add(bevelBox(w, h, d, look.r ?? 0.004), x, y + h / 2, z, look);
  }

  /** Underside at y. */
  cyl(
    top: number,
    bottom: number,
    h: number,
    x: number,
    y: number,
    z: number,
    look: Look & { sides?: number; open?: boolean } = {}
  ): this {
    const sides = look.sides ?? (Math.max(top, bottom) > 0.12 ? 32 : 12);
    const bevel = Math.min(look.r ?? 0.004, h / 3, Math.max(top, bottom) * 0.4);
    const points = look.open
      ? [new THREE.Vector2(bottom, 0), new THREE.Vector2(top, h)]
      : [
          new THREE.Vector2(0.0001, 0),
          new THREE.Vector2(Math.max(0.0001, bottom - bevel), 0),
          new THREE.Vector2(bottom, bevel),
          new THREE.Vector2(top, h - bevel),
          new THREE.Vector2(Math.max(0.0001, top - bevel), h),
          new THREE.Vector2(0.0001, h)
        ];
    return this.add(flatLathe(points, sides), x, y, z, look);
  }

  /** A turned shape from its outline, listed bottom to top as [radius, height]. */
  lathe(
    outline: readonly (readonly [number, number])[],
    x: number,
    y: number,
    z: number,
    look: Look & { sides?: number } = {}
  ): this {
    const geometry = new THREE.LatheGeometry(
      outline.map(([a, b]) => new THREE.Vector2(Math.max(a, 0.0001), b)),
      look.sides ?? 28
    );
    return this.add(geometry, x, y, z, look);
  }

  /** A round bar bent through points. */
  tube(
    points: readonly (readonly [number, number, number])[],
    radius: number,
    look: Look & { smooth?: boolean; steps?: number } = {}
  ): this {
    const at = points.map((p) => new THREE.Vector3(...p));
    const curve = look.smooth === false ? polyline(at) : new THREE.CatmullRomCurve3(at, false, 'centripetal');
    const steps = look.steps ?? Math.max(4, points.length * 5);
    return this.add(
      new THREE.TubeGeometry(curve, steps, radius, radius > 0.03 ? 12 : radius > 0.006 ? 7 : 4),
      0,
      0,
      0,
      radius < 0.0075 ? { fine: true, ...look } : look
    );
  }

  /** A straight bar from one point to another. */
  bar(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    radius: number,
    look: Look & { end?: number } = {}
  ): this {
    const from = new THREE.Vector3(...a);
    const along = new THREE.Vector3(...b).sub(from);
    const geometry = new THREE.CylinderGeometry(
      look.end ?? radius,
      radius,
      along.length(),
      radius > 0.03 ? 16 : radius > 0.005 ? 9 : 5
    );
    geometry.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize())
    );
    const middle = from.addScaledVector(along, 0.5);
    return this.add(geometry, middle.x, middle.y, middle.z, radius < 0.0075 ? { fine: true, ...look } : look);
  }

  /** A stuffed box: bulging sides, soft corners. Middle at x, z, underside at y. */
  cushion(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    look: Look & { puff?: number } = {}
  ): this {
    const geometry = new THREE.BoxGeometry(2, 2, 2, 8, 6, 8);
    const p = geometry.getAttribute('position') as THREE.BufferAttribute;
    const puff = look.puff ?? 0.22;
    const e = 5.5;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const [ax, ay, az] = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
      const k = 1 / Math.pow(ax ** e + ay ** e + az ** e, 1 / e);
      v.multiplyScalar(k);
      const bulge = 1 + puff * (1 - v.x * v.x) * (1 - v.z * v.z);
      p.setXYZ(i, (v.x * w) / 2, ((v.y * h) / 2) * (1 - puff * 0.35) * bulge, (v.z * d) / 2);
    }
    const smooth = weld(geometry);
    return this.add(smooth, x, y + h / 2, z, { mat: 'fabric', ...look });
  }

  ball(
    radius: number,
    x: number,
    y: number,
    z: number,
    look: Look & { sy?: number; sides?: number } = {}
  ): this {
    const geometry = new THREE.SphereGeometry(radius, look.sides ?? 20, Math.ceil((look.sides ?? 20) * 0.7));
    if (look.sy) geometry.scale(1, look.sy, 1);
    geometry.computeVertexNormals();
    return this.add(geometry, x, y, z, look);
  }

  /** A flat shape in the x-y plane pushed out along z, starting at z. */
  plate(
    outline: readonly (readonly [number, number])[],
    depth: number,
    x: number,
    y: number,
    z: number,
    look: Look & { holes?: (readonly [number, number])[][] } = {}
  ): this {
    const shape = new THREE.Shape(outline.map(([a, b]) => new THREE.Vector2(a, b)));
    for (const hole of look.holes ?? [])
      shape.holes.push(new THREE.Path(hole.map(([a, b]) => new THREE.Vector2(a, b))));
    return this.add(
      new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 12 }),
      x,
      y,
      z,
      look
    );
  }

  /** A single rectangle looking along +z with texture coordinates 0..1, for screens, pictures and paper. */
  card(w: number, h: number, x: number, y: number, z: number, look: Look = {}): this {
    return this.add(new THREE.PlaneGeometry(w, h), x, y, z, look, true);
  }

  build(material: (name: MaterialName) => THREE.Material): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    for (const [name, batch] of this.batches) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.position, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(batch.normal, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(batch.uv, 2));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(batch.color, 3));
      geometry.setAttribute('aSurface', new THREE.Float32BufferAttribute(batch.surface, 2));
      const casting = batch.index.length;
      geometry.setIndex(batch.index.concat(batch.fine));
      const mesh = new THREE.Mesh(geometry, material(name));
      if (batch.fine.length) {
        mesh.onBeforeShadow = () => geometry.setDrawRange(0, casting);
        mesh.onAfterShadow = () => geometry.setDrawRange(0, Infinity);
      }
      mesh.name = name;
      const clear = name === 'glass' || name === 'glow';
      mesh.castShadow = !clear;
      mesh.receiveShadow = !clear;
      if (name === 'glass') mesh.renderOrder = 5;
      meshes.push(mesh);
    }
    this.batches.clear();
    return meshes;
  }
}

function polyline(points: THREE.Vector3[]): THREE.Curve<THREE.Vector3> {
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 1; i < points.length; i++) path.add(new THREE.LineCurve3(points[i - 1], points[i]));
  return path;
}

/** A lathe whose rings do not share normals where the outline turns sharply. */
function flatLathe(points: THREE.Vector2[], sides: number): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    const along = b.clone().sub(a);
    const out = new THREE.Vector2(along.y, -along.x).normalize();
    // The narrow bevel rings take the average of their neighbours, which makes the edge look round.
    const soft = i === 1 || i === points.length - 3;
    const start = position.length / 3;
    for (let s = 0; s <= sides; s++) {
      const turn = (s / sides) * Math.PI * 2;
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      for (const [k, p] of [a, b].entries()) {
        let use = out;
        if (soft && points.length > 3) {
          const before = points[i + (k ? 1 : -1)];
          const after = points[i + (k ? 2 : 0)];
          const t = after.clone().sub(before);
          use = new THREE.Vector2(t.y, -t.x).normalize();
        }
        position.push(p.x * cos, p.y, p.x * sin);
        normal.push(use.x * cos, use.y, use.x * sin);
      }
    }
    for (let s = 0; s < sides; s++) {
      const o = start + s * 2;
      index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
}

/** Joins corners that lie on each other, so that shading runs across former edges. */
export function weld(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = geometry.getAttribute('position');
  const known = new Map<string, number>();
  const map: number[] = [];
  const position: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((c) => Math.round(c * 1e5)).join();
    let at = known.get(key);
    if (at === undefined) {
      known.set(key, (at = position.length / 3));
      position.push(p.getX(i), p.getY(i), p.getZ(i));
    }
    map.push(at);
  }
  const old = geometry.getIndex()!;
  const index: number[] = [];
  for (let i = 0; i < old.count; i += 3) {
    const [a, b, c] = [map[old.getX(i)], map[old.getX(i + 1)], map[old.getX(i + 2)]];
    if (a !== b && b !== c && a !== c) index.push(a, b, c);
  }
  geometry.dispose();
  const joined = new THREE.BufferGeometry();
  joined.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  joined.setIndex(index);
  joined.computeVertexNormals();
  return joined;
}
