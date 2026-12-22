// @vitest-environment node
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isPublicAddress,
  MirrorError,
  patientResolver,
  pinnedLookup,
  publicUrl,
  resolvePublic
} from './guard';
import { createFetcher, decodeText, USER_AGENT } from './http';
import { backOff, Lru, resetLimits, takeTurn } from './limits';
import { matchesRule, parseRobots, robotsAllow } from './raw';
import type { Transport } from './http';
import type { IncomingMessage } from 'node:http';

const reasonOf = (work: () => unknown): string => {
  try {
    work();
    return 'allowed';
  } catch (error) {
    return (error as { reason: string }).reason;
  }
};

describe('addresses', () => {
  it.each([
    ['loopback', '127.0.0.1'],
    ['loopback range', '127.99.1.2'],
    ['this network', '0.0.0.0'],
    ['private 10', '10.1.2.3'],
    ['private 172', '172.16.0.1'],
    ['private 192', '192.168.1.1'],
    ['link-local and metadata', '169.254.169.254'],
    ['carrier NAT', '100.64.0.1'],
    ['Alibaba metadata', '100.100.100.200'],
    ['Azure metadata', '168.63.129.16'],
    ['multicast', '224.0.0.1'],
    ['broadcast', '255.255.255.255'],
    ['reserved', '240.0.0.1'],
    ['IPv6 loopback', '::1'],
    ['IPv6 unspecified', '::'],
    ['unique local', 'fd12:3456::1'],
    ['AWS metadata over IPv6', 'fd00:ec2::254'],
    ['IPv6 link-local', 'fe80::1'],
    ['mapped loopback', '::ffff:127.0.0.1'],
    ['mapped loopback in hex', '::ffff:7f00:1'],
    ['mapped private', '::ffff:10.0.0.1'],
    ['NAT64 of a private address', '64:ff9b::a00:1'],
    ['6to4 of a private address', '2002:a00:1::1'],
    ['Teredo', '2001::1'],
    ['not an address', 'example.com']
  ])('refuses %s', (_, address) => expect(isPublicAddress(address)).toBe(false));

  it.each(['1.1.1.1', '142.250.1.100', '2606:4700::1111', '::ffff:1.1.1.1'])('accepts %s', (address) =>
    expect(isPublicAddress(address)).toBe(true)
  );
});

describe('publicUrl', () => {
  it.each([
    ['dotted', 'http://127.0.0.1/'],
    ['decimal', 'http://2130706433/'],
    ['hex', 'http://0x7f000001/'],
    ['hex parts', 'http://0x7f.0x0.0x0.0x1/'],
    ['octal', 'http://0177.0.0.1/'],
    ['octal whole', 'http://017700000001/'],
    ['short', 'http://127.1/'],
    ['decimal metadata', 'http://2852039166/latest/meta-data/'],
    ['full-width digits', 'http://１２７.０.０.１/'],
    ['IPv6', 'http://[::1]/'],
    ['IPv6-mapped', 'http://[::ffff:127.0.0.1]/'],
    ['IPv6-mapped metadata', 'http://[::ffff:a9fe:a9fe]/'],
    ['localhost', 'http://localhost/'],
    ['localhost with a dot', 'http://localhost./'],
    ['single label', 'http://intranet/'],
    ['mDNS', 'http://printer.local/'],
    ['cloud metadata name', 'http://metadata.google.internal/'],
    ['internal name with a dot', 'http://metadata.google.internal./'],
    ['behind credentials', 'http://example.com@127.0.0.1/']
  ])('refuses %s', (_, url) => expect(reasonOf(() => publicUrl(url))).toBe('private-address'));

  it.each([
    'file:///etc/passwd',
    'ftp://example.com/',
    'gopher://example.com/',
    'javascript:alert(1)',
    'data:text/html,hi',
    'https://example.com:8443/',
    'http://example.com:22/',
    'http://256.1.1.1/',
    'nonsense'
  ])('refuses %s', (url) => expect(reasonOf(() => publicUrl(url))).toBe('invalid-url'));

  it('accepts default ports and drops credentials', () => {
    expect(publicUrl('https://user:pass@example.com:443/a?b#c').href).toBe('https://example.com/a?b#c');
    expect(publicUrl('http://example.com:80/').href).toBe('http://example.com/');
  });
});

