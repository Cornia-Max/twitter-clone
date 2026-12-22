import { lookup as dnsLookup } from 'node:dns';
import ipaddr from 'ipaddr.js';
import { Lru } from './lru';
import type { LookupAddress, LookupOptions } from 'node:dns';

/** Why a request was not made. `reason` is stable and ends up in our own error pages. */
export class MirrorError extends Error {
  constructor(
    readonly reason:
      | 'invalid-url'
      | 'private-address'
      | 'dns'
      | 'timeout'
      | 'unreachable'
      | 'tls'
      | 'refused'
      | 'redirects'
      | 'busy'
      | 'status'
      | 'unreadable',
    message: string,
    readonly status?: number
  ) {
    super(message);
  }
}

/** Public unicast addresses that nevertheless answer with cloud metadata. */
const METADATA = new Set(['168.63.129.16', '100.100.100.200', '169.254.169.254', 'fd00:ec2::254']);
const LOCAL_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.intranet',
  '.lan',
  '.home',
  '.corp',
  '.home.arpa'
];

export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  // process() unwraps IPv4-mapped IPv6 (::ffff:127.0.0.1); every other transition range is refused as a whole.
  const parsed = ipaddr.process(address);
  return parsed.range() === 'unicast' && !METADATA.has(parsed.toString());
}

const unbracket = (host: string): string => host.replace(/^\[|\]$/g, '');

/**
 * Parses a URL somebody typed or a page linked to, and refuses everything that is not plain public web. The WHATWG
 * parser has already turned decimal, octal and hex hosts into dotted form when the checks run.
 */
export function publicUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new MirrorError('invalid-url', 'Not a valid URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    throw new MirrorError('invalid-url', 'Only http and https are supported');
  if (url.port) throw new MirrorError('invalid-url', 'Only the default ports are supported');
  url.username = '';
  url.password = '';
  const host = unbracket(url.hostname).toLowerCase().replace(/\.$/, '');
  if (ipaddr.isValid(host)) {
    if (!isPublicAddress(host)) throw new MirrorError('private-address', 'Private addresses are off limits');
  } else if (!host.includes('.') || LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix)))
    throw new MirrorError('private-address', 'Local names are off limits');
  return url;
}

export type Resolver = (hostname: string) => Promise<LookupAddress[]>;

/** Whoever asked for a name this long ago has stopped waiting for it. */
const GIVEN_UP_MS = 12_000;

/**
 * System lookups run on Node's four worker threads, which unpacking responses needs as well, and one for a domain whose
 * name servers are dead takes many seconds. So names that did not answer lately wait for one of two places, and a name
 * that failed is not asked for again for a minute.
 */
export function patientResolver(lookup: Resolver, places = 2): Resolver {
  const good = new Lru<true>(2000);
  const bad = new Lru<unknown>(1000);
  const running = new Map<string, Promise<LookupAddress[]>>();
  const waiting: (() => void)[] = [];
  let free = places;

  const inPlace = async (hostname: string): Promise<LookupAddress[]> => {
    const asked = Date.now();
    if (free > 0) free--;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      if (Date.now() - asked > GIVEN_UP_MS)
        throw new MirrorError('busy', 'Too many unknown names at once', 429);
      return await lookup(hostname).catch((error: unknown) => {
        bad.set(hostname, error, 60_000);
        throw error;
      });
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
  return (hostname) => {
    const failure = bad.get(hostname);
    if (failure) return Promise.reject(failure);
    let work = running.get(hostname);
    if (!work) {
      work = good.get(hostname) ? lookup(hostname) : inPlace(hostname);
      running.set(hostname, work);
      void work
        .then(
          () => good.set(hostname, true, 3_600_000),
          () => good.delete(hostname)
        )
        .finally(() => running.delete(hostname));
    }
    return work;
  };
}

const systemResolver = patientResolver(
  (hostname) =>
    new Promise((resolve, reject) =>
      dnsLookup(hostname, { all: true, verbatim: true }, (error, addresses) =>
        error ? reject(error) : resolve(addresses)
      )
    )
);

/** Resolves a name and refuses it when ANY of its addresses is not public. */
export async function resolvePublic(
  hostname: string,
  resolver: Resolver = systemResolver
): Promise<LookupAddress[]> {
  let addresses: LookupAddress[];
  try {
    addresses = await resolver(hostname);
  } catch (error) {
    throw error instanceof MirrorError ? error : new MirrorError('dns', `${hostname} could not be found`);
  }
  if (!addresses.length) throw new MirrorError('dns', `${hostname} could not be found`);
  if (!addresses.every((entry) => isPublicAddress(entry.address)))
    throw new MirrorError('private-address', 'Private addresses are off limits');
  return addresses;
}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number
) => void;

/**
 * `lookup` for http(s).request. The socket connects to exactly the addresses that were checked, so a name cannot
 * resolve to something public for the check and to something private for the connection.
 */
export const pinnedLookup =
  (resolver?: Resolver, trusted?: (hostname: string) => boolean) =>
  (hostname: string, options: LookupOptions, callback: LookupCallback): void => {
    if (trusted?.(hostname)) return dnsLookup(hostname, options, callback as never);
    resolvePublic(hostname, resolver).then(
      (addresses) => {
        const wanted = addresses.filter((a) => !options.family || a.family === options.family);
        const usable = wanted.length ? wanted : addresses;
        if (options.all) callback(null, usable);
        else callback(null, usable[0].address, usable[0].family);
      },
      (error: NodeJS.ErrnoException) => callback(error, options.all ? [] : '')
    );
  };
