import { gunzipSync, strFromU8 } from 'fflate';
import { MirrorError } from './guard';
import { getJson, request, requestOk } from './http';
import { httpsUrl, num, plain, toMs } from './text';
import type { HfListItem, MirrorApi } from '@/contracts/mirror';

/* Hugging Face Hub, its dataset viewer, and GitHub source trees. */

export type HubType = 'models' | 'datasets' | 'spaces';
export const isHubType = (value: string): value is HubType => /^(models|datasets|spaces)$/.test(value);

interface HubRepo {
  id?: string;
  author?: string;
  likes?: number;
  downloads?: number;
  trendingScore?: number;
  pipeline_tag?: string;
  library_name?: string;
  tags?: string[];
  createdAt?: string;
  lastModified?: string;
  private?: boolean;
  gated?: boolean | string;
  sdk?: string;
  safetensors?: { total?: number; parameters?: Record<string, number> };
  cardData?: {
    title?: string;
    pretty_name?: string;
    emoji?: string;
    license?: string | string[];
    base_model?: string | string[];
    sdk?: string;
  };
  siblings?: { rfilename?: string; size?: number; lfs?: { size?: number } }[];
}

export function repoFromHub(raw: HubRepo): HfListItem | null {
  if (!raw.id) return null;
  return {
    id: raw.id,
    author: raw.author ?? raw.id.split('/')[0],
    likes: num(raw.likes),
    downloads: num(raw.downloads),
    trendingScore: num(raw.trendingScore),
    pipeline: raw.pipeline_tag,
    library: raw.library_name,
    tags: raw.tags ?? [],
    createdAt: toMs(raw.createdAt),
    updatedAt: toMs(raw.lastModified),
    private: !!raw.private,
    gated: !!raw.gated,
    params: raw.safetensors?.total,
    sdk: raw.sdk ?? raw.cardData?.sdk,
    emoji: raw.cardData?.emoji,
    title: raw.cardData?.title ?? raw.cardData?.pretty_name
  };
}

const EXPAND: Record<HubType, string[]> = {
  models: ['downloads', 'pipeline_tag', 'library_name', 'gated', 'safetensors'],
  datasets: ['downloads', 'gated'],
  spaces: ['sdk', 'cardData']
};
const COMMON = ['author', 'likes', 'trendingScore', 'tags', 'createdAt', 'lastModified', 'private'];
const PASS = [
  'search',
  'author',
  'pipeline_tag',
  'library',
  'language',
  'license',
  'dataset',
  'other',
  'sdk',
  'gated',
  'num_parameters',
  'inference_provider'
];
const SORT: Record<string, string> = {
  trending: 'trendingScore',
  trendingScore: 'trendingScore',
  likes: 'likes',
  downloads: 'downloads',
  created: 'createdAt',
  createdAt: 'createdAt',
  modified: 'lastModified',
  updated: 'lastModified',
  lastModified: 'lastModified'
};

export function hubListUrl(type: HubType, params: Record<string, string>): string {
  const query = new URLSearchParams();
  for (const key of PASS) if (params[key]) query.set(key, params[key]);
  // Tags may be combined: filter=text-generation,license:mit
  for (const filter of (params.filter ?? '').split(',').filter(Boolean)) query.append('filter', filter);
  const sort = SORT[params.sort] ?? 'trendingScore';
  query.set('sort', sort);
  query.set('direction', '-1');
  query.set('limit', String(Math.min(Math.max(num(params.limit) || 30, 1), 200)));
  for (const field of [...COMMON, ...EXPAND[type]]) query.append('expand[]', field);
  return `https://huggingface.co/api/${type}?${query}`;
}

export const hfList = async (type: HubType, params: Record<string, string>): Promise<HfListItem[]> =>
  (await getJson<HubRepo[]>(hubListUrl(type, params), { maxBytes: 6_000_000 })).flatMap(
    (raw) => repoFromHub(raw) ?? []
  );

const REPO_ID = /^[\w.-]+(\/[\w.-]+)?$/;
const checkId = (id: string): string => {
  if (!REPO_ID.test(id) || id.includes('..')) throw new MirrorError('invalid-url', 'Not a repository id');
  return id;
};
/** 401 is how the Hub answers for repositories that do not exist (or are private). */
const isMissing = (error: unknown): boolean =>
  error instanceof MirrorError && (error.status === 404 || error.status === 401);

