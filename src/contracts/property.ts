import type { Cents, GeoPlace, Id, Ms } from './common';
import type { Feeder, Plant } from './compute';
import type { PaySource } from './money';

/** Buildings and land for business: finding them, getting them, powering them, building in them. */

/** Where commercial space is really looked for. */
export type Portal = 'loopnet' | 'crexi' | 'propertyads' | 'rightmove' | 'immoscout';

export type CheckKind = 'title' | 'survey' | 'soil' | 'structure' | 'grid';

/** Something wrong with a property that its broker does not volunteer. */
export interface Fault {
  id: Id;
  /** What brings it to light. 'visit': whoever walks through it with open eyes. */
  shows: CheckKind | 'visit';
  text: string;
  /** What it takes to put right, dollars. */
  costUsd: number;
  /** Days of work it adds when it comes up during construction. */
  days: number;
}

export interface Listing {
  id: Id;
  portals: Portal[];
  kind: 'warehouse' | 'industrial' | 'land' | 'converted';
  deal: 'sale' | 'lease';
  title: string;
  /** The broker's own words; empty until they are written. */
  body: string;
  highlights: string[];
  address: string;
  /** 'Kingston 11', 'Bronx, NY'. */
  area: string;
  place: GeoPlace;
  /** Outline of the real building (or free ground), metres east and north of `place`. */
  outline: [number, number][];
  footprintM2: number;
  floors: number;
  floorM2: number;
  lotM2: number;
  clearM: number;
  docks: number;
  gates: number;
  built?: number;
  zoning: { code: string; dataHall: 'allowed' | 'hearing' | 'variance' };
  /** What the broker says about the electrical service. */
  powerKw: number;
  sprinklers: boolean;
  currency: string;
  /** Local money: the price, or a month's rent. */
  ask: number;
  brokerId: Id;
  /** Asking changed on the way. */
  history: { at: Ms; ask: number }[];
  postedAt: Ms;
  goneAt?: Ms;
  gone?: 'sold' | 'withdrawn' | 'player';
  /** Metres to the nearest homes. */
  homesM: number;
  pictures: { url: string; page?: string; credit?: string; what: 'aerial' | 'similar' }[];
  /** Never shown: what only the seller, or nobody, knows. */
  secret: { reserve: number; faults: Fault[]; rivals: number; realKw: number };
}

export interface Check {
  kind: CheckKind;
  orderedAt: Ms;
  readyAt: Ms;
  costCents: Cents;
  by: string;
  done?: boolean;
  /** Faults it brought to light. */
  found: Id[];
}

export interface LoanOffer {
  id: Id;
  lender: string;
  officerId: Id;
  askedCents: Cents;
  askedAt: Ms;
  status: 'review' | 'offered' | 'committed' | 'refused' | 'running' | 'repaid' | 'called';
  amountCents?: Cents;
  aprPct?: number;
  years?: number;
  /** What the bank thinks it is worth. */
  appraisedCents?: Cents;
  monthlyCents?: Cents;
  owedCents?: Cents;
  agreementId?: Id;
  why?: string;
}

/** A property the player is after. */
export interface Pursuit {
  id: Id;
  listingId: Id;
  /** talking: words only; exclusive: agreed, time to look closer; contract: on the table or signed; closing: paid deposit. */
  stage: 'talking' | 'exclusive' | 'contract' | 'closing' | 'done' | 'dead';
  startedAt: Ms;
  offers: { at: Ms; by: 'player' | 'seller'; amount: number; months?: number; note?: string }[];
  /** Agreed: local money, a price or a month's rent. */
  agreed?: number;
  months?: number;
  exclusiveUntil?: Ms;
  checks: Check[];
  visitedAt?: Ms;
  /** Known to the player, from whatever source. */
  known: Id[];
  loan?: LoanOffer;
  agreementId?: Id;
  closesAt?: Ms;
  /** Of a lease: what they want on top, in months of rent. */
  guaranteeMonths?: number;
  why?: string;
}

/** Costs of buying on top of the price, in the country of the building. */
export interface ClosingCost {
  label: string;
  amountCents: Cents;
  source?: string;
}

export interface GridStudy {
  id: Id;
  askedKw: number;
  secondFeeder: boolean;
  askedAt: Ms;
  readyAt: Ms;
  status: 'studying' | 'offered' | 'accepted' | 'energised' | 'refused' | 'withdrawn';
  /** Can be had without any work on the network. */
  nowKw: number;
  offeredKw: number;
  works: { title: string; costCents: Cents; weeks: number; why: string }[];
  costCents: Cents;
  /** When everything is built, counted from the payment. */
  weeks: number;
  /** Bought by the player from a dealer instead of waiting for the factory. */
  ownTransformer?: boolean;
  agreementId?: Id;
  readyBy?: Ms;
  note?: string;
}

