import * as THREE from 'three';
import { clamp, rng } from '@/kernel/rng';
import { ARM_ANGLE, buildBody, MODEL_HEIGHT } from './body';
import { traitsOf } from './looks';
import { newPose, Rig } from './rig';
import type { Rng } from '@/kernel/rng';
import type { Gesture, Look } from '../types';
import type { Point } from '../path';
import type { Traits } from './looks';
import type { HandGoal, Pose } from './rig';

/** Where somebody ends up: on their feet or on a seat, looking somewhere. */
export interface Place {
  x: number;
  z: number;
  face: number;
  seat?: number;
  top?: number;
  from: Point;
  /** Something to type on lies in front. */
  keys?: boolean;
  /** Something to drink stands in front. */
  drink?: boolean;
}

export type PropName = 'paper' | 'phone' | 'cup' | 'pen' | 'pad' | 'sheet';
export type Props = Record<PropName, THREE.BufferGeometry>;

/** What happens around somebody in this moment. */
export interface Moment {
  time: number;
  /** World position to look at. */
  gaze: THREE.Vector3 | null;
  speaking: boolean;
  /** Somebody else talks: no phone now. */
  listening: boolean;
  shake: THREE.Vector3 | null;
}

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const ease = (t: number): number => t * t * (3 - 2 * t);
const angleTo = (from: number, to: number): number => {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};
const mix = THREE.MathUtils.lerp;
const damp = (now: number, goal: number, rate: number, dt: number): number =>
  goal + (now - goal) * Math.exp(-rate * dt);

type Idle = 'hang' | 'clasp' | 'hip' | 'folded' | 'phone' | 'drink' | 'behind';

const GESTURE_SECONDS: Record<Gesture, number> = {
  none: 0,
  nod: 1.5,
  shake_head: 1.8,
  point: 2.4,
  shrug: 1.7,
  wave: 2.2,
  lean_in: Infinity,
  look_away: 5,
  hand_over: 2.8,
  write: Infinity,
  laugh: 2.4
};

export class Person {
  readonly group = new THREE.Group();
  readonly traits: Traits;
  readonly mesh: THREE.SkinnedMesh;
  readonly scale: number;
  readonly rig: Rig;
  readonly place: Place;
  /** Moves of the figure that need new shadows. */
  moving = true;
  private readonly r: Rng;
  private readonly pose: Pose = newPose();
  private readonly speeds: THREE.Vector3[] = [v(0, 0, 0), v(0, 0, 0)];
  private yaw = 0;
  private way: Point[] = [];
  private next: Place;
  private phase: 'rest' | 'rise' | 'walk' | 'settle' = 'rest';
  /** 0 standing at the place's entry, 1 in it. */
  private settled = 1;
  private speed = 0;
  private step = 0;
  private walking = 0;
  private idle: Idle;
  private idleUntil = 0;
  private blinkAt: number;
  private glance = { yaw: 0, pitch: 0, until: 0 };
  private gesture: Gesture = 'none';
  private gestureAt = 0;
  private readonly props = new Map<PropName, THREE.Mesh>();
  private readonly offset: number;
  private first = true;

  constructor(
    readonly id: string,
    look: Look,
    place: Place,
    material: THREE.Material,
    props: Props,
    propMaterial: THREE.Material
  ) {
    this.traits = traitsOf(look);
    this.r = rng(`moves:${look.seed}`);
    this.offset = this.r.float(0, 50);
    this.scale = this.traits.height / MODEL_HEIGHT;
    const { geometry } = buildBody(this.traits, look.seed);
    this.rig = new Rig(this.traits);
    this.mesh = new THREE.SkinnedMesh(geometry, material);
    this.mesh.add(this.rig.bone('hips'));
    this.mesh.bind(this.rig.skeleton, new THREE.Matrix4());
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    this.group.scale.setScalar(this.scale);
    this.place = this.next = place;
    this.yaw = place.face;
    this.idle = this.restIdle();
    this.blinkAt = this.r.float(0.5, 4);
    for (const name of Object.keys(props) as PropName[]) {
      const prop = new THREE.Mesh(props[name], propMaterial);
      prop.visible = false;
      prop.castShadow = true;
      const holder = new THREE.Object3D();
      // Axes in a hand: x out of the palm, y along the fingers, z to the thumb of the left, away from that of the right.
      const side = name === 'pad' ? 1 : -1;
      const x = v(-side * Math.cos(ARM_ANGLE), -Math.sin(ARM_ANGLE), 0);
      const y = v(side * Math.sin(ARM_ANGLE), -Math.cos(ARM_ANGLE), 0);
      if (name !== 'sheet')
        holder.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
      holder.add(prop);
      if (name === 'sheet') this.group.add(holder);
      else this.rig.bone(side > 0 ? 'handL' : 'handR').add(holder);
      this.props.set(name, prop);
    }
    this.put();
  }