export async function hfRepo(type: HubType, id: string): Promise<Awaited<ReturnType<MirrorApi['hfRepo']>>> {
  try {
    const raw = await getJson<HubRepo>(`https://huggingface.co/api/${type}/${checkId(id)}?blobs=true`, {
      maxBytes: 10_000_000
    });
    const base = repoFromHub(raw);
    if (!base) return null;
    const { license, base_model } = raw.cardData ?? {};
    return {
      ...base,
      siblings: (raw.siblings ?? [])
        .slice(0, 2000)
        .map((file) => ({ path: file.rfilename ?? '', size: file.lfs?.size ?? file.size })),
      license:
        (Array.isArray(license) ? license[0] : license) ??
        base.tags.find((tag) => tag.startsWith('license:'))?.slice(8),
      baseModel: Array.isArray(base_model) ? base_model[0] : base_model
    };
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

export async function hfReadme(type: HubType, id: string): Promise<string | null> {
  const prefix = type === 'models' ? '' : `${type}/`;
  const response = await request(`https://huggingface.co/${prefix}${checkId(id)}/raw/main/README.md`, {
    maxBytes: 1_000_000
  });
  if (response.status === 404 || response.status === 401 || response.status === 403) return null;
  if (response.status !== 200) throw new MirrorError('status', 'README unavailable', response.status);
  return response.text();
}

interface Owner {
  name?: string;
  user?: string;
  fullname?: string;
  avatarUrl?: string;
  isVerified?: boolean;
  numModels?: number;
  numDatasets?: number;
  numSpaces?: number;
  numFollowers?: number;
  numUsers?: number;
}
export async function hfOwner(name: string): Promise<Awaited<ReturnType<MirrorApi['hfOwner']>>> {
  if (!/^[\w.-]+$/.test(name)) return null;
  const load = (kind: string): Promise<Owner | null> =>
    getJson<Owner>(`https://huggingface.co/api/${kind}/${name}/overview`).catch((error: unknown) => {
      if (isMissing(error)) return null;
      throw error;
    });
  const org = await load('organizations');
  const owner = org ?? (await load('users'));
  if (!owner) return null;
  return {
    name: owner.name ?? owner.user ?? name,
    fullname: owner.fullname ?? name,
    avatarUrl: httpsUrl(owner.avatarUrl, 'https://huggingface.co'),
    isOrg: !!org,
    verified: !!owner.isVerified,
    numModels: num(owner.numModels),
    numDatasets: num(owner.numDatasets),
    numSpaces: num(owner.numSpaces),
    numFollowers: num(owner.numFollowers),
    numUsers: num(owner.numUsers)
  };
}

const VIEWER = 'https://datasets-server.huggingface.co';
const CELL_CHARS = 20_000;

/** Long cells are cut so one row cannot fill the player's storage. */
export function trimCell(value: unknown): unknown {
  if (typeof value === 'string') return value.length > CELL_CHARS ? `${value.slice(0, CELL_CHARS)}…` : value;
  if (value && typeof value === 'object' && JSON.stringify(value).length > CELL_CHARS)
    return `${JSON.stringify(value).slice(0, CELL_CHARS)}…`;
  return value;
}

export async function hfRows(
  dataset: string,
  limit: number
): Promise<Awaited<ReturnType<MirrorApi['hfRows']>>> {
  const id = encodeURIComponent(checkId(dataset));
  let splits: { config?: string; split?: string }[];
  try {
    splits = (await getJson<{ splits?: typeof splits }>(`${VIEWER}/splits?dataset=${id}`)).splits ?? [];
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  const chosen = splits.find((s) => s.split === 'train') ?? splits[0];
  if (!chosen) return null;
  const where = `dataset=${id}&config=${encodeURIComponent(chosen.config ?? 'default')}&split=${encodeURIComponent(chosen.split ?? 'train')}`;
  const count = Math.min(Math.max(limit, 1), 500);
  type Page = { rows?: { row?: Record<string, unknown> }[]; num_rows_total?: number };
  const page = (offset: number): Promise<Page> =>
    getJson<Page>(`${VIEWER}/rows?${where}&offset=${offset}&length=${Math.min(100, count - offset)}`, {
      maxBytes: 8_000_000
    });
  const [first, size] = await Promise.all([
    // /rows needs a parquet copy that some datasets lack; /first-rows works for all of them.
    page(0).catch(() => getJson<Page>(`${VIEWER}/first-rows?${where}`, { maxBytes: 8_000_000 })),
    getJson<{ size?: { dataset?: { num_rows?: number; num_bytes_original_files?: number } } }>(
      `${VIEWER}/size?dataset=${id}`
    ).catch(() => null)
  ]);
  const total = first.num_rows_total ?? 0;
  const offsets: number[] = [];
  for (let offset = 100; offset < Math.min(count, total); offset += 100) offsets.push(offset);
  const more = await Promise.all(offsets.map((offset) => page(offset).catch((): Page => ({}))));
  const rows = [first, ...more].flatMap((part) => part.rows ?? []).slice(0, count);
  return {
    rows: rows.map(({ row }) =>
      Object.fromEntries(Object.entries(row ?? {}).map(([key, value]) => [key, trimCell(value)]))
    ),
    numRows: size?.size?.dataset?.num_rows ?? (total || undefined),
    numBytes: size?.size?.dataset?.num_bytes_original_files || undefined
  };
}

interface DailyPaper {
  paper?: {
    id?: string;
    title?: string;
    summary?: string;
    upvotes?: number;
    authors?: { name?: string }[];
    publishedAt?: string;
  };
  thumbnail?: string;
}
export const papersFromHub = (answer: DailyPaper[]): Awaited<ReturnType<MirrorApi['hfPapers']>> =>
  answer.flatMap(({ paper, thumbnail }) =>
    paper?.id
      ? [
          {
            id: paper.id,
            title: plain(paper.title ?? ''),
            summary: plain(paper.summary ?? ''),
            upvotes: num(paper.upvotes),
            authors: (paper.authors ?? []).flatMap((author) => author.name ?? []),
            publishedAt: toMs(paper.publishedAt),
            imageUrl: httpsUrl(thumbnail)
          }
        ]
      : []
  );

export const hfPapers = async (): Promise<Awaited<ReturnType<MirrorApi['hfPapers']>>> =>
  papersFromHub(await getJson<DailyPaper[]>('https://huggingface.co/api/daily_papers?limit=50'));

/* ----------------------------------------------------- GitHub ---------------------------------------------------- */

const TEXT_FILE =
  /(^|\/)(README|LICENSE|Dockerfile|Makefile|Procfile|Gemfile|\.gitignore|\.env\.example)$|\.(py|ipynb|js|mjs|cjs|ts|tsx|jsx|json|jsonl|md|mdx|txt|rst|toml|yaml|yml|ini|cfg|conf|sh|bash|zsh|html|htm|css|scss|less|svg|xml|csv|tsv|sql|go|rs|c|h|cc|cpp|hpp|java|kt|swift|rb|php|lua|r|jl|scala|vue|svelte|astro|graphql|proto|lock|tf|gradle|bat|ps1)$/i;
const FILE_CAP = 300_000;
const TREE_CAP = 6_000_000;

/** Text files of a (ustar/pax) tar archive, without the archive's top folder. */
export function untar(archive: Uint8Array, limitFiles: number): { path: string; content: string }[] {
  const files: { path: string; content: string }[] = [];
  const field = (at: number, length: number): string =>
    strFromU8(archive.subarray(at, at + length)).replace(/\0[\s\S]*$/, '');
  let total = 0;
  let longName = '';
  for (let at = 0; at + 512 <= archive.length && archive[at];) {
    const size = Math.max(0, parseInt(field(at + 124, 12).trim(), 8) || 0);
    const type = String.fromCharCode(archive[at + 156]);
    const prefix = field(at + 257, 5) === 'ustar' ? field(at + 345, 155) : '';
    const name = longName || (prefix ? `${prefix}/${field(at, 100)}` : field(at, 100));
    const body = archive.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') {
      longName = strFromU8(body).replace(/\0[\s\S]*$/, '');
      continue;
    }
    if (type === 'x') {
      longName = /\d+ path=([^\n]+)\n/.exec(strFromU8(body))?.[1] ?? '';
      continue;
    }
    longName = '';
    const path = name.split('/').slice(1).join('/');
    if ((type !== '0' && type !== '\0') || !path || path.split('/').includes('..')) continue;
    if (!TEXT_FILE.test(path) || size > FILE_CAP || body.subarray(0, 1000).includes(0)) continue;
    if (total + size > TREE_CAP || files.length >= limitFiles) break;
    total += size;
    files.push({ path, content: strFromU8(body) });
  }
  return files;
}

export async function githubTree(
  fullName: string,
  limitFiles: number
): Promise<{ path: string; content: string }[]> {
  const response = await requestOk(`https://codeload.github.com/${fullName}/tar.gz/HEAD`, {
    maxBytes: 25_000_000,
    strictSize: true,
    timeoutMs: 20_000
  });
  // The last four bytes of a gzip file are its unpacked size.
  if (response.body.length < 20 || response.body.readUInt32LE(response.body.length - 4) > 120_000_000)
    throw new MirrorError('unreadable', 'The repository is too large');
  return untar(gunzipSync(response.body), Math.min(Math.max(limitFiles, 1), 600));
}