export interface Grid {
  feeder: Feeder;
  utilityMail: string;
  plannerId: Id;
  /** Allowed today at the meter. */
  contractKw: number;
  transformerKva: number;
  studies: GridStudy[];
  /** Paid per kilowatt that can be switched off on hot evenings. */
  flexible?: { kw: number; perKwCents: Cents; since: Ms };
  /** Letters because of too much load. */
  warnings: { at: Ms; kw: number }[];
}

/** What the player decides about the hall. */
export interface HallPlan {
  racks: number;
  rackKw: number;
  cooling: Plant['cooling']['kind'];
  /** Spare units of everything: none, one, or everything twice. */
  redundancy: 'N' | 'N+1' | '2N';
  shape: 'hall' | 'containers';
  upsMinutes: 5 | 10 | 15;
  /** 0: no generators; otherwise hours of diesel on site. */
  generatorHours: number;
  refuel: boolean;
  batteryKwh: number;
  solarKwp: number;
  security: 'fence' | 'cameras' | 'guards';
  /** Fibre carriers that dig to the building. */
  carriers: 1 | 2 | 3;
  secondFeeder: boolean;
  usedTransformer: boolean;
  screened: boolean;
  nightShifts: boolean;
}

export interface Design {
  itKw: number;
  /** Units installed, spares included. */
  ups: { units: number; unitKw: number };
  coolers: { units: number; unitKw: number };
  generators: { units: number; unitKw: number; litres: number };
  /** Needed at the meter on the hottest evening. */
  meterKw: number;
  transformerKva: number;
  pue: number;
  /** Racks, aisles, plant rooms and yard, square metres. */
  hallM2: number;
  roomsM2: number;
  yardM2: number;
  waterM3Day: number;
  homesDb: number;
  nightLimitDb: number;
  solarMaxKwp: number;
  solarKwhYear: number;
  costs: { label: string; usd: number }[];
  totalUsd: number;
  /** What does not fit, and why. Nothing can be built with one that `stops`. */
  issues: { text: string; stops: boolean }[];
}

export interface Room {
  id: string;
  label: string;
  /** Metres from the corner of the plot. */
  x: number;
  y: number;
  wide: number;
  deep: number;
  outside?: boolean;
  /** Racks or machines drawn inside. */
  items?: { x: number; y: number; wide: number; deep: number }[];
}
/** A hall and its yard to scale, in metres. */
export interface FloorPlan {
  wide: number;
  deep: number;
  building: { x: number; y: number; wide: number; deep: number };
  rooms: Room[];
}

export type Trade =
  'design' | 'permit' | 'civil' | 'electrical' | 'mechanical' | 'supply' | 'fibre' | 'utility' | 'testing';

export interface WorkTask {
  id: string;
  title: string;
  trade: Trade;
  /** Days as planned in the contract. */
  days: number;
  after: string[];
  /** Under the open sky: rain and storms stop it. */
  outside?: boolean;
  startAt: Ms;
  endAt: Ms;
  startedAt?: Ms;
  doneAt?: Ms;
  /** Slipped, and what for. */
  delays: { days: number; why: string; at: Ms }[];
  critical?: boolean;
}

export interface Bid {
  id: Id;
  firm: string;
  actorId: Id;
  email: string;
  at: Ms;
  amountCents: Cents;
  days: number;
  /** In their own words. */
  letter: string;
  /** What is not in the price. */
  excludes: string[];
  staff: number;
  /** Never shown: how much they lose on the way. */
  secret: { slack: number; greed: number; care: number };
  status: 'open' | 'chosen' | 'lost' | 'withdrawn';
}

export interface ChangeOrder {
  id: Id;
  at: Ms;
  title: string;
  reason: string;
  amountCents: Cents;
  days: number;
  taskId?: string;
  status: 'open' | 'approved' | 'refused';
  decidedAt?: Ms;
}

export interface Project {
  id: Id;
  holdingId: Id;
  siteId?: Id;
  name: string;
  plan: HallPlan;
  design: Design;
  stage: 'planning' | 'bidding' | 'contracted' | 'building' | 'inspection' | 'defects' | 'done' | 'stopped';
  askedAt?: Ms;
  bids: Bid[];
  bidId?: Id;
  agreementId?: Id;
  permit?: {
    status: 'filed' | 'hearing' | 'granted' | 'refused';
    filedAt: Ms;
    decideAt: Ms;
    conditions: string[];
    why?: string;
    visitId?: Id;
    objections: { actorId: Id; name: string; text: string; at: Ms }[];
  };
  tasks: WorkTask[];
  changes: ChangeOrder[];
  defects: { id: Id; text: string; serious: boolean; fixBy?: Ms; fixed?: boolean }[];
  startedAt?: Ms;
  promisedAt?: Ms;
  doneAt?: Ms;
  spentCents: Cents;
  payWith?: PaySource;
  log: { at: Ms; text: string }[];
}

