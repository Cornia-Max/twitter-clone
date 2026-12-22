import * as THREE from 'three';

/** Shared by everything outdoors; changed as the light changes, never rebuilt. */
export const uniforms = {
  uNight: { value: 0 },
  uWet: { value: 0 },
  uSnow: { value: 0 },
  uSky: { value: new THREE.Color('#a9cdef') }
};

const NOISE = /* glsl */ `
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}`;

type Patch = (shader: {
  uniforms: Record<string, THREE.IUniform>;
  vertexShader: string;
  fragmentShader: string;
}) => void;

function patched(material: THREE.MeshLambertMaterial, key: string, patch: Patch): THREE.MeshLambertMaterial {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    patch(shader);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/**
 * Fronts drawn by the shader: `wall` is (metres along the wall, metres above the ground, length of the wall, height),
 * `look` is (seed of the building, 0..1 how much of a shop the ground floor is). Roofs have a wall height of 0.
 */
export const facade = (): THREE.MeshLambertMaterial =>
  patched(new THREE.MeshLambertMaterial({ vertexColors: true }), 'outside-facade', (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute vec4 wall; attribute vec2 look; varying vec4 vWall; flat varying vec2 vLook; varying vec3 vEye;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>\nvWall = wall; vLook = look; vEye = mvPosition.xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec4 vWall; flat varying vec2 vLook; varying vec3 vEye;
uniform float uNight; uniform vec3 uSky; uniform float uSnow;
${NOISE}
float band(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)); }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 glow = vec3(0.);
if (vWall.w < .5) {
  diffuseColor.rgb *= .82 + .18 * noise2(vWall.xy * .7);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93, .95, .98), uSnow * .85);
} else {
  float s = vLook.x, u = vWall.x, v = vWall.y, len = vWall.z, top = vWall.w;
  float tower = step(38., top) * step(.35, fract(s * 5.7));
  float ground = 4.;
  float floorH = mix(3.15, 3.7, fract(s * 3.1));
  float bays = max(1., floor(len / mix(2.7, 3.9, fract(s * 7.3)) + .3));
  if (tower > .5) bays = max(1., floor(len / 1.6));
  float bay = len / bays;
  float grain = noise2(vec2(u, v) * 2.2) * .5 + noise2(vec2(u, v) * 9.) * .5;
  vec3 wallTone = diffuseColor.rgb * (.9 + .16 * grain);
  // Brick courses and weatherboards on low houses, panel joints elsewhere.
  float w = fwidth(v);
  float kindOf = fract(s * 11.9);
  if (top < 30.) {
    float pitch = kindOf < .45 ? .24 : .13;
    float course = abs(fract(v / pitch) - .5);
    wallTone *= 1. - (kindOf < .8 ? .13 : 0.) * smoothstep(.36, .5, course) * (1. - smoothstep(pitch * .15, pitch * .6, w));
  }
  vec3 glassDay = mix(uSky * .55, vec3(.12, .16, .2), .55);
  float slant = 1. - abs(dot(normalize(vEye), normalize(vNormal)));
  glassDay = mix(glassDay, uSky * .95, .25 + .6 * slant * slant);
  vec3 tone = wallTone;
  float glass = 0.;
  vec2 cell; vec2 f;
  float storey = v < ground ? 0. : 1. + floor((v - ground) / floorH);
  float within = v < ground ? v / ground : fract((v - ground) / floorH);
  // The other side of the street, darkly, with the sky above it.
  float skyline = .34 + .26 * noise2(vec2(u * .5 + vEye.x * .12 + s * 40., 2.)) + .08 * step(.5, noise2(vec2(floor(u * 1.1), s * 9.)));
  float mirrored = smoothstep(skyline - .04, skyline + .04, within);
  glassDay = mix(glassDay * .5 + vec3(.03, .034, .036), glassDay * (.86 + .28 * noise2(vec2(u, v) * .8)), mirrored);
  cell = vec2(floor(u / bay), storey);
  f = vec2(fract(u / bay), within);
  float px = fwidth(u) / bay, py = w / floorH;
  float pick = hash21(cell + s * 91.);
  bool lastFloor = v > top - 1.1;
  if (tower > .5 && storey > 0.) {
    glass = band(f.x, .04, .96, px) * band(f.y, .2, .97, py);
    tone = mix(wallTone * .8, glassDay * (.85 + .25 * pick), glass);
  } else if (storey < .5) {
    float shop = vLook.y;
    if (shop > .5) {
      float pane = band(f.x, .05, .95, px) * band(v, .5, 2.95, w);
      float sign = band(v, 3.1, 3.75, w);
      vec3 signTone = .42 + .3 * cos(6.283 * (s * 3.7 + vec3(0., .33, .67)));
      glass = pane;
      tone = mix(wallTone * .75, glassDay * .8, pane);
      tone = mix(tone, signTone * .55, sign);
      glow += signTone * sign * .5 * uNight;
    } else {
      float doorBay = floor(hash21(vec2(s, 3.)) * bays);
      float isDoor = 1. - step(.5, abs(cell.x - doorBay));
      float win = band(f.x, .24, .76, px) * band(v, 1.1, 2.75, w) * (1. - isDoor);
      float door = band(f.x, .5 - .55 / bay, .5 + .55 / bay, px) * band(v, .12, 2.35, w) * isDoor;
      float frame = band(f.x, .2, .8, px) * band(v, .95, 2.9, w) * (1. - isDoor);
      tone = mix(tone, min(wallTone * 1.25, vec3(.93)), frame);
      glass = win;
      tone = mix(tone, glassDay, win);
      vec3 doorTone = mix(vec3(.2, .17, .15), .2 + .13 * cos(6.283 * (s * 5.1 + vec3(.0, .3, .6))), step(.45, fract(s * 13.7)));
      doorTone *= 1. - .25 * band(f.x, .5 - .32 / bay, .5 + .32 / bay, px) * band(fract(v * .85), .12, .88, w);
      tone = mix(tone, doorTone, door);
      tone *= 1. - .35 * band(v, -.1, .35, w);
    }
  } else if (!lastFloor) {
    float slim = mix(.2, .3, fract(s * 2.3));
    float frame = band(f.x, slim - .05, 1.05 - slim, px) * band(f.y, .22, .86, py);
    glass = band(f.x, slim, 1. - slim, px) * band(f.y, .26, .82, py);
    float bar = 1. - band(abs(f.x - .5), -1., .012 + px, px) * step(.4, fract(s * 9.1));
    float sash = 1. - band(f.y, .53, .55, py) * step(fract(s * 9.1), .7);
    tone = mix(tone, min(wallTone * 1.28, vec3(.95)), frame);
    tone = mix(tone, mix(glassDay, vec3(.86, .83, .76), step(.72, pick) * step(.5, f.y)), glass * bar * sash);
    glass *= bar * sash;
  } else {
    tone = wallTone * (v > top - .35 ? 1.18 : .94);
  }
  float lit = step(1. - mix(.34, .2, tower) - (storey < .5 && vLook.y > .5 ? .45 : 0.), pick);
  vec3 lamp = mix(vec3(1., .72, .4), vec3(1., .88, .7), fract(pick * 17.));
  glow += lamp * glass * lit * uNight * (.55 + .4 * fract(pick * 31.));
  diffuseColor.rgb = tone;
}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glow;'
      );
  });

