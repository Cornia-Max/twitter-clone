import * as THREE from 'three';
import { armDirection, joints } from './body';
import { BONES } from './flesh';
import type { BoneName } from './flesh';
import type { Traits } from './looks';

/** What the body should do, in the model's own space (1.75 m tall, looking along +z). */
export interface HandGoal {
  at: THREE.Vector3;
  /** Where the fingers point, and where the palm faces. */
  fingers: THREE.Vector3;
  palm: THREE.Vector3;
  curl: number;
  index: number;
}

export interface FootGoal {
  at: THREE.Vector3;
  yaw: number;
  pitch: number;
}

export interface Pose {
  hips: THREE.Vector3;
  hipsPitch: number;
  hipsYaw: number;
  hipsRoll: number;
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  /** Relative to the chest. */
  headYaw: number;
  headPitch: number;
  headRoll: number;
  shrug: number;
  breath: number;
  jaw: number;
  blink: number;
  eyeYaw: number;
  eyePitch: number;
  hands: [HandGoal, HandGoal];
  feet: [FootGoal, FootGoal];
}

const v = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

export const newPose = (): Pose => ({
  hips: v(0, 0.94, 0),
  hipsPitch: 0,
  hipsYaw: 0,
  hipsRoll: 0,
  spinePitch: 0,
  spineYaw: 0,
  spineRoll: 0,
  headYaw: 0,
  headPitch: 0,
  headRoll: 0,
  shrug: 0,
  breath: 0,
  jaw: 0,
  blink: 0,
  eyeYaw: 0,
  eyePitch: 0,
  hands: [
    { at: v(0.24, 0.85, 0.03), fingers: v(0, -1, 0.1), palm: v(-1, 0, 0), curl: 0.4, index: 0.3 },
    { at: v(-0.24, 0.85, 0.03), fingers: v(0, -1, 0.1), palm: v(1, 0, 0), curl: 0.4, index: 0.3 }
  ],
  feet: [
    { at: v(0.09, 0.082, 0), yaw: 0.12, pitch: 0 },
    { at: v(-0.09, 0.082, 0), yaw: -0.12, pitch: 0 }
  ]
});

/** The rotation that carries one pair of directions onto another. The second of each pair is made square to the first. */
function between(
  a: THREE.Vector3,
  b: THREE.Vector3,
  toA: THREE.Vector3,
  toB: THREE.Vector3,
  out: THREE.Quaternion
): THREE.Quaternion {
  const from = basis(a, b);
  const to = basis(toA, toB);
  return out.setFromRotationMatrix(to.multiply(from.transpose()));
}

function basis(a: THREE.Vector3, b: THREE.Vector3): THREE.Matrix4 {
  const x = a.clone().normalize();
  const y = b.clone().addScaledVector(x, -b.dot(x));
  if (y.lengthSq() < 1e-8) y.set(x.y, x.z, x.x).addScaledVector(x, -(x.y * x.x + x.z * x.y + x.x * x.z));
  y.normalize();
  return new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y));
}

const FORWARD = v(0, 0, 1);
const DOWN = v(0, -1, 0);

export class Rig {
  readonly bones: THREE.Bone[];
  readonly skeleton: THREE.Skeleton;
  private readonly rest: ReturnType<typeof joints>;
  /** Position and turn of every bone in model space, filled while posing. */
  private readonly at = new Map<BoneName, THREE.Vector3>();
  private readonly turn = new Map<BoneName, THREE.Quaternion>();

  constructor(t: Traits) {
    this.rest = joints(t);
    const { rest } = this;
    this.bones = BONES.map((name) => {
      const bone = new THREE.Bone();
      bone.name = name;
      return bone;
    });
    for (const [i, name] of BONES.entries()) {
      const { at, parent } = rest[name];
      const from = parent ? rest[parent].at : [0, 0, 0];
      this.bones[i].position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
      if (parent) this.bones[BONES.indexOf(parent)].add(this.bones[i]);
    }
    this.skeleton = new THREE.Skeleton(
      this.bones,
      BONES.map((name) =>
        new THREE.Matrix4().makeTranslation(-rest[name].at[0], -rest[name].at[1], -rest[name].at[2])
      )
    );
  }

