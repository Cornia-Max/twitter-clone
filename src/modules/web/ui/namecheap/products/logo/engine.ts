import { brain, brainAvailable } from '@/brain';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { vfsUrl } from '@/ui/media-url';
import { cleanSvg, svgDataUrl } from '@/ui/safe-svg';
import type { Id, Ms } from '@/contracts/common';

/**
 * Namecheap's logo maker: Claude draws symbols, the name is set in a real typeface next to them. The symbol never holds
 * letters of the name, because drawn letters come out crooked and nobody could correct them.
 */

const VOLUME = 'logo_maker';

export type Layout = 'side' | 'above' | 'symbol';
export interface LogoProject {
  id: Id;
  name: string;
  tagline: string;
  what: string;
  symbols: { id: Id; svg: string; idea: string }[];
  picked: Id | null;
  font: string;
  layout: Layout;
  ink: string;
  ground: string;
  changedAt: Ms;
}

export const maker = createSlice('logo_maker', () => ({
  projects: {} as Record<Id, LogoProject>,
  current: null as Id | null
}));
/** What is being drawn right now; a reload ends it. */
export const easel = createSlice('logo_easel', () => ({ busy: false, trouble: '' }));

/** Typeface, weight and where it is loaded from. */
export const FONTS: Record<string, { label: string; weight: number; tracking: number }> = {
  poppins: { label: 'Poppins', weight: 600, tracking: -0.02 },
  'space-grotesk': { label: 'Space Grotesk', weight: 700, tracking: -0.03 },
  outfit: { label: 'Outfit', weight: 500, tracking: -0.01 },
  'playfair-display': { label: 'Playfair Display', weight: 700, tracking: -0.01 },
  'dm-serif-display': { label: 'DM Serif Display', weight: 400, tracking: 0 },
  'archivo-black': { label: 'Archivo Black', weight: 400, tracking: -0.02 },
  'josefin-sans': { label: 'Josefin Sans', weight: 600, tracking: 0.04 },
  'ibm-plex-mono': { label: 'IBM Plex Mono', weight: 600, tracking: -0.03 }
};
const loaded = new Map<string, Promise<unknown>>();
export function loadFont(id: string): Promise<unknown> {
  const { label, weight } = FONTS[id];
  const known = loaded.get(id);
  if (known) return known;
  const face = new FontFace(
    `Logo ${label}`,
    `url(https://cdn.jsdelivr.net/npm/@fontsource/${id}@5/files/${id}-latin-${weight}-normal.woff2) format("woff2")`
  );
  const wait = face.load().then(
    (ready) => document.fonts.add(ready),
    () => loaded.delete(id)
  );
  loaded.set(id, wait);
  return wait;
}
export const familyOf = (id: string): string => `'Logo ${FONTS[id].label}', Inter, system-ui, sans-serif`;

const SYSTEM = `You are a senior identity designer. You draw logo symbols as SVG code.

Every symbol:
- <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"> with no width and height, transparent background, no ground, no frame, no badge around it. The drawing fills 160 to 184 of the 200 units and sits in the middle.
- One idea, two to six bold shapes, two flat colours at most three. It must work at 24 pixels: nothing thinner than 9 units, no gradients, shadows, filters, text, images, animation or styles.
- Precise geometry: circles, arcs, straight cuts, equal gaps, shapes that line up. Work out the coordinates before you write them. Rotated copies use transform="rotate(a 100 100)". Gaps between shapes are transparent (use evenodd or separate paths, never white shapes on top).
- No <text>. A letter may only appear as a constructed shape, and only the first letter of the name. It has to read at once and the right way round: a C opens to the right.
- It resembles no existing brand, and none of the stock ideas: globe, lightning bolt, rocket, swoosh, brain, light bulb, circuit lines, shield, hexagon outline.`;

