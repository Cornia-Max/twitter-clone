import * as THREE from 'three';
import { Surfaces } from './surfaces';
import type { SurfaceName } from './surfaces';

/**
 * Every material of the stage is the same physically based one, lit by the baked light of the room (`Light volume`), by
 * the sun and a soft key light, and reflecting a picture of the room itself. Colour, roughness and metalness come from
 * the vertices, so hundreds of things can share a draw call.
 */
export type MaterialName = 'solid' | 'glass' | 'glow' | 'screen' | 'leaf' | SurfaceName;

export interface LightUniforms {
  uLightA: { value: THREE.Data3DTexture | null };
  uLightB: { value: THREE.Data3DTexture | null };
  uLightMin: { value: THREE.Vector3 };
  uLightSize: { value: THREE.Vector3 };
  /** How far along the normal light is looked up, to step out of the voxel of the surface itself. */
  uLightStep: { value: number };
  uLightMean: { value: number };
  uLightGain: { value: number };
  uProbe: { value: THREE.Vector3 };
  uRoomMin: { value: THREE.Vector3 };
  uRoomMax: { value: THREE.Vector3 };
  uTime: { value: number };
}

const LIGHT_PARS = /* glsl */ `
  uniform highp sampler3D uLightA;
  uniform highp sampler3D uLightB;
  uniform vec3 uLightMin, uLightSize, uProbe, uRoomMin, uRoomMax;
  uniform float uLightStep, uLightMean, uLightGain, uTime;
  varying vec3 vRoom;
  vec3 roomLight(vec3 at, vec3 n, out float open) {
    vec3 uvw = clamp((at + n * uLightStep - uLightMin) / uLightSize, 0.004, 0.996);
    vec4 a = texture(uLightA, uvw);
    vec4 b = texture(uLightB, uvw);
    open = a.a;
    return a.rgb * max(0.06, 1.0 + 2.0 * dot(b.xyz, n)) * uLightGain;
  }
  float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

/** Replaces three's own lookup of the environment: diffuse light comes from the baked volume, reflections are bent to
 *  the walls of the room so that a window mirrors in the floor where it should. */
const LIGHT_MAPS = /* glsl */ `
  vec3 worldN = transformNormalByInverseViewMatrix(normal, viewMatrix);
  float open;
  irradiance += PI * roomLight(vRoom, worldN, open);
  #ifdef USE_ENVMAP
  {
    vec3 worldV = transformDirectionByInverseViewMatrix(geometryViewDir, viewMatrix);
    vec3 r = normalize(mix(reflect(-worldV, worldN), worldN, pow4(material.roughness)));
    vec3 far = max((uRoomMax - vRoom) / r, (uRoomMin - vRoom) / r);
    float t = max(0.0, min(min(far.x, far.y), far.z));
    vec3 bent = vRoom + r * t - uProbe;
    vec3 seen = textureLod(envMap, bent, roughnessToMip(material.roughness)).rgb;
    float dummy;
    float here = dot(roomLight(vRoom, r, dummy), vec3(0.333)) / max(uLightMean, 1e-4);
    radiance += seen * mix(1.0, clamp(here, 0.0, 1.25), 0.35 + 0.65 * min(1.0, material.roughness * 1.6));
  }
  #endif
