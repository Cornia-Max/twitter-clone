import { describe, expect, it } from 'vitest';
import { recordProblem } from '../../shared/records';
import { atTheEdge } from './analytics';
import { fromBind, toBind } from './bind';
import { shortName } from './state';
import type { HostingProject } from '@/contracts/web';
import type { Site } from './state';

const base = { proxied: false, ttl: 1, comment: '', editedAt: 0 };
const site = {
  id: 'zone_1',
  name: 'example.com',
  records: [
    { ...base, id: '1', type: 'A', name: '@', content: '76.76.21.21', proxied: true },
    { ...base, id: '2', type: 'CNAME', name: 'www', content: 'cname.vercel-dns.com', ttl: 300 },
    { ...base, id: '3', type: 'MX', name: '@', content: 'mx.example.net', priority: 5 },
    { ...base, id: '4', type: 'TXT', name: '_dmarc', content: 'v=DMARC1; p=none; rua="x"' }
  ]
} as unknown as Site;

describe('BIND files', () => {
  it('reads what it wrote', () => {
    const { records, skipped } = fromBind(toBind(site, new Date(0)), 'example.com', false);
    expect(skipped).toBe(0);
    const plain = (r: {
      type: string;
      name: string;
      content: string;
      ttl: number;
      priority?: number;
    }): unknown[] => [r.type, r.name, r.content, r.ttl, r.priority];
    const sorted = (list: unknown[][]): string[] => list.map((r) => JSON.stringify(r)).sort();
    expect(sorted(records.map(plain))).toEqual(sorted(site.records.map(plain)));
  });

  it('understands $ORIGIN, relative names, repeated owners and skips foreign or unknown lines', () => {
    const { records, skipped } = fromBind(
      `$ORIGIN example.com.
$TTL 3600
@  IN SOA ns1 admin ( 1 2 3 4 5 )
@  IN NS ns1.other.net.
app 60 IN A 1.2.3.4 ; the app
    IN AAAA 2001:db8::1
blog IN CNAME app
x.other.org. IN A 1.1.1.1
@ IN CAA 0 issue "letsencrypt.org"`,
      'example.com',
      true
    );
    expect(records.map((r) => [r.type, r.name, r.content, r.ttl, r.proxied])).toEqual([
      ['A', 'app', '1.2.3.4', 60, true],
      ['AAAA', 'app', '2001:db8::1', 3600, true],
      ['CNAME', 'blog', 'app.example.com', 3600, true]
    ]);
    expect(skipped).toBe(2);
  });
});

describe('records', () => {
  const zone = {
    name: 'example.com',
    dns: [
      { id: 'a', type: 'A' as const, name: 'app', value: '1.2.3.4', ttl: 300, liveAt: 0 },
      { id: 'b', type: 'CNAME' as const, name: 'www', value: 'x.example.net', ttl: 300, liveAt: 0 }
    ]
  };
  it('shortens names', () => {
    expect([shortName('WWW.example.com.', 'example.com'), shortName('example.com', 'example.com')]).toEqual([
      'www',
      '@'
    ]);
  });
  it.each([
    [{ type: 'A', name: '@', value: '300.1.1.1' }, /IPv4/],
    [{ type: 'AAAA', name: '@', value: '1.2.3.4' }, /IPv6/],
    [{ type: 'CNAME', name: 'app', value: 'x.example.net' }, /already an? A record/],
    [{ type: 'TXT', name: 'www', value: 'hello' }, /already a CNAME/],
    [{ type: 'A', name: 'app.example.com', value: '1.2.3.4' }, /already exists/]
  ] as const)('refuses %o', (input, message) => {
    expect(recordProblem(input, zone)).toMatch(message);
  });
  it('accepts a second address and an edit of itself', () => {
    expect(recordProblem({ type: 'A', name: 'app', value: '1.2.3.5' }, zone)).toBeNull();
    expect(recordProblem({ id: 'b', type: 'CNAME', name: 'www', value: 'y.example.net' }, zone)).toBeNull();
  });
});

describe('analytics', () => {
  it('serves files from the cache and pages from the origin', () => {
    const project = { deployments: [{ id: 'd', output: { files: 10, bytes: 10_000 } }], productionId: 'd' };
    expect(
      atTheEdge(project as unknown as HostingProject, {
        at: 0,
        visitors: 10,
        pageviews: 15,
        signups: 0,
        referrers: {}
      })
    ).toMatchObject({ requests: 110, cached: 95, bytes: 110_000, cachedBytes: 95_000 });
  });
});