  get busy(): boolean {
    return this.phase !== 'rest';
  }

  get heading(): number {
    return this.yaw;
  }

  /** Head height above the floor right now. */
  headPoint(out: THREE.Vector3): THREE.Vector3 {
    return this.rig.bone('head').getWorldPosition(out);
  }

  /** Jumps to a place without walking. */
  jump(place: Place): void {
    Object.assign(this, { place, next: place, phase: 'rest', settled: 1, way: [], speed: 0, walking: 0 });
    this.yaw = place.face;
    this.first = true;
    this.put();
  }

  /** Gets up, walks there and settles. The way starts where this person can stand now. */
  go(way: Point[], place: Place): void {
    this.next = place;
    this.way = way.slice(1);
    if (this.phase === 'rest' || this.phase === 'settle') this.phase = 'rise';
  }

  /** Where a new way has to start. */
  standing(): Point {
    if (this.phase === 'walk') return [this.group.position.x, this.group.position.z];
    return this.place.from;
  }

  setGesture(gesture: Gesture, time: number): void {
    if (gesture === this.gesture) return;
    this.gesture = gesture;
    this.gestureAt = time;
  }

  private restIdle(): Idle {
    if (this.traits.outfit === 'robe') return 'clasp';
    return this.r.weighted<Idle>([
      { item: 'hang', weight: 5 },
      { item: 'clasp', weight: this.traits.outfit === 'suit' || this.traits.outfit === 'uniform' ? 5 : 2 },
      { item: 'hip', weight: 1.5 },
      { item: 'folded', weight: 1.6 },
      { item: 'behind', weight: this.traits.outfit === 'suit' || this.traits.outfit === 'uniform' ? 3 : 0.4 }
    ]);
  }

  private put(): void {
    const { place } = this;
    const t = ease(this.settled);
    this.group.position.set(mix(place.from[0], place.x, t), 0, mix(place.from[1], place.z, t));
    this.group.rotation.y = this.yaw;
  }

  /** Moves the feet; true once the figure has arrived. */
  private travel(dt: number): boolean {
    const { group } = this;
    let arrived = false;
    if (this.phase === 'rise') {
      const seconds = this.place.seat ? 0.95 : 0.25;
      this.settled = Math.max(0, this.settled - dt / seconds);
      this.put();
      if (this.settled <= 0) this.phase = 'walk';
    }
    if (this.phase === 'walk') {
      let left = dt;
      let remaining = 0;
      let at: Point = [group.position.x, group.position.z];
      for (const p of this.way) {
        remaining += Math.hypot(p[0] - at[0], p[1] - at[1]);
        at = p;
      }
      const top = remaining > 5 ? 1.55 : 1.3;
      this.speed = damp(this.speed, Math.min(top, 0.35 + remaining * 1.9), 5, dt);
      while (this.way.length && left > 0) {
        const [x, z] = this.way[0];
        const [dx, dz] = [x - group.position.x, z - group.position.z];
        const far = Math.hypot(dx, dz);
        const want = Math.atan2(dx, dz);
        if (far > 0.02) {
          const off = angleTo(this.yaw, want);
          this.yaw += off * (1 - Math.exp(-8 * left));
          // Turn first, then go.
          if (Math.abs(off) > 1.2) break;
        }
        const reach = Math.min(far, this.speed * left);
        if (far > 1e-4) {
          group.position.x += (dx / far) * reach;
          group.position.z += (dz / far) * reach;
        }
        this.step += reach;
        if (reach >= far - 1e-4) this.way.shift();
        left -= reach / Math.max(this.speed, 0.1);
      }
      group.rotation.y = this.yaw;
      if (!this.way.length) {
        this.phase = 'settle';
        this.settled = 0;
        (this as { place: Place }).place = this.next;
        this.speed = 0;
      }
    } else if (this.phase === 'settle') {
      const off = angleTo(this.yaw, this.place.face);
      this.yaw += off * (1 - Math.exp(-7 * dt));
      this.step += Math.min(Math.abs(off), 0.5) * dt * 1.6;
      if (Math.abs(off) < 0.35)
        this.settled = Math.min(1, this.settled + dt / (this.place.seat ? 1.05 : 0.3));
      this.put();
      if (this.settled >= 1 && Math.abs(off) < 0.06) {
        this.phase = 'rest';
        arrived = true;
      }
    } else if (this.phase === 'rest') {
      this.yaw += angleTo(this.yaw, this.place.face) * (1 - Math.exp(-5 * dt));
      this.put();
    }
    return arrived;
  }

