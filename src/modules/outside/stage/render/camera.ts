import * as THREE from 'three';
import { clamp } from '@/kernel/rng';
import type { Plan } from '../plan';

/**
 * The viewer's eye: outside the open corner, above, looking in. It keeps everybody who matters in the picture, leans a
 * little with the pointer, and can be zoomed, turned a little and pushed around.
 */
export class Eye {
  readonly camera = new THREE.PerspectiveCamera(24, 1, 0.5, 90);
  private aspect = 1;
  /** Where one looks, how wide a circle has to fit, and from which side: goals and what is reached so far. */
  private readonly goal = { x: 0, y: 0.6, z: 0, reach: 5 };
  private readonly now = { x: 0, y: 0.6, z: 0, reach: 5, turn: 0, lift: 0 };
  private zoom = 1;
  private turn = 0;
  private lift = 0;
  private readonly push = new THREE.Vector2();
  private lean = new THREE.Vector2();
  private readonly leanGoal = new THREE.Vector2();
  private readonly corners: THREE.Vector3[];
  private settled = false;

  constructor(private readonly plan: Plan) {
    const [x, z] = [plan.w / 2, plan.d / 2];
    const top = plan.h;
    this.corners = [
      [x, 0, z],
      [-x, 0, z],
      [x, 0, -z],
      [-x, 0, -z],
      [-x, top, -z],
      [x, top, -z],
      [-x, top, z]
    ].map((c) => new THREE.Vector3(...c));
  }

  resize(aspect: number): void {
    this.aspect = aspect;
    this.camera.aspect = aspect;
    this.settled = false;
  }

  /** Points of the room every one of which has to stay visible. None: the whole room. */
  focus(points: THREE.Vector3[]): void {
    const whole = this.plan;
    if (!points.length) {
      Object.assign(this.goal, { x: 0, y: this.aspect > 1 ? 0.9 : 0.8, z: 0, reach: 0 });
      return;
    }
    const box = new THREE.Box3().setFromPoints(points);
    const centre = box.getCenter(new THREE.Vector3());
    let reach = 0;
    for (const p of points) reach = Math.max(reach, p.distanceTo(centre));
    this.goal.x = clamp(centre.x, -whole.w / 2 + 0.6, whole.w / 2 - 0.6);
    this.goal.y = centre.y;
    this.goal.z = clamp(centre.z, -whole.d / 2 + 0.6, whole.d / 2 - 0.6);
    this.goal.reach = Math.max(1.75, reach + 1.05);
  }

  pinch(factor: number): void {
    this.zoom = clamp(this.zoom * factor, 0.62, 4);
  }

  /** Dragging turns the model a little; two fingers or the other button push it. */
  drag(dx: number, dy: number, pushing: boolean): void {
    if (pushing) {
      const scale = this.distance() * 0.0009;
      const yaw = this.yaw();
      this.push.x += (-dx * Math.cos(yaw) - dy * Math.sin(yaw) * 1.4) * scale;
      this.push.y += (dx * Math.sin(yaw) - dy * Math.cos(yaw) * 1.4) * scale;
      this.push.x = clamp(this.push.x, -this.plan.w / 2, this.plan.w / 2);
      this.push.y = clamp(this.push.y, -this.plan.d / 2, this.plan.d / 2);
      return;
    }
    const least = 14 - this.plan.view;
    const most = 76 - this.plan.view;
    this.turn = clamp(this.turn - dx * 0.16, least, most);
    this.lift = clamp(this.lift + dy * 0.1, -13, 26);
  }

  pointer(x: number, y: number): void {
    this.leanGoal.set(x, y);
  }

  home(): void {
    this.zoom = 1;
    this.turn = this.lift = 0;
    this.push.set(0, 0);
  }

  private yaw(): number {
    return (this.plan.view + this.now.turn + this.lean.x * 2.4) * (Math.PI / 180);
  }

  private pitch(): number {
    const base = this.aspect < 0.8 ? 39 : this.aspect < 1.25 ? 36 : 32;
    return (base + this.now.lift - this.lean.y * 1.4) * (Math.PI / 180);
  }

  private distance(): number {
    return this.camera.position.distanceTo(new THREE.Vector3(this.now.x, this.now.y, this.now.z));
  }

  /** How far away the eye has to be for the whole room to fit. */
  private wholeRoom(out: THREE.Vector3): number {
    const forward = out.clone().negate();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, forward);
    const tanY = Math.tan((this.camera.fov * Math.PI) / 360);
    const tanX = tanY * this.aspect;
    const centre = new THREE.Vector3(this.now.x, this.now.y, this.now.z);
    let far = 0;
    for (const corner of this.corners) {
      const p = corner.clone().sub(centre);
      const depth = p.dot(forward);
      far = Math.max(far, Math.abs(p.dot(right)) / tanX - depth, Math.abs(p.dot(up)) / tanY - depth);
    }
    return far * 1.035;
  }

  /** Moves towards the goal; true while something still moves. */
  update(dt: number, still = false): boolean {
    const ease = still || !this.settled ? 1 : 1 - Math.exp(-dt * 2.6);
    const quick = still || !this.settled ? 1 : 1 - Math.exp(-dt * 7);
    const { now, goal } = this;
    const before = `${now.x.toFixed(3)}${now.reach.toFixed(3)}${now.z.toFixed(3)}${now.turn.toFixed(2)}${now.lift.toFixed(2)}`;
    now.x += (goal.x + this.push.x - now.x) * ease;
    now.y += (goal.y - now.y) * ease;
    now.z += (goal.z + this.push.y - now.z) * ease;
    now.turn += (this.turn - now.turn) * quick;
    now.lift += (this.lift - now.lift) * quick;
    this.lean.lerp(this.leanGoal, still ? 0 : 1 - Math.exp(-dt * 3));

    const yaw = this.yaw();
    const pitch = this.pitch();
    const out = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch)
    );
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const whole = this.wholeRoom(out);
    const close = goal.reach ? (goal.reach / (tan * Math.min(1, this.aspect))) * 1.02 : whole;
    const want = Math.min(whole, close) / this.zoom;
    now.reach += (want - now.reach) * ease;
    this.camera.position.set(now.x, now.y, now.z).addScaledVector(out, now.reach);
    this.camera.lookAt(now.x, now.y, now.z);
    this.camera.near = Math.max(0.5, now.reach - 14);
    this.camera.far = now.reach + 40;
    this.camera.updateProjectionMatrix();
    this.settled = true;
    return (
      before !==
      `${now.x.toFixed(3)}${now.reach.toFixed(3)}${now.z.toFixed(3)}${now.turn.toFixed(2)}${now.lift.toFixed(2)}`
    );
  }
}
