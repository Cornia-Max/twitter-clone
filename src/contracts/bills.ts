import type { Cents, GeoPlace, Id, Ms } from './common';
import type { ChargeResult, PaySource } from './money';

/** What living somewhere costs: electricity, water, internet, rent, council. Real local providers, simulated accounts. */
export interface Bill {
  id: Id;
  issuer: string;
  issuerId?: Id;
  kind:
    'electricity' | 'water' | 'gas' | 'internet' | 'mobile' | 'rent' | 'mortgage' | 'tax' | 'fine' | 'other';
  /** Customer number printed on the bill. */
  account: string;
  from: Ms;
  to: Ms;
  amountCents: Cents;
  issuedAt: Ms;
  dueAt: Ms;
  status: 'open' | 'paid' | 'overdue' | 'collections';
  paidAt?: Ms;
  /** What is printed on it, in the money of the place. `amountCents` is that in dollars on the day of the bill. */
  local?: { currency: string; amount: number };
  /** Where it can be read and paid. */
  url?: string;
}

/** Somewhere the player rents besides their home. */
export interface Premises {
  id: Id;
  kind: 'office' | 'hall' | 'warehouse';
  title: string;
  address: string;
  place: GeoPlace;
  /** Contract behind it (src/world/agreements.ts). */
  agreementId: Id;
  landlordId: Id;
  squareFeet: number;
  /** What the building's connection carries. */
  powerKw: number;
  rentCents: Cents;
  since: Ms;
}

/** No electricity in the street, through no fault of the player. */
export interface PowerOutage {
  id: Id;
  startedAt: Ms;
  /** When the company expects it to be back. */
  expectedAt: Ms;
  endedAt?: Ms;
  cause: string;
}

export interface LocalService {
  /** Without those that were replaced by a payment arrangement. */
  bills(): Bill[];
  /** `at`: the moment a scheduled payment was meant for. */
  pay(billId: Id, source: PaySource, at?: Ms): ChargeResult;
  /** What is cut off right now at the player's home, for whatever reason. Without electricity the router is off too. */
  cutOff(): Bill['kind'][];
  outage(): PowerOutage | undefined;
  premises(): Premises[];
  /** Who supplies the home. */
  provider(kind: Bill['kind']): { name: string; website: string; phone: string; email: string } | undefined;
  /** Meter at home, kWh, everything behind it included. */
  homeEnergy(from: Ms, to: Ms): number;
}