  update(dt: number, moment: Moment): boolean {
    const arrived = this.travel(dt);
    const t = moment.time + this.offset;
    const { pose, place } = this;
    const sit = place.seat ? ease(this.settled) : 0;
    const walk =
      this.phase === 'walk'
        ? Math.min(1, this.speed / 1.1)
        : this.phase === 'settle' && this.settled < 0.4
          ? 0.12
          : 0;
    this.walking = damp(this.walking, walk, 9, dt);
    this.moving = this.phase !== 'rest' || this.walking > 0.02;
    const resting = this.phase === 'rest';
    const goal = newPose();
    const since = moment.time - this.gestureAt;
    const gesture = resting && since < GESTURE_SECONDS[this.gesture] ? this.gesture : 'none';
    const envelope = Math.min(1, since / 0.35, Math.max(0, (GESTURE_SECONDS[this.gesture] - since) / 0.45));

    if (resting && moment.time > this.idleUntil) this.chooseIdle(moment);
    if (moment.speaking || moment.listening) if (this.idle === 'phone') this.chooseIdle(moment);

    this.stand(goal, t);
    if (sit > 0) this.sit(goal, sit, t);
    this.hands(goal, sit, t, moment, resting);
    this.stride(goal);
    const prop = this.act(goal, gesture, envelope, since, moment, sit);
    this.look(goal, moment, gesture, envelope, dt);

    // Breathing, blinking and talking do not wait for the body.
    const rate = this.first ? 1e4 : this.walking > 0.3 ? 16 : 7;
    this.follow(goal, rate, dt);
    pose.breath = Math.sin(t * 1.55) * (1 + this.walking * 0.5);
    if (moment.time > this.blinkAt) {
      const s = (moment.time - this.blinkAt) / 0.17;
      pose.blink = s < 1 ? Math.sin(s * Math.PI) : 0;
      if (s >= 1) this.blinkAt = moment.time + this.r.float(1.6, 5.5);
    }
    const talk = moment.speaking ? this.syllables(t) : 0;
    const laugh = gesture === 'laugh' ? envelope * (0.12 + 0.05 * Math.sin(since * 21)) : 0;
    pose.jaw = damp(pose.jaw, 0.012 + talk * 0.17 + laugh, 30, dt);
    this.rig.pose(pose);
    const second = prop === 'pen' ? (place.top ? 'sheet' : 'pad') : null;
    for (const [name, mesh] of this.props) mesh.visible = name === prop || name === second;
    if (second === 'sheet')
      this.props.get('sheet')!.position.set(-0.02, (place.top ?? 0) / this.scale + 0.004, 0.37);
    this.first = false;
    return arrived;
  }

  /** A mouth opens and closes with the syllables and rests between phrases. */
  private syllables(t: number): number {
    const phrase = Math.sin(t * 1.9) + Math.sin(t * 0.83 + 1.3) * 0.8;
    if (phrase < -0.75) return 0;
    return (
      Math.max(0, 0.5 + 0.5 * Math.sin(t * 24 + 2.2 * Math.sin(t * 7.1))) * (0.62 + 0.38 * Math.sin(t * 5.3))
    );
  }

  private chooseIdle({ time, speaking, listening }: Moment): void {
    this.idleUntil = time + this.r.float(9, 24);
    const { place } = this;
    if (!speaking && !listening && !place.keys) {
      if (place.drink && this.r.chance(0.45)) {
        this.idle = 'drink';
        this.idleUntil = time + 4.2;
        return;
      }
      if (this.r.chance(place.top && !place.seat ? 0.05 : 0.22)) {
        this.idle = 'phone';
        return;
      }
    }
    this.idle = this.restIdle();
  }

  private stand(goal: Pose, t: number): void {
    const sway = Math.sin(t * 0.37) * 0.6 + Math.sin(t * 0.19 + 2) * 0.4;
    const wide = 0.085 + (1 - this.traits.fem) * 0.035;
    goal.hips.set(sway * 0.022, 0.932 - Math.abs(sway) * 0.004, 0.004 + Math.sin(t * 0.29) * 0.005);
    goal.hipsRoll = sway * 0.035;
    goal.hipsYaw = Math.sin(t * 0.13) * 0.04;
    goal.spinePitch = 0.015;
    goal.spineRoll = -sway * 0.012;
    goal.feet[0].at.set(wide, 0.082, 0.012);
    goal.feet[1].at.set(-wide, 0.082, -0.012);
    goal.feet[0].yaw = 0.2;
    goal.feet[1].yaw = -0.2;
  }

