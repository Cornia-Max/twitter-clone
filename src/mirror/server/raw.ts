import { MirrorError } from './guard';
import { request, requestPage, USER_AGENT } from './http';
import { Lru } from './limits';
import type { Upstream } from './http';
import type { RawResponse } from '@/contracts/mirror';

/* Plain GETs for curl and requests in the simulated terminal. Code can loop, so unlike a page the player opens this
   follows robots.txt. */

type Rules = { allow: boolean; path: string }[];
const robots = new Lru<Rules>(300);

/**
 * `*` stands for anything and a final `$` for the end. Walks the text once instead of building a RegExp, which a
 * hostile robots.txt could make arbitrarily slow.
 */
export function matchesRule(rule: string, path: string): boolean {
  const anchored = rule.endsWith('$');
  const [head, ...rest] = (anchored ? rule.slice(0, -1) : rule).split('*');
  if (!path.startsWith(head)) return false;
  let at = head.length;
  if (!rest.length) return !anchored || path.length === at;
  const tail = rest.pop()!;
  for (const part of rest) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return anchored ? path.length - tail.length >= at && path.endsWith(tail) : path.indexOf(tail, at) >= 0;
}

/** Rules of the group that names us, otherwise of `*`. */
export function parseRobots(text: string, agent = USER_AGENT.split('/')[0].toLowerCase()): Rules {
  const groups: { agents: string[]; rules: Rules }[] = [];
  let open = false;
  for (const line of text.split(/\r?\n/)) {
    const [, key, value] = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line) ?? [];
    if (!key) continue;
    const name = key.toLowerCase();
    if (name === 'user-agent') {
      if (!open) groups.push({ agents: [], rules: [] });
      groups.at(-1)!.agents.push(value.trim().toLowerCase());
      open = true;
    } else if (name === 'allow' || name === 'disallow') {
      open = false;
      const path = value.trim().slice(0, 300);
      if (path) groups.at(-1)?.rules.push({ allow: name === 'allow', path });
    }
  }
  const own = groups.filter((group) => group.agents.some((a) => a !== '*' && agent.includes(a)));
  return (own.length ? own : groups.filter((group) => group.agents.includes('*'))).flatMap((g) => g.rules);
}

/** The longest matching rule wins; on a tie the permissive one does. */
export function robotsAllow(rules: Rules, path: string): boolean {
  const [best] = rules
    .filter((rule) => matchesRule(rule.path, path))
    .sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow));
  return best?.allow ?? true;
}

export class Disallowed extends MirrorError {
  constructor(readonly url: URL) {
    super('status', `Disallowed by https://${url.host}/robots.txt`, 403);
  }
}

/** Refuses what the robots.txt of a site does not allow. */
export async function permit(url: URL): Promise<void> {
  let rules = robots.get(url.host);
  if (!rules) {
    const file = await request(`https://${url.host}/robots.txt`, {
      timeoutMs: 2500,
      maxBytes: 200_000
    }).catch(() => null);
    rules = file?.status === 200 && !/html/.test(file.contentType) ? parseRobots(file.text()) : [];
    robots.set(url.host, rules, file ? 86_400_000 : 600_000);
  }
  if (!robotsAllow(rules, url.pathname + url.search)) throw new Disallowed(url);
}

export const HEADERS = [
  'date',
  'server',
  'content-type',
  'content-length',
  'content-language',
  'last-modified',
  'etag',
  'location',
  'cache-control',
  'age',
  'vary',
  'link',
  'x-ratelimit-limit',
  'x-ratelimit-remaining',
  'retry-after'
];
const TEXTUAL =
  /^(text\/|application\/(json|.*\+json|xml|.*\+xml|javascript|x-javascript|x-ndjson|yaml|x-yaml|toml|sql|x-sh))|charset=/i;

export async function raw(input: string, base64: boolean): Promise<RawResponse> {
  // Hosted functions may not answer with more than 4.5 MB.
  const maxBytes = process.env.VERCEL ? 3_000_000 : 5_000_000;
  let response: Upstream;
  try {
    response = await requestPage(input, { maxBytes, timeoutMs: 15_000, permit });
  } catch (error) {
    if (!(error instanceof Disallowed)) throw error;
    return {
      status: 403,
      contentType: 'text/plain; charset=utf-8',
      body: `${error.message}\n`,
      url: error.url.href
    };
  }
  const text =
    !base64 && (TEXTUAL.test(response.contentType) || !response.body.subarray(0, 4096).includes(0));
  return {
    status: response.status,
    contentType: response.contentType,
    body: text ? response.text() : response.body.toString('base64'),
    encoding: text ? undefined : 'base64',
    url: response.url,
    headers: Object.fromEntries(
      HEADERS.flatMap((name) => (response.headers[name] ? [[name, response.headers[name]]] : []))
    ),
    truncated: response.truncated || undefined
  };
}
