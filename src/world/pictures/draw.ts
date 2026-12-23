import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { parseVfsUrl, vfsUrl } from '@/ui/media-url';
import { dataUrlOf, load, SIDE, sightOf } from './files';
import { setUp } from './easel';
import { standsFree } from './prints';
import { logosIn, LOGOS } from './marks';
import { CRITIC_SYSTEM, DRAW_SYSTEM, PLAN_SYSTEM, redrawPrompt } from './prompts';
import { describeTones, examplesOf, rememberWork, tonesOf } from './style';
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
  /** Leave both out to let the artist choose the shape their pictures have. */
  width?: number;
  height?: number;
  /**
   * 'full' has an art director compare the result with what the account really posts, and improves it twice. 'quick' is
   * for what people dash off. Organisations get 'full' unless told otherwise.
   */
  care?: 'quick' | 'full';
  /** For the usage meter. */
  task?: string;
  lane?: Lane;
  signal?: AbortSignal;
}

interface Given extends Material {
  what: string;
  /** Where it was found. */
  source?: string;
}

/** Large enough to see where the object ends and the caption begins. */
const FIND_SIDE = 560;

const SHAPES = [
  '1200x675',
  '1200x630',
  '1200x800',
  '1200x500',
  '1080x1080',
  '1080x1350',
  '900x1400'
] as const;
const PLAN = z.object({
  recipe: z.string(),
  idea: z.string(),
  words: z.array(z.string()),
  archive: z.array(
    z.object({
      search: z.string(),
      instead: z.string(),
      look: z.enum(['photograph', 'engraving', 'object']),
      use: z.string().describe('what it is for in the picture')
    })
  ),
  shape: z.enum(SHAPES).describe('width x height, as close as possible to their pictures of this kind')
});
type Plan = z.infer<typeof PLAN>;

const CRITIQUE = z.object({
  tells: z.array(z.object({ seen: z.string(), instead: z.string(), example: z.number().int() })),
  find: z.string().describe('name of the one thing to look up, one or two words, or empty'),
  passes: z.boolean()
});

const artistOf = (by: Actor | undefined): string =>
  by
    ? `${by.name}${by.real ? ' (real account, simulated)' : ''}, ${by.occupation ?? by.kind.replace('_', ' ')}${by.bio ? `. In their own words: ${by.bio.slice(0, 240)}` : ''}${by.voice ? `. Tone: ${by.voice}` : ''}`
    : 'whoever would make this';

/** What the archives have under these names, seen small by Claude and fetched large when it is used. */
async function find(
  names: string[],
  use: string,
  count: number,
  { look, have = [] }: { look?: 'photograph' | 'engraving' | 'object'; have?: Given[] } = {}
): Promise<Given[]> {
  const answers = await Promise.all(
    names
      .filter((name) => name.trim())
      .map((name) => mirror.archive(look ? `${name.trim()} ${look}` : name.trim(), 12))
  );
  // In turns, so that a name with many weak finds does not push out one with few good ones.
  const results = Array.from({ length: 12 }, (_, i) => answers.flatMap((list) => list[i] ?? [])).flat();
  const known = new Set(have.map(({ source }) => source));
  const fresh = results.filter(({ url, width, height }) => {
    if (known.has(url) || (width && (width < 500 || height < 300))) return false;
    known.add(url);
    return true;
  });
  const pictures = await Promise.all(
    fresh.slice(0, count + 5).map(async (result) => ({
      result,
      picture: await load({ kind: 'image', url: result.thumbUrl }, FIND_SIDE)
    }))
  );
  const finds = pictures.flatMap(({ result, picture }) => {
    if (!picture) return [];
    const free = standsFree(picture.canvas);
    return [
      {
        free,
        given: {
          picture,
          source: result.url,
          full: () => dataUrlOf(result.url),
          what: `for "${use}": ${result.title} (${result.credit}). ${free ? 'Stands free on a plain ground' : 'Full to its edges: only to fill a whole panel, or a part of it'}.`
        }
      }
    ];
  });
  // Whoever wants a thing to cut out or to print has no use for scenes, as long as there is anything else.
  if (look && look !== 'photograph') finds.sort((a, b) => Number(b.free) - Number(a.free));
  return finds.slice(0, count).map(({ given }) => given);
}

const searchArchives = async ({ archive }: Plan): Promise<Given[]> =>
  (
    await Promise.all(
      archive.slice(0, 3).map(({ search, instead, look, use }) => find([search, instead], use, 5, { look }))
    )
  ).flat();