/** Leaves: clumps of light and shade, and an edge that lets the sky through. */
export const foliage = (): THREE.MeshLambertMaterial =>
  patched(new THREE.MeshLambertMaterial({ vertexColors: true }), 'outside-foliage', (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeaf; varying vec3 vEye;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvLeaf = position; vEye = mvPosition.xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vLeaf; varying vec3 vEye; uniform float uSnow;
${NOISE}
float leaves(vec3 p) { return (noise2(p.xy + p.z * .7) + noise2(p.yz + p.x * .7 + 9.) + noise2(p.zx + p.y * .7 + 21.)) / 3.; }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float near = 1. - smoothstep(18., 70., -vEye.z);
float leaf = leaves(vLeaf * 13.), clump = leaves(vLeaf * 4.2);
float edge = 1. - abs(dot(normalize(vEye), normalize(vNormal)));
if (leaf + clump * .35 < edge * edge * .92 - .02) discard;
float shade = .62 + .5 * smoothstep(.3, .72, clump) + near * .75 * (leaf - .5);
diffuseColor.rgb *= max(.25, shade) * mix(vec3(.9, .96, .8), vec3(1.16, 1.1, .92), leaf);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.92, .95, .98), uSnow * smoothstep(.45, .6, clump) * .7);`
      );
  });

/** Ground with grain; `slabs` draws the joints of a pavement. */
export const ground = (
  colour: string,
  options: { slabs?: boolean; grass?: boolean; water?: boolean } = {}
): THREE.MeshLambertMaterial => {
  const material = new THREE.MeshLambertMaterial({ color: colour, depthTest: false, depthWrite: false });
  return patched(material, `outside-ground-${JSON.stringify(options)}`, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vGround; uniform float uWet; uniform float uSnow; uniform vec3 uSky; uniform float uNight;\n${NOISE}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec2 g = vGround.xz;
float far = smoothstep(.02, .5, fwidth(g.x) + fwidth(g.y));
float coarse = noise2(g * .35), fine = noise2(g * ${options.grass ? '14.' : '22.'});
diffuseColor.rgb *= .9 + .12 * coarse + (1. - far) * ${options.grass ? '.34' : '.12'} * (fine - .5);
${
  options.slabs
    ? `vec2 joint = abs(fract(g / 1.5) - .5); float line = smoothstep(.485, .495, max(joint.x, joint.y));
