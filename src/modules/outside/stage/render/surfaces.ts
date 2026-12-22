import * as THREE from 'three';

/**
 * Procedural surfaces, drawn once by the graphics card into small tiling textures. One texture per material carries
 * everything it needs: red is the tone (0.5 is the plain colour, above 0.9 the second colour: mortar, joints, veins),
 * green the roughness, blue and alpha the slope of the relief.
 */
export type SurfaceName =
  | 'wood'
  | 'planks'
  | 'herringbone'
  | 'concrete'
  | 'terrazzo'
  | 'marble'
  | 'carpet'
  | 'tiles'
  | 'wallTiles'
  | 'panels'
  | 'raised'
  | 'paving'
  | 'asphalt'
  | 'plaster'
  | 'brick'
  | 'fabric'
  | 'leather'
  | 'rug'
  | 'bark';

interface Recipe {
  /** GLSL body: from `p` (0..1, tiling) set `tone`, `rough`, and return the height in metres-ish units. */
  glsl: string;
  /** How many metres one tile of the texture covers. */
  metres: [number, number];
  relief: number;
  size?: number;
}

const NOISE = /* glsl */ `
  uint mixBits(uvec3 q) {
    q = q * uvec3(1597334673U, 3812015801U, 2798796415U);
    uint n = (q.x ^ q.y ^ q.z) * 1597334673U;
    return (n ^ (n >> 15U)) * 2246822519U;
  }
  float hash(ivec2 c, int k) { return float(mixBits(uvec3(c + 4096, k)) >> 8U) / 16777215.0; }
  float noise(vec2 p, ivec2 period, int k) {
    vec2 f = fract(p);
    ivec2 i = ivec2(floor(p));
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    ivec2 a = ivec2(mod(vec2(i), vec2(period)));
    ivec2 b = ivec2(mod(vec2(i + 1), vec2(period)));
    return mix(
      mix(hash(a, k), hash(ivec2(b.x, a.y), k), f.x),
      mix(hash(ivec2(a.x, b.y), k), hash(b, k), f.x), f.y);
  }
  float fbm(vec2 p, ivec2 period, int octaves, int k) {
    float sum = 0.0;
    float amp = 0.5;
    for (int o = 0; o < octaves; o++) {
      sum += amp * noise(p * vec2(period), period, k + o);
      period *= 2;
      amp *= 0.5;
    }
    return sum / (1.0 - amp * 2.0);
  }
  /* Distance to the nearest cell centre, and which cell. */
  vec3 cells(vec2 p, ivec2 period, int k) {
    vec2 q = p * vec2(period);
    ivec2 i = ivec2(floor(q));
    vec3 best = vec3(9.0, 0.0, 9.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 c = i + ivec2(x, y);
      ivec2 w = ivec2(mod(vec2(c), vec2(period)));
      vec2 at = vec2(c) + vec2(hash(w, k), hash(w, k + 1));
      float d = length(at - q);
      if (d < best.x) best = vec3(d, hash(w, k + 2), best.x);
      else if (d < best.z) best.z = d;
    }
    return best;
  }
  /* One piece of wood: long wavy fibres, growth rings, pores and now and then a knot. */
  float grain(vec2 p, vec2 off, out float pore) {
    vec2 q = fract(p + off);
    float warp = fbm(q, ivec2(3, 9), 3, 11) - 0.5;
    float rings = sin((q.y * 9.0 + warp * 5.0 + sin(q.x * 6.2832) * 0.3) * 6.2832);
    float fibre = fbm(q, ivec2(6, 160), 3, 23) - 0.5;
    pore = smoothstep(0.62, 0.86, noise(q * vec2(28.0, 380.0), ivec2(28, 380), 31));
    return rings * 0.16 + warp * 0.5 + fibre * 0.7;
  }
  float line(float x, float w) { return 1.0 - smoothstep(0.0, w, min(x, 1.0 - x)); }
`;