/** Organisations show their logo as their profile picture. People show their face, which has no place in a layout. */
async function markOf(by: Actor | undefined): Promise<Given | null> {
  if (!by?.avatarUrl || (by.kind !== 'org' && by.kind !== 'service')) return null;
  const picture = await load({ kind: 'image', url: by.avatarUrl }, 400);
  return picture && { picture, what: 'their logo, as it stands in their profile picture' };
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
  const { brief, by, from = [], task = 'world.draw', lane = 'react', signal } = request;
  const care = request.care ?? (by && (by.kind === 'org' || by.kind === 'service') ? 'full' : 'quick');
  if (!brainAvailable(lane)) return null;
  const [examples, loaded, sources] = await Promise.all([
    examplesOf(by, from.length ? undefined : { brief, task, lane, signal }),
    Promise.all(from.map(({ item }) => load(item, 1500))),
    Promise.all(from.map(({ item }) => sourceOf(item)))
  ]);
  const material: Given[] = from.flatMap(({ what }, i) => {
    const picture = loaded[i];
    return picture ? [{ what, picture }] : [];
  });
  // Without the original there is nothing to copy from, and guessing it would be a fake.
  if (from.length && !material.length) return null;
  const mark = examples.length || from.length ? null : await markOf(by);
  if (mark) material.push(mark);

  const theirs: Sight[] = examples.map(({ picture }, i) => ({
    label: `Example ${i + 1}, made by this account`,
    ...picture.sight
  }));
  const about = `<artist>${artistOf(by)}</artist>
${examples.length ? `<examples>\n${examples.map(({ picture, tones, post }, i) => `Example ${i + 1} (${picture.width}x${picture.height}${post ? `, posted with "${post}"` : ''}): ${describeTones(tones)}`).join('\n')}\n</examples>\n` : ''}${mark ? `<logo>ref:1, with these colours: ${describeTones(tonesOf(mark.picture))}</logo>\n` : ''}<brief>
${brief}
</brief>`;
  const thinking = care === 'full' ? 'medium' : 'low';
  let easel: Easel | null = null;
  try {
    let plan: Plan | undefined;
    if (!from.length) {
      plan = await brain.json({
        task,
        lane,
        system: PLAN_SYSTEM,
        prompt: `${about}${request.width ? `\n<format>${request.width}x${request.height}</format>` : ''}`,
        pictures: mark ? [{ label: 'ref:1, their logo', ...mark.picture.sight }] : theirs,
        schema: PLAN,
        effort: thinking,
        maxTokens: 6000,
        signal
      });
      material.push(...(await searchArchives(plan)));
    }
    const original = material[0]?.picture;
    const [planned, plannedHeight] = (plan?.shape ?? '1200x675').split('x').map(Number);
    const width = request.width ?? (plan || !original ? planned : 1200);
    const height =
      request.height ??
      (plan || !original ? plannedHeight : Math.round((1200 * original.height) / original.width));
    const size = { width, height };

    const names = logosIn(`${brief} ${by?.name ?? ''} ${plan?.idea ?? ''}`).map(({ key }) => key);
    const logos = LOGOS.filter((key) => names.includes(key));
    const source = sources.find(Boolean);
    const listed = (): string =>
      material.length
        ? `<material>\n${material.map(({ what, picture }, i) => `ref:${i + 1} (${picture.width}x${picture.height}): ${what}`).join('\n')}\n</material>\n`
        : '';
    const assignment = (): string => `${about}
<format>${width} px wide, ${height} px high</format>
${logos.length ? `<logos>${logos.map((key) => `logo:${key}`).join(', ')}</logos>\n` : ''}${listed()}${
      source ? `<source>\n${source.slice(0, 16_000)}\n</source>\n` : ''
    }${
      plan
        ? `<recipe>${plan.recipe}</recipe>\n<idea>${plan.idea}</idea>\n<words>${plan.words.length ? `\n${plan.words.join('\n')}\n` : 'none'}</words>\n`
        : ''
    }Design the picture.`;
    const given = (): Sight[] => [
      ...theirs,
      ...material.map(({ picture }, i) => ({ label: `ref:${i + 1}`, ...picture.sight }))
    ];
    const call = { task, lane, system: DRAW_SYSTEM, effort: thinking, maxTokens: 14_000, signal } as const;

    let answer = await brain.text({ ...call, pictures: given(), prompt: assignment() });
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
      if (!round || !easel) break;
      const seen = sightOf(await easel.paint(SIDE));
      if (!seen) break;
      const mine: Sight = { label: 'The new picture', ...seen.sight };
      try {
        const verdict =
          care === 'full'
            ? await brain.json({
                task,
                lane,
                system: CRITIC_SYSTEM,
                prompt: `${about}\n${listed()}What gives the new picture away?`,
                pictures: [...theirs, mine],
                schema: CRITIQUE,
                effort: 'low',
                maxTokens: 4000,
                signal
              })
            : null;
        const heard = verdict && !verdict.passes ? verdict.tells.slice(0, 4) : [];
        if (!flaws.length && !heard.length) break;
        // A whole sentence is a remark, and no archive has anything under it.
        const thing = verdict?.find.trim() ?? '';
        if (heard.length && thing && thing.split(/\s+/).length <= 4 && material.length < 16)
          material.push(...(await find([thing], 'the art director asked for this', 4, { have: material })));
        const again = await brain.text({
          ...call,
          history: [
            { role: 'user', content: assignment() },
            { role: 'assistant', content: page }
          ],
          pictures: [...given(), mine],
          prompt: redrawPrompt(heard, flaws)
        });
        if (!/<(?:body|div|main|section|svg|html)\b/i.test(again)) break;
        answer = again;
      } catch (error) {
        if (!(error instanceof BrainError) || error.problem === 'aborted') throw error;
        // What is there is good enough to be shown.
        break;
      }
    }
    if (!easel) return null;
    for (const mended of worst ? easel.mended() : []) {
      const better = await setUp(mended, material, size);
      const left = better ? (await better.flaws()).length : Infinity;
      if (better && left < worst) {
        easel.close();
        [easel, page, worst] = [better, mended, left];
        break;
      }
      better?.close();
    }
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
      sizeBytes: picture.size,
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