diffuseColor.rgb *= 1. - .16 * line * (1. - smoothstep(.01, .05, fwidth(g.x) + fwidth(g.y)));`
    : ''
}
${options.water ? 'diffuseColor.rgb = mix(diffuseColor.rgb, uSky, .35 + .15 * noise2(g * .5));' : 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.9, .93, .97), uSnow * smoothstep(.2, .6, coarse + .25));\ndiffuseColor.rgb = mix(diffuseColor.rgb * (1. - .38 * uWet), uSky * .6, uWet * .22 * smoothstep(.45, .8, noise2(g * .23)) * (1. - uNight * .6));'}`
      );
  });
};

export interface Weather {
  altitude: number;
  azimuth: number;
  clouds: number;
  fog: number;
}

const mix = (a: string, b: string, t: number): THREE.Color => new THREE.Color(a).lerp(new THREE.Color(b), t);
const step = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Colours of the air for a height of the sun, in degrees, and a cloud cover. */
export function air({ altitude, clouds }: Weather): {
  zenith: THREE.Color;
  horizon: THREE.Color;
  sun: THREE.Color;
  sunPower: number;
  fill: number;
  night: number;
} {
  const day = step(-7, 9, altitude);
  const dusk = Math.exp(-(((altitude - 1) / 6) ** 2)) * (1 - clouds * 0.75);
  const zenith = mix('#070d1a', '#3f80cf', day).lerp(mix('#0b1019', '#98a5b2', day), clouds);
  const horizon = mix('#18233a', '#bfdcf0', day)
    .lerp(mix('#1a212c', '#c3ccd3', day), clouds)
    .lerp(new THREE.Color('#f2a065'), dusk * 0.75);
  return {
    zenith,
    horizon,
    sun: mix('#ff9a52', '#fff3df', step(0, 22, altitude)),
    sunPower: step(-1, 12, altitude) * (1 - 0.85 * clouds) * 2.7,
    fill: 0.5 + 1.75 * day + 0.45 * clouds * day,
    night: 1 - step(-5, 4, altitude)
  };
}

export function skyDome(): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      sunColour: { value: new THREE.Color() },
      toSun: { value: new THREE.Vector3(0, 1, 0) },
      clouds: { value: 0 },
      night: { value: 0 },
      drift: { value: 0 }
    },
    vertexShader: `varying vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */ `
varying vec3 vWay; uniform vec3 zenith, horizon, sunColour, toSun; uniform float clouds, night, drift;
${NOISE}
float layers(vec2 p) { return noise2(p) * .5 + noise2(p * 2.1 + 7.) * .27 + noise2(p * 4.3 + 3.) * .15 + noise2(p * 8.7) * .08; }
void main() {
  vec3 way = normalize(vWay);
  float up = max(way.y, 0.);
  vec3 tone = mix(horizon, zenith, pow(up, .5));
  float facing = max(dot(way, toSun), 0.);
  float above = smoothstep(-.12, .02, toSun.y);
  tone += sunColour * (pow(facing, 1400.) * 5. + pow(facing, 24.) * .16) * above * (1. - clouds * .92);
  if (night > .02) {
    vec2 grid = vec2(atan(way.x, way.z) * 90., way.y * 150.);
    float star = step(.9965, hash21(floor(grid))) * smoothstep(.5, .05, length(fract(grid) - .5));
    tone += star * night * (1. - clouds) * smoothstep(.02, .3, up) * (.35 + .65 * hash21(floor(grid) + 3.));
  }
  float cover = layers(way.xz / (up + .16) * 1.25 + drift);
  float cloud = smoothstep(.78 - clouds * .62, 1.02 - clouds * .45, cover) * smoothstep(0., .14, up);
  vec3 cloudTone = mix(horizon * 1.12 + sunColour * .06 * above, zenith * .85, clouds * .5 * cover);
  tone = mix(tone, cloudTone, cloud * .85);
  gl_FragColor = vec4(tone, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), material);
  dome.renderOrder = -100;
  dome.frustumCulled = false;
  return dome;
}
