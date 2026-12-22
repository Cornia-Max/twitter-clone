import type { Cents, GeoPlace, Id, Ms } from './common';

export interface Player {
  firstName: string;
  lastName: string;
  /** ISO date */
  birthday: string;
  /** Simulated number in the reserved 555-01xx range. */
  phone: string;
  carrier: string;
  home: GeoPlace;
  avatarUrl?: string;
  /** Lock-screen PIN (simulated phone only). */
  pin?: string;
  startingCapitalCents: Cents;
  createdAt: Ms;
  setupComplete: boolean;
}

/** limited: works, with less. suspended: locked, can be appealed. banned: closed for good. */
export interface Restriction {
  kind: 'limited' | 'suspended' | 'banned';
  /** One sentence, as the service words it to the player. */
  reason: string;
  since: Ms;
  until?: Ms;
}

/** One login on one simulated service. */
export interface SimAccount {
  id: Id;
  /** 'google', 'x', 'discord', 'huggingface', 'stripe', 'runpod', 'amazon', ... (brand keys) */
  service: string;
  displayName: string;
  username?: string;
  email?: string;
  phone?: string;
  avatarUrl?: string;
  via: 'password' | 'google' | 'linkedin' | 'phone' | 'system';
  /** Salted hash; the plain password is never stored and never leaves the browser. */
  passwordHash?: string;
  twoFactor: boolean;
  createdAt: Ms;
  /** Set when the service acted against this account. Apps show their real "account suspended" page and stop working. */
  restriction?: Restriction;
  data?: Record<string, unknown>;
}
