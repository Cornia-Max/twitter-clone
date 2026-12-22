import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { parseVfsUrl, vfsUrl } from '@/ui/media-url';
import { load, SIDE, sightOf } from './files';
import { setUp } from './easel';
import { logosIn, LOGOS } from './marks';
import { DRAW_SYSTEM, PLAN_SYSTEM, reviewPrompt } from './prompts';
import { describeTones, examplesOf, rememberWork } from './style';
import type { Lane, Sight } from '@/brain';
import type { Actor } from '@/contracts/actors';
import type { MediaItem } from '@/contracts/common';
import type { Easel, Material } from './easel';
import type { Visible } from './files';

export interface DrawRequest {
  /** What it is for and what has to be in it, with every fact and number that may appear. */
  brief: string;
  /** Whose picture it is. A real account draws in the look of the pictures it really posts. */
  by?: Actor;
  /** Pictures to work with: an original to copy and change, a logo, a screenshot, something to write on. */
  from?: { item: Visible; what: string }[];
  width?: number;
  height?: number;
  /**
   * 'full' plans the picture first, looks for material in public archives and improves the result twice. 'quick' is for
   * what people dash off. Organisations get 'full' unless told otherwise.
   */
  care?: 'quick' | 'full';
  /** For the usage meter. */
  task?: string;
  lane?: Lane;
  signal?: AbortSignal;
}

interface Given extends Material {
  what: string;
}

const PLAN = z.object({
  idea: z.string(),
  archive: z
    .array(z.object({ search: z.string(), use: z.string().describe('what it is for in the picture') }))
    .max(3)
});

const artistOf = (by: Actor | undefined): string =>
  by
    ? `${by.name}${by.real ? ' (real account, simulated)' : ''}, ${by.occupation ?? by.kind.replace('_', ' ')}${by.bio ? `. In their own words: ${by.bio.slice(0, 240)}` : ''}${by.voice ? `. Tone: ${by.voice}` : ''}`
    : 'whoever would make this';

/** Finds for each search, seen small by Claude and fetched large when they are used. */
async function searchArchives(plan: z.infer<typeof PLAN>): Promise<Given[]> {
  const found = await Promise.all(
    plan.archive.map(async ({ search, use }) => {
      const results = await mirror.archive(search, 8);
      const usable = results.filter(({ width, height }) => !width || (width >= 500 && height >= 300));
      const pictures = await Promise.all(
        usable.slice(0, 5).map(async (result) => ({
          result,
          picture: await load({ kind: 'image', url: result.thumbUrl }, 420)
        }))
      );
      return pictures
        .flatMap(({ result, picture }) =>
          picture
            ? [
                {
                  picture,
                  full: () => load({ kind: 'image', url: result.url }, 1500),
                  what: `found for "${use}": ${result.title} (${result.credit})`
                }
              ]
            : []
        )
        .slice(0, 4);
    })
  );
  return found.flat();
}

/** The page a picture was made from, when it was made here. */
async function sourceOf(item: Visible): Promise<string | null> {
  const file = parseVfsUrl(item.url);
  if (file?.volume !== 'pictures') return null;
  const path = file.path.replace(/\.\w+$/, '.html');
  return (await vfs.exists('pictures', path)) ? vfs.readText('pictures', path) : null;
}

const MOST_FILES = 600;
async function keep(picture: Blob, page: string): Promise<string> {
  const folder = `/${clock.date().toISOString().slice(0, 7)}`;
  const type = picture.type === 'image/webp' ? 'webp' : 'png';
  const path = `${folder}/${newId('pic')}.${type}`;
  await vfs.write('pictures', path, new Uint8Array(await picture.arrayBuffer()));
  await vfs.write('pictures', path.replace(/\.\w+$/, '.html'), page);
  const files = (await vfs.tree('pictures')).filter(({ type: what }) => what === 'file');
  if (files.length > MOST_FILES * 2)
    for (const old of files.sort((a, b) => a.mtime - b.mtime).slice(0, files.length - MOST_FILES * 2))
      await vfs.rm('pictures', old.path);
  return path;
}

const blobOf = (canvas: HTMLCanvasElement): Promise<Blob | null> =>
  new Promise((done) => canvas.toBlob(done, 'image/webp', 0.93));

/**
 * A new picture, or null when Claude is not available or will not draw this. It is measured and looked at, and
 * corrected until it is right. The result is a file on the disk 'pictures'; show it with `<Media>`.
 */
