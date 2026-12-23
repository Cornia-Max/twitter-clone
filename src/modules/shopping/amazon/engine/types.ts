import type { Cents, Id, MediaItem, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

export const DEPARTMENTS = [
  'Computers',
  'Electronics',
  'Cell Phones & Accessories',
  'Office Products',
  'Books',
  'Home & Kitchen',
  'Tools & Home Improvement',
  'Industrial & Scientific',
  'Video Games',
  'Clothing, Shoes & Jewelry',
  'Beauty & Personal Care',
  'Health & Household',
  'Grocery & Gourmet Food',
  'Toys & Games',
  'Sports & Outdoors',
  'Pet Supplies',
  'Automotive',
  'Garden & Outdoor',
  'Musical Instruments',
  'Baby Products',
  'Arts, Crafts & Sewing'
] as const;
export type Department = (typeof DEPARTMENTS)[number];

export interface ProductOption {
  /** 'Capacity', 'Color' */
  name: string;
  values: { label: string; /** Added to the price of the product. */ plusCents?: Cents }[];
}

export interface Product {
  /** Ten characters, like the real ones. */
  id: Id;
  title: string;
  brand: string;
  dept: Department;
  /** Breadcrumbs below the department. */
  crumbs: string[];
  /** What it usually costs. The price of the day moves around it (pricing.ts). */
  cents: Cents;
  listCents?: Cents;
  about: string[];
  specs: [string, string][];
  options?: ProductOption[];
  /** Who sells it: 'Amazon.com' or a shop on the marketplace. */
  seller: string;
  /** Stored and sent by Amazon, so Prime applies. */
  fulfilled: boolean;
  kg: number;
  /** Comes on a pallet with a lift-gate truck. */
  freight?: boolean;
  renewed?: boolean;
  /** Key of the compute SKU for graphics cards and complete machines with one. */
  skuId?: string;
  /** Our own drawing, see ui/drawings. */
  look?: { kind: string; colour?: string; text?: string; n?: number };
  /** Written by Claude for things that exist only here. */
  svg?: string;
  /** Exact name for the picture archives. Only a photo whose title names the product is shown. */
  photo?: string;
  /** Extra words the search should find it with. */
  words?: string;
  origin: 'real' | 'invented';
  /** What a result list can be narrowed by: 'Wireless', 'RGB'. */
  tags?: string[];
}

/** What the customers of this world think of it. Every rating is one of them: nothing is counted that nobody gave. */
export interface Opinion {
  stars: number;
  count: number;
  /** The stars each of them gave, newest first. Numbers without it are from an older version and are not shown. */
  votes?: number[];
}

export interface Review {
  id: Id;
  name: string;
  country: string;
  stars: number;
  title: string;
  text: string;
  at: Ms;
  verified: boolean;
  helpful: number;
  /** Written by the player. */
  mine?: boolean;
  /** Not to be seen by others: still being checked, or refused with a reason. */
  held?: 'checking' | 'refused';
  why?: string;
  media?: MediaItem[];
  option?: string;
}

export interface Details {
  about: string[];
  specs: [string, string][];
  customersSay: string;
  aspects: { name: string; good: boolean }[];
  reviews: Review[];
  questions: { question: string; answer: string }[];
  at: Ms;
}

export interface Address {
  id: Id;
  name: string;
  line1: string;
  line2?: string;
  city: string;
  region: string;
  zip: string;
  country: string;
  countryCode: string;
  phone: string;
  instructions?: string;
}

export interface CartLine {
  productId: Id;
  /** Index of the chosen value per option. */
  choice: number[];
  quantity: number;
  /** Price when it was put in, to tell the player when it changed. */
  cents: Cents;
  addedAt: Ms;
  saved?: boolean;
  gift?: boolean;
  selected?: boolean;
}

export type Speed = 'same_day' | 'overnight' | 'one_day' | 'two_day' | 'standard' | 'freight' | 'global';

export type Stage = 'ordered' | 'shipped' | 'out' | 'delivered';

export interface TrackingEvent {
  at: Ms;
  stage: Stage;
  text: string;
  place?: string;
}

export interface Parcel {
  id: Id;
  /** Indexes into the lines of the order. */
  lines: number[];
  speed: Speed;
  carrier: string;
  tracking: string;
  /** Window that was promised at checkout. */
  promise: [Ms, Ms];
  /** Everything that will happen to it if nothing gets in the way, oldest first. */
  events: TrackingEvent[];
  delays: { at: Ms; ms: Ms; reason: string; hazardId?: Id }[];
  /** 'lost' parcels stop moving after they were shipped. 'stolen': from the door, the shop only knows it was delivered. */
  fate?: 'lost' | 'damaged' | 'stolen';
  /** When the player saw at the door what had become of it. */
  noticedAt?: Ms;
  deliveredAt?: Ms;
  canceledAt?: Ms;
}

export interface OrderLine {
  productId: Id;
  title: string;
  category: string;
  choice: number[];
  optionText?: string;
  quantity: number;
  unitCents: Cents;
  seller: string;
  skuId?: string;
  /** Pieces that were cancelled, refunded or sent back. */
  gone: number;
}

export interface ReturnCase {
  id: Id;
  line: number;
  quantity: number;
  reason: string;
  comment?: string;
  want: 'refund' | 'gift_balance' | 'replacement';
  startedAt: Ms;
  /** A driver collects it then. */
  pickupAt: Ms;
  /** Received and checked. */
  doneAt: Ms;
  refundCents: Cents;
  status: 'started' | 'picked_up' | 'refunded' | 'replaced' | 'canceled';
}

export interface Order {
  id: Id;
  at: Ms;
  address: Address;
  lines: OrderLine[];
  parcels: Parcel[];
  itemsCents: Cents;
  shippingCents: Cents;
  taxCents: Cents;
  importCents: Cents;
  giftCents: Cents;
  /** Charged to the card or account. */
  chargedCents: Cents;
  source: PaySource | null;
  paidWith: string;
  txnId?: Id;
  refundedCents: Cents;
  /** Money that customer service gave back without having the thing back. */
  claims?: { line: number; quantity: number; cents: Cents; at: Ms }[];
  /** Cases the claims team decides, the newest last. */
  cases?: {
    line: number;
    at: Ms;
    due: Ms;
    /** What the service agent wrote down. */
    story: string;
    outcome?: 'paid' | 'denied';
    decidedAt?: Ms;
  }[];
  returns: ReturnCase[];
  business?: { name: string; po?: string };
  /** Free replacement for something lost, broken or returned. */
  replaces?: Id;
  archived?: boolean;
  gift?: boolean;
  /** Somebody sent it to the player. */
  from?: { actorId: Id; name: string; message: string };
}