  bone(name: BoneName): THREE.Bone {
    return this.bones[BONES.indexOf(name)];
  }

  private place(name: BoneName): THREE.Vector3 {
    const { parent, at } = this.rest[name];
    if (!parent) return this.bone(name).position.clone();
    const from = this.rest[parent].at;
    return v(at[0] - from[0], at[1] - from[1], at[2] - from[2])
      .applyQuaternion(this.turn.get(parent)!)
      .add(this.at.get(parent)!);
  }

  /** Sets a turn relative to the parent and remembers the result in model space. */
  private local(name: BoneName, q: THREE.Quaternion): void {
    const { parent } = this.rest[name];
    this.at.set(name, this.place(name));
    this.turn.set(name, parent ? this.turn.get(parent)!.clone().multiply(q) : q.clone());
    this.bone(name).quaternion.copy(q);
  }

  private model(name: BoneName, q: THREE.Quaternion): void {
    const { parent } = this.rest[name];
    this.local(name, parent ? this.turn.get(parent)!.clone().invert().multiply(q) : q);
  }

  /** Where the eyes are right now, in model space. */
  eyes(): THREE.Vector3 {
    const head = this.turn.get('head');
    if (!head) return v(0, 1.64, 0.08);
    const [x, y, z] = this.rest.head.at;
    const eye = this.rest.eyeL.at;
    return v(-x, eye[1] - y, eye[2] - z)
      .applyQuaternion(head)
      .add(this.at.get('head')!);
  }

  chestTurn(): THREE.Quaternion {
    return this.turn.get('chest') ?? new THREE.Quaternion();
  }

  pose(p: Pose): void {
    const euler = new THREE.Euler();
    const q = new THREE.Quaternion();
    const set = (name: BoneName, x: number, y: number, z: number): void =>
      this.local(name, q.setFromEuler(euler.set(x, y, z, 'YXZ')));
    this.bone('hips').position.copy(p.hips);
    set('hips', p.hipsPitch, p.hipsYaw, p.hipsRoll);
    set('spine', p.spinePitch * 0.55, p.spineYaw * 0.4, p.spineRoll * 0.5 - p.hipsRoll * 0.6);
    set(
      'chest',
      p.spinePitch * 0.45 - p.breath * 0.012,
      p.spineYaw * 0.6,
      p.spineRoll * 0.5 - p.hipsRoll * 0.4
    );
    const swell = 1 + p.breath * 0.012;
    this.bone('chest').scale.set(1 + p.breath * 0.004, 1, swell);
    set('neck', p.headPitch * 0.38 + 0.02, p.headYaw * 0.4, p.headRoll * 0.4);
    set('head', p.headPitch * 0.62 - 0.02, p.headYaw * 0.6, p.headRoll * 0.6);
    set('jaw', p.jaw, 0, 0);
    set('lids', p.blink * 0.62 + THREE.MathUtils.clamp(p.eyePitch, -0.15, 0.4) * 0.6, 0, 0);
    set('eyeL', p.eyePitch, p.eyeYaw, 0);
    set('eyeR', p.eyePitch, p.eyeYaw, 0);
    for (const i of [0, 1] as const) {
      this.arm(i, p);
      this.leg(i, p.feet[i]);
    }
  }

