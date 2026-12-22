import { createSlice } from '@/kernel/slice';
import { healed } from './traffic-math';
import type { Deployment, DnsRecord, DomainRecord, HostingProject, RuntimeLog } from '@/contracts/web';
import type { Cents, Id, Ms } from '@/contracts/common';

/** An older version of a DNS record that resolvers still hand out until `until`. */
export interface StaleRecord {
  record: DnsRecord;
  until: Ms;
}

/** Domains, DNS and hosting. Env values are the player's own and never leave the browser. */
export const web = createSlice(
  'web',
  () => ({
    domains: {} as Record<Id, DomainRecord>,
    stale: {} as Record<Id, StaleRecord[]>,
    projects: {} as Record<Id, HostingProject>,
    /** Environment as it was when a deployment was built. Changing a variable needs a new deployment. */
    deployedEnv: {} as Record<Id, Record<string, string>>,
    /** Domains that waited for their records have got them (`connectWaiting`). */
    connected: false
  }),
  {
    compact: (s) => ({
      ...s,
      projects: Object.fromEntries(
        Object.entries(s.projects).map(([id, project]) => [
          id,
          { ...project, deployments: project.deployments.map(trimLog) }
        ])
      )
    })
  }
);
const trimLog = (d: Deployment): Deployment => (d.log.length > 400 ? { ...d, log: d.log.slice(-400) } : d);

/** What public registration data said about real names, so typing an address twice asks once. */
export const registrations = createSlice(
  'web_rdap',
  () => ({
    names: {} as Record<
      string,
      {
        registered: boolean;
        registrar?: string;
        createdAt?: Ms;
        expiresAt?: Ms;
        /** Absent in what was saved before they were kept. */
        nameservers?: string[];
        at: Ms;
      }
    >
  }),
  {
    compact: (s) => ({
      names: Object.fromEntries(
        Object.entries(s.names)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 400)
      )
    })
  }
);

export const runtimeLogs = createSlice('web_logs', () => ({ byProject: {} as Record<Id, RuntimeLog[]> }), {
  compact: (s) => ({
    byProject: Object.fromEntries(Object.entries(s.byProject).map(([id, list]) => [id, list.slice(0, 500)]))
  })
});

export interface StoredCookie {
  name: string;
  value: string;
  path: string;
  expiresAt?: Ms;
  httpOnly?: boolean;
}

/** localStorage and cookies of the player's sites, per origin, as the player's own browser keeps them. */
export const siteStorage = createSlice('web_storage', () => ({
  local: {} as Record<string, Record<string, string>>,
  cookies: {} as Record<string, StoredCookie[]>
}));

/** Counts for one hour (or one day once older than two months). */
export interface TrafficBucket {
  visitors: number;
  pageviews: number;
  bounces: number;
  signups: number;
  /** Requests of machines that flood the site: answered, and stopped by what stands in front of it. */
  bots?: number;
  denied?: number;
  /** Stopped by a proxy before the host ever saw them. */
  filtered?: number;
  referrers: Record<string, number>;
  countries: Record<string, number>;
  pages: Record<string, number>;
}

/** A wave of people following a link: `visitors` in total, fading with time constant `tau`. */
export interface Burst {
  at: Ms;
  source: string;
  visitors: number;
  tau: Ms;
  /** The address they follow; they are lost when it does not answer. */
  host: string;
  /** What they had read or seen before they followed it. */
  why?: string;
  /** Not people: that many requests. */
  bots?: true;
  /** Paying customers who use what they bought: they are counted, and they do not buy it again. */
  customers?: true;
}

/** What a machine can tell about a deployment by opening it. */
export interface SiteFacts {
  deploymentId: Id;
  /** Changes when the visible page changes. */
  fingerprint: string;
  title: string;
  words: number;
  paths: string[];
  emails: string[];
  /** Prices of the player's own products found behind the site's buttons and functions. */
  priceIds: Id[];
  canSignUp: boolean;
  hasMessageField: boolean;
  /** The box and the button the page is for, when it is there to be used and not only to be read. */
  tool?: { path: string; label: string; button: string };
  errors: string[];
  /** Set after a visitor's submission went nowhere or was answered with an error. */
  formBroken?: string;
  /** Digest of the page for Claude to judge. */
  digest: string;
}

/** Visitors' opinion of a version of the page. */
export interface Judgement {
  fingerprint: string;
  at: Ms;
  /** 0..1 each */
  clarity: number;
  trust: number;
  design: number;
  usefulness: number;
  /** Of people who stay, how many would bother to sign up, enquire or buy. */
  desire: number;
  fairPriceCents: Cents;
  /** Google searches per month for what the page offers. */
  monthlySearches: number;
  /** One sentence on what visitors take away. */
  summary: string;
  /** What it looks like, for people who only read about it. */
  look?: string;
}

export interface SiteTraffic {
  settledUntil: Ms;
  /** When the player last looked at it. */
  ownAt?: Ms;
  /** First day the site answered: search engines start counting here. */
  liveSince?: Ms;
  bursts: Burst[];
  buckets: Record<number, TrafficBucket>;
  /** Posts on X that link here, and how many of their views were already turned into visits. */
  posts: Record<Id, { views: number; at: Ms }>;
  facts?: SiteFacts;
  judgement?: Judgement;
  /** When people used the site's own form, to keep that to a handful a day. */
  submittedAt: Ms[];
  /** What visitors have written, newest first, so that nobody asks the same again. */
  letters?: { at: Ms; text: string }[];
  launched?: boolean;
  /** What happened when one of the visitors used what the page is for. */
  trial?: {
    deploymentId: Id;
    at?: Ms;
    label: string;
    typed: string;
    button: string;
    saw: string;
    ok: boolean;
  };
}

type Traffic = { byProject: Record<Id, SiteTraffic> };
export const traffic = createSlice('web_traffic', (): Traffic => ({ byProject: {} }), {
  version: 2,
  migrate: (old) => {
    const { byProject } = old as Traffic;
    for (const site of Object.values(byProject))
      for (const [at, bucket] of Object.entries(site.buckets)) site.buckets[Number(at)] = healed(bucket);
    return { byProject };
  }
});