  private sit(goal: Pose, amount: number, t: number): void {
    const { place, scale } = this;
    const seat = (place.seat ?? 0.45) / scale;
    const arc = Math.sin(amount * Math.PI);
    const lounge = seat < 0.44 && !place.top ? 1 : 0;
    const hipsY = seat + 0.108 + lounge * 0.02;
    // On a sofa far enough forward for the knees to clear the cushion, leaning back from there.
    const back = -0.04 + lounge * 0.075;
    goal.hips.lerp(v(Math.sin(t * 0.21) * 0.006, hipsY, back), amount);
    goal.hipsPitch = mix(goal.hipsPitch, -0.09 - lounge * 0.2, amount) + arc * 0.28;
    goal.spinePitch = mix(goal.spinePitch, place.keys ? 0.2 : place.top ? 0.17 : 0.06, amount) + arc * 0.42;
    goal.hipsRoll *= 1 - amount;
    const floor = Math.max(0, seat - 0.5);
    const out = seat > 0.62 ? 0.28 : 0.38 + lounge * 0.15;
    for (const i of [0, 1] as const) {
      const side = i ? -1 : 1;
      const far = out + (this.offset % 1 > 0.5 === !!i ? 0.07 : 0);
      goal.feet[i].at.lerp(v(side * (0.095 + (1 - this.traits.fem) * 0.05), floor + 0.082, far), amount);
      goal.feet[i].yaw = mix(goal.feet[i].yaw, side * 0.14, amount);
    }
  }

  private setHand(
    goal: Pose,
    i: 0 | 1,
    at: THREE.Vector3,
    fingers: THREE.Vector3,
    palm: THREE.Vector3,
    curl = 0.35,
    index = curl * 0.8
  ): void {
    const hand = goal.hands[i];
    hand.at.copy(at);
    hand.fingers.copy(fingers);
    hand.palm.copy(palm);
    hand.curl = curl;
    hand.index = index;
  }

  private hands(goal: Pose, sit: number, t: number, moment: Moment, resting: boolean): void {
    const { place, scale, idle } = this;
    const set = (i: 0 | 1, ...rest: [THREE.Vector3, THREE.Vector3, THREE.Vector3, number?, number?]): void =>
      this.setHand(goal, i, ...rest);
    const wide = 0.225 + this.traits.build * 0.03;
    for (const i of [0, 1] as const) {
      const s = i ? -1 : 1;
      set(i, v(s * wide, 0.875, 0.045), v(-s * 0.06, -1, 0.16), v(-s, 0, -0.18), 0.5, 0.35);
    }
    const top = place.top && this.settled > 0.6 ? place.top / scale : 0;
    const beat = (i: number): number =>
      Math.sin(t * (2.3 + i * 0.5) + i * 2) * 0.6 + Math.sin(t * 4.1 + i) * 0.4;
    if (moment.speaking && resting) {
      // Hands talk along; the quieter one stays where it is.
      const lead = Math.sin(t * 0.31) > -0.2 ? 1 : 0;
      const base = sit > 0.5 ? goal.hips.y + (top ? Math.max(0.24, top - goal.hips.y + 0.12) : 0.24) : 1.08;
      this.rest(goal, sit, top, idle === 'phone' || idle === 'drink' ? 'hang' : idle);
      for (const i of [0, 1] as const) {
        const s = i ? -1 : 1;
        const both = Math.sin(t * 0.47 + 1) > 0.25;
        if (i !== lead && !both) continue;
        const [a, b] = [beat(i), beat(i + 2)];
        set(
          i,
          v(s * (0.19 + 0.05 * a), base + 0.05 * b, 0.3 + 0.045 * a),
          v(-s * 0.42, 0.22 + 0.2 * b, 1),
          v(-s * 0.75, 0.55 + 0.35 * a, 0.1),
          0.35 + 0.1 * b,
          0.12
        );
      }
      return;
    }
    this.rest(goal, sit, top, resting ? idle : 'hang');
    if (!resting) return;
    if (place.keys && top && sit > 0.9 && !moment.listening) {
      const pause = Math.sin(t * 0.5) > 0.55;
      for (const i of [0, 1] as const) {
        const s = i ? -1 : 1;
        const tap = pause
          ? 0
          : Math.abs(Math.sin(t * (9 + i * 1.7) + i)) * Math.max(0, Math.sin(t * 2.1 + i * 1.4));
        set(
          i,
          v(s * 0.105 + Math.sin(t * 1.3 + i) * 0.012, top + 0.045, 0.33),
          v(-s * 0.22, -0.13, 1),
          v(0, -1, -0.08),
          0.42 + tap * 0.22,
          0.34 + (1 - tap) * 0.16
        );
      }
    }
  }

