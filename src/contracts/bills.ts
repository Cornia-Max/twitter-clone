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
  /** The phone and internet line of the street is dead, not the power. */
  line?: boolean;
  /** Somebody stole the cable. */
  stolen?: boolean;
}

/** A household bill that will have to be paid: printed already, or as high as the last one of its kind. */
export interface ComingBill {
  issuer: string;
  kind: Bill['kind'];
  dueAt: Ms;
  amountCents: Cents;
  /** In the money of the place: 'J$136,000.00'. */
  price: string;
  /** Taken from the player's account by itself. */
  autopay: boolean;
}
/** What was not paid, and how far it has gone. */
export interface Arrears {
  billId: Id;
  issuer: string;
  kind: Bill['kind'];
  price: string;
  dueAt: Ms;
  /** late: reminded; final: the last notice is out; cut: the line is dead or the locks are changed. */
  stage: 'late' | 'final' | 'cut' | 'collections';
  /** Of `final`: when it is cut. Of `cut`: since when. */
  at?: Ms;
}

export interface LocalService {
  /** Without those that were replaced by a payment arrangement. */
  bills(): Bill[];
  /** `at`: the moment a scheduled payment was meant for. */
  pay(billId: Id, source: PaySource, at?: Ms): ChargeResult;
  /** Nothing is owed on it any more, without money coming here: an agency was paid for it, or a court wiped it out. */
  close(billId: Id, how: 'paid' | 'discharged', at: Ms): void;
  /** Everything the home and rented rooms will want to be paid for until then, by due date. */
  coming(until: Ms): ComingBill[];
  /** One per account: the oldest bill nobody has paid in time. */
  arrears(): Arrears[];
  /** Turns AutoPay on wherever it is off, and pays what is overdue. */
  payByItself(source: PaySource): void;
  /** What is cut off right now at the player's home, for whatever reason. Without electricity the router is off too. */
  cutOff(): Bill['kind'][];
  outage(): PowerOutage | undefined;
  /** The internet line of the street, when it is dead. */
  lineOutage?(): PowerOutage | undefined;
  premises(): Premises[];
  /** The flat is given up: its contracts end, last bills are printed. The next home is found when the player's town is another. */
  moveOut(): void;
  /** Who supplies the home. */
  provider(kind: Bill['kind']): { name: string; website: string; phone: string; email: string } | undefined;
  /** Who insures what stands in the home, there is a policy or not. */
  insurer?(): { name: string; website: string; insured: boolean } | undefined;
  /** Meter at home, kWh, everything behind it included. */
  homeEnergy(from: Ms, to: Ms): number;
}

/** What a place is like for somebody who wants to build there. Implemented by src/modules/local. */
export interface LocalityService {
  /** Monthly rent of a one-bedroom flat, dollars: the measure for every other price. */
  rentLevel(place: GeoPlace): number;
  /** A square foot of business space, dollars a year. */
  spaceLevel(place: GeoPlace, kind: 'office' | 'hall' | 'warehouse'): number;
  /** Yearly mean and half the difference between summer and winter, °C. */
  climate(place: GeoPlace): { meanC: number; swingC: number };
  currency(countryCode: string): string;
  /** Local money for one dollar. */
  perUsd(currency: string): number;
  /** As it is printed there: 'J$11,138'. Whole units from a thousand up. */
  cash(amount: number, currency: string): string;
  /** The company behind the sockets, and the town hall. */
  utility(place: GeoPlace): LocalOffice | undefined;
  townHall(place: GeoPlace): LocalOffice;
  bank(place: GeoPlace): LocalOffice;
  /** A power cut in the street where the player lives. */
  cutHome(input: {
    cause: string;
    hours: number;
    at?: Ms;
    line?: boolean;
    stolen?: boolean;
    /** How many homes, where somebody knows it already. */
    homes?: number;
  }): void;
  home(): GeoPlace | undefined;
  /** What one more kilowatt-hour costs at the player's home by its real tariff, US cents with taxes, and who charges it. */
  homePower?(): { supplier: string; kwhCents: number } | undefined;
  /** A bill from the city that can be paid and goes to collections when it is not: a penalty, or an ambulance ride. */
  levy(input: {
    kind: 'fine' | 'other';
    label: string;
    dollars: number;
    at?: Ms;
    days?: number;
  }): Bill | undefined;
  /** People who live and work around the player's home. */
  neighbours(): { id: Id; role: string }[];
  /** Makes sure somebody lives around the home before something happens there. Asks Claude once per home. */
  meetNeighbours?(): Promise<void>;
}
export interface LocalOffice {
  id: string;
  name: string;
  short: string;
  domain: string;
  mail: string;
  colour: string;
}

/** Bankruptcy of the player or their company, for whoever wants money from them. Implemented by src/modules/bank. */
export interface InsolvencyService {
  /** Whether a debt from that day may still be collected: not while a case runs, and never again after the discharge. */
  shield(debtor: 'person' | 'company', since: Ms): 'stayed' | 'discharged' | undefined;
}

declare module '@/kernel/services' {
  interface Services {
    insolvency: InsolvencyService;
    locality: LocalityService;
  }
}
