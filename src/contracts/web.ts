import type { Cents, Id, Ms, Unsubscribe } from './common';
import type { PaySource } from './money';
import type { BillingPrice, Buyer } from './billing';
import type { SiteManifest } from './module';

/** A request on the simulated internet: from the player's site, curl, python-requests or a simulated visitor. */
export interface SimRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  /** 'base64' when `body` carries binary data (uploads). */
  encoding?: 'utf8' | 'base64';
  /** 'function' is the player's own server-side code (api/*.js). */
  origin: 'site' | 'terminal' | 'python' | 'visitor' | 'app' | 'function';
  /** The world looks for itself, nobody visits: leaves nothing in the logs. */
  quiet?: boolean;
}

export interface SimResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  /** 'base64' when `body` carries binary data (images, fonts, archives). */
  encoding?: 'utf8' | 'base64';
  /** Present for streaming (SSE) responses; `body` is then the concatenation once finished. */
  stream?: AsyncIterable<string>;
}

/**
 * What `NetService.fetch` rejects with when there is no HTTP answer at all. The message reads like Node's
 * ('getaddrinfo ENOTFOUND api.example.com').
 */
export interface NetFailure extends Error {
  code:
    | 'ENOTFOUND'
    | 'ECONNREFUSED'
    | 'ETIMEDOUT'
    | 'EPROTO'
    | 'CERT_HAS_EXPIRED'
    | 'ERR_INVALID_URL'
    | 'ERR_INTERNET_DISCONNECTED'
    /** A real file too large to bring into the browser. */
    | 'EFBIG';
  host: string;
}

/** The network everything in the world talks through. */
export interface NetService {
  /**
   * Serve a host ('api.stripe.com', or '*.proxy.runpod.net' for wildcards). Later registrations for the same host win.
   * Redirects are returned, not followed.
   */
  handle(host: string, handler: (req: SimRequest) => Promise<SimResponse>): Unsubscribe;
  /**
   * Simulated hosts are answered in-world; other GETs fall through to the real web via the mirror proxy. The real web
   * is read-only: any other method is answered with 405. Rejects with a `NetFailure` when nothing answers.
   */
  fetch(req: Partial<SimRequest> & { url: string }): Promise<SimResponse>;
  /** `ping`/`dig`/status pages. */
  isUp(host: string): boolean;
}

/**
 * - `deployment`  render the `deploymentView` service. `projectId` is '' for hosts without a project behind them: another
 *                 module's `net.handle` host, or Vercel's own 404 page.
 * - `offline`     no page at all. `reason` is Chrome's error name: ERR_INTERNET_DISCONNECTED, ERR_SSL_PROTOCOL_ERROR
 *                 (certificate not issued yet), ERR_CONNECTION_REFUSED, ERR_CONNECTION_TIMED_OUT, or NET::ERR_CERT_* when the
 *                 certificate is wrong and the visitor can still go on.
 */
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
  /** Registry lock against transfers. On by default, like everywhere. */
  locked?: boolean;
  /** New nameservers take effect here; until then the previous ones answer. */
  nameserversLiveAt?: Ms;
  previousNameservers?: string[];
  /** Set once the domain can no longer be saved by an ordinary renewal, or belongs to nobody again. */
  releasedAt?: Ms;
}

/** Where a domain is in its life, derived from `expiresAt`. */
export type DomainStage = 'active' | 'expired' | 'redemption' | 'released';

/** What a domain registration check found. Prices are per year. */
export interface DomainQuote {
  name: string;
  available: boolean;
  premium: boolean;
  priceCents: Cents;
  renewalCents: Cents;
  /** .ai sells two years at a time. */
  minYears: number;
  reason?: string;
  /** The registry gave no answer, so nobody knows whether the name is free. */
  unknown?: true;
  /** It belongs to somebody else, who can be asked for it. */
  taken?: true;
  /** First registration of a taken name. */
  createdAt?: Ms;
  /** Its owner offers it on a marketplace, at a fixed price or, without one, for offers only. */
  sale?: { market: string; priceCents: Cents | null };
}

/** Whether a domain on a project works, and the DNS records its owner still has to set. */
export interface DomainConfig {
  name: string;
  status: 'valid' | 'invalid' | 'issuing_certificate';
  /** What the registrar's zone must contain. */
  expected: { type: 'A' | 'CNAME'; name: string; value: string }[];
  /** What public DNS answers right now. */
  found: { type: string; value: string }[];
  /** A correct record exists but has not propagated: when it will. */
  liveAt?: Ms;
  redirect?: string;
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
  target?: 'production' | 'preview';
  /** Its own permanent address: 'my-site-k3x9dq2f1-alex.vercel.app'. */
  host?: string;
  branch?: string;
  /** Who made it, when that was not the player. */
  by?: string;
  /** vfs volume with the source exactly as it was uploaded. */
  sourceVolume?: string;
  /** What was built: number of files and total size, function routes. */
  output?: { files: number; bytes: number; functions: string[] };
  /** One line, when the build failed. */
  error?: string;
}