const RECIPES: Record<SurfaceName, Recipe> = {
  wood: {
    metres: [1.6, 0.8],
    relief: 0.5,
    glsl: `
      float pore; float g = grain(p, vec2(0.0), pore);
      tone = 0.5 + g * 0.34 - pore * 0.12; rough = 0.46 + pore * 0.2 - g * 0.06;
      return -pore * 0.12 + g * 0.05;`
  },
  planks: {
    metres: [2.4, 1.2],
    relief: 0.9,
    size: 1024,
    glsl: `
      float rows = 8.0;
      float row = floor(p.y * rows);
      float shift = hash(ivec2(int(row), 3), 5);
      float u = fract(p.x + shift);
      float col = floor(u * 2.0);
      ivec2 id = ivec2(int(row), int(col) + 7);
      float pore; float g = grain(vec2(p.x, p.y), vec2(hash(id, 1), hash(id, 2)), pore);
      float gap = max(line(fract(p.y * rows), 0.012), line(fract(u * 2.0), 0.0025));
      tone = 0.5 + g * 0.3 - pore * 0.1 + (hash(id, 9) - 0.5) * 0.3;
      tone = mix(tone, 0.05, gap * 0.8); rough = 0.4 + pore * 0.18 + hash(id, 4) * 0.08 + gap * 0.4;
      return -pore * 0.08 + g * 0.03 - gap * 0.9 + (hash(id, 6) - 0.5) * 0.1;`
  },
  herringbone: {
    metres: [1.2, 1.2],
    relief: 0.9,
    size: 1024,
    glsl: `
      /* Blocks of 1 by 4 laid at right angles; the pattern repeats every 8 units. */
      vec2 q = p * 16.0;
      vec2 cell = floor(q);
      float k = mod(cell.x - cell.y, 8.0);
      bool flat_ = k < 4.0;
      float along = flat_ ? k + fract(q.x) : (7.0 - k) + fract(q.y);
      float across = flat_ ? fract(q.y) : fract(q.x);
      vec2 start = flat_ ? vec2(cell.x - k, cell.y) : vec2(cell.x, cell.y - (7.0 - k));
      ivec2 id = ivec2(mod(start, 16.0)) + ivec2(flat_ ? 0 : 40, 0);
      float pore; float g = grain(vec2(along / 16.0, across / 16.0) * vec2(1.0, 0.8), vec2(hash(id, 1), hash(id, 2)), pore);
      float gap = max(line(across, 0.02), line(along / 4.0, 0.005));
      tone = 0.5 + g * 0.26 - pore * 0.08 + (hash(id, 9) - 0.5) * 0.34 + (flat_ ? 0.05 : -0.05);
      tone = mix(tone, 0.06, gap * 0.8); rough = 0.36 + pore * 0.16 + hash(id, 4) * 0.08 + gap * 0.4;
      return -gap * 0.8 + g * 0.03 + (hash(id, 6) - 0.5) * 0.1;`
  },
  concrete: {
    metres: [3, 3],
    relief: 0.35,
    glsl: `
      float big = fbm(p, ivec2(3, 3), 6, 2); float fine = fbm(p, ivec2(60, 60), 3, 40);
      float hole = smoothstep(0.13, 0.05, cells(p, ivec2(34, 34), 60).x) * step(0.72, cells(p, ivec2(34, 34), 60).y);
      tone = 0.5 + (big - 0.5) * 0.42 + (fine - 0.5) * 0.12 - hole * 0.25; rough = 0.62 + (big - 0.5) * 0.35 + hole * 0.2;
      return (fine - 0.5) * 0.12 - hole * 0.5;`
  },
  terrazzo: {
    metres: [1.6, 1.6],
    relief: 0.06,
    size: 1024,
    glsl: `
      vec3 a = cells(p, ivec2(30, 30), 3); vec3 b = cells(p + 0.37, ivec2(70, 70), 13);
      float chipA = smoothstep(0.02, 0.05, a.z - a.x) * smoothstep(0.4, 0.33, a.x) * step(0.35, a.y);
      float chipB = smoothstep(0.03, 0.08, b.z - b.x) * smoothstep(0.36, 0.28, b.x) * step(0.4, b.y);
      tone = 0.5 + (fbm(p, ivec2(8, 8), 4, 5) - 0.5) * 0.1;
      tone = mix(tone, b.y > 0.8 ? 0.7 : 0.3 + b.y * 0.25, chipB * 0.8);
      tone = mix(tone, a.y > 0.85 ? 0.05 : a.y > 0.65 ? 0.72 : 0.22 + a.y * 0.3, chipA * 0.85);
      rough = 0.2 + (1.0 - max(chipA, chipB)) * 0.08; return 0.0;`
  },
  marble: {
    metres: [2.4, 2.4],
    relief: 0.12,
    size: 1024,
    glsl: `
      vec2 slab = p * 3.0; vec2 f = fract(slab); ivec2 id = ivec2(floor(slab));
      vec2 q = fract(p + vec2(hash(id, 1), hash(id, 2)));
      if (hash(id, 3) > 0.5) q = q.yx;
      vec2 w = vec2(fbm(q, ivec2(3, 3), 5, 3), fbm(q, ivec2(3, 3), 5, 17)) - 0.5;
      float v1 = pow(1.0 - abs(sin((q.x + q.y + w.x * 1.1) * 6.2832)), 14.0);
      float v2 = pow(1.0 - abs(sin((q.x * 2.0 - q.y + w.y * 1.4) * 6.2832)), 22.0);
      tone = 0.52 + (fbm(q, ivec2(2, 2), 5, 7) - 0.5) * 0.3 - v1 * 0.32 - v2 * 0.2 + (hash(id, 8) - 0.5) * 0.06;
      float gap = max(line(f.x, 0.004), line(f.y, 0.004));
      tone = mix(tone, 0.2, gap * 0.7); rough = 0.13 + gap * 0.5 + v1 * 0.05; return -gap;`
  },
  carpet: {
    metres: [1, 1],
    relief: 0.6,
    glsl: `
      float loop = noise(p * vec2(170.0, 170.0), ivec2(170, 170), 3); float fine = noise(p * vec2(400.0, 400.0), ivec2(400, 400), 9);
      vec2 t = floor(p * 2.0); float turn = mod(t.x + t.y, 2.0);
      float dir = noise((turn > 0.5 ? p : p.yx) * vec2(12.0, 190.0), ivec2(12, 190), 21);
      tone = 0.5 + (loop - 0.5) * 0.34 + (fine - 0.5) * 0.2 + (dir - 0.5) * 0.22 + (turn - 0.5) * 0.035;
      rough = 0.97; return loop * 0.5 + dir * 0.3;`
  },
  tiles: {
    metres: [1.8, 1.8],
    relief: 0.7,
    glsl: `
      vec2 q = p * 3.0; vec2 f = fract(q); ivec2 id = ivec2(floor(q));
      float gap = max(line(f.x, 0.007), line(f.y, 0.007));
      float cloud = fbm(fract(p + vec2(hash(id, 1), hash(id, 2))), ivec2(4, 4), 5, 9) - 0.5;
      tone = 0.5 + cloud * 0.26 + (hash(id, 5) - 0.5) * 0.1; tone = mix(tone, 0.24, gap * 0.8);
      rough = 0.3 + cloud * 0.12 + gap * 0.6; return -gap + cloud * 0.03;`
  },
  wallTiles: {
    metres: [0.8, 0.8],
    relief: 1.1,
    glsl: `
      vec2 q = p * vec2(4.0, 10.0); q.x += mod(floor(q.y), 2.0) * 0.5; vec2 f = fract(q); ivec2 id = ivec2(mod(floor(q), vec2(4.0, 10.0)));
      float gap = max(line(f.x, 0.018), line(f.y, 0.04));
      float wave = fbm(fract(p + hash(id, 1)), ivec2(5, 5), 3, 9) - 0.5;
      tone = 0.5 + (hash(id, 5) - 0.5) * 0.16 + wave * 0.1; tone = mix(tone, 0.97, gap);
      rough = 0.14 + gap * 0.7; return -gap * 1.2 + wave * 0.5 + (f.x - 0.5) * (hash(id, 6) - 0.5) * 0.4;`
  },
  panels: {
    metres: [1.2, 2.4],
    relief: 0.8,
    size: 1024,
    glsl: `
      float n = 12.0; float i = floor(p.x * n); float f = fract(p.x * n);
      ivec2 id = ivec2(int(i), 1); float pore; float g = grain(p.yx * vec2(1.0, 0.7), vec2(hash(id, 1), hash(id, 2)), pore);
      float gap = smoothstep(0.42, 0.46, abs(f - 0.5));
      tone = 0.5 + g * 0.26 - pore * 0.08 + (hash(id, 5) - 0.5) * 0.16; tone = mix(tone, -0.25, gap); rough = 0.5 + gap * 0.3;
      return -gap * 3.0 + g * 0.03;`
  },
  raised: {
    metres: [2.4, 2.4],
    relief: 0.5,
    glsl: `
      vec2 q = p * 4.0; vec2 f = fract(q); ivec2 id = ivec2(floor(q));
      float gap = max(line(f.x, 0.008), line(f.y, 0.008));
      float speck = noise(p * 300.0, ivec2(300, 300), 3);
      float vent = 0.0;
      if (id.y == 1 && id.x != 2) { vec2 h = fract(f * 20.0) - 0.5; vent = smoothstep(0.34, 0.26, length(h)) * step(0.06, f.x) * step(f.x, 0.94) * step(0.06, f.y) * step(f.y, 0.94); }
      tone = 0.5 + (speck - 0.5) * 0.12 + (hash(id, 5) - 0.5) * 0.05; tone = mix(tone, 0.1, max(gap * 0.7, vent * 0.9));
      rough = 0.42 + vent * 0.4 + gap * 0.3; return -gap - vent;`
  },
  paving: {
    metres: [3.2, 3.2],
    relief: 0.8,
    size: 1024,
    glsl: `
      vec2 q = p * vec2(4.0, 8.0); q.x += mod(floor(q.y), 2.0) * 0.5; vec2 f = fract(q); ivec2 id = ivec2(mod(floor(q), vec2(4.0, 8.0)));
      float gap = max(line(f.x, 0.012), line(f.y, 0.024));
      float cloud = fbm(p, ivec2(6, 6), 6, 9) - 0.5; float grit = noise(p * 420.0, ivec2(420, 420), 4);
      tone = 0.5 + cloud * 0.34 + (hash(id, 5) - 0.5) * 0.18 + (grit - 0.5) * 0.18; tone = mix(tone, 0.12, gap * 0.85);
      rough = 0.85; return -gap + grit * 0.1 + (hash(id, 6) - 0.5) * 0.15;`
  },
  asphalt: {
    metres: [2, 2],
    relief: 0.6,
    glsl: `
      vec3 c = cells(p, ivec2(150, 150), 3); float big = fbm(p, ivec2(4, 4), 5, 2);
      tone = 0.5 + (c.y - 0.5) * 0.5 * smoothstep(0.5, 0.2, c.x) + (big - 0.5) * 0.3; rough = 0.92; return -c.x * 0.4;`
  },
  plaster: {
    metres: [2.4, 2.4],
    relief: 0.16,
    glsl: `
      float big = fbm(p, ivec2(4, 4), 5, 2); float roller = fbm(p, ivec2(90, 90), 3, 12);
      tone = 0.5 + (big - 0.5) * 0.05; rough = 0.9; return roller * 0.4 + big * 0.5;`
  },
  brick: {
    metres: [1.0, 1.04],
    relief: 2.0,
    size: 1024,
    glsl: `
      vec2 q = p * vec2(4.0, 13.0); q.x += mod(floor(q.y), 2.0) * 0.5; ivec2 id = ivec2(mod(floor(q), vec2(4.0, 13.0)));
      float edge = (fbm(p, ivec2(24, 24), 3, 7) - 0.5) * 0.1;
      vec2 f = fract(q); float gap = clamp(max(line(f.x, 0.034 + edge * 0.4), line(f.y, 0.12 + edge)), 0.0, 1.0); gap = smoothstep(0.2, 0.7, gap);
      float rag = fbm(p, ivec2(40, 40), 4, 3) - 0.5;
      tone = 0.5 + (hash(id, 5) - 0.5) * 0.5 + rag * 0.4; tone = mix(clamp(tone, 0.0, 0.8), 0.98, gap);
      rough = 0.92; return -gap * 1.4 + rag * 0.5;`
  },
  fabric: {
    metres: [0.5, 0.5],
    relief: 0.55,
    glsl: `
      vec2 q = p * 110.0; vec2 f = fract(q) - 0.5; ivec2 id = ivec2(floor(q));
      bool over = (id.x + id.y) % 2 == 0;
      float yarn = over ? 1.0 - abs(f.y) * 1.6 : 1.0 - abs(f.x) * 1.6;
      float slub = noise((over ? p : p.yx) * vec2(9.0, 110.0), ivec2(9, 110), 7);
      tone = 0.5 + (yarn - 0.6) * 0.16 + (slub - 0.5) * 0.24 + (fbm(p, ivec2(4, 4), 3, 2) - 0.5) * 0.1; rough = 0.93; return yarn * 0.5;`
  },
  leather: {
    metres: [0.6, 0.6],
    relief: 0.55,
    glsl: `
      vec3 c = cells(p, ivec2(90, 90), 3); float big = fbm(p, ivec2(4, 4), 5, 2) - 0.5; float crease = smoothstep(0.0, 0.18, c.z - c.x);
      tone = 0.44 + crease * 0.08 + big * 0.34; rough = 0.46 - crease * 0.06 + big * 0.2; return crease * 0.5;`
  },
  rug: {
    metres: [1, 1],
    relief: 0.8,
    glsl: `
      float tuft = noise(p * 130.0, ivec2(130, 130), 3); float band = noise(p * vec2(6.0, 60.0), ivec2(6, 60), 8);
      tone = 0.5 + (tuft - 0.5) * 0.36 + (band - 0.5) * 0.24; rough = 0.98; return tuft;`
  },
  bark: {
    metres: [0.6, 0.6],
    relief: 2.2,
    glsl: `
      float ridge = abs(fbm(p, ivec2(14, 4), 4, 3) - 0.5) * 2.0; tone = 0.3 + ridge * 0.7; rough = 0.95; return ridge * 1.6;`
  }
};

