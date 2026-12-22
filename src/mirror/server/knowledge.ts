import { MirrorError } from './guard';
import { getJson, requestOk } from './http';
import { clip, hostOf, httpsUrl, num, plain, toMs } from './text';
import type { MirrorApi } from '@/contracts/mirror';

type Result<K extends keyof MirrorApi> = MirrorApi[K] extends (...args: never[]) => infer R
  ? Awaited<R>
  : never;

/* -------------------------------------------------- Hacker News -------------------------------------------------- */

interface Hit {
  objectID?: string;
  title?: string;
  url?: string;
  points?: number;
  author?: string;
  num_comments?: number;
  created_at_i?: number;
}
const HN_TAGS = {
  top: 'front_page',
  new: 'story',
  best: 'front_page',
  show: 'show_hn',
  ask: 'ask_hn'
} as const;

export const storiesFromAlgolia = (answer: { hits?: Hit[] }): Result<'hackerNews'> =>
  (answer.hits ?? []).flatMap((hit) =>
    hit.objectID && hit.title
      ? [
          {
            id: hit.objectID,
            title: hit.title,
            url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
            points: num(hit.points),
            author: hit.author ?? '',
            comments: num(hit.num_comments),
            at: num(hit.created_at_i) * 1000
          }
        ]
      : []
  );

export async function hackerNews(kind: string, limit: number): Promise<Result<'hackerNews'>> {
  const known = (kind in HN_TAGS ? kind : 'top') as keyof typeof HN_TAGS;
  const count = Math.min(Math.max(limit, 1), 100);
  const recent = known === 'new' || known === 'show' || known === 'ask';
  // The front page tag holds about 30 stories; "best" is the highest scoring of the last three days.
  const filter =
    known === 'best'
      ? `tags=story&numericFilters=points%3E100,created_at_i%3E${Math.floor(Date.now() / 1000) - 3 * 86_400}`
      : `tags=${HN_TAGS[known]}`;
  const stories = storiesFromAlgolia(
    await getJson(
      `https://hn.algolia.com/api/v1/${recent ? 'search_by_date' : 'search'}?${filter}&hitsPerPage=${count}`
    )
  );
  return known === 'best' ? stories.sort((a, b) => b.points - a.points) : stories;
}

/* --------------------------------------------------- Wikipedia --------------------------------------------------- */

interface RestSearch {
  pages?: {
    key?: string;
    title?: string;
    excerpt?: string;
    description?: string;
    thumbnail?: { url?: string } | null;
  }[];
}
const article = (title: string): string =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2F/g, '/')}`;

export const pagesFromWikipedia = (answer: RestSearch): Result<'wikiSearch'> =>
  (answer.pages ?? []).flatMap((page) =>
    page.title
      ? [
          {
            title: page.title,
            snippet: plain(page.excerpt ?? '') || (page.description ?? ''),
            url: article(page.key ?? page.title),
            // Search thumbnails are 60 px wide; the same file exists at any width.
            imageUrl: httpsUrl(page.thumbnail?.url, 'https://en.wikipedia.org')?.replace(
              /\/\d+px-/,
              '/330px-'
            )
          }
        ]
      : []
  );

export const wikiSearch = async (query: string, limit: number): Promise<Result<'wikiSearch'>> =>
  pagesFromWikipedia(
    await getJson(
      `https://en.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(query)}&limit=${Math.min(Math.max(limit, 1), 50)}`
    )
  );

interface RestSummary {
  type?: string;
  title?: string;
  extract?: string;
  description?: string;
  thumbnail?: { source?: string };
  content_urls?: { desktop?: { page?: string } };
}

export const summaryFromWikipedia = (page: RestSummary): Result<'wikiSummary'> =>
  page.title && page.extract && page.type !== 'disambiguation'
    ? {
        title: page.title,
        extract: page.extract,
        url: page.content_urls?.desktop?.page ?? article(page.title),
        imageUrl: httpsUrl(page.thumbnail?.source),
        description: page.description
      }
    : null;