/** One line of a project's runtime log: function invocations, console output, browser errors of the live site. */
export interface RuntimeLog {
  id: Id;
  at: Ms;
  level: 'info' | 'warning' | 'error';
  /** What one request printed, and its answer, belong together. */
  requestId?: string;
  source: 'function' | 'edge' | 'browser';
  method?: string;
  path: string;
  status?: number;
  durationMs?: number;
  message: string;
  deploymentId: Id;
}

export type EnvTarget = 'production' | 'preview' | 'development';

export interface HostingProject {
  id: Id;
  name: string;
  /** Hosted somewhere else than on Vercel: files on a shared server, changed there and not through `deploy`. */
  provider?: 'namecheap';
  /** vfs volume with the editable source. */
  volume: string;
  root: string;
  /** '<name>.vercel.app' */
  defaultHost: string;
  domains: { name: string; verified: boolean; addedAt: Ms; redirect?: string }[];
  /** Newest first. */
  deployments: Deployment[];
  /** The deployment production domains point at. */
  productionId?: Id;
  /** Production went back to an older deployment: new ones stay off the domains until that is undone. */
  rolledBack?: true;
  env: Record<string, string>;
  /** Where the other environments differ from `env`: another value, or null for a variable they do not get. */
  envBy?: Partial<Record<Exclude<EnvTarget, 'production'>, Record<string, string | null>>>;
  createdAt: Ms;
  framework: string;
}

export interface VisitBucket {
  at: Ms;
  visitors: number;
  pageviews: number;
  signups: number;
  referrers: Record<string, number>;
  /** ISO country code to visitors. */
  countries?: Record<string, number>;
  pages?: Record<string, number>;
  /** Visitors who left without a second page or action. */
  bounces?: number;
  /** Requests of machines that flood the site: answered by it, and stopped by what stands in front of it. */
  bots?: number;
  denied?: number;
  /** Stopped by a proxy before the host ever saw them. */
  filtered?: number;
}

/** Props of the component provided as service 'deploymentView'. */
export interface DeploymentViewProps {
  projectId: Id;
  /** Full address being shown, including path, query and hash. */
  url: string;
  /** The page navigated (link, form, history API) to an absolute URL. */
  onNavigate: (url: string, opts?: { replace?: boolean }) => void;
  onTitle?: (title: string) => void;
  /** The page called history.back(), forward() or go(n): move the tab's history. */
  onGo?: (delta: number) => void;
}