  private arm(i: 0 | 1, p: Pose): void {
    const hand = p.hands[i];
    const side = i ? -1 : 1;
    const S = i ? 'R' : 'L';
    const chest = this.turn.get('chest')!;
    // Shoulders lift and come forward when the arm reaches far.
    const reach = hand.at.clone().sub(v(side * 0.17, 1.4, 0).applyQuaternion(chest));
    const raise = p.shrug + Math.max(0, hand.at.y - 1.35) * 0.35 + p.breath * 0.01;
    const forth = THREE.MathUtils.clamp(reach.z - 0.3, 0, 0.3) * 0.9;
    this.local(
      `shoulder${S}`,
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -side * forth, side * raise))
    );

    const from = this.place(`upperArm${S}`);
    const [a, b] = [this.length(`upperArm${S}`, `foreArm${S}`), this.length(`foreArm${S}`, `hand${S}`)];
    const way = hand.at.clone().sub(from);
    const far = THREE.MathUtils.clamp(way.length(), Math.abs(a - b) + 0.06, (a + b) * 0.996);
    way.normalize();
    // Elbows hang down and a little out; hands held high push them outwards.
    const high = THREE.MathUtils.smoothstep(hand.at.y, 1.2, 1.6);
    const pole = v(side * (0.42 + high * 0.5), -0.85, -0.42 + high * 0.3).applyQuaternion(chest);
    pole.addScaledVector(way, -pole.dot(way)).normalize();
    const cos = (a * a + far * far - b * b) / (2 * a * far);
    const elbow = from
      .clone()
      .addScaledVector(way, a * cos)
      .addScaledVector(pole, a * Math.sqrt(Math.max(0, 1 - cos * cos)));
    const wrist = from.clone().addScaledVector(way, far);
    const upper = elbow.clone().sub(from).normalize();
    const fore = wrist.clone().sub(elbow).normalize();
    const bend = pole.clone().negate();
    const rest = v(...armDirection(side));
    const turn = new THREE.Quaternion();
    this.model(`upperArm${S}`, between(rest, FORWARD, upper, bend, turn));
    // The hand first, so that the forearm can share its twist.
    const palmRest = v(-Math.cos(0.6) * side, -Math.sin(0.6), 0);
    const handTurn = between(rest, palmRest, hand.fingers, hand.palm, new THREE.Quaternion());
    const bent = Math.acos(THREE.MathUtils.clamp(hand.fingers.clone().normalize().dot(fore), -1, 1));
    if (bent > 1.25)
      handTurn.slerp(between(rest, palmRest, fore, hand.palm, new THREE.Quaternion()), 1 - 1.25 / bent);
    const straight = between(rest, FORWARD, fore, bend, new THREE.Quaternion());
    const thumb = FORWARD.clone().applyQuaternion(handTurn);
    thumb.addScaledVector(fore, -thumb.dot(fore)).normalize();
    const now = FORWARD.clone().applyQuaternion(straight);
    const twist = Math.atan2(now.clone().cross(thumb).dot(fore), now.dot(thumb));
    this.model(`foreArm${S}`, new THREE.Quaternion().setFromAxisAngle(fore, twist * 0.55).multiply(straight));
    this.model(`hand${S}`, handTurn);
    // Fingers close towards the palm.
    const axis = v(0, 0, -side);
    this.local(`fingers${S}`, turn.setFromAxisAngle(axis, hand.curl));
    this.local(`index${S}`, turn.setFromAxisAngle(axis, hand.index));
  }

  private leg(i: 0 | 1, foot: FootGoal): void {
    const side = i ? -1 : 1;
    const S = i ? 'R' : 'L';
    const from = this.place(`thigh${S}`);
    const [a, b] = [this.length(`thigh${S}`, `shin${S}`), this.length(`shin${S}`, `foot${S}`)];
    const way = foot.at.clone().sub(from);
    const far = THREE.MathUtils.clamp(way.length(), 0.25, (a + b) * 0.998);
    way.normalize();
    const pole = v(Math.sin(foot.yaw) * 0.7 + side * 0.06, 0.35, 1).applyQuaternion(this.turn.get('hips')!);
    pole.addScaledVector(way, -pole.dot(way)).normalize();
    const cos = (a * a + far * far - b * b) / (2 * a * far);
    const knee = from
      .clone()
      .addScaledVector(way, a * cos)
      .addScaledVector(pole, a * Math.sqrt(Math.max(0, 1 - cos * cos)));
    const ankle = from.clone().addScaledVector(way, far);
    const turn = new THREE.Quaternion();
    this.model(`thigh${S}`, between(DOWN, FORWARD, knee.clone().sub(from), pole, turn));
    this.model(`shin${S}`, between(DOWN, FORWARD, ankle.clone().sub(knee), pole, turn));
    this.model(`foot${S}`, turn.setFromEuler(new THREE.Euler(foot.pitch, foot.yaw, 0, 'YXZ')));
  }

  private length(a: BoneName, b: BoneName): number {
    const [p, q] = [this.rest[a].at, this.rest[b].at];
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  }
}