  private rest(goal: Pose, sit: number, top: number, idle: Idle): void {
    const set = (i: 0 | 1, ...rest: [THREE.Vector3, THREE.Vector3, THREE.Vector3, number?, number?]): void =>
      this.setHand(goal, i, ...rest);
    if (sit > 0.5) {
      const hip = goal.hips.y;
      for (const i of [0, 1] as const) {
        const s = i ? -1 : 1;
        if (top)
          set(i, v(s * 0.15, top + 0.032, 0.31 + i * 0.02), v(-s * 0.75, -0.06, 1), v(0, -1, 0), 0.22, 0.18);
        else set(i, v(s * 0.13, hip + 0.085, 0.2), v(-s * 0.35, -0.1, 1), v(-s * 0.2, -1, 0), 0.3, 0.22);
      }
      if (!top && idle === 'clasp') {
        set(0, v(0.075, hip + 0.1, 0.19), v(-1, -0.15, 0.55), v(-0.2, -1, -0.2), 0.5, 0.45);
        set(1, v(-0.06, hip + 0.125, 0.2), v(1, -0.2, 0.5), v(0.1, -1, -0.2), 0.45, 0.4);
      }
    } else if (top) {
      for (const i of [0, 1] as const) {
        const s = i ? -1 : 1;
        const low = Math.max(top + 0.035, 0.86);
        set(i, v(s * 0.23, low, 0.27), v(-s * 0.4, -0.05, 1), v(0, -1, 0), 0.2, 0.15);
      }
      goal.spinePitch += 0.05;
    } else if (idle === 'clasp') {
      set(0, v(0.075, 0.93, 0.185), v(-1, -0.55, 0.2), v(-0.1, -0.1, -1), 0.55, 0.5);
      set(1, v(-0.06, 0.955, 0.205), v(1, -0.6, 0.12), v(0, -0.1, -1), 0.5, 0.45);
    } else if (idle === 'hip') {
      set(1, v(-0.2, 1.045, 0.035), v(0.35, -0.35, 1), v(1, -0.25, -0.35), 0.35, 0.3);
    } else if (idle === 'folded') {
      set(0, v(-0.085, 1.165, 0.185), v(-1, 0.18, -0.15), v(0, -0.2, -1), 0.25, 0.2);
      set(1, v(0.085, 1.205, 0.21), v(1, 0.05, -0.35), v(0, 0, -1), 0.45, 0.4);
    } else if (idle === 'behind') {
      set(0, v(0.07, 0.95, -0.175), v(-1, -0.35, -0.1), v(0, 0.2, 1), 0.5, 0.45);
      set(1, v(-0.05, 0.925, -0.195), v(1, -0.3, -0.1), v(0, 0.2, 1), 0.5, 0.45);
    }
  }

