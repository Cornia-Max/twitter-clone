import type { Ability } from './actors';
import type { Cents, Id, Ms } from './common';
import type { SimAccount } from './identity';
import type { PaySource } from './money';

/** Something an organisation wants to have or see before it decides. */
export interface Requirement {
  id: Id;
  /** 'Certificate of incorporation' */
  text: string;
  /** 'website' is checked by opening the player's real page; 'money' by a payment; everything else by whoever reads it. */
  kind: 'paper' | 'website' | 'money' | 'answer';
  state: 'missing' | 'received' | 'accepted' | 'rejected';
  /** Where it arrived: 'by mail, articles.pdf', 'uploaded in the console'. */
  from?: string;
  /** Why it was turned down, or what was seen in it. */
  why?: string;
  at?: Ms;
}

/** A line under the customer's terms: a limit, a price, a plan, a discount. */
export interface CustomerTerm {
  label: string;
  value: string;
  until?: Ms;
  at: Ms;
}

export interface CustomerInvoice {
  id: Id;
  /** 'INV-4821-02' */
  number: string;
  kind: 'deposit' | 'invoice';
  text: string;
  amountCents: Cents;
  issuedAt: Ms;
  dueAt: Ms;
  status: 'open' | 'paid' | 'cancelled' | 'refunded';
  paidAt?: Ms;
  txnId?: Id;
  /** What of the app it is for, so that the app can go on when it is paid: 'reservation:<id>'. */
  ref?: string;
}

export interface CustomerNotice {
  id: Id;
  at: Ms;
  text: string;
  tone: 'info' | 'good' | 'warning';
  until?: Ms;
  dismissed?: boolean;
}

/** Something they keep for the player from one day to another: machines, a room, a table, a delivery slot. */
export interface CustomerBooking {
  id: Id;
  what: string;
  from: Ms;
  until?: Ms;
  status: 'held' | 'confirmed' | 'cancelled';
}

/** GPU machines of a company that has no app here: ordered, handed over on the first day, reached by ssh. */
export interface CustomerMachines {
  id: Id;
  skuId: string;
  gpuName: string;
  gpuCount: number;
  from: Ms;
  until: Ms;
  /** 'off': switched off by them, the disks are kept. */
  status: 'held' | 'running' | 'off' | 'ended';
}

/** Something the player handed in on the page of the record. Mail attachments stay in the mailbox. */
export interface Handed extends HandedIn {
  at: Ms;
  /** 'uploaded in the console' */
  where: string;
}

/** A matter that was decided before the present one began. */
export interface EarlierMatter {
  subject: string;
  status: CustomerFile['status'];
  requirements: Requirement[];
  at: Ms;
}

/** What somebody there said they would still do. It gets done, or they say why not. */
export interface CustomerPromise {
  id: Id;
  text: string;
  dueAt: Ms;
  status: 'open' | 'done' | 'dropped';
}

/**
 * What an organisation keeps about the player as its customer, applicant or supplier: the one record that whoever answers
 * has in front of them, and that the player sees in the product or in the customer area of the website.
 */
export interface CustomerFile {
  id: Id;
  /** The organisation. One mind, one file. */
  actorId: Id;
  /** Customer number, as printed on letters. */
  number: string;
  openedAt: Ms;
  updatedAt: Ms;
  /** What it is about at the moment: '1,024 GPUs from January'. */
  subject: string;
  /** The name it is kept under: a company of the player, or the player. */
  holder: string;
  /** The address they know the player by. */
  email?: string;
  status: 'open' | 'review' | 'approved' | 'declined' | 'frozen' | 'closed';
  /**
   * Since when they are an approved customer. A new request opens `status` again; being a customer stays until the account
   * is frozen or closed.
   */
  approvedAt?: Ms;
  /** Why it was approved, declined, frozen or closed, in one sentence for the customer. */
  reason?: string;
  decidedAt?: Ms;
  /** The person who looks after it: a first name and a role. */
  contact?: { name: string; role: string };
  /** Named once. When the player knows the list, nothing is added to it any more. */
  requirements: Requirement[];
  /** The list was told to the player. */
  listedAt?: Ms;
  review?: { startedAt: Ms; dueAt: Ms };
  terms: CustomerTerm[];
  invoices: CustomerInvoice[];
  bookings: CustomerBooking[];
  machines?: CustomerMachines[];
  notices: CustomerNotice[];
  promises: CustomerPromise[];
  /** What came in through the page of the record, newest last. Whoever decides opens it again. */
  handed?: Handed[];
  earlier?: EarlierMatter[];
  /** What it is all for, as the customer put it in a form. */
  use?: string;
  /** Invoices are paid from here by themselves on the day they are due. */
  autopay?: PaySource;
  /** Newest last. What the customer may see of the history. */
  log: { at: Ms; by: 'player' | 'them'; text: string }[];
}

/**
 * An app in which an organisation keeps accounts opens this: what its staff sees there and can change. Everybody else
 * works with the general record alone.
 */
export interface AccountDesk {
  /** Brand key of the login: 'spheron', 'chase', 'huggingface'. */
  service: string;
  /** Addresses of the company: 'spheron.ai'. The first one is its home. */
  domains: string[];
  /** The account they find for these addresses and names. Default: by e-mail address and company name. */
  find?: (hints: string[]) => SimAccount | undefined;
  /**
   * Its true state: plan, balance, limits, machines, projects, failures. Without an account, what can be said anyway.
   * `said`: what the player wrote, for prices and sums that depend on what they want.
   */
  state?: (account?: SimAccount, said?: string) => string;
  /** What they can change in it right now, beyond what their support desk can do anyway. */
  changes?: (account?: SimAccount) => Ability[];
  /** Their own procedure for a new business customer, where it is known: what they always ask for. */
  asksFor?: string;
  /** Where the customer sees the record in the app. Without it, it is in the customer area of the website. */
  place?: { appId: string; path: string; label: string; url: string };
  /** Powers of other modules that would do the same thing a second way. */
  instead?: string[];
}

/** Something the player hands in, whatever the way. */
export interface HandedIn {
  /** Which requirement it is for, when the player chose one. */
  requirementId?: Id;
  name: string;
  /** vfs: or data: address. */
  url?: string;
  mime?: string;
  sizeBytes?: number;
  text?: string;
}
