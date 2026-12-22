import * as THREE from 'three';
import type { Plan, Wall } from '../plan';
import type { Sky } from './sky';

/**
 * The light of a room, worked out once and looked up everywhere: daylight falls in through the real windows, lamps shine,
 * and both bounce off floor, walls and furniture. The room is cut into small cubes; for a few dozen directions the light
 * is carried through them slice by slice. Each cube keeps how much light passes and from where.
 */
export interface Lamp {
  at: [number, number, number];
  color: THREE.Color;
  /** Radiant intensity. */
  power: number;
  reach: number;
}

/** The six sides of the room box in the order -x +x -y +y -z +z. */
const PAD = 1;

export interface Occupancy {
  nx: number;
  ny: number;
  nz: number;
  cell: number;
  min: THREE.Vector3;
  /** How much of a cube is filled, 0..1. */
  cover: Float32Array;
  /** Its colour, three per cube. */
  albedo: Float32Array;
}

/** Fills the cubes that surfaces run through. */
export function occupy(plan: Plan, meshes: THREE.Mesh[], cell: number): Occupancy {
  const height = plan.h;
  const nx = Math.ceil(plan.w / cell) + 2 * PAD;
  const ny = Math.ceil(height / cell) + 2 * PAD;
  const nz = Math.ceil(plan.d / cell) + 2 * PAD;
  const min = new THREE.Vector3(-plan.w / 2 - PAD * cell, -PAD * cell, -plan.d / 2 - PAD * cell);
  const area = new Float32Array(nx * ny * nz);
  const albedo = new Float32Array(nx * ny * nz * 3);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const step = cell * 0.55;
  for (const mesh of meshes) {
    if (mesh.name === 'glass' || mesh.name === 'glow') continue;
    const position = mesh.geometry.getAttribute('position');
    const color = mesh.geometry.getAttribute('color');
    const index = mesh.geometry.getIndex()!;
    const weight = mesh.name === 'leaf' ? 0.5 : 1;
    for (let t = 0; t < index.count; t += 3) {
      const i = index.getX(t);
      a.fromBufferAttribute(position, i);
      b.fromBufferAttribute(position, index.getX(t + 1));
      c.fromBufferAttribute(position, index.getX(t + 2));
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      const size = ab.length();
      const other = ac.length();
      const surface = ab.clone().cross(ac).length() / 2;
      if (surface < 1e-7) continue;
      const n = Math.max(1, Math.ceil(size / step));
      const m = Math.max(1, Math.ceil(other / step));
      let samples = 0;
      const cells: number[] = [];
      for (let u = 0; u < n; u++)
        for (let w = 0; w < m; w++) {
          let s = (u + 0.5) / n;
          let q = (w + 0.5) / m;
          if (s + q > 1) [s, q] = n * m === 1 ? [1 / 3, 1 / 3] : [1 - s, 1 - q];
          const x = Math.floor((a.x + ab.x * s + ac.x * q - min.x) / cell);
          const y = Math.floor((a.y + ab.y * s + ac.y * q - min.y) / cell);
          const z = Math.floor((a.z + ab.z * s + ac.z * q - min.z) / cell);
          samples++;
          if (x < 1 || y < 1 || z < 1 || x >= nx - 1 || y >= ny - 1 || z >= nz - 1) continue;
          cells.push(x + nx * (y + ny * z));
        }
      const share = (surface / samples) * weight;
      const [r, g, bl] = [color.getX(i), color.getY(i), color.getZ(i)];
      for (const at of cells) {
        area[at] += share;
        albedo[at * 3] += r * share;
        albedo[at * 3 + 1] += g * share;
        albedo[at * 3 + 2] += bl * share;
      }
    }
  }
  const cover = new Float32Array(area.length);
  const full = 2 * cell * cell;
  for (let i = 0; i < area.length; i++) {
    if (!area[i]) continue;
    cover[i] = Math.min(1, Math.pow(area[i] / full, 1.4));
    for (let k = 0; k < 3; k++) albedo[i * 3 + k] /= area[i];
  }
  return { nx, ny, nz, cell, min, cover, albedo };
}

/** Spreads directions evenly over the sphere. */
function directions(count: number, turn: number): THREE.Vector3[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(1 - y * y);
    return new THREE.Vector3(Math.cos(golden * i + turn) * r, y, Math.sin(golden * i + turn) * r);
  });
}

