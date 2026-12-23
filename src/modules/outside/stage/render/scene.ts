import * as THREE from 'three';
import { planOf } from '../rooms';
import { Eye } from './camera';
import { furnish } from './furniture/index';
import { Kit } from './kit';
import { Leds } from './leds';
import { Materials } from './materials';
import { buildPanes, buildShell, shadowBox } from './shell';
import { skyOf } from './sky';
import { bake, occupy } from './volume';
import type { PlaceKind } from '@/contracts/outside';
import type { Plan } from '../plan';
import type { StageProps } from '../types';
import type { Sky } from './sky';
import type { Baked, Lamp, Occupancy } from './volume';

const PROBE_LAYER = 3;

export interface SceneOptions {
  kind: PlaceKind;
  seed: string;
  racks: number;
  daylight: StageProps['daylight'];
  /** Smaller textures and shadows for weak devices. */
  small: boolean;
}

/** One room on the graphics card, without its people. */
export class RoomScene {
  readonly scene = new THREE.Scene();
  readonly plan: Plan;
  readonly eye: Eye;
  readonly materials: Materials;
  readonly renderer: THREE.WebGLRenderer;
  /** Bumped when the light changed, so that a still picture is drawn again. */
  dirty = true;
  private readonly sun = new THREE.DirectionalLight('#ffffff', 0);
  private readonly key = new THREE.DirectionalLight('#ffffff', 0);
  private readonly panes: THREE.ShaderMaterial;
  private readonly ground: THREE.ShaderMaterial;
  private readonly lamps: Lamp[];
  private readonly room: Occupancy;
  private readonly blockers: THREE.Mesh;
  private readonly probeOnly: THREE.Mesh;
  private sky: Sky;
  private baking?: Generator<void, Baked>;
  private environment?: THREE.WebGLRenderTarget;
  private exposure = 1;
  lit = false;
  readonly leds: Leds | null = null;