/** A building or a plot the player owns or rents. */
export interface Holding {
  id: Id;
  title: string;
  tenure: 'owned' | 'leased';
  listing: Listing;
  agreementId?: Id;
  since: Ms;
  paidCents: Cents;
  rentCents: Cents;
  /** Property tax and building insurance, a month. */
  taxCents: Cents;
  insuranceCents: Cents;
  payWith: PaySource | null;
  nextAt: Ms;
  owedCents: Cents;
  /** Of the known faults, the ones that the works put right. */
  repaired?: string[];
  known: Id[];
  loan?: LoanOffer;
  grid: Grid;
  projectId?: Id;
  siteId?: Id;
  complaints: { at: Ms; actorId: Id; name: string; text: string }[];
  /** Back on the market. */
  sale?: {
    ask: number;
    since: Ms;
    offers: {
      id: Id;
      actorId: Id;
      name: string;
      amountCents: Cents;
      at: Ms;
      status: 'open' | 'agreed' | 'refused' | 'withdrawn';
      agreementId?: Id;
    }[];
  };
  tenants: {
    id: Id;
    actorId: Id;
    name: string;
    racks: number;
    kw: number;
    monthlyCents: Cents;
    agreementId: Id;
    status: 'offered' | 'running' | 'ended';
  }[];
  endedAt?: Ms;
}

/** Everything the player sees of this. */
export interface PropertyBook {
  listings: Record<Id, Listing>;
  pursuits: Record<Id, Pursuit>;
  holdings: Record<Id, Holding>;
  projects: Record<Id, Project>;
  saved: Id[];
}

type Result = { ok: true } | { ok: false; message: string };

export interface PropertyService {
  /** Reads the book inside a component and stays up to date. */
  use<T>(select: (book: PropertyBook) => T): T;
  book(): PropertyBook;
  /** Fills the market around a place with offers on real buildings. Resolves to what stands there. */
  look(place: GeoPlace, portal: Portal): Promise<Listing[]>;
  portalAt(countryCode: string): { portal: Portal; host: string };

  /** Writes to the broker from the player's own mailbox. */
  write(listingId: Id, message: string): Result;
  offer(input: { listingId: Id; amount: number; months?: number; note?: string }): Result;
  visit(listingId: Id): Result;
  checkPrices(
    listing: Listing
  ): { kind: CheckKind; title: string; costCents: Cents; days: number; what: string }[];
  order(pursuitId: Id, kind: CheckKind, source: PaySource): Result;
  closingCosts(listing: Listing, price: number): ClosingCost[];
  askBank(pursuitId: Id, amountCents: Cents, story: string): Result;
  wantContract(pursuitId: Id): Result;
  close(pursuitId: Id, source: PaySource): Result;
  walkAway(pursuitId: Id): void;

  askGrid(
    holdingId: Id,
    input: { kw: number; secondFeeder: boolean; usedTransformer: boolean; note?: string }
  ): Result;
  acceptGrid(holdingId: Id, studyId: Id): Result;
  setFlexible(holdingId: Id, kw: number): Result;

  defaultPlan(holding: Holding): HallPlan;
  design(holding: Holding, plan: HallPlan): Design;
  floorPlan(holding: Holding, plan: HallPlan, design: Design): FloorPlan;
  savePlan(holdingId: Id, plan: HallPlan, name?: string): Project;
  askBids(projectId: Id): Result;
  choose(projectId: Id, bidId: Id, source: PaySource): Result;
  /** Fee of the town for the building works. */
  permitFeeCents(project: Project): Cents;
  filePermit(projectId: Id, source: PaySource): Result;
  /** Thieves were on the building site at night. */
  robbed?(projectId: Id, loss: { what: string; days: number; at: Ms }): void;
  attendHearing(projectId: Id): Result;
  decideChange(projectId: Id, changeId: Id, approve: boolean, source: PaySource): Result;
  handover(projectId: Id): Result;

  sell(holdingId: Id, ask: number): Result;
  acceptBuyer(holdingId: Id, offerId: Id, accept: boolean): Result;
  /** Ends a lease with the notice in it. */
  leave(holdingId: Id): Result;
  setPayment(holdingId: Id, source: PaySource): void;
  payOwed(holdingId: Id, source: PaySource): Result;
}

declare module '@/kernel/services' {
  interface Services {
    property: PropertyService;
  }
}
