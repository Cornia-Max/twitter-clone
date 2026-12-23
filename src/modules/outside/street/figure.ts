import * as THREE from 'three';
import { rng } from '@/kernel/rng';
import { buildBody, MODEL_HEIGHT } from '../stage/people/body';
import { stand, stride } from '../stage/people/gait';
import { traitsOf } from '../stage/people/looks';
import { newPose, Rig } from '../stage/people/rig';
import type { Look } from '../stage/types';

/** Someone on foot: the same body as indoors, moved by the street. */
export interface Walker {
  group: THREE.Group;
  /** `steps` made so far, `effort` 0 standing .. 1 walking .. 2 running. */
  pose: (steps: number, effort: number) => void;
}

/** A passer-by whom nobody has met yet. */
export function strangerLook(seed: string, country?: string): Look {
  const r = rng(`passer:${seed}`);
  return {
    seed,
    country,
    presents: r.pick(['feminine', 'masculine']),
    age: r.weighted([
      { item: 'young', weight: 4 },
      { item: 'middle', weight: 4 },
      { item: 'older', weight: 2 }
    ]),
    outfit: r.weighted([
      { item: 'casual', weight: 6 },
      { item: 'smart', weight: 3 },
      { item: 'suit', weight: 0.7 },
      { item: 'hi_vis', weight: 0.4 }
    ])
  };
}

function backpack(colour: string): THREE.Group {
  const bag = new THREE.Group();
  const cloth = new THREE.MeshLambertMaterial({ color: colour });
  const part = (radius: number, length: number, at: [number, number, number], flat: number): void => {
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 6, 18), cloth);
    mesh.position.set(...at);
    mesh.scale.set(1.05, 1, flat);
    mesh.castShadow = true;
    bag.add(mesh);
  };
  part(0.125, 0.17, [0, 0, 0], 0.6);
  part(0.085, 0.05, [0, -0.085, -0.07], 0.42);
  return bag;
}

export function walker(look: Look, { bag }: { bag?: string } = {}): Walker {
  const traits = traitsOf(look);
  const rig = new Rig(traits);
  const mesh = new THREE.SkinnedMesh(
    buildBody(traits, look.seed).geometry,
    new THREE.MeshLambertMaterial({ vertexColors: true })
  );
  mesh.add(rig.bone('hips'));
  mesh.bind(rig.skeleton, new THREE.Matrix4());
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  if (bag) {
    const load = backpack(bag);
    load.position.set(0, 0.06, -0.185);
    rig.bone('chest').add(load);
  }
  const group = new THREE.Group();
  group.add(mesh);
  group.scale.setScalar(traits.height / MODEL_HEIGHT);
  const pose = newPose();
  return {
    group,
    pose: (steps, effort) => {
      stand(pose, 0, traits.fem);
      const at = newPose();
      for (const i of [0, 1] as const) {
        pose.hands[i] = at.hands[i];
        pose.feet[i].pitch = 0;
      }
      if (effort > 0.01) stride(pose, steps / 2, Math.min(1, effort), Math.max(0, effort - 1));
      rig.pose(pose);
    }
  };
}

export function disposeTree(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh || node instanceof THREE.Points)) return;
    node.geometry.dispose();
    if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose();
    for (const material of [node.material].flat() as THREE.Material[]) material.dispose();
  });
}
