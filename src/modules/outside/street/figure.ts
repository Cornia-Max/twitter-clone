import * as THREE from 'three';
import { rng } from '@/kernel/rng';

/** Someone on foot, 1.7 m or so, in clothes of their own. Walks by swinging real joints. */
export interface Walker {
  group: THREE.Group;
  /** `phase` in steps, `effort` 0 standing .. 1 walking .. 2 running. */
  pose: (phase: number, effort: number) => void;
}

export interface Clothes {
  skin: string;
  hair: string;
  coat: string;
  trousers: string;
  shoes: string;
  bag?: string;
  long: boolean;
  height: number;
}

const SKIN = ['#f0c9a8', '#e2b08a', '#c98f66', '#a56d47', '#7c4b2f', '#5a3522'];
const HAIR = ['#1d1713', '#2f221a', '#54371f', '#8a5a2e', '#b98b52', '#8d8a87', '#5b2d1c'];
const COAT = [
  '#27364f',
  '#4b5a46',
  '#7b2f2f',
  '#c9b99b',
  '#33383e',
  '#6d7f94',
  '#a6683a',
  '#e4e2dc',
  '#224a4a'
];
const TROUSERS = ['#22262e', '#3a4a66', '#59503f', '#2b2b2b', '#6f7784'];

export function clothesFor(seed: string): Clothes {
  const r = rng(seed);
  return {
    skin: r.pick(SKIN),
    hair: r.pick(HAIR),
    coat: r.pick(COAT),
    trousers: r.pick(TROUSERS),
    shoes: r.pick(['#e9e9e7', '#1c1c1e', '#5a4030']),
    ...(r.float(0, 1) < 0.45 && { bag: r.pick(['#20242b', '#8a6a42', '#3f5a52', '#a33b32']) }),
    long: r.float(0, 1) < 0.4,
    height: r.float(0.94, 1.06)
  };
}

const capsule = (radius: number, length: number): THREE.CapsuleGeometry =>
  new THREE.CapsuleGeometry(radius, length, 5, 12);

export function walker(clothes: Clothes): Walker {
  const group = new THREE.Group();
  const cloth = (colour: string): THREE.MeshLambertMaterial =>
    new THREE.MeshLambertMaterial({ color: colour });
  const coat = cloth(clothes.coat);
  const trousers = cloth(clothes.trousers);
  const skin = cloth(clothes.skin);
  const hair = cloth(clothes.hair);
  const shoes = cloth(clothes.shoes);
  const part = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    [x, y, z]: [number, number, number],
    [sx, sy, sz]: [number, number, number] = [1, 1, 1]
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const joint = (parent: THREE.Object3D, x: number, y: number, z = 0): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    parent.add(pivot);
    return pivot;
  };

  const body = joint(group, 0, 0);
  const hips = joint(body, 0, 0.9);
  part(hips, capsule(0.135, 0.08), trousers, [0, 0, 0], [1.12, 0.9, 0.86]);
  const chest = joint(hips, 0, 0.06);
  part(chest, new THREE.CylinderGeometry(0.2, 0.165, 0.42, 16), coat, [0, 0.24, 0], [1, 1, 0.68]);
  part(chest, capsule(0.092, 0.24), coat, [0, 0.44, 0]).rotation.z = Math.PI / 2;
  part(chest, new THREE.CylinderGeometry(0.172, 0.185, 0.16, 16), coat, [0, 0.0, 0], [1.02, 1, 0.74]);
  part(chest, new THREE.TorusGeometry(0.075, 0.028, 8, 16), coat, [0, 0.52, -0.01]).rotation.x = Math.PI / 2;
  part(chest, new THREE.CylinderGeometry(0.05, 0.055, 0.1, 10), skin, [0, 0.55, 0]);
  const head = joint(chest, 0, 0.68);
  part(head, new THREE.SphereGeometry(0.104, 20, 16), skin, [0, 0, 0.006], [0.9, 1.16, 1.0]);
  part(head, new THREE.SphereGeometry(0.022, 8, 8), skin, [0.096, -0.01, 0]);
  part(head, new THREE.SphereGeometry(0.022, 8, 8), skin, [-0.096, -0.01, 0]);
  part(
    head,
    new THREE.SphereGeometry(0.113, 20, 14, 0, Math.PI * 2, 0, 1.75),
    hair,
    [0, 0.018, -0.014],
    [0.95, 1.14, 1.0]
  ).rotation.x = -0.42;
  if (clothes.long) part(head, capsule(0.082, 0.13), hair, [0, -0.09, -0.055], [1.08, 1, 0.6]);
  if (clothes.bag) {
    const bag = cloth(clothes.bag);
    part(chest, capsule(0.135, 0.17), bag, [0, 0.26, -0.19], [1, 1, 0.62]);
    part(chest, capsule(0.09, 0.05), bag, [0, 0.17, -0.27], [1.05, 1, 0.45]);
    for (const side of [-1, 1]) part(chest, capsule(0.017, 0.3), bag, [side * 0.105, 0.31, 0.12]);
  }

  const legs = [-1, 1].map((side) => {
    const hip = joint(hips, side * 0.088, -0.02);
    part(hip, capsule(0.077, 0.29), trousers, [0, -0.2, 0]);
    const knee = joint(hip, 0, -0.42);
    part(knee, capsule(0.058, 0.29), trousers, [0, -0.18, 0]);
    part(knee, capsule(0.043, 0.15), shoes, [0, -0.415, 0.045], [1, 1, 0.85]).rotation.x = Math.PI / 2;
    return { hip, knee };
  });
  const arms = [-1, 1].map((side) => {
    const shoulder = joint(chest, side * 0.215, 0.43);
    shoulder.rotation.z = side * 0.09;
    part(shoulder, capsule(0.052, 0.21), coat, [0, -0.14, 0]);
    const elbow = joint(shoulder, 0, -0.29);
    part(elbow, capsule(0.043, 0.18), coat, [0, -0.11, 0]);
    part(elbow, new THREE.SphereGeometry(0.043, 10, 8), skin, [0, -0.255, 0.005], [0.8, 1.2, 1]);
    return { shoulder, elbow };
  });
  group.scale.setScalar(clothes.height);

  return {
    group,
    pose: (phase, effort) => {
      const running = Math.max(0, effort - 1);
      const swing = Math.min(1, effort) * (0.48 + running * 0.42);
      legs.forEach(({ hip, knee }, i) => {
        const a = phase * Math.PI + i * Math.PI;
        hip.rotation.x = -Math.sin(a) * swing - running * 0.12;
        knee.rotation.x =
          Math.min(1, effort) * (0.12 + Math.max(0, Math.sin(a - 1.9)) * (0.75 + running * 0.85));
      });
      arms.forEach(({ shoulder, elbow }, i) => {
        const a = phase * Math.PI + i * Math.PI;
        shoulder.rotation.x = Math.sin(a) * swing * 0.85;
        elbow.rotation.x = -0.18 - Math.min(1, effort) * 0.16 - running * 1.1;
      });
      body.position.y = Math.abs(Math.cos(phase * Math.PI)) * 0.028 * Math.min(1, effort) * (1 + running);
      chest.rotation.y = Math.sin(phase * Math.PI) * 0.09 * Math.min(1, effort);
      chest.rotation.x = 0.03 + running * 0.16;
      head.rotation.y = -chest.rotation.y * 0.8;
    }
  };
}

export function disposeTree(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh || node instanceof THREE.Points)) return;
    node.geometry.dispose();
    for (const material of [node.material].flat() as THREE.Material[]) material.dispose();
  });
}