/** Draws surfaces on demand and keeps them until the stage goes. */
export class Surfaces {
  private readonly made = new Map<SurfaceName, THREE.WebGLRenderTarget>();
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly scene = new THREE.Scene().add(this.quad);
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    /** Halves every texture, for weak devices. */
    private readonly small: boolean
  ) {
    this.quad.frustumCulled = false;
  }

  get(name: SurfaceName): THREE.Texture {
    const known = this.made.get(name);
    if (known) return known.texture;
    const { glsl, metres, relief, size = 512 } = RECIPES[name];
    const pixels = this.small ? size / 2 : size;
    const target = new THREE.WebGLRenderTarget(pixels, pixels, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      anisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    });
    const material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      vertexShader: `in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        precision highp float; precision highp int;
        out vec4 result;
        ${NOISE}
        float surface(vec2 p, out float tone, out float rough) { ${glsl} }
        void main() {
          vec2 p = gl_FragCoord.xy / ${pixels.toFixed(1)};
          float tone, rough, t, r;
          float e = 1.0 / ${pixels.toFixed(1)};
          float h = surface(p, tone, rough);
          float hx = surface(fract(p + vec2(e, 0.0)), t, r);
          float hy = surface(fract(p + vec2(0.0, e)), t, r);
          vec2 slope = vec2(h - hx, h - hy) * ${relief.toFixed(3)} * 0.9;
          result = vec4(clamp(tone, 0.0, 1.0), clamp(rough, 0.04, 1.0), clamp(slope, -1.0, 1.0) * 0.5 + 0.5);
        }`
    });
    this.quad.material = material;
    const before = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(before);
    material.dispose();
    target.texture.repeat.set(1 / metres[0], 1 / metres[1]);
    this.made.set(name, target);
    return target.texture;
  }

  dispose(): void {
    for (const target of this.made.values()) target.dispose();
    this.quad.geometry.dispose();
  }
}
