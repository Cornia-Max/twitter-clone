import * as THREE from 'three';
import { clamp } from '@/kernel/rng';
import type { StageProps } from '../types';

/** Sun and sky as they are outside right now, turned into the directions of the room. */
export interface Sky {
  /** Points to the sun. */
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  sunPower: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  ground: THREE.Color;
  /** Light the ceiling returns, and what the open top of the model lets in. */
  ceiling: THREE.Color;
  /** First estimate of the light inside, refined by the second pass. */
  guess: number;
  /** 0 in full daylight, 1 at night. */
  night: number;
  /** How bright lamps are shown. */
  lamps: number;
  radiance(direction: THREE.Vector3): THREE.Color;
}

const DEG = Math.PI / 180;
const mix = (a: string, b: string, t: number): THREE.Color => new THREE.Color(a).lerp(new THREE.Color(b), t);

export function skyOf(daylight: StageProps['daylight'], heading: number): Sky {
  const { azimuth, altitude } = daylight;
  const clouds = clamp(daylight.clouds, 0, 1);
  // The back wall looks towards `heading`; -z in the room is that compass direction, +x a quarter turn clockwise.
  const turn = (azimuth - heading) * DEG;
  const up = Math.max(altitude, 4) * DEG;
  const sunDirection = new THREE.Vector3(
    Math.sin(turn) * Math.cos(up),
    Math.sin(up),
    -Math.cos(turn) * Math.cos(up)
  );

  const day = clamp((altitude + 6) / 16, 0, 1);
  const daySmooth = day * day * (3 - 2 * day);
  const low = clamp(1 - altitude / 28, 0, 1);
  const sunUp = clamp((altitude + 0.5) / 7, 0, 1);

  const zenith = mix('#7fa9dd', '#b9c3cd', clouds).lerp(mix('#6f86b4', '#8f97a3', clouds), low * 0.6);
  const horizon = mix('#dde8f2', '#cfd4d8', clouds).lerp(mix('#f2c39a', '#c9c1ba', clouds), low * 0.75);
  const ground = mix('#a9a595', '#9a9a96', clouds);
  const dusk = new THREE.Color('#141c30');
  const bright = 0.028 + 0.972 * daySmooth;
  zenith.lerp(dusk, 1 - daySmooth).multiplyScalar(bright * 1.55);
  horizon.lerp(new THREE.Color('#2a2d40'), 1 - daySmooth).multiplyScalar(bright * 1.75);
  ground.lerp(new THREE.Color('#1b1c22'), 1 - daySmooth).multiplyScalar(bright * 0.75);

  const ceiling = mix('#f3f1ec', '#e9edf1', 0.5).multiplyScalar(0.3 * daySmooth + 0.012);
  const night = 1 - daySmooth;
  const color = new THREE.Color();
  return {
    sunDirection,
    sunColor: mix('#fff3df', '#ffb268', low),
    sunPower: 7.5 * sunUp * (1 - clouds) ** 1.4,
    zenith,
    horizon,
    ground,
    ceiling,
    guess: 0.32 * daySmooth + 0.015,
    night,
    lamps: 0.35 + 0.65 * night,
    radiance(direction) {
      const y = direction.y;
      if (y > 0) return color.copy(horizon).lerp(zenith, Math.pow(y, 0.55));
      return color.copy(horizon).lerp(ground, Math.min(1, -y * 3.2));
    }
  };
}