`;

interface Make {
  roughness?: number;
  surface?: THREE.Texture;
  second?: string;
  extraPars?: string;
  colour?: string;
  after?: string;
  params?: THREE.MeshPhysicalMaterialParameters;
}

export class Materials {
  readonly surfaces: Surfaces;
  readonly light: LightUniforms;
  private readonly made = new Map<string, THREE.Material>();

  constructor(renderer: THREE.WebGLRenderer, small: boolean) {
    this.surfaces = new Surfaces(renderer, small);
    this.light = {
      uLightA: { value: null },
      uLightB: { value: null },
      uLightMin: { value: new THREE.Vector3() },
      uLightSize: { value: new THREE.Vector3(1, 1, 1) },
      uLightStep: { value: 0.12 },
      uLightMean: { value: 1 },
      uLightGain: { value: 1 },
      uProbe: { value: new THREE.Vector3() },
      uRoomMin: { value: new THREE.Vector3() },
      uRoomMax: { value: new THREE.Vector3(1, 1, 1) },
      uTime: { value: 0 }
    };
  }

  get(name: MaterialName): THREE.Material {
    let material = this.made.get(name);
    if (!material) this.made.set(name, (material = this.make(name)));
    return material;
  }

  /** People: skin, cloth and hair in one material, told apart by the vertices. */
  person(): THREE.Material {
    let material = this.made.get('person');
    if (!material) this.made.set('person', (material = this.build(PERSON)));
    return material;
  }

  private make(name: MaterialName): THREE.Material {
    if (name === 'solid') return this.build({});
    if (name === 'glass')
      return this.build({
        params: { transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide },
        after: `gl_FragColor.a = clamp(gl_FragColor.a + pow(1.0 - abs(dot(normal, geometryViewDir)), 3.0) * 0.5 + dot(outgoingLight - totalDiffuse, vec3(0.25)), 0.0, 0.92);`
      });
    if (name === 'leaf')
      return this.build({
        params: { side: THREE.DoubleSide },
        extraPars: 'varying vec2 vLeaf;',
        colour: `
          float rib = 1.0 - smoothstep(0.0, 0.06, abs(vLeaf.x));
          float side_ = smoothstep(0.75, 1.0, abs(sin((vLeaf.y * 9.0 - abs(vLeaf.x) * 3.0) * 3.14159)));
          diffuseColor.rgb *= 0.9 + rib * 0.32 + side_ * 0.12 + (1.0 - vLeaf.y) * 0.08;`,
        after:
          'gl_FragColor.rgb += diffuseColor.rgb * dot(irradiance, vec3(0.333)) * vec3(0.05, 0.075, 0.015);'
      });
    if (name === 'glow')
      return new THREE.ShaderMaterial({
        vertexColors: true,
        vertexShader: `attribute vec2 aSurface; varying vec3 vC; varying float vI; varying vec3 vN; varying vec3 vV;
          void main() { vC = color; vI = aSurface.x; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform float uOn; varying vec3 vC; varying float vI; varying vec3 vN; varying vec3 vV;
          void main() { float f = 0.72 + 0.28 * abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vC * vI * f * uOn, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          }`,
        uniforms: { uOn: { value: 1 } }
      });
    if (name === 'screen')
      return this.build({
        extraPars: SCREEN,
        colour: 'vec3 shown = screenPicture(vUvS, vColor.rgb); diffuseColor.rgb = vec3(0.012);',
        after: '',
        params: { roughness: 0.22 }
      });
    const roughness = { fabric: 1, leather: 1, wood: 1 }[name as string] ?? 1;
    return this.build({
      roughness,
      surface: this.surfaces.get(name),
      second: name === 'brick' ? '#b9b0a4' : name === 'wallTiles' ? '#cfcac0' : '#c9c4ba'
    });
  }

  private build({ surface, second, extraPars = '', colour = '', after = '', params }: Make): THREE.Material {
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
      metalness: 1,
      ...params
    });
    const leaf = extraPars.includes('vLeaf');
    const screen = extraPars === SCREEN;
    const person = extraPars === PERSON.extraPars;
    material.customProgramCacheKey = () =>
      ['stage', !!surface, leaf, screen, person, params?.transparent, params?.side].join();
    const own: Record<string, THREE.IUniform> = {
      uSurface: { value: surface ?? null },
      uSurfaceScale: { value: surface?.repeat ?? new THREE.Vector2(1, 1) },
      uSecond: { value: new THREE.Color(second ?? '#ffffff') }
    };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.light, own);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec2 aSurface; varying vec2 vSurface; varying vec3 vRoom; varying vec2 vUvS;
          ${leaf ? 'varying vec2 vLeaf;' : ''}
          ${person ? 'attribute float aPart; varying float vPart; varying vec3 vBind;' : ''}`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vSurface = aSurface; vUvS = uv;
          ${leaf ? 'vLeaf = uv;' : ''}
          ${person ? 'vPart = aPart; vBind = position;' : ''}
          #ifdef USE_INSTANCING
            vRoom = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          #else
            vRoom = (modelMatrix * vec4(transformed, 1.0)).xyz;
          #endif`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec2 vSurface; varying vec2 vUvS;
          uniform sampler2D uSurface; uniform vec2 uSurfaceScale; uniform vec3 uSecond;
          ${LIGHT_PARS}
          ${extraPars}`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          ${
            surface
              ? `vec4 grainMap = texture2D(uSurface, vUvS * uSurfaceScale);
                 diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.004)), vec3(1.0 + (0.5 - grainMap.r) * 0.95)) * (0.72 + grainMap.r * 0.56);
                 diffuseColor.rgb = mix(diffuseColor.rgb, uSecond, smoothstep(0.86, 0.96, grainMap.r) * 0.85);`
              : ''
          }
          ${colour}`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          surface
            ? 'float roughnessFactor = clamp(grainMap.g * vSurface.x, 0.05, 1.0);'
            : 'float roughnessFactor = roughness * vSurface.x;'
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.y;')
        .replace(
          '#include <normal_fragment_maps>',
          surface
            ? `{
                vec2 slope = (grainMap.ba - 0.5) * 2.0;
                vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
                vec2 dux = dFdx(vUvS), duy = dFdy(vUvS);
                vec3 px = cross(dpy, normal), py = cross(normal, dpx);
                vec3 tu = px * dux.x + py * duy.x, tv = px * dux.y + py * duy.y;
                float inv = inversesqrt(max(max(dot(tu, tu), dot(tv, tv)), 1e-12));
                normal = normalize(normal + (tu * slope.x + tv * slope.y) * inv);
              }`
            : person
              ? PERSON_NORMAL
              : ''
        )
        .replace('#include <lights_fragment_maps>', LIGHT_MAPS)
        .replace('#include <emissivemap_fragment>', screen ? 'totalEmissiveRadiance = shown;' : '')
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${after}`);
    };
    return material;
  }

  setLamps(on: number): void {
    const glow = this.get('glow') as THREE.ShaderMaterial;
    glow.uniforms.uOn.value = on;
  }

  dispose(): void {
    this.surfaces.dispose();
    for (const material of this.made.values()) material.dispose();
    this.light.uLightA.value?.dispose();
    this.light.uLightB.value?.dispose();
  }
}

/** Pictures on screens: windows of text and shapes one cannot read, as from across a room. The vertex colour chooses. */
const SCREEN = /* glsl */ `
  vec3 screenPicture(vec2 uv, vec3 pick) {
    float seed = floor(pick.x * 97.0 + 0.5);
    vec2 cell = vec2(uv.x * 46.0, (1.0 - uv.y) * 26.0);
    float row = floor(cell.y);
    float h1 = hash13(vec3(row, seed, 1.0)), h2 = hash13(vec3(row, seed, 2.0));
    float word = step(0.32, hash13(vec3(floor(cell.x * 0.8 + h1 * 7.0), row, seed)));
    float ink = step(h2 * 6.0 + 2.0, cell.x) * step(cell.x, 8.0 + h1 * 30.0) * word * step(0.3, fract(cell.y)) * step(0.16, h1);
    bool dark = pick.y > 0.5;
    vec3 back = dark ? vec3(0.016, 0.019, 0.026) : vec3(0.78, 0.79, 0.8);
    vec3 text = dark ? mix(vec3(0.35, 0.5, 0.62), vec3(0.6, 0.42, 0.3), step(0.6, h2)) : vec3(0.2, 0.22, 0.26);
    vec3 c = mix(back, text, ink * 0.75);
    float bar = step(0.955, uv.y); c = mix(c, dark ? vec3(0.05) : vec3(0.55, 0.57, 0.6), bar);
    float side_ = step(uv.x, 0.15) * (1.0 - bar); c = mix(c, dark ? vec3(0.028, 0.032, 0.042) : vec3(0.64, 0.66, 0.69), side_);
    if (pick.z > 0.5) {
      float g = smoothstep(0.02, 0.0, abs(uv.y - 0.3 - 0.35 * vnoise(vec3(uv.x * 7.0, seed, 0.0)) * uv.x));
      if (uv.x > 0.2) c = mix(back, dark ? vec3(0.2, 0.6, 0.7) : vec3(0.1, 0.3, 0.6), g);
    }
    return c * 0.9;
  }
