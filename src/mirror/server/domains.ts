import { MirrorError } from './guard';
import { getJson, requestPage, requestOk } from './http';
import { domainFromRdap, hostsOf, rdapBase, registrable } from './knowledge';
import { Lru } from './limits';
import type { Bootstrap } from './knowledge';
import type { MirrorApi } from '@/contracts/mirror';

const DAY = 86_400_000;
const bootstrapCache = new Lru<Bootstrap>(1);

async function bootstrap(): Promise<Bootstrap> {
  const cached = bootstrapCache.get('dns');
  if (cached) return cached;
  try {
    const fresh = await getJson<Bootstrap>('https://data.iana.org/rdap/dns.json');
    bootstrapCache.set('dns', fresh, 7 * DAY);
    return fresh;
  } catch {
    return bootstrapCache.stale('dns') ?? {};
  }
}

/** The registry's own answer where it runs RDAP, otherwise whether the parent zone delegates the name. */
export async function domain(input: string): Promise<Awaited<ReturnType<MirrorApi['domain']>>> {
  const name = registrable(input);
  if (!name) return null;
  const base = rdapBase(await bootstrap(), name);
  if (base)
    try {
      const response = await requestPage(`${base.replace(/\/?$/, '/')}domain/${name}`, {
        accept: 'application/rdap+json, application/json'
      });
      if (response.status === 404) return { name, registered: false };
      if (response.status === 200) return domainFromRdap(name, response.json());
    } catch {
      // Fall through to DNS.
    }
  const { Status, Answer } = await getJson<{ Status?: number; Answer?: { data?: string }[] }>(
    `https://dns.google/resolve?name=${name}&type=NS`
  );
  if (Status === 3) return { name, registered: false };
  if (Status === 0)
    return {
      name,
      registered: !!Answer?.length || name.split('.').length === 2,
      nameservers: hostsOf(Answer?.map(({ data }) => data))
    };
  throw new MirrorError('status', 'The registry did not answer');
}

export const GLOBE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#80868b"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1 17.93A8 8 0 0 1 4 12c0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93Zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39Z"/></svg>`;

const isImage = (type: string, body: Buffer): boolean =>
  /^image\/(png|x-icon|vnd\.microsoft\.icon|jpeg|gif|webp)/i.test(type) && body.length > 60;

export async function favicon(input: string, size: number): Promise<{ type: string; body: Buffer } | null> {
  const host = registrable(input);
  if (!host) return null;
  const sources = [
    `https://www.google.com/s2/favicons?domain=${host}&sz=${size}`,
    `https://icons.duckduckgo.com/ip3/${host}.ico`
  ];
  let answered = false;
  for (const url of sources)
    try {
      const response = await requestOk(url, { maxBytes: 300_000, strictSize: true, timeoutMs: 5000 });
      if (isImage(response.contentType, response.body))
        return { type: response.contentType, body: response.body };
    } catch (error) {
      answered ||= error instanceof MirrorError && error.status === 404;
    }
  if (answered) return null;
  throw new MirrorError('unreachable', 'No icon source answered');
}