/** Pulls out what was drawn, with the sentence that stands in front of each. */
export function symbolsIn(text: string): LogoProject['symbols'] {
  return [...text.matchAll(/(?:<!--([\s\S]*?)-->\s*)?(<svg[\s\S]*?<\/svg>)/gi)].flatMap(([, idea, raw]) => {
    const svg = cleanSvg(raw);
    return svg && /<(path|circle|rect|polygon|ellipse|g|line|polyline)\b/i.test(svg)
      ? [{ id: newId('sym'), svg, idea: (idea ?? '').trim().slice(0, 120) }]
      : [];
  });
}

async function ask(prompt: string): Promise<LogoProject['symbols']> {
  if (easel.get().busy) return [];
  if (!brainAvailable('live')) {
    easel.set((s) => void (s.trouble = 'The designer needs Claude, and Claude is not connected right now.'));
    return [];
  }
  easel.set((s) => {
    s.busy = true;
    s.trouble = '';
  });
  try {
    const symbols = symbolsIn(
      await brain.text({ task: 'namecheap.logo', lane: 'live', system: SYSTEM, prompt, maxTokens: 9000 })
    );
    if (!symbols.length) easel.set((s) => void (s.trouble = 'No usable drawing came back. Try it again.'));
    return symbols;
  } catch {
    easel.set((s) => void (s.trouble = 'The drawing did not work out. Try it again.'));
    return [];
  } finally {
    easel.set((s) => void (s.busy = false));
  }
}

export const edit = (id: Id, recipe: (project: LogoProject) => void): void =>
  maker.set((s) => {
    const project = s.projects[id];
    if (!project) return;
    recipe(project);
    project.changedAt = clock.now();
  });

export function startProject(name: string, tagline: string, what: string): Id {
  const id = newId('logo');
  maker.set((s) => {
    s.projects[id] = {
      id,
      name,
      tagline,
      what,
      symbols: [],
      picked: null,
      font: 'poppins',
      layout: 'side',
      ink: '#16181d',
      ground: '#ffffff',
      changedAt: clock.now()
    };
    s.current = id;
  });
  return id;
}

/** Four proposals in one answer: they see each other and so do not repeat an idea. */
export async function propose(id: Id): Promise<void> {
  const project = maker.get().projects[id];
  if (!project) return;
  const before = project.symbols.map(({ idea }) => idea).filter(Boolean);
  const fresh = await ask(`<company>${project.name}</company>
<does>${project.what || 'not said: work from the name'}</does>
${before.length ? `<already_seen>\n${before.slice(-8).join('\n')}\n</already_seen>\n` : ''}Draw four different symbols for this company, with four different ideas and four different colour pairs: one built from its first letter, one from what it does, one abstract, one unexpected. Before each <svg> put one comment with the idea in at most twelve words: <!-- idea -->. Write nothing else.`);
  edit(id, (p) => {
    p.symbols.push(...fresh);
    p.picked ??= fresh[0]?.id ?? null;
  });
}

/** The chosen symbol, changed the way the player says it. */
export async function change(id: Id, wish: string): Promise<boolean> {
  const project = maker.get().projects[id];
  const now = project?.symbols.find((s) => s.id === project.picked);
  if (!now) return false;
  const [next] = await ask(`<company>${project.name}</company>
<symbol>
${now.svg}
</symbol>
<wish>${wish}</wish>
Change the symbol the way the customer wishes. What the wish does not touch stays exactly as it is. Before the <svg> put one comment with the idea in at most twelve words. Write nothing else.`);
  if (!next) return false;
  edit(id, (p) => {
    p.symbols.push(next);
    p.picked = next.id;
  });
  return true;
}

/* --------------------------------------------------------- output -------------------------------------------------- */

const picture = async (svg: string, side: number): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = svgDataUrl(
    svg
      .replace(/<svg([^>]*?)\swidth="[^"]*"/, '<svg$1')
      .replace(/<svg([^>]*?)\sheight="[^"]*"/, '<svg$1')
      .replace('<svg', `<svg width="${side}" height="${side}"`)
  );
  await image.decode();
  return image;
};