export interface WebService {
  /** What Chrome shows for an address, from what is known right now. Unknown real hosts are 'external'. */
  resolve(url: string): Resolution;
  /** Same, but waits for the registration check, so names that exist nowhere come back as 'nxdomain'. */
  lookup(url: string): Promise<Resolution>;
  /** What stands on the front page of a site of the player as a visitor sees it, in words. Null for all others. */
  read(url: string): Promise<string | null>;
  /** Real-world registration data (RDAP) combined with domains owned in this world. */
  checkDomain(name: string, registrar?: string): Promise<DomainQuote>;
  domains(): DomainRecord[];
  domainStage(domain: DomainRecord): DomainStage;
  /**
   * With `source` the registration is charged here (throws with the bank's message when declined) and renewals are set
   * up on it. Without `source` the caller has already taken the money, and auto-renew stays off.
   */
  registerDomain(
    name: string,
    opts: { registrar: string; years: number; autoRenew: boolean; privacy: boolean; source?: PaySource }
  ): Promise<DomainRecord>;
  /** Renews now; after the grace period the registry's redemption fee is added. */
  renewDomain(domainId: Id, years: number, source: PaySource): { ok: boolean; message?: string };
  /**
   * Turning auto-renew on without a `source` uses what paid for the last renewals; it is refused when there is nothing
   * to charge.
   */
  updateDomain(
    domainId: Id,
    patch: Partial<Pick<DomainRecord, 'autoRenew' | 'privacy' | 'locked'>>,
    source?: PaySource
  ): { ok: boolean; message?: string };
  setDns(domainId: Id, record: Omit<DnsRecord, 'id' | 'liveAt'> & { id?: Id }): void;
  removeDns(domainId: Id, recordId: Id): void;
  setNameservers(domainId: Id, nameservers: string[]): void;
  /** Public DNS, as `dig` sees it right now: propagated records only. */
  dig(host: string, type: DnsRecord['type']): { name: string; type: string; value: string; ttl: number }[];
  /** The name of the player's team at Vercel as it stands in its addresses, or null without an account. */
  vercelTeam?(): string | null;
  /** Opens a site in spite of its certificate from now on, as "Proceed" on Chrome's warning does. */
  proceedTo?(host: string): void;
  /** True when mail to addresses at this host can be delivered (a live MX record on a domain the player owns). */
  acceptsMail(host: string): boolean;
  /** Why a mailbox on an own domain gets and sends no mail now, or null. */
  mailTrouble?(address: string): string | null;
  /** Whether other mail servers take mail from this address for genuine: SPF or DKIM of its domain are visible. */
  mailTrusted?(address: string): boolean;
  projects(): HostingProject[];
  project(id: Id): HostingProject | undefined;
  createProject(input: { name: string; volume: string; root?: string; framework?: string }): HostingProject;
  updateProject(
    projectId: Id,
    patch: Partial<Pick<HostingProject, 'name' | 'root' | 'volume' | 'framework' | 'env' | 'envBy'>>
  ): void;
  /** The variables of one environment, as its next deployment gets them (or `vercel env pull`, for development). */
  envOf(projectId: Id, target: EnvTarget): Record<string, string>;
  /** Sets a variable in some environments (all without `targets`), or removes it there without a `value`. */
  setEnv(projectId: Id, change: { key: string; value?: string; targets?: EnvTarget[] }): void;
  removeProject(projectId: Id): Promise<void>;
  /** Resolves when the build has finished, successfully or not. Follow `project(id).deployments[0].log` meanwhile. */
  deploy(
    projectId: Id,
    message: string,
    opts?: {
      target?: 'production' | 'preview';
      commit?: string;
      branch?: string;
      redeployOf?: Id;
      /** What to deploy instead of the project's folder as it is now, by path from the top of the repository. */
      files?: Map<string, Uint8Array>;
      /** Who did it, when it was not the player. */
      by?: string;
    }
  ): Promise<Deployment>;
  cancelDeployment(projectId: Id, deploymentId: Id): void;
  /** Instant rollback, or promoting a preview: points production at an existing ready deployment. */
  promote(projectId: Id, deploymentId: Id): void;
  addDomain(projectId: Id, domain: string, redirect?: string): void;
  removeDomain(projectId: Id, domain: string): void;
  domainConfig(projectId: Id, domain: string): DomainConfig;
  traffic(projectId: Id, range: { from: Ms; to: Ms; buckets: number }): VisitBucket[];
  runtimeLogs(projectId: Id): RuntimeLog[];
  /**
   * People who will follow a link over time: ads, newsletters, a mention somewhere. Ignored when the URL is not one of
   * the player's sites. `why`: what they had read or seen when they did, for what they write to the player. `bots`: no
   * people but that many requests of machines.
   */
  sendVisitors(
    url: string,
    burst: { source: string; visitors: number; overMs: Ms; at?: Ms; why?: string; bots?: boolean }
  ): void;
  /**
   * What can really be bought on a site: somebody presses its buttons out of sight until they stand in front of a payment
   * page, and leaves again. `problem` is what they ran into instead. Null: the site has nothing to do with payments, or
   * cannot be opened now.
   */
  tills(projectId: Id): Promise<{ deploymentId: Id; list: Till[]; problem?: string } | null>;
  /** Somebody buys there, through the player's own code. */
  buyAt(projectId: Id, till: Till, buyer: Buyer, at: Ms): Promise<Purchase | null>;
}

/** How a buyer gets from the site to the payment: an address for all, a request the page makes, or on foot. */
export type TillWay =
  | { kind: 'link'; url: string }
  | { kind: 'request'; request: Partial<SimRequest> & { url: string } }
  | { kind: 'walk'; card?: boolean };

/** Something that can be bought on a site of the player's. */
export interface Till {
  /** The button that leads there. */
  label: string;
  /** What the payment page calls it. */
  name: string;
  priceId?: Id;
  amountCents: Cents;
  interval: BillingPrice['interval'];
  /** The page with the button, and which one it is there. */
  from: string;
  nth: number;
  way: TillWay;
}

export interface Purchase {
  /** 0 when it did not come to a sale. */
  amountCents: Cents;
  problem?: string;
  /** The payment behind a form on the page itself. */
  intent?: Id;
  /** Text of the page the buyer comes back to. */
  after?: string;
  /** Whose fault that was: the site's code, or the buyer's card. */
  fault?: 'site' | 'card';
}