export async function wikiSummary(title: string): Promise<Result<'wikiSummary'>> {
  const path = encodeURIComponent(title.trim().replace(/ /g, '_'));
  return summaryFromWikipedia(
    await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${path}?redirect=true`)
  );
}

/* ----------------------------------------------------- Images ---------------------------------------------------- */

export const imagesFromOpenverse = (answer: {
  results?: {
    url?: string;
    thumbnail?: string;
    title?: string;
    width?: number;
    height?: number;
    creator?: string;
    license?: string;
    license_version?: string;
    foreign_landing_url?: string;
  }[];
}): Result<'images'> =>
  (answer.results ?? []).flatMap((item) => {
    const url = httpsUrl(item.url);
    const license = item.license
      ? /^(cc0|pdm)$/.test(item.license)
        ? 'Public domain'
        : `CC ${item.license.toUpperCase()} ${item.license_version ?? ''}`.trim()
      : '';
    return url
      ? [
          {
            url,
            thumbUrl: httpsUrl(item.thumbnail) ?? url,
            title: item.title ?? '',
            width: num(item.width),
            height: num(item.height),
            credit: [item.creator || 'Unknown author', license].filter(Boolean).join(', '),
            sourceUrl: httpsUrl(item.foreign_landing_url) ?? url
          }
        ]
      : [];
  });

/** Without Wikimedia Commons, which the browser asks itself. */
export const images = async (query: string, limit: number): Promise<Result<'images'>> =>
  imagesFromOpenverse(
    await getJson<Parameters<typeof imagesFromOpenverse>[0]>(
      `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=${Math.min(Math.max(limit, 1), 20)}`
    )
  );

/* ----------------------------------------------------- GitHub ---------------------------------------------------- */

interface Repo {
  full_name?: string;
  description?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  language?: string | null;
  default_branch?: string;
  subscribers_count?: number;
}

/** GitHub answers sixty questions an hour. This open service keeps the same facts for everybody. */
async function countedRepo(fullName: string): Promise<Repo> {
  const { repo } = await getJson<{
    repo?: Record<'repo' | 'description' | 'defaultBranch', string> &
      Record<'stars' | 'forks' | 'watchers', number>;
  }>(`https://ungh.cc/repos/${fullName}`);
  return {
    full_name: repo?.repo,
    description: repo?.description,
    stargazers_count: repo?.stars,
    forks_count: repo?.forks,
    subscribers_count: repo?.watchers,
    default_branch: repo?.defaultBranch
  };
}

export async function githubRepo(fullName: string): Promise<Result<'githubRepo'>> {
  const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
  const repo = await getJson<Repo>(`https://api.github.com/repos/${fullName}`, { headers }).catch(
    async (error: unknown) => {
      // Not there is an answer, too.
      if (error instanceof MirrorError && error.status === 404) throw error;
      return countedRepo(fullName).catch(() => Promise.reject(error as Error));
    }
  );
  if (!repo.full_name) return null;
  const branch = repo.default_branch ?? 'main';
  const readme = await requestOk(
    `https://raw.githubusercontent.com/${repo.full_name}/${encodeURIComponent(branch)}/README.md`,
    { maxBytes: 400_000 }
  ).catch(() => null);
  return {
    fullName: repo.full_name,
    description: repo.description ?? '',
    stars: num(repo.stargazers_count),
    forks: num(repo.forks_count),
    ...(repo.subscribers_count !== undefined && { watchers: num(repo.subscribers_count) }),
    language: repo.language ?? '',
    defaultBranch: branch,
    readme: readme?.text()
  };
}

/* ------------------------------------------------ Models and GPUs ------------------------------------------------ */

interface RouterModel {
  id?: string;
  name?: string;
  created?: number;
  description?: string;
  context_length?: number;
  hugging_face_id?: string | null;
  is_open_weight?: boolean;
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  pricing?: { prompt?: string; completion?: string; request?: string; image?: string };
}
/** Nothing per token, but something per song or picture, which AiModelItem cannot say. */
const paidByPiece = ({ prompt, completion, request, image }: NonNullable<RouterModel['pricing']>): boolean =>
  !num(prompt) && !num(completion) && (num(request) > 0 || num(image) > 0);
const perMillion = (price: string | undefined): number => Math.round(num(price) * 1e6 * 10_000) / 10_000;

export const modelsFromOpenRouter = (answer: { data?: RouterModel[] }): Result<'aiModels'> =>
  (answer.data ?? []).flatMap((model, _, all) => {
    // Routers ("auto") have a price of -1, "~vendor/latest" is an alias, and ":batch" or ":free" repeats a listed model.
    if (!model.id || num(model.pricing?.prompt) < 0 || /^openrouter\/|^~/.test(model.id)) return [];
    if (!model.pricing?.prompt || !model.pricing.completion || paidByPiece(model.pricing)) return [];
    const [base, variant] = model.id.split(':');
    if (variant && all.some((other) => other.id === base)) return [];
    const [, vendor, name] = /^([^:]+):\s*(.+)$/.exec(model.name ?? '') ?? [];
    const outputs = (model.architecture?.output_modalities ?? []).filter((m) => m !== 'text');
    return [
      {
        id: model.id,
        name: name ?? model.name ?? model.id,
        vendor: vendor ?? model.id.split('/')[0],
        createdAt: num(model.created) * 1000,
        contextLength: num(model.context_length),
        inputPerMUsd: perMillion(model.pricing.prompt),
        outputPerMUsd: perMillion(model.pricing.completion),
        description: clip(plain((model.description ?? '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')), 240),
        modalities: [...new Set([...(model.architecture?.input_modalities ?? ['text']), ...outputs])],
        openWeights: model.is_open_weight ?? !!model.hugging_face_id,
        huggingFaceId: model.hugging_face_id || undefined
      }
    ];
  });

export const aiModels = async (): Promise<Result<'aiModels'>> =>
  modelsFromOpenRouter(await getJson('https://openrouter.ai/api/v1/models', { maxBytes: 6_000_000 }));

interface GpuType {
  id?: string;
  displayName?: string;
  memoryInGb?: number;
  securePrice?: number | null;
  communityPrice?: number | null;
  secureSpotPrice?: number | null;
  communitySpotPrice?: number | null;
  lowestPrice?: { minimumBidPrice?: number | null; stockStatus?: string | null } | null;
}
export const gpusFromRunpod = (answer: { data?: { gpuTypes?: GpuType[] } }): Result<'gpuPrices'> =>
  (answer.data?.gpuTypes ?? []).flatMap((gpu) => {
    const secureUsd = gpu.securePrice || undefined;
    const communityUsd = gpu.communityPrice || undefined;
    return gpu.displayName && gpu.memoryInGb && (secureUsd || communityUsd) && gpu.id !== 'unknown'
      ? [
          {
            id: gpu.id,
            name: gpu.displayName,
            vramGb: gpu.memoryInGb,
            secureUsd,
            communityUsd,
            spotUsd:
              gpu.lowestPrice?.minimumBidPrice || gpu.secureSpotPrice || gpu.communitySpotPrice || undefined,
            stock: gpu.lowestPrice?.stockStatus || undefined
          }
        ]
      : [];
  });

export async function gpuPrices(): Promise<Result<'gpuPrices'>> {
  const query =
    '{gpuTypes{id displayName memoryInGb securePrice communityPrice secureSpotPrice communitySpotPrice lowestPrice(input:{gpuCount:1}){minimumBidPrice stockStatus}}}';
  return gpusFromRunpod(
    await getJson('https://api.runpod.io/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query })
    })
  );
}