  private stride(goal: Pose): void {
    const w = this.walking;
    if (w < 0.01) return;
    const cycle = 1.36;
    const p = (this.step / this.scale / cycle) % 1;
    const swing = Math.min(1, w * 1.05);
    goal.hips.y = mix(goal.hips.y, 0.922 + Math.cos(p * Math.PI * 4) * 0.014, w);
    goal.hips.x = mix(goal.hips.x, Math.sin(p * Math.PI * 2) * 0.016, w);
    goal.hips.z = mix(goal.hips.z, 0.015, w);
    goal.hipsYaw = mix(goal.hipsYaw, -Math.cos(p * Math.PI * 2) * 0.1, w);
    goal.hipsRoll = mix(goal.hipsRoll, Math.sin(p * Math.PI * 2) * 0.03, w);
    goal.spineYaw = mix(goal.spineYaw, Math.cos(p * Math.PI * 2) * 0.17, w);
    goal.spinePitch = mix(goal.spinePitch, 0.045, w);
    for (const i of [0, 1] as const) {
      const s = i ? -1 : 1;
      const q = (p + (i ? 0.5 : 0)) % 1;
      const foot = goal.feet[i];
      let [z, y, pitch] = [0, 0, 0];
      if (q < 0.6) {
        const u = q / 0.6;
        z = mix(0.34, -0.36, u);
        const push = Math.max(0, u - 0.72) / 0.28;
        pitch = u < 0.14 ? -0.3 * (1 - u / 0.14) : push * push * 0.75;
        y = push * push * 0.075;
      } else {
        const u = (q - 0.6) / 0.4;
        z = mix(-0.36, 0.34, ease(u));
        y = 0.075 * (1 - u) + Math.sin(u * Math.PI) * 0.06;
        pitch = mix(0.75, -0.3, u);
      }
      foot.at.lerp(v(s * 0.062, 0.082 + y * swing, z * swing), w);
      foot.pitch = mix(foot.pitch, pitch * swing, w);
      foot.yaw = mix(foot.yaw, s * 0.08, w);
      const arm = -Math.cos(q * Math.PI * 2) * swing;
      const hand = goal.hands[i];
      hand.at.lerp(v(s * 0.235, 0.9 + Math.abs(arm) * 0.03 + Math.max(0, arm) * 0.05, 0.05 + arm * 0.2), w);
      hand.fingers.lerp(v(-s * 0.05, -1, 0.2 + arm * 0.5), w);
      hand.palm.lerp(v(-s, 0, -0.1), w);
    }
  }

  /** Gestures on top of whatever the body does. Returns what the right hand holds. */
  private act(
    goal: Pose,
    gesture: Gesture,
    e: number,
    since: number,
    moment: Moment,
    sit: number
  ): PropName | null {
    const { place, scale } = this;
    const hip = goal.hips.y;
    const chest = sit > 0.5 ? hip + 0.3 : 1.24;
    const blend = (
      i: 0 | 1,
      at: THREE.Vector3,
      fingers: THREE.Vector3,
      palm: THREE.Vector3,
      curl: number,
      index = curl
    ): void => {
      const hand = goal.hands[i];
      hand.at.lerp(at, e);
      hand.fingers.normalize().lerp(fingers.normalize(), e);
      hand.palm.normalize().lerp(palm.normalize(), e);
      hand.curl = mix(hand.curl, curl, e);
      hand.index = mix(hand.index, index, e);
    };
    const toModel = (world: THREE.Vector3): THREE.Vector3 => this.group.worldToLocal(world.clone());
    if (moment.shake && this.phase === 'rest') {
      const at = toModel(moment.shake);
      const way = v(at.x, 0, at.z).normalize();
      e = 1;
      blend(
        1,
        at.clone().addScaledVector(way, -0.09),
        v(way.x, -0.04, way.z),
        v(way.z, 0.12, -way.x),
        0.5,
        0.45
      );
      return null;
    }
    if (gesture === 'point' && moment.gaze) {
      const from = v(-0.17, sit > 0.5 ? hip + 0.45 : 1.38, 0);
      const way = toModel(moment.gaze).sub(from).normalize();
      way.x = clamp(way.x, -0.85, 0.5);
      way.z = Math.max(0.35, way.z);
      way.normalize();
      blend(
        1,
        from.clone().addScaledVector(way, 0.47 + Math.sin(since * 6) * 0.012),
        way.clone().setY(way.y + 0.05),
        v(0.25, -1, 0),
        1.35,
        0.03
      );
      return null;
    }
    if (gesture === 'shrug') {
      goal.shrug += 0.16 * e;
      goal.headRoll += 0.12 * e;
      for (const i of [0, 1] as const) {
        const s = i ? -1 : 1;
        blend(i, v(s * 0.31, chest - 0.08, 0.24), v(s * 0.75, 0.1, 0.8), v(s * -0.15, 1, 0.1), 0.25, 0.1);
      }
      return null;
    }
    if (gesture === 'wave') {
      const swing = Math.sin(since * 10.5);
      blend(
        1,
        v(-0.32 + swing * 0.03, chest + 0.24, 0.2),
        v(-0.1 + swing * 0.42, 1, 0.06),
        v(0, 0, 1),
        0.08,
        0.04
      );
      return null;
    }
    if (gesture === 'laugh') {
      goal.spinePitch += (0.1 * Math.sin(since * 2.2) + 0.018 * Math.sin(since * 21)) * e;
      goal.shrug += (0.05 + 0.02 * Math.sin(since * 21)) * e;
      return null;
    }
    if (gesture === 'hand_over') {
      const way = moment.gaze ? toModel(moment.gaze).setY(0).normalize() : v(0, 0, 1);
      way.z = Math.max(0.5, way.z);
      way.normalize();
      const high = place.top ? Math.max(chest - 0.06, place.top / scale + 0.1) : chest - 0.12;
      blend(1, v(-0.14 + way.x * 0.4, high, way.z * 0.42), v(way.x, 0.06, way.z), v(0.35, 1, 0), 0.5, 0.35);
      goal.spinePitch += 0.12 * e;
      return e > 0.25 ? 'paper' : null;
    }
    if (gesture === 'write') {
      const table = place.top ? place.top / scale : 0;
      const line = (since * 0.32) % 1;
      const across = mix(-0.06, 0.05, line) + Math.sin(since * 17) * 0.004;
      if (table)
        blend(
          1,
          v(-0.13 + across, table + 0.042, 0.29 + Math.cos(since * 23) * 0.003),
          v(0.45, -0.3, 1),
          v(0.55, -1, 0),
          0.75,
          0.55
        );
      else {
        blend(0, v(0.09, chest - 0.13, 0.27), v(-0.8, 0.1, 0.55), v(0, 1, -0.35), 0.35, 0.3);
        blend(
          1,
          v(-0.07 + across * 0.6, chest - 0.06, 0.245),
          v(0.6, -0.25, 0.7),
          v(0.3, -1, -0.1),
          0.75,
          0.55
        );
      }
      goal.spinePitch += 0.08 * e;
      return 'pen';
    }
    if (gesture === 'lean_in') {
      goal.spinePitch += (sit > 0.5 ? 0.24 : 0.17) * e;
      goal.hips.z -= 0.03 * e;
      return null;
    }
    if (this.phase !== 'rest' || moment.speaking) return null;
    if (this.idle === 'phone') {
      e = 1;
      blend(1, v(-0.075, chest - 0.02, 0.27), v(0.32, 0.78, 0.45), v(0.1, 0.55, -1), 0.6, 0.45);
      return 'phone';
    }
    if (this.idle === 'drink' && place.top) {
      const left = this.idleUntil - moment.time;
      const up = ease(clamp(Math.min(left - 0.7, 3.6 - left) / 0.7, 0, 1));
      const head = this.rig.eyes();
      const mouth = v(head.x - 0.045, head.y - 0.085, head.z + 0.075);
      const rest = v(-0.13, place.top / scale + 0.05, 0.36);
      e = 1;
      blend(1, rest.lerp(mouth, up), v(0.75, 0.15, 0.6 - up * 0.5), v(0.5, 0.2 + up * 0.25, -0.7), 0.8, 0.7);
      goal.headPitch -= up * 0.1;
      return left > 0.3 && left < 3.9 ? 'cup' : null;
    }
    return null;
  }