export interface BakeInput {
  plan: Plan;
  room: Occupancy;
  sky: Sky;
  lamps: Lamp[];
  wall: THREE.Color;
  accent?: { wall: Wall; color: THREE.Color };
  floor: THREE.Color;
}

export interface Baked {
  a: THREE.Data3DTexture;
  b: THREE.Data3DTexture;
  size: THREE.Vector3;
  /** Average light one metre above the floor. */
  mean: number;
}

/** Works in slices so that the page stays responsive; the result comes with the last step. */
export function* bake({ plan, room, sky, lamps, wall, accent, floor }: BakeInput): Generator<void, Baked> {
  const { nx, ny, nz, cell, min, cover, albedo } = room;
  const count = nx * ny * nz;
  const at = (x: number, y: number, z: number): number => x + nx * (y + ny * z);

  // The skin of the box: walls, floor, ceiling and the holes in them.
  const skin = new Uint8Array(count); // 0 inside, 1 surface, 2 window
  const skinAlbedo = new Float32Array(count * 3);
  const windows: number[] = [];
  const holes = plan.openings.filter(
    (o) => o.kind !== 'door' && o.kind !== 'lift' && (!plan.outdoor || o.wall === 'front')
  );
  const holeAt = (side: Wall, along: number, y: number): boolean =>
    holes.some((o) => o.wall === side && Math.abs(along - o.at) < o.width / 2 && y > o.sill && y < o.head);
  const wallTint = (side: Wall): THREE.Color => (accent?.wall === side ? accent.color : wall);
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        if (x && y && z && x < nx - 1 && y < ny - 1 && z < nz - 1) continue;
        const i = at(x, y, z);
        const px = min.x + (x + 0.5) * cell;
        const py = min.y + (y + 0.5) * cell;
        const pz = min.z + (z + 0.5) * cell;
        let color = floor;
        let open = false;
        if (y === 0) color = floor;
        else if (y === ny - 1) {
          color = CEILING;
          open = plan.outdoor;
        } else {
          const side: Wall = z === 0 ? 'back' : x === 0 ? 'left' : z === nz - 1 ? 'front' : 'right';
          open = holeAt(side, side === 'back' || side === 'front' ? px : pz, py);
          if (plan.outdoor && (side === 'front' || side === 'right')) open = true;
          color = wallTint(side);
        }
        skin[i] = open ? 2 : 1;
        if (open) windows.push(i);
        skinAlbedo.set([color.r, color.g, color.b], i * 3);
      }

  // Where the sun reaches through a window.
  const emit = new Float32Array(count * 3);
  if (sky.sunPower > 0.01) {
    const d = sky.sunDirection;
    const strength = (sky.sunPower * Math.max(0.12, d.y)) / Math.PI;
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny - 1; y++)
        for (let x = 0; x < nx; x++) {
          const i = at(x, y, z);
          const isFloor = y === 0 && skin[i] === 1;
          if (!isFloor && (skin[i] || cover[i] < 0.3)) continue;
          let px = x + 0.5 + d.x * 1.8;
          let py = y + 0.5 + d.y * 1.8;
          let pz = z + 0.5 + d.z * 1.8;
          let through = 1;
          for (let s = 0; s < 400; s++) {
            const ix = Math.floor(px);
            const iy = Math.floor(py);
            const iz = Math.floor(pz);
            if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) break;
            const j = at(ix, iy, iz);
            if (skin[j]) {
              if (skin[j] !== 2) through = 0;
              break;
            }
            through *= 1 - cover[j];
            if (through < 0.05) break;
            px += d.x * 0.9;
            py += d.y * 0.9;
            pz += d.z * 0.9;
          }
          if (through < 0.05) continue;
          const from = isFloor ? skinAlbedo : albedo;
          emit[i * 3] = from[i * 3] * strength * sky.sunColor.r * through;
          emit[i * 3 + 1] = from[i * 3 + 1] * strength * sky.sunColor.g * through;
          emit[i * 3 + 2] = from[i * 3 + 2] * strength * sky.sunColor.b * through;
        }
  }
  yield;

  const mean = new Float32Array(count * 3);
  const lean = new Float32Array(count * 3);
  const lampMean = new Float32Array(count * 3);
  const lampLean = new Float32Array(count * 3);
  for (const lamp of lamps) {
    const cx = (lamp.at[0] - min.x) / cell;
    const cy = (lamp.at[1] - min.y) / cell;
    const cz = (lamp.at[2] - min.z) / cell;
    const reach = lamp.reach / cell;
    for (let z = Math.max(0, Math.floor(cz - reach)); z < Math.min(nz, cz + reach); z++)
      for (let y = Math.max(0, Math.floor(cy - reach)); y < Math.min(ny, cy + reach); y++)
        for (let x = Math.max(0, Math.floor(cx - reach)); x < Math.min(nx, cx + reach); x++) {
          const dx = cx - x - 0.5;
          const dy = cy - y - 0.5;
          const dz = cz - z - 0.5;
          const far = Math.hypot(dx, dy, dz);
          if (far > reach) continue;
          let through = 1;
          for (let s = 1.6; s < far - 2.2 && through > 0.03; s += 1) {
            const j = at(
              Math.floor(x + 0.5 + (dx / far) * s),
              Math.floor(y + 0.5 + (dy / far) * s),
              Math.floor(z + 0.5 + (dz / far) * s)
            );
            if (!skin[j]) through *= 1 - cover[j] * 0.85;
          }
          if (through <= 0.03) continue;
          const metres = Math.max(0.16, far * cell);
          const fade = Math.pow(1 - far / reach, 2);
          const strength = (lamp.power * through * fade) / (4 * Math.PI * metres * metres);
          const i = at(x, y, z) * 3;
          for (const [k, c] of [lamp.color.r, lamp.color.g, lamp.color.b].entries())
            lampMean[i + k] += strength * c;
          const w = strength / Math.max(far, 0.001);
          lampLean[i] += w * dx;
          lampLean[i + 1] += w * dy;
          lampLean[i + 2] += w * dz;
        }
    yield;
  }

  const flow = new Float32Array(count * 3);
  const size = [nx, ny, nz];
  const stride = [1, nx, nx * ny];
  const ceilingGlow = sky.ceiling;

  for (const [pass, amount] of [18, 40].entries()) {
    // What every surface sends back: its own glow plus the light that reached it in the pass before.
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      if (!skin[i] && cover[i] === 0) continue;
      const tint = skin[i] ? skinAlbedo : albedo;
      for (let k = 0; k < 3; k++) {
        const j = i * 3 + k;
        const before = pass ? mean[j] : sky.guess;
        out[j] = emit[j] + tint[j] * (before + lampMean[j] * 1.6);
      }
    }
    if (!plan.outdoor)
      for (let z = 0; z < nz; z++)
        for (let x = 0; x < nx; x++) {
          const j = at(x, ny - 1, z) * 3;
          out[j] += ceilingGlow.r;
          out[j + 1] += ceilingGlow.g;
          out[j + 2] += ceilingGlow.b;
        }
    mean.fill(0);
    lean.fill(0);
    yield;
    const rays = directions(amount, pass * 1.3);
    const share = 1 / amount;
    for (const ray of rays) {
      // Light coming from `ray` travels the other way.
      const travel = [-ray.x, -ray.y, -ray.z];
      const major = [0, 1, 2].reduce((m, k) => (Math.abs(travel[k]) > Math.abs(travel[m]) ? k : m), 0);
      const [ua, va] = [0, 1, 2].filter((k) => k !== major);
      const forward = travel[major] > 0;
      const su = travel[ua] / Math.abs(travel[major]);
      const sv = travel[va] / Math.abs(travel[major]);
      const fu = Math.floor(-su);
      const fv = Math.floor(-sv);
      const wu = -su - fu;
      const wv = -sv - fv;
      const [w00, w10, w01, w11] = [(1 - wu) * (1 - wv), wu * (1 - wv), (1 - wu) * wv, wu * wv];
      const nu = size[ua];
      const nv = size[va];
      const nm = size[major];
      const skyLight = sky.radiance(ray);
      for (let i = 0; i < count; i++) {
        if (!skin[i]) continue;
        const j = i * 3;
        if (skin[i] === 2) {
          flow[j] = skyLight.r;
          flow[j + 1] = skyLight.g;
          flow[j + 2] = skyLight.b;
        } else {
          flow[j] = out[j];
          flow[j + 1] = out[j + 1];
          flow[j + 2] = out[j + 2];
        }
      }
      const back = forward ? -stride[major] : stride[major];
      for (let step = 1; step < nm - 1; step++) {
        const m = forward ? step : nm - 1 - step;
        for (let b = 1; b < nv - 1; b++) {
          const v0 = Math.min(nv - 1, Math.max(0, b + fv));
          const v1 = Math.min(nv - 1, Math.max(0, b + fv + 1));
          const row = m * stride[major] + b * stride[va];
          const row0 = m * stride[major] + back + v0 * stride[va];
          const row1 = m * stride[major] + back + v1 * stride[va];
          for (let a = 1; a < nu - 1; a++) {
            const u0 = Math.min(nu - 1, Math.max(0, a + fu)) * stride[ua];
            const u1 = Math.min(nu - 1, Math.max(0, a + fu + 1)) * stride[ua];
            const p00 = (row0 + u0) * 3;
            const p10 = (row0 + u1) * 3;
            const p01 = (row1 + u0) * 3;
            const p11 = (row1 + u1) * 3;
            const i = row + a * stride[ua];
            const j = i * 3;
            const r = flow[p00] * w00 + flow[p10] * w10 + flow[p01] * w01 + flow[p11] * w11;
            const g = flow[p00 + 1] * w00 + flow[p10 + 1] * w10 + flow[p01 + 1] * w01 + flow[p11 + 1] * w11;
            const bl = flow[p00 + 2] * w00 + flow[p10 + 2] * w10 + flow[p01 + 2] * w01 + flow[p11 + 2] * w11;
            mean[j] += r * share;
            mean[j + 1] += g * share;
            mean[j + 2] += bl * share;
            const light = (r * 0.3 + g * 0.55 + bl * 0.15) * share;
            lean[j] += light * ray.x;
            lean[j + 1] += light * ray.y;
            lean[j + 2] += light * ray.z;
            const c = cover[i];
            if (c > 0) {
              flow[j] = r * (1 - c) + out[j] * c;
              flow[j + 1] = g * (1 - c) + out[j + 1] * c;
              flow[j + 2] = bl * (1 - c) + out[j + 2] * c;
            } else {
              flow[j] = r;
              flow[j + 1] = g;
              flow[j + 2] = bl;
            }
          }
        }
      }
      yield;
    }
    // Walls and floor themselves were never crossed: they get what arrives at the cube in front of them.
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const i = at(x, y, z);
          if (!skin[i]) continue;
          const j =
            at(
              Math.min(nx - 2, Math.max(1, x)),
              Math.min(ny - 2, Math.max(1, y)),
              Math.min(nz - 2, Math.max(1, z))
            ) * 3;
          for (let k = 0; k < 3; k++) {
            mean[i * 3 + k] = mean[j + k];
            lean[i * 3 + k] = lean[j + k];
          }
        }
    yield;
  }

  const half = THREE.DataUtils.toHalfFloat;
  const dataA = new Uint16Array(count * 4);
  const dataB = new Uint16Array(count * 4);
  let sum = 0;
  let counted = 0;
  const level = Math.round(1.1 / cell);
  for (let i = 0; i < count; i++) {
    const j = i * 3;
    const r = mean[j] + lampMean[j];
    const g = mean[j + 1] + lampMean[j + 1];
    const b = mean[j + 2] + lampMean[j + 2];
    const light = Math.max(1e-5, r * 0.3 + g * 0.55 + b * 0.15);
    dataA[i * 4] = half(Math.min(r, 60));
    dataA[i * 4 + 1] = half(Math.min(g, 60));
    dataA[i * 4 + 2] = half(Math.min(b, 60));
    dataA[i * 4 + 3] = half(1 - cover[i]);
    for (let k = 0; k < 3; k++)
      dataB[i * 4 + k] = half(Math.max(-1, Math.min(1, (lean[j + k] + lampLean[j + k]) / light)));
    if (!skin[i] && Math.floor(i / nx) % ny === level && cover[i] < 0.1) {
      sum += light;
      counted++;
    }
    if (i % 60000 === 0) yield;
  }
  const texture = (data: Uint16Array<ArrayBuffer>): THREE.Data3DTexture => {
    const made = new THREE.Data3DTexture(data, nx, ny, nz);
    made.format = THREE.RGBAFormat;
    made.type = THREE.HalfFloatType;
    made.minFilter = made.magFilter = THREE.LinearFilter;
    made.wrapS = made.wrapT = made.wrapR = THREE.ClampToEdgeWrapping;
    made.needsUpdate = true;
    return made;
  };
  return {
    a: texture(dataA),
    b: texture(dataB),
    size: new THREE.Vector3(nx, ny, nz).multiplyScalar(cell),
    mean: sum / Math.max(1, counted)
  };
}

const CEILING = new THREE.Color('#e8e6e0');