`;

const PERSON_NORMAL = `
  if (vPart > 1.5 && vPart < 2.5) {
    /* Cloth: soft folds, mostly across the limb, and a hint of weave. */
    vec3 q = vBind * vec3(9.0, 15.0, 9.0);
    float e = 0.06;
    float f0 = vnoise(q) + 0.5 * vnoise(q * 2.3 + 7.0);
    vec3 grad = vec3(vnoise(q + vec3(e, 0, 0)) + 0.5 * vnoise(q * 2.3 + 7.0 + vec3(e * 2.3, 0, 0)), vnoise(q + vec3(0, e, 0)) + 0.5 * vnoise(q * 2.3 + 7.0 + vec3(0, e * 2.3, 0)), vnoise(q + vec3(0, 0, e)) + 0.5 * vnoise(q * 2.3 + 7.0 + vec3(0, 0, e * 2.3))) - f0;
    normal = normalize(normal - (viewMatrix * vec4(grad / e, 0.0)).xyz * 0.13);
  }`;

const PERSON: Make = {
  params: { side: THREE.DoubleSide },
  extraPars: `/* person */ varying float vPart; varying vec3 vBind;`,
  colour: `
    /* 1 skin, 2 cloth, 3 hair, 4 everything smooth */
    if (vPart > 2.5 && vPart < 3.5) diffuseColor.rgb *= 0.72 + 0.56 * vnoise(vec3(vUvS.x * 150.0, vUvS.y * 7.0, 3.0));
    else if (vPart < 1.5) diffuseColor.rgb *= 0.97 + 0.06 * vnoise(vBind * 60.0);
    else if (vPart < 2.5) diffuseColor.rgb *= 0.93 + 0.14 * vnoise(vBind * 240.0);`,
  after: `
    if (vPart < 1.5) {
      /* Light goes a little way into skin and comes out red. */
      float rim = pow(1.0 - saturate(dot(normal, geometryViewDir)), 2.5);
      gl_FragColor.rgb += diffuseColor.rgb * irradiance * vec3(0.045, 0.012, 0.004) * (0.6 + rim);
    }`
};