export async function draw(request: DrawRequest): Promise<MediaItem | null> {
  const {
    brief,
    by,
    from = [],
    width = 1200,
    height = 675,
    task = 'world.draw',
    lane = 'react',
    signal
  } = request;
  const care = request.care ?? (by && (by.kind === 'org' || by.kind === 'service') ? 'full' : 'quick');
  if (!brainAvailable(lane)) return null;
  const size = { width, height };
  const [examples, loaded, sources] = await Promise.all([
    examplesOf(by),
    Promise.all(from.map(({ item }) => load(item, 1500))),
    Promise.all(from.map(({ item }) => sourceOf(item)))
  ]);
  const given: Given[] = from.flatMap(({ what }, i) => {
    const picture = loaded[i];
    return picture ? [{ what, picture }] : [];
  });
  // Without the original there is nothing to copy from, and guessing it would be a fake.
  if (from.length && !given.length) return null;

  const shownExamples: Sight[] = examples.map(({ picture }, i) => ({
    label: `Example ${i + 1}, made by this account`,
    ...picture.sight
  }));
  const about = `<artist>${artistOf(by)}</artist>
${examples.length ? `<examples>\n${examples.map(({ picture, tones }, i) => `Example ${i + 1} (${picture.width}x${picture.height}): ${describeTones(tones)}`).join('\n')}\n</examples>\n` : ''}<brief>
${brief}
</brief>`;
  let easel: Easel | null = null;
  try {
    const material = [...given];
    let idea = '';
    if (care === 'full' && !from.length) {
      const plan = await brain.json({
        task,
        lane,
        system: PLAN_SYSTEM,
        prompt: `${about}\n<format>${width}x${height}</format>`,
        pictures: shownExamples,
        schema: PLAN,
        maxTokens: 3000,
        signal
      });
      idea = plan.idea;
      material.push(...(await searchArchives(plan)));
    }
    const names = logosIn(`${brief} ${by?.name ?? ''} ${idea}`).map(({ key }) => key);
    const home = LOGOS.filter((key) => names.includes(key));
    const source = sources.find(Boolean);
    const prompt = `${about}
<format>${width} px wide, ${height} px high</format>
${home.length ? `<logos>${home.map((key) => `logo:${key}`).join(', ')}</logos>\n` : ''}${
      material.length
        ? `<material>\n${material.map(({ what, picture }, i) => `ref:${i + 1} (${picture.width}x${picture.height}): ${what}`).join('\n')}\n</material>\n`
        : ''
    }${source ? `<source>\n${source.slice(0, 16_000)}\n</source>\n` : ''}${idea ? `<idea>${idea}</idea>\n` : ''}Design the picture.`;
    const pictures: Sight[] = [
      ...shownExamples,
      ...material.map(({ picture }, i) => ({ label: `ref:${i + 1}`, ...picture.sight }))
    ];
    const call = {
      task,
      lane,
      system: DRAW_SYSTEM,
      effort: care === 'full' ? 'medium' : 'low',
      maxTokens: 14_000,
      signal
    } as const;

    let answer = await brain.text({ ...call, pictures, prompt });
    let page = '';
    let worst = Infinity;
    for (let round = care === 'full' ? 2 : 1; ; round--) {
      const next = await setUp(answer, material, size);
      const flaws = next ? await next.flaws() : [];
      if (!next && !easel) return null;
      // A correction that breaks more than it mends is thrown away.
      if (next && flaws.length <= worst + 1) {
        easel?.close();
        easel = next;
        page = answer;
        worst = flaws.length;
      } else next?.close();
      if (!round || !easel || (care === 'quick' && !flaws.length)) break;
      const seen = sightOf(await easel.paint(SIDE));
      if (!seen) break;
      const review = await brain
        .text({
          ...call,
          history: [
            { role: 'user', content: prompt },
            { role: 'assistant', content: page }
          ],
          pictures: [...shownExamples, { label: 'Your picture', ...seen.sight }],
          prompt: reviewPrompt(flaws, examples.length > 0)
        })
        .catch((error: unknown) => {
          // What is there is good enough to be shown.
          if (error instanceof BrainError && error.problem !== 'aborted') return 'OK';
          throw error;
        });
      if (!/<(?:body|div|main|section|svg|html)\b/i.test(review)) break;
      answer = review;
    }
    if (!easel) return null;
    const picture = await blobOf(await easel.paint(Math.min(2000, Math.max(width, height) * 1.5)));
    if (!picture) return null;
    const path = await keep(picture, page);
    const url = vfsUrl('pictures', path);
    rememberWork(by, url);
    return {
      id: path.slice(9).replace(/\.\w+$/, ''),
      kind: 'image',
      url,
      width,
      height,
      alt: easel.title || brief.slice(0, 200),
      provenance: by?.real ? 'simulated' : 'fictional'
    };
  } catch (error) {
    if (error instanceof BrainError) return null;
    throw error;
  } finally {
    easel?.close();
  }
}