/** The logo as it is shown: symbol, name and tagline, set on a canvas. */
export async function paint(project: LogoProject, height: number, clear = false): Promise<HTMLCanvasElement> {
  await loadFont(project.font);
  const symbol = project.symbols.find(({ id }) => id === project.picked);
  const { weight, tracking } = FONTS[project.font];
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d')!;
  const alone = project.layout === 'symbol';
  const above = project.layout === 'above';
  const mark = height * (alone ? 0.72 : above ? 0.44 : 0.5);
  const size = height * (above ? 0.16 : 0.27);
  const small = size * 0.34;
  const set = (px: number, wide: number): void => {
    pen.font = `${weight} ${px}px ${familyOf(project.font)}`;
    pen.letterSpacing = `${px * wide}px`;
  };
  set(size, tracking);
  const name = alone ? 0 : pen.measureText(project.name).width;
  set(small, 0.08);
  const line = alone || !project.tagline ? 0 : pen.measureText(project.tagline).width;
  const words = Math.max(name, line);
  const edge = height * 0.22;
  const gap = height * 0.09;
  canvas.height = Math.round(height);
  canvas.width = Math.round(
    alone ? height : above ? Math.max(mark, words) + 2 * edge : mark + gap + words + 2 * edge
  );
  if (!clear) {
    pen.fillStyle = project.ground;
    pen.fillRect(0, 0, canvas.width, canvas.height);
  }
  const block = above ? mark + gap + size + (line ? small * 1.7 : 0) : mark;
  const top = (height - block) / 2;
  if (symbol)
    pen.drawImage(
      await picture(symbol.svg, Math.round(mark)),
      above || alone ? (canvas.width - mark) / 2 : edge,
      top,
      mark,
      mark
    );
  if (alone) return canvas;
  pen.fillStyle = project.ink;
  pen.textBaseline = 'alphabetic';
  pen.textAlign = above ? 'center' : 'left';
  const x = above ? canvas.width / 2 : edge + mark + gap;
  // Capitals are about 0.7 of the size: centred by what is seen, not by the line.
  const y = above ? top + mark + gap + size * 0.78 : height / 2 + size * (line ? 0.12 : 0.35);
  set(size, tracking);
  pen.fillText(project.name, x, y);
  if (line) {
    set(small, 0.08);
    pen.globalAlpha = 0.72;
    pen.fillText(project.tagline, x, y + small * 1.65);
    pen.globalAlpha = 1;
  }
  return canvas;
}

const bytes = (canvas: HTMLCanvasElement): Promise<Uint8Array> =>
  new Promise((done, fail) =>
    canvas.toBlob((blob) => {
      if (blob) void blob.arrayBuffer().then((b) => done(new Uint8Array(b)), fail);
      else fail(new Error('This picture could not be saved.'));
    }, 'image/png')
  );

/** The three files of the real download: on the ground, without a ground, and the symbol as a drawing. */
export async function download(project: LogoProject): Promise<string[]> {
  const base = `/Download/${project.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'logo'}`;
  const symbol = project.symbols.find(({ id }) => id === project.picked);
  const files = [`${base}-logo.png`, `${base}-logo-transparent.png`, `${base}-symbol.svg`];
  await vfs.write('phone', files[0], await bytes(await paint(project, 1000)));
  await vfs.write('phone', files[1], await bytes(await paint(project, 1000, true)));
  if (symbol) await vfs.write('phone', files[2], symbol.svg);
  return files;
}

/** The square one for profile pictures, on a disk of its own: a company still shows it when Downloads is empty. */
export async function squareFile(project: LogoProject): Promise<string> {
  const path = `/${newId('logo')}.png`;
  await vfs.write(VOLUME, path, await bytes(await paint({ ...project, layout: 'symbol' }, 512)));
  return vfsUrl(VOLUME, path);
}
