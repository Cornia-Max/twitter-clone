import type { Cents, Id, Ms, Unsubscribe } from './common';

/** A way in that is really there. `threats` finds them by looking at the player's things the way an outsider would. */
export type OpeningKind =
  | 'leaked_key'
  | 'open_ssh'
  | 'open_notebook'
  | 'open_data'
  | 'no_second_factor'
  | 'domain_lapsing'
  | 'unlimited_cards'
  | 'unshielded_site'
  | 'former_access'
  | 'careless_staff'
  | 'public_address';

export interface Opening {
  /** Stays the same while it is there: 'open_ssh:<machine>'. */
  id: Id;
  kind: OpeningKind;
  /** What is open: a machine, an address, an account, a person. */
  what: string;
  /** Where an outsider sees it, in a few words. */
  where: string;
  since: Ms;
  /** What it would be worth to somebody, 0..1. */
  worth: number;
  /** What it is about: machine, project, account, domain or employee id. */
  ref: string;
  /** What closes it, in one sentence. */
  remedy: string;
  /** `open_data`: how much there is, and what makes it somebody's data. */
  records?: number;
  fields?: string[];
}

export type IncidentKind =
  | 'key_misuse'
  | 'miner'
  | 'data_theft'
  | 'defacement'
  | 'flood'
  | 'card_testing'
  | 'takeover'
  | 'fraud'
  | 'insider'
  | 'lost_domain';

/** Something somebody did to the player. */
export interface Incident {
  id: Id;
  kind: IncidentKind;
  /** The way in that was used, as it was then. */
  opening?: Pick<Opening, 'id' | 'kind' | 'what' | 'where'>;
  /** Machine, project, account or domain it happens on. */
  ref: string;
  /** What it hits, for people: 'trainer-1', 'acme.dev'. */
  target: string;
  startedAt: Ms;
  /** `active`: going on. `held`: nothing runs any more, but they still have something. `over`: finished. */
  status: 'active' | 'held' | 'over';
  endedAt?: Ms;
  /** Why it stopped, in one sentence. */
  end?: string;
  /** Money it has cost the player so far, and the most it can. */
  lossCents: Cents;
  capCents: Cents;
  /** What was copied. */
  taken?: { records: number; what: string; leakedAt?: Ms };
  demand?: { cents: Cents; dueAt: Ms; payTo: string; paidCents: Cents };
  /** What a careful look at logs and bills would show, oldest first. */
  trace: { at: Ms; text: string }[];
}

/** What stands in front of a website. */
export interface Shield {
  /** Traffic goes through a proxy that filters it (Cloudflare and the like). */
  proxy?: boolean;
  /** Requests per visitor are limited; protects forms and card payments as well. */
  rateLimit?: boolean;
  /** Every visitor is checked before the page loads, until then. */
  challengeUntil?: Ms;
}

/**
 * Whoever issues keys in this world lets `threats` find out what a leaked one is good for. Nothing else is ever tried:
 * a key nobody in this world has issued may be a real one.
 */
export interface KeyIssuer {
  id: string;
  /** 'Hugging Face' */
  name: string;
  /** Cheap test of the shape. Decides whether `check` is asked at all. */
  looksLike: RegExp;
  /** Null when it is unknown, revoked or expired. `can` says what somebody could do with it. */
  check(secret: string): Promise<{ label: string; can: ('read' | 'write' | 'spend')[] } | null>;
  /** Withdraws it on behalf of the owner. False when that did not work. */
  revoke?(secret: string): boolean | Promise<boolean>;
}

/** Payment attempts that were made with stolen cards on the player's checkout. */
export interface CheckoutGuard {
  failedAttempts(input: { count: number; amountCents: Cents; at: Ms }): void;
}

export interface SecurityService {
  /** What is open right now. Looks again when something has changed since the last time. */
  posture(): Promise<Opening[]>;
  /** The same without looking again. */
  known(): Opening[];
  /** What happened, newest first. Only show the player what they could have found out: `noticed`. */
  incidents(): (Incident & { noticed: boolean })[];
  /**
   * Closes an opening for real, as somebody with access to the player's things would. `ok` false says why only the
   * player can do it.
   */
  secure(openingId: Id): Promise<{ ok: boolean; text: string }>;
  shieldOf(host: string): Shield;
  /** What a proxy's dashboard switches. */
  setShield(host: string, patch: Shield): void;
  /** Something fake or hostile is reported to whoever hosts it, or a crime to the police. They look at it in their time. */
  report(input: { about: string; host?: string; incidentId?: Id }): void;
  issuer(issuer: KeyIssuer): Unsubscribe;
  checkout(guard: CheckoutGuard): Unsubscribe;
}

declare module '@/kernel/services' {
  interface Services {
    security: SecurityService;
  }
}

declare module '@/kernel/bus' {
  interface WorldEvents {
    'security.incident': { incident: Incident; event: 'started' | 'changed' | 'ended' };
  }
}