  private look(goal: Pose, moment: Moment, gesture: Gesture, e: number, dt: number): void {
    const { pose } = this;
    let [yaw, pitch] = [this.glance.yaw, this.glance.pitch];
    if (moment.time > this.glance.until) {
      this.glance = {
        yaw: this.r.gauss(0, 0.28),
        pitch: this.r.float(-0.02, 0.16),
        until: moment.time + this.r.float(1.6, 5)
      };
    }
    const reading =
      this.phase === 'rest' &&
      !moment.speaking &&
      (gesture === 'write' ||
        (this.idle === 'phone' && gesture === 'none') ||
        (this.place.keys && !moment.listening && !!this.place.top));
    if (this.phase === 'walk') [yaw, pitch] = [this.glance.yaw * 0.6, 0.06];
    else if (reading)
      [yaw, pitch] = this.place.keys && gesture !== 'write' ? [this.glance.yaw * 0.2, 0.12] : [-0.08, 0.62];
    else if (moment.gaze) {
      const way = this.group.worldToLocal(moment.gaze.clone()).sub(this.rig.eyes());
      const local = way.applyQuaternion(this.rig.chestTurn().clone().invert()).normalize();
      yaw = clamp(Math.atan2(local.x, local.z), -1.75, 1.75);
      // Straight behind there is no side to prefer: keep the one the head is on.
      if (Math.abs(yaw) > 1.7) yaw = Math.sign(pose.headYaw || yaw) * 1.7;
      pitch = clamp(-Math.asin(clamp(local.y, -1, 1)), -0.5, 0.75);
      const saccade = Math.floor(moment.time * 1.7 + this.offset) % 5;
      yaw += [0, 0.03, -0.02, 0, 0.025][saccade];
      pitch += [0, 0.01, 0.03, -0.01, 0][saccade];
    }
    if (gesture === 'look_away') {
      yaw = mix(yaw, (yaw > 0 ? -1 : 1) * 0.85, e);
      pitch = mix(pitch, 0.3, e);
    }
    const twist = this.phase === 'rest' ? clamp(yaw * 0.34, -0.55, 0.55) : 0;
    goal.spineYaw += twist;
    const head = clamp(yaw - (moment.gaze ? 0 : twist) - (gesture === 'look_away' ? twist : 0), -1.2, 1.2);
    goal.headYaw = head * 0.92;
    goal.headPitch += pitch * 0.88;
    if (gesture === 'nod')
      goal.headPitch += Math.max(0, Math.sin((moment.time - this.gestureAt) * 9.5)) * 0.28 * e;
    if (gesture === 'shake_head') goal.headYaw += Math.sin((moment.time - this.gestureAt) * 10) * 0.33 * e;
    if (gesture === 'laugh') goal.headPitch -= 0.2 * e;
    if (moment.speaking) {
      goal.headPitch += 0.05 * Math.sin(moment.time * 3.1 + this.offset) * Math.sin(moment.time * 0.9);
      goal.headYaw += 0.05 * Math.sin(moment.time * 1.7 + this.offset);
      goal.headRoll += 0.045 * Math.sin(moment.time * 1.2 + this.offset);
    } else if (moment.listening) goal.headRoll += 0.05 * Math.sin(this.offset);
    // Eyes go first, the head comes after.
    const quick = this.first ? 1 : 1 - Math.exp(-28 * dt);
    pose.eyeYaw += (clamp(yaw - pose.headYaw, -0.42, 0.42) - pose.eyeYaw) * quick;
    pose.eyePitch += (clamp(pitch - pose.headPitch, -0.25, 0.35) - pose.eyePitch) * quick;
  }