  constructor(canvas: HTMLCanvasElement, options: SceneOptions) {
    const { small } = options;
    this.plan = planOf(options.kind, options.seed, options.racks);
    const { plan } = this;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.materials = new Materials(this.renderer, small);
    this.eye = new Eye(plan);
    this.sky = skyOf(options.daylight, plan.heading);

    const kit = new Kit();
    buildShell(kit, plan);
    const shell = kit.build((name) => this.materials.get(name));
    this.lamps = furnish(kit, plan);
    const things = kit.build((name) => this.materials.get(name));
    this.scene.add(...shell, ...things);
    if (plan.bays.length) {
      this.leds = new Leds(plan);
      this.scene.add(this.leds.mesh);
    }
    const volume = plan.w * plan.d * Math.min(plan.h, 4);
    this.room = occupy(plan, things, Math.max(0.09, Math.cbrt(volume / (small ? 90000 : 170000))));

    this.panes = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGround: { value: new THREE.Color() },
        uNight: { value: 0 },
        uInside: { value: new THREE.Color() },
        uOutdoor: { value: plan.outdoor ? 1 : 0 }
      },
      vertexShader: `varying vec3 vAt; varying vec2 vKind; void main() { vAt = position; vKind = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: PANES
    });
    const panes = new THREE.Mesh(buildPanes(plan), this.panes);
    this.scene.add(panes);

    // Never seen, but they keep the sun out.
    this.blockers = new THREE.Mesh(
      shadowBox(plan),
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })
    );
    this.blockers.castShadow = true;
    // They stand in the way of the sun only, not of the lamp that lights the open model.
    const all = this.blockers.geometry.getIndex()!.count;
    this.blockers.onBeforeShadow = (_r, _o, _c, shadowCamera) =>
      this.blockers.geometry.setDrawRange(0, shadowCamera === this.sun.shadow.camera ? all : 0);
    this.blockers.onAfterShadow = () => this.blockers.geometry.setDrawRange(0, all);
    this.blockers.visible = !plan.outdoor;
    this.scene.add(this.blockers);

    // The missing walls and the ceiling, only for the picture that shiny things reflect.
    const near = shadowBox(plan);
    this.probeOnly = new THREE.Mesh(near, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    this.probeOnly.layers.set(PROBE_LAYER);
    this.scene.add(this.probeOnly);

    this.ground = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uHalf: { value: new THREE.Vector2(plan.w / 2 + 0.1, plan.d / 2 + 0.1) },
        uDark: { value: 0.4 }
      },
      vertexShader: `varying vec2 vAt; void main() { vAt = vec2(position.x, -position.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec2 uHalf; uniform float uDark; varying vec2 vAt;
        void main() {
          vec2 q = abs(vAt - vec2(-0.06, -0.06)) - uHalf;
          float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
          float shade = exp(-max(d, 0.0) * 3.2) * 0.62 + exp(-max(d, 0.0) * 0.75) * 0.38;
          gl_FragColor = vec4(0.05, 0.045, 0.04, shade * uDark);
        }`
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), this.ground);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = plan.outdoor ? -0.372 : -0.243;
    ground.renderOrder = -1;
    this.scene.add(ground);

    for (const light of [this.sun, this.key]) {
      light.castShadow = true;
      const size = small ? 1024 : 2048;
      light.shadow.mapSize.set(size, size);
      light.shadow.bias = -0.0004;
      light.shadow.normalBias = 0.018;
      const reach = Math.hypot(plan.w, plan.d) / 2 + 0.6;
      Object.assign(light.shadow.camera, {
        left: -reach,
        right: reach,
        top: reach,
        bottom: -reach,
        near: 1,
        far: 40
      });
      this.scene.add(light, light.target);
    }
    this.sun.shadow.radius = 1.6;
    this.key.shadow.radius = 5;

    const { light } = this.materials;
    light.uRoomMin.value.set(-plan.w / 2, 0, -plan.d / 2);
    light.uRoomMax.value.set(plan.w / 2, plan.h, plan.d / 2);
    light.uProbe.value.set(plan.w * 0.06, 1.25, plan.d * 0.06);
    light.uLightStep.value = this.room.cell * 1.1;
    this.applySky();
  }

  setDaylight(daylight: StageProps['daylight']): void {
    this.sky = skyOf(daylight, this.plan.heading);
    this.applySky();
  }

  /** Sun, lamps and backdrop. Once a room is lit they wait for the light worked out for them, so nothing glares meanwhile. */
  private showSky(): void {
    const { sky, plan } = this;
    this.panes.uniforms.uZenith.value = sky.zenith;
    this.panes.uniforms.uHorizon.value = sky.horizon;
    this.panes.uniforms.uGround.value = sky.ground;
    this.panes.uniforms.uNight.value = sky.night;
    this.panes.uniforms.uInside.value.set('#ffcf94').multiplyScalar(0.2 + sky.night * 0.5);
    this.materials.setLamps(sky.lamps * 1.25);

    this.sun.position.copy(sky.sunDirection).multiplyScalar(18);
    this.sun.color.copy(sky.sunColor);
    this.sun.intensity = sky.sunPower;
    // A large soft lamp beside the camera models shapes and puts everybody on the floor.
    const side = ((plan.view - 34) * Math.PI) / 180;
    this.key.position.set(Math.sin(side) * 9, 15, Math.cos(side) * 9);
    this.key.color.set(sky.night > 0.5 ? '#ffe2bf' : '#fff8ee');
    this.key.intensity = plan.outdoor ? 0.06 + 0.69 * (1 - sky.night) : 0.08 + 0.83 * (1 - sky.night);
    this.scene.background = new THREE.Color('#d6d2ca').lerp(
      new THREE.Color('#101217'),
      Math.min(1, sky.night * 1.15)
    );
    this.ground.uniforms.uDark.value = 0.5 + sky.night * 0.4;
  }

  private applySky(): void {
    const { sky, plan } = this;
    if (!this.lit) this.showSky();
    const wall = new THREE.Color(plan.style.wallTint);
    const accent = plan.style.accentWall && {
      wall: plan.style.accentWall.wall,
      color: new THREE.Color(plan.style.accentWall.tint)
    };
    const lamps = this.lamps.map((lamp) => ({ ...lamp, power: lamp.power * (0.12 + 0.88 * sky.night) }));
    this.baking = bake({
      plan,
      room: this.room,
      sky,
      lamps,
      wall,
      accent,
      floor: new THREE.Color(plan.style.floorTint)
    });
    this.dirty = true;
  }

  /** Works on the light for a few milliseconds; true while there is more to do. */
  work(budgetMs: number): boolean {
    if (!this.baking) return false;
    const until = performance.now() + budgetMs;
    do {
      const step = this.baking.next();
      if (!step.done) continue;
      this.baking = undefined;
      this.useLight(step.value);
      return false;
    } while (performance.now() < until);
    return true;
  }

  private useLight(baked: Baked): void {
    if (this.lit) this.showSky();
    const { light } = this.materials;
    light.uLightA.value?.dispose();
    light.uLightB.value?.dispose();
    light.uLightA.value = baked.a;
    light.uLightB.value = baked.b;
    light.uLightMin.value.copy(this.room.min);
    light.uLightSize.value.copy(baked.size);
    light.uLightMean.value = baked.mean;
    // The eye adapts, though never completely: evenings stay darker than noon.
    this.exposure =
      THREE.MathUtils.clamp(0.56 / Math.pow(baked.mean, 0.8), 0.6, 12) * (1 + this.sky.night * 0.3);
    this.renderer.toneMappingExposure = this.exposure;
    this.lit = true;
    this.takeProbe();
    this.renderer.shadowMap.needsUpdate = true;
    this.dirty = true;
  }

  /** Photographs the room from its middle for reflections. */
  private takeProbe(): void {
    const { renderer, scene } = this;
    const target = new THREE.WebGLCubeRenderTarget(128, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter
    });
    const camera = new THREE.CubeCamera(0.05, 40, target);
    camera.position.copy(this.materials.light.uProbe.value);
    camera.layers.enable(PROBE_LAYER);
    for (const face of camera.children) face.layers.enable(PROBE_LAYER);
    scene.add(camera);
    const mean = this.materials.light.uLightMean.value;
    const near = new THREE.Color(this.plan.style.wallTint).multiplyScalar(this.plan.outdoor ? 0 : mean * 0.9);
    if (this.plan.outdoor) near.copy(this.sky.horizon).multiplyScalar(0.8);
    (this.probeOnly.material as THREE.MeshBasicMaterial).color.copy(near);
    const before = scene.background;
    const env = scene.environment;
    scene.background = this.plan.outdoor ? this.sky.zenith.clone() : near;
    scene.environment = null;
    renderer.shadowMap.needsUpdate = true;
    camera.update(renderer, scene);
    scene.background = before;
    scene.environment = env;
    scene.remove(camera);
    const generator = new THREE.PMREMGenerator(renderer);
    const made = generator.fromCubemap(target.texture);
    generator.dispose();
    target.dispose();
    this.environment?.dispose();
    this.environment = made;
    scene.environment = made.texture;
  }

  resize(width: number, height: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.eye.resize(width / height);
    this.dirty = true;
  }

  /** Shadows move with the people; the light in the room does not. */
  render(time: number, shadows: boolean): void {
    if (shadows) this.renderer.shadowMap.needsUpdate = true;
    this.leds?.tick(time, this.exposure);
    this.renderer.render(this.scene, this.eye.camera);
    this.dirty = false;
  }

  dispose(): void {
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    for (const light of [this.sun, this.key]) light.dispose();
    for (const material of [this.panes, this.ground, this.blockers.material, this.probeOnly.material])
      (material as THREE.Material).dispose();
    this.leds?.dispose();
    this.environment?.dispose();
    this.materials.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

const PANES = /* glsl */ `
  uniform vec3 uZenith, uHorizon, uGround, uInside; uniform float uNight, uOutdoor;
  varying vec3 vAt; varying vec2 vKind;
  float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    vec3 d = normalize(vAt - cameraPosition);
    vec3 c;
    if (uOutdoor > 0.5) {
      /* From the street one looks into dim rooms; at night some are lit. */
      float lit = step(0.45, h(vec2(floor(vKind.y * 7.0), 2.0)));
      vec3 r = d * vec3(1.0, -1.0, 1.0);
      c = mix(uHorizon * 0.22 + uGround * 0.1, uInside * (0.7 + 0.5 * n(vAt.xy * 2.0 + vAt.z)), uNight * lit);
      c += mix(uHorizon, uZenith, 0.5) * (0.12 + 0.5 * pow(1.0 - abs(d.y), 4.0));
    } else {
      /* Far things move little: look the outside up by direction. */
      float along = abs(d.x) > abs(d.z) ? d.z / abs(d.x) : d.x / abs(d.z);
      vec2 q = vec2(along * 5.0 + dot(vAt.xz, vec2(0.12)), d.y * 6.0 + vAt.y * 0.35);
      float blur = n(q) * 0.6 + n(q * 2.3 + 4.0) * 0.4;
      float green = smoothstep(0.4, 0.7, n(q * 0.9 + 9.0));
      vec3 far = mix(uGround, uGround * vec3(0.62, 0.82, 0.5), green) * (0.75 + blur * 0.6);
      float up = smoothstep(-0.2, 1.9, vAt.y + d.y * 1.6);
      c = mix(far, uHorizon, 0.38 + 0.5 * up);
      c = mix(c, uZenith, smoothstep(1.8, 3.6, vAt.y) * 0.25);
      /* City lights out of focus. */
      vec2 g = q * vec2(9.0, 10.0) + n(q) * 1.5; vec2 id = floor(g); vec2 f = fract(g) - 0.5 - (vec2(h(id), h(id + 7.0)) - 0.5) * 0.5;
      float spot = smoothstep(0.24, 0.14, length(f)) * step(0.6, h(id + 3.0)) * smoothstep(2.4, 1.0, vAt.y + d.y * 2.0);
      c += uNight * spot * mix(vec3(1.0, 0.72, 0.4), vec3(0.75, 0.85, 1.0), step(0.7, h(id + 5.0))) * 0.16 * h(id + 1.0);
      c *= vKind.x > 0.5 ? 0.45 : 1.0;
    }
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