describe('name resolution', () => {
  it('refuses a name when only one of its addresses is private', async () => {
    const mixed = async () => [
      { address: '1.1.1.1', family: 4 },
      { address: '10.0.0.5', family: 4 }
    ];
    await expect(resolvePublic('rebind.example', mixed)).rejects.toMatchObject({ reason: 'private-address' });
    await expect(resolvePublic('empty.example', async () => [])).rejects.toMatchObject({ reason: 'dns' });
  });

  it('hands the socket the checked address, and nothing when the name has moved to a private one', async () => {
    const answers = ['1.1.1.1', '127.0.0.1'];
    const lookup = pinnedLookup(async () => [{ address: answers.shift()!, family: 4 }]);
    const ask = () =>
      new Promise<[unknown, unknown]>((resolve) =>
        lookup('rebind.example', {}, (error, address) => resolve([error, address]))
      );
    expect(await ask()).toEqual([null, '1.1.1.1']);
    expect((await ask())[0]).toMatchObject({ reason: 'private-address' });
  });
});

describe('looking up names', () => {
  const found = [{ address: '1.1.1.1', family: 4 }];

  it('lets dead names wait for each other, but nobody who is known', async () => {
    const asked: string[] = [];
    const resolver = patientResolver((host) => {
      asked.push(host);
      return host.startsWith('dead') ? new Promise(() => {}) : Promise.resolve(found);
    });
    await resolver('good.example');
    await new Promise(setImmediate);
    void resolver('dead1.example');
    void resolver('dead1.example');
    void resolver('dead2.example');
    void resolver('dead3.example');
    expect(await resolver('good.example')).toBe(found);
    expect(asked).toEqual(['good.example', 'dead1.example', 'dead2.example', 'good.example']);
  });

  it('remembers for a minute that a name does not exist, and gives its place to the next', async () => {
    vi.useFakeTimers();
    try {
      const lookup = vi.fn(async (host: string) => {
        if (host === 'gone.example') throw new Error('ENOTFOUND');
        return found;
      });
      const resolver = patientResolver(lookup, 1);
      const [gone, next] = [resolver('gone.example'), resolver('next.example')];
      await expect(gone).rejects.toThrow('ENOTFOUND');
      expect(await next).toBe(found);
      await expect(resolver('gone.example')).rejects.toThrow('ENOTFOUND');
      expect(lookup).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(61_000);
      await expect(resolver('gone.example')).rejects.toThrow('ENOTFOUND');
      expect(lookup).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

const answer = (status: number, headers: Record<string, string> = {}, body: string | Buffer = '') =>
  Object.assign(Readable.from([Buffer.from(body)]), {
    statusCode: status,
    headers
  }) as unknown as IncomingMessage;
const everywhere = async () => [{ address: '1.1.1.1', family: 4 }];

describe('requests', () => {
  beforeEach(resetLimits);

  it.each([
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://[::ffff:169.254.169.254]/latest/meta-data/',
    '//localhost/admin'
  ])('checks a redirect to %s', async (location) => {
    const transport = vi.fn<Transport>(async () => answer(302, { location }));
    await expect(createFetcher(transport, everywhere)('https://example.com/')).rejects.toMatchObject({
      reason: 'private-address'
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('refuses redirects to other protocols and ports', async () => {
    for (const location of ['file:///etc/passwd', 'https://example.com:6379/'])
      await expect(
        createFetcher(async () => answer(302, { location }), everywhere)('https://example.com/')
      ).rejects.toMatchObject({ reason: 'invalid-url' });
  });

  it('resolves every hop again', async () => {
    const resolver = async (host: string) => [
      { address: host === 'inside.example' ? '192.168.0.7' : '1.1.1.1', family: 4 }
    ];
    const transport = vi.fn<Transport>(async () => answer(301, { location: 'https://inside.example/' }));
    await expect(createFetcher(transport, resolver)('https://example.com/')).rejects.toMatchObject({
      reason: 'private-address'
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('follows good redirects but leaves credentials behind', async () => {
    const transport = vi.fn<Transport>(async (url) =>
      url.host === 'example.com'
        ? answer(302, { location: 'https://other.example/x' })
        : answer(200, {}, 'ok')
    );
    const response = await createFetcher(transport, everywhere)('https://example.com/#part', {
      headers: { authorization: 'Bearer secret' }
    });
    expect(response.text()).toBe('ok');
    expect(response.url).toBe('https://other.example/x#part');
    expect(transport.mock.calls[0][1].headers).toEqual({ authorization: 'Bearer secret' });
    expect(transport.mock.calls[1][1].headers).toBeUndefined();
  });

  it('gives up on redirect loops', async () => {
    const transport = vi.fn<Transport>(async () => answer(302, { location: 'https://example.com/' }));
    await expect(createFetcher(transport, everywhere)('https://example.com/')).rejects.toMatchObject({
      reason: 'redirects'
    });
    expect(transport).toHaveBeenCalledTimes(6);
  });

  it('cuts off bodies after unpacking them, and never passes cookies on', async () => {
    const bomb = gzipSync(Buffer.alloc(2_000_000, 'a'));
    const fetcher = createFetcher(
      async () => answer(200, { 'content-encoding': 'gzip', 'set-cookie': 'id=1' }, bomb),
      everywhere
    );
    const response = await fetcher('https://example.com/', { maxBytes: 1000 });
    expect(response.body.length).toBe(1000);
    expect(response.truncated).toBe(true);
    expect(response.headers).not.toHaveProperty('set-cookie');
    await expect(fetcher('https://example.com/', { maxBytes: 1000, strictSize: true })).rejects.toMatchObject(
      {
        reason: 'unreadable'
      }
    );
  });

  it('stops waiting', async () => {
    const never = Object.assign(new Readable({ read() {} }), { statusCode: 200, headers: {} });
    const fetcher = createFetcher(async () => never as unknown as IncomingMessage, everywhere);
    await expect(fetcher('https://example.com/', { timeoutMs: 40 })).rejects.toMatchObject({
      reason: 'timeout'
    });
  });

  it('does not wait for a name that takes too long either', async () => {
    const fetcher = createFetcher(
      async () => answer(200),
      () => new Promise(() => {})
    );
    await expect(fetcher('https://slow.example/', { timeoutMs: 40 })).rejects.toMatchObject({
      reason: 'timeout'
    });
  });

  it('asks for permission again where a redirect leads', async () => {
    const transport = vi.fn<Transport>(async () => answer(302, { location: 'https://other.example/closed' }));
    const permit = async (url: URL) => {
      if (url.pathname === '/closed') throw new MirrorError('status', 'No', 403);
    };
    await expect(
      createFetcher(transport, everywhere)('https://example.com/go', { permit })
    ).rejects.toMatchObject({ status: 403 });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('leaves a host alone after a 429', async () => {
    const transport = vi.fn<Transport>(async () => answer(429, { 'retry-after': '120' }));
    const fetcher = createFetcher(transport, everywhere);
    expect((await fetcher('https://busy.example/')).status).toBe(429);
    await expect(fetcher('https://busy.example/')).rejects.toMatchObject({ reason: 'busy' });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('identifies itself without personal data', () => expect(USER_AGENT).toBe('Mirrorworld/1.0'));

  it('reads other charsets', () => {
    expect(decodeText(Buffer.from([0x63, 0x61, 0x66, 0xe9]), 'text/html; charset=iso-8859-1')).toBe('café');
    expect(decodeText(Buffer.from('caf\u00e9'), 'text/html; charset=made-up')).toBe('café');
  });
});

describe('limits', () => {
  beforeEach(resetLimits);

  it('allows a burst, then queues, then refuses', async () => {
    const now = Date.now();
    for (let i = 0; i < 3; i++) await takeTurn('trends.google.com', now);
    await expect(takeTurn('trends.google.com', now)).rejects.toMatchObject({ reason: 'busy' });
    await takeTurn('trends.google.com', now + 6000);
  });

  it('counts made-up subdomains together, but not two companies below one ending', async () => {
    const now = Date.now();
    const flood = Array.from({ length: 80 }, (_, i) => takeTurn(`a${i}.victim.co.uk`, now - 60_000));
    const refused = (await Promise.allSettled(flood)).filter(({ status }) => status === 'rejected');
    expect(refused.length).toBeGreaterThan(10);
    await takeTurn('www.other.co.uk', now - 60_000);
  });

  it('does not forget who asked to be left alone when many others are visited', async () => {
    const now = Date.now();
    backOff('tired.example', '600', now);
    for (let i = 0; i < 1500; i++)
      await takeTurn(`www.site-${i}.example.org`.replace('example', `e${i}`), now);
    await expect(takeTurn('tired.example', now + 1000)).rejects.toMatchObject({ reason: 'busy' });
  });

  it('understands both forms of Retry-After and caps them at an hour', async () => {
    const now = Date.UTC(2026, 0, 1);
    backOff('a.example', new Date(now + 30_000).toUTCString(), now);
    await expect(takeTurn('a.example', now + 29_000)).rejects.toMatchObject({ reason: 'busy' });
    await takeTurn('a.example', now + 31_000);
    backOff('b.example', '999999', now);
    await takeTurn('b.example', now + 3_600_001);
  });

  it('evicts the least recently used entry and keeps expired ones readable', () => {
    const cache = new Lru<string>(2);
    cache.set('a', '1', 1000);
    cache.set('b', '2', 1000);
    cache.get('a');
    cache.set('c', '3', -1);
    expect([cache.get('a'), cache.get('b'), cache.get('c'), cache.stale('c')]).toEqual([
      '1',
      undefined,
      undefined,
      '3'
    ]);
    const heavy = new Lru<string>(10, 5);
    heavy.set('a', 'x', 1000, 4);
    heavy.set('b', 'y', 1000, 4);
    expect(heavy.size).toBe(1);
  });
});

describe('robots.txt', () => {
  const file = `User-agent: *
Disallow: /private
Allow: /private/open
Disallow: /*.pdf$

User-agent: mirrorworld # us
User-agent: otherbot
Disallow: /only-for-us`;

  it('uses the group that names us, otherwise the general one', () => {
    expect(robotsAllow(parseRobots(file), '/only-for-us/x')).toBe(false);
    expect(robotsAllow(parseRobots(file), '/private')).toBe(true);
    const others = parseRobots(file, 'somebody');
    expect(robotsAllow(others, '/private/x')).toBe(false);
    expect(robotsAllow(others, '/private/open/x')).toBe(true);
    expect(robotsAllow(others, '/a/b.pdf')).toBe(false);
    expect(robotsAllow(others, '/a/b.pdf?x')).toBe(true);
    expect(robotsAllow([], '/')).toBe(true);
  });

  it('matches wildcards without backtracking', () => {
    expect(matchesRule('/a*b*c$', '/a-b-b-c')).toBe(true);
    expect(matchesRule('/a*bc$', '/abc')).toBe(true);
    expect(matchesRule('/ab*bc$', '/abc')).toBe(false);
    expect(matchesRule('/a$', '/ab')).toBe(false);
    const started = performance.now();
    expect(matchesRule(`/${'*a'.repeat(140)}b`, `/${'a'.repeat(5000)}`)).toBe(false);
    expect(performance.now() - started).toBeLessThan(200);
  });
});