  private follow(goal: Pose, rate: number, dt: number): void {
    const { pose } = this;
    const k = 1 - Math.exp(-rate * dt);
    const head =
      1 - Math.exp(-(this.gesture === 'nod' || this.gesture === 'shake_head' ? 18 : Math.min(rate, 6)) * dt);
    pose.hips.lerp(goal.hips, k);
    for (const key of ['hipsPitch', 'hipsYaw', 'hipsRoll', 'spinePitch', 'spineRoll', 'shrug'] as const)
      pose[key] += (goal[key] - pose[key]) * k;
    pose.spineYaw +=
      (goal.spineYaw - pose.spineYaw) *
      (this.first ? 1 : 1 - Math.exp(-Math.min(rate, this.walking > 0.3 ? 16 : 3.2) * dt));
    for (const key of ['headYaw', 'headPitch', 'headRoll'] as const)
      pose[key] += (goal[key] - pose[key]) * (this.first ? 1 : head);
    for (const i of [0, 1] as const) {
      const [a, b] = [pose.hands[i], goal.hands[i]];
      this.spring(a, b, i, rate, dt);
      const turn = this.first ? 1 : 1 - Math.exp(-rate * 1.3 * dt);
      a.fingers.normalize().lerp(b.fingers.normalize(), turn).normalize();
      a.palm.normalize().lerp(b.palm.normalize(), turn).normalize();
      a.curl += (b.curl - a.curl) * turn;
      a.index += (b.index - a.index) * turn;
      const [f, g] = [pose.feet[i], goal.feet[i]];
      const feet = this.first ? 1 : 1 - Math.exp(-(this.walking > 0.2 ? 24 : 8) * dt);
      f.at.lerp(g.at, feet);
      f.yaw += (g.yaw - f.yaw) * feet;
      f.pitch += (g.pitch - f.pitch) * feet;
    }
  }

  /** Hands start and stop softly instead of snapping to a new goal. */
  private spring(hand: HandGoal, goal: HandGoal, i: 0 | 1, rate: number, dt: number): void {
    if (this.first) {
      hand.at.copy(goal.at);
      this.speeds[i].set(0, 0, 0);
      return;
    }
    const omega = rate * 1.5;
    const x = omega * dt;
    const fade = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const off = hand.at.clone().sub(goal.at);
    const speed = this.speeds[i];
    const step = speed.clone().addScaledVector(off, omega).multiplyScalar(dt);
    speed.addScaledVector(step, -omega).multiplyScalar(fade);
    hand.at.copy(goal.at).addScaledVector(off.add(step), fade);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.mesh.geometry.dispose();
    this.rig.skeleton.dispose();
  }
}
