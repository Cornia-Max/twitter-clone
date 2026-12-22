import type { Cents, Id, Ms, Unsubscribe } from './common';
import type { SiteManifest } from './module';

/** A request on the simulated internet: from the player's site, curl, python-requests or a simulated visitor. */
export interface SimRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  origin: 'site' | 'terminal' | 'python' | 'visitor' | 'app';
}

export interface SimResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  /** Present for streaming (SSE) responses; `body` is then the concatenation once finished. */
  stream?: AsyncIterable<string>;
}

/** The network everything in the world talks through. */
export interface NetService {
  /** Serve a host. Later registrations for the same host win. */
  handle(host: string, handler: (req: SimRequest) => Promise<SimResponse>): Unsubscribe;
  /** Simulated hosts are answered in-world; other GETs fall through to the real web via the mirror proxy. */
  fetch(req: Partial<SimRequest> & { url: string }): Promise<SimResponse>;
  /** `ping`/`dig`/status pages. */
  isUp(host: string): boolean;
}

export type Resolution =
  | { kind: 'site'; moduleId: string; site: SiteManifest; url: string }
  | { kind: 'deployment'; projectId: Id; url: string }
  | { kind: 'parked'; domain: string; url: string }
  | { kind: 'external'; url: string }
  | { kind: 'nxdomain'; host: string }
  | { kind: 'offline'; host: string; reason: string };

export interface DnsRecord {
  id: Id;
  type: 'A' | 'AAAA' | 'CNAME' | 'TXT' | 'MX' | 'NS';
  name: string;
  value: string;
  ttl: number;
  /** Records take time to propagate, like real DNS. */
  liveAt: Ms;
}

export interface DomainRecord {
  id: Id;
  name: string;
  registrar: string;
  registeredAt: Ms;
  expiresAt: Ms;
  autoRenew: boolean;
  privacy: boolean;
  nameservers: string[];
  dns: DnsRecord[];
  renewalCents: Cents;
  subscriptionId?: Id;
}

export interface Deployment {
  id: Id;
  createdAt: Ms;
  readyAt?: Ms;
  status: 'queued' | 'building' | 'ready' | 'error' | 'superseded';
  commit?: string;
  message: string;
  log: { at: Ms; line: string }[];
  /** vfs volume holding the immutable snapshot served to visitors. */
  volume: string;
}

export interface HostingProject {
  id: Id;
  name: string;
  /** vfs volume with the editable source. */
  volume: string;
  root: string;
  /** '<name>.vercel.app' */
  defaultHost: string;
  domains: { name: string; verified: boolean; addedAt: Ms }[];
  deployments: Deployment[];
  env: Record<string, string>;
  createdAt: Ms;
  framework: string;
}

export interface VisitBucket {
  at: Ms;
  visitors: number;
  pageviews: number;
  signups: number;
  referrers: Record<string, number>;
}

/** Props of the component provided as service 'deploymentView'. */
export interface DeploymentViewProps {
  projectId: Id;
  /** Full address being shown, including path, query and hash. */
  url: string;
  /** The page navigated (link, form, history API) to an absolute URL. */
  onNavigate: (url: string, opts?: { replace?: boolean }) => void;
  onTitle?: (title: string) => void;
}

export interface WebService {
  resolve(url: string): Resolution;
  /** Real-world registration data (RDAP) combined with domains owned in this world. */
  checkDomain(name: string): Promise<{
    name: string;
    available: boolean;
    premium: boolean;
    priceCents: Cents;
    renewalCents: Cents;
    reason?: string;
  }>;
  domains(): DomainRecord[];
  registerDomain(
    name: string,
    opts: { registrar: string; years: number; autoRenew: boolean; privacy: boolean }
  ): Promise<DomainRecord>;
  setDns(domainId: Id, record: Omit<DnsRecord, 'id' | 'liveAt'> & { id?: Id }): void;
  removeDns(domainId: Id, recordId: Id): void;
  setNameservers(domainId: Id, nameservers: string[]): void;
  projects(): HostingProject[];
  project(id: Id): HostingProject | undefined;
  createProject(input: { name: string; volume: string; root?: string; framework?: string }): HostingProject;
  deploy(projectId: Id, message: string): Promise<Deployment>;
  addDomain(projectId: Id, domain: string): void;
  removeDomain(projectId: Id, domain: string): void;
  traffic(projectId: Id, range: { from: Ms; to: Ms; buckets: number }): VisitBucket[];
}
