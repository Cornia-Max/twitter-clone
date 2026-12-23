import * as THREE from 'three';
import type { Pose } from './rig';

const mix = THREE.MathUtils.lerp;
const ease = (t: number): number => t * t * (3 - 2 * t);
const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Metres somebody of 1.75 m covers with a left and a right step. */
export const CYCLE = 1.36;

/** On their feet, the weight going from one leg to the other. */
export function stand(goal: Pose, t: number, fem: number): void {
  const sway = Math.sin(t * 0.37) * 0.6 + Math.sin(t * 0.19 + 2) * 0.4;
  const wide = 0.085 + (1 - fem) * 0.035;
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

/** Walking on top of standing: `cycles` counts pairs of steps, `w` how much of a walk it is, `run` 0 to 1. */
export function stride(goal: Pose, cycles: number, w: number, run = 0): void {
  const p = ((cycles % 1) + 1) % 1;
  const swing = Math.min(1, w * 1.05);
  const wave = Math.PI * 2 * p;
  goal.hips.y = mix(goal.hips.y, 0.922 - run * 0.03 + Math.cos(wave * 2) * (0.014 + run * 0.022), w);
  goal.hips.x = mix(goal.hips.x, Math.sin(wave) * 0.016, w);
  goal.hips.z = mix(goal.hips.z, 0.015, w);
  goal.hipsYaw = mix(goal.hipsYaw, -Math.cos(wave) * 0.1, w);
  goal.hipsRoll = mix(goal.hipsRoll, Math.sin(wave) * 0.03, w);
  goal.spineYaw = mix(goal.spineYaw, Math.cos(wave) * 0.17, w);
  goal.spinePitch = mix(goal.spinePitch, 0.045 + run * 0.14, w);
  const reach = 1 + run * 0.35;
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
      y = 0.075 * (1 - u) + Math.sin(u * Math.PI) * (0.06 + run * 0.2);
      pitch = mix(0.75, -0.3, u);
    }
    foot.at.lerp(v(s * 0.062, 0.082 + y * swing, z * swing * reach), w);
    foot.pitch = mix(foot.pitch, pitch * swing, w);
    foot.yaw = mix(foot.yaw, s * 0.08, w);
    const arm = -Math.cos(q * Math.PI * 2) * swing;
    const hand = goal.hands[i];
    hand.at.lerp(
      v(
        s * 0.235,
        0.872 + run * 0.2 + Math.abs(arm) * 0.03 + Math.max(0, arm) * 0.05,
        0.05 + run * 0.12 + arm * 0.2
      ),
      w
    );
    hand.fingers.lerp(v(-s * 0.05, run - 1, 0.2 + run * 0.7 + arm * 0.5), w);
    hand.palm.lerp(v(-s, 0, -0.1), w);
  }
}