/* ----------------------------------------------------- Domains ---------------------------------------------------- */

export type Bootstrap = { services?: [string[], string[]][] };
export const rdapBase = (bootstrap: Bootstrap, domain: string): string | undefined => {
  const tld = domain.split('.').at(-1) ?? '';
  const urls = bootstrap.services?.find(([tlds]) => tlds.includes(tld))?.[1] ?? [];
  return urls.find((url) => url.startsWith('https:')) ?? urls[0];
};

interface RdapDomain {
  ldhName?: string;
  events?: { eventAction?: string; eventDate?: string }[];
  nameservers?: { ldhName?: string }[];
  entities?: { roles?: string[]; handle?: string; vcardArray?: [string, unknown[][]] }[];
}
/** Host names in one spelling, without what is not one. */
export const hostsOf = (names: unknown[] = []): string[] =>
  names
    .filter((name): name is string => typeof name === 'string')
    .map((name) => name.trim().toLowerCase().replace(/\.$/, ''))
    .filter((name) => name.includes('.'))
    .slice(0, 8);

export function domainFromRdap(name: string, answer: RdapDomain): NonNullable<Result<'domain'>> {
  const registrar = answer.entities?.find((entity) => entity.roles?.includes('registrar'));
  const label = registrar?.vcardArray?.[1]?.find((field) => field[0] === 'fn')?.[3];
  const dateOf = (action: string): number | undefined =>
    toMs(answer.events?.find((event) => event.eventAction === action)?.eventDate) || undefined;
  return {
    name,
    registered: true,
    registrar: typeof label === 'string' && label ? label : undefined,
    createdAt: dateOf('registration'),
    expiresAt: dateOf('expiration'),
    // Who holds a name is never read from here, only where it leads.
    nameservers: hostsOf(answer.nameservers?.map(({ ldhName }) => ldhName))
  };
}

export const registrable = (input: string): string | null => {
  const host = (hostOf(/^\w+:\/\//.test(input) ? input : `https://${input}`) || '').toLowerCase();
  return /^(?=.{4,253}$)([a-z\d]([a-z\d-]{0,61}[a-z\d])?\.)+[a-z][a-z\d-]{1,62}$/.test(host) ? host : null;
};
