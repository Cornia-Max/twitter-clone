import { useNow } from '@/kernel/clock';
import { trafficSlice, useProjects, web } from '../../../engine';
import { service } from '@/kernel/services';
import { weigh } from '../../vercel/engine/usage';
import { fullName } from './state';
import type { HostingProject, VisitBucket } from '@/contracts/web';
import type { Ms } from '@/contracts/common';
import type { Site } from './state';

export interface EdgePoint {
  at: Ms;
  visitors: number;
  requests: number;
  cached: number;
  bytes: number;
  cachedBytes: number;
  /** Requests that were stopped here. */
  mitigated: number;
}

/** Pages come from the origin every time, their files from the cache at the edge. */
export function atTheEdge(project: HostingProject, bucket: VisitBucket): EdgePoint {
  const { requests, transfer } = weigh(project, bucket);
  const cached = Math.max(0, requests - bucket.pageviews);
  return {
    at: bucket.at,
    visitors: bucket.visitors,
    requests,
    cached,
    bytes: transfer,
    cachedBytes: requests ? Math.round((transfer * cached) / requests) : 0,
    mitigated: bucket.filtered ?? 0
  };
}

const EMPTY = { visitors: 0, requests: 0, cached: 0, bytes: 0, cachedBytes: 0, mitigated: 0 };
const add = (a: EdgePoint, b: EdgePoint): EdgePoint => ({
  at: a.at,
  visitors: a.visitors + b.visitors,
  requests: a.requests + b.requests,
  cached: a.cached + b.cached,
  bytes: a.bytes + b.bytes,
  cachedBytes: a.cachedBytes + b.cachedBytes,
  mitigated: a.mitigated + b.mitigated
});

/** Projects whose visitors go through a proxied record of this site. */
export function projectsBehind(site: Site, projects: HostingProject[]): HostingProject[] {
  const proxied = site.records.filter((r) => r.proxied).map((r) => fullName(r.name, site.name));
  const covers = (host: string): boolean =>
    proxied.includes(host) || proxied.includes(`*.${host.slice(host.indexOf('.') + 1)}`);
  return projects.filter((p) => p.domains.some(({ name }) => covers(name)));
}

export function useEdgeTraffic(
  site: Site,
  windowMs: Ms,
  buckets: number
): { series: EdgePoint[]; totals: EdgePoint; countries: Record<string, number> } {
  const now = useNow(60_000);
  const projects = projectsBehind(site, useProjects());
  trafficSlice.use((s) => ({ all: s.byProject }));
  web.use((s) => ({ domains: s.domains }));
  const from = now - windowMs;
  const step = windowMs / buckets;
  const series = Array.from({ length: buckets }, (_, i): EdgePoint => ({ at: from + i * step, ...EMPTY }));
  const countries: Record<string, number> = {};
  if (site.status === 'active' && site.activatedAt !== undefined)
    for (const project of projects)
      for (const [i, bucket] of service('web').traffic(project.id, { from, to: now, buckets }).entries()) {
        // Nothing went through us before the nameservers changed.
        if (bucket.at + step <= site.activatedAt) continue;
        series[i] = add(series[i], atTheEdge(project, bucket));
        for (const [code, n] of Object.entries(bucket.countries ?? {}))
          countries[code] = (countries[code] ?? 0) + n;
      }
  return { series, totals: series.reduce(add, { at: from, ...EMPTY }), countries };
}
