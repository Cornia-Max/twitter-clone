import * as THREE from 'three';
import { rng } from '@/kernel/rng';
import type { Plan } from '../plan';
import type { Rack } from '../types';

const COLORS = { ok: '#4fe08a', warning: '#ffb02e', fault: '#ff3b2e' } as const;
const PER_RACK = 46;

/** The small lights of every rack, showing what its machine really does. */
export class Leds {
  readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly state: THREE.InstancedBufferAttribute;

  constructor(private readonly plan: Plan) {
    const n = plan.bays.length * PER_RACK;
    const geometry = new THREE.PlaneGeometry(1, 1);
    const data = new Float32Array(n * 4);
    this.state = new THREE.InstancedBufferAttribute(data, 4);
    geometry.setAttribute('aState', this.state);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPower: { value: 1 } },
      vertexShader: `attribute vec4 aState; uniform float uTime; varying vec3 vC; varying vec2 vAt; varying vec2 vCore;
        void main() {
          vCore = vec2(1.0 - 0.034 / length(instanceMatrix[0].xyz), 1.0 - 0.034 / length(instanceMatrix[1].xyz));
          float speed = floor(aState.w);
          float beat = speed < 0.5 ? 1.0 : speed > 8.5 ? step(0.5, fract(uTime * 1.1)) : step(0.42, fract(sin(floor(uTime * speed) * 12.9 + aState.w * 78.2) * 43758.5));
          vC = aState.rgb * (0.14 + 0.86 * beat); vAt = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `uniform float uPower; varying vec3 vC; varying vec2 vAt; varying vec2 vCore;
        void main() {
          /* A bright core in its own haze: small lights are seen from across a room. */
          vec2 q = abs(vAt) / vCore; float core = step(max(q.x, q.y), 1.0);
          vec2 out_ = max(abs(vAt) - vCore, 0.0) / (1.0 - vCore); float haze = pow(max(0.0, 1.0 - length(out_)), 2.6);
          gl_FragColor = vec4(vC * (core + haze * 0.42) * uPower, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`
    });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, n);
    this.mesh.frustumCulled = false;
    const m = new THREE.Matrix4();
    for (const [i, bay] of plan.bays.entries()) {
      const rack = plan.items.find(
        (item) => item.kind === 'rack' && Math.hypot(item.x - bay.x, item.z - bay.z) < 0.1
      );
      const [w, d, h] = rack ? [rack.w, rack.d, rack.h] : [0.6, 1, 2];
      const r = rng(`leds:${plan.seed}:${i}`);
      const put = (j: number, x: number, y: number, wide: number, high: number, out: number): void => {
        const [s, c] = [Math.sin(bay.rot), Math.cos(bay.rot)];
        const z = d / 2 + out;
        m.makeRotationY(bay.rot).scale(new THREE.Vector3(wide + 0.034, high + 0.034, 1));
        m.setPosition(bay.x + x * c + z * s, y, bay.z - x * s + z * c);
        this.mesh.setMatrixAt(i * PER_RACK + j, m);
      };
      // A bar at the head of the rack one can read across the room, then the lights of the units.
      put(0, 0, h - 0.035, w * 0.5, 0.02, 0.004);
      for (let j = 1; j < PER_RACK; j++) {
        const y = 0.16 + ((h - 0.34) * Math.floor((j - 1) / 3)) / Math.ceil((PER_RACK - 1) / 3);
        put(j, w * 0.36 - ((j - 1) % 3) * 0.018 - (r.chance(0.2) ? w * 0.3 : 0), y, 0.015, 0.015, 0.002);
      }
    }
    this.show();
  }

  /** Bays beyond the given racks stand empty and dark. Without any list the hall belongs to somebody else and just runs. */
  show(racks?: readonly Rack[]): void {
    const c = new THREE.Color();
    for (let i = 0; i < this.plan.bays.length; i++) {
      const status = racks ? (racks[i]?.status ?? 'off') : 'ok';
      const r = rng(`led-state:${this.plan.seed}:${i}`);
      for (let j = 0; j < PER_RACK; j++) {
        let speed = j ? (r.chance(0.7) ? r.float(2, 7.9) : 0) : 0;
        if (status === 'off') c.set('#0a0b0c');
        else if (!j) c.set(COLORS[status]);
        else if (status === 'fault') c.set(r.chance(0.3) ? COLORS.fault : '#0d0f10');
        else
          c.set(
            status === 'warning' && r.chance(0.35) ? COLORS.warning : r.chance(0.16) ? '#5aa8ff' : COLORS.ok
          );
        if (status === 'fault') speed = 9.5;
        if (status === 'off') speed = 0;
        this.state.setXYZW(i * PER_RACK + j, c.r * 1.6, c.g * 1.6, c.b * 1.6, speed);
      }
    }
    this.state.needsUpdate = true;
  }

  tick(time: number, exposure: number): void {
    this.material.uniforms.uTime.value = time;
    // Lights keep their strength when the picture is exposed for a dark or a bright room.
    this.material.uniforms.uPower.value = 1.1 / Math.max(0.4, exposure);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.material.dispose();
  }
}
