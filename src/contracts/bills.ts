import type { Cents, Id, Ms } from './common';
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
}

export interface LocalService {
  bills(): Bill[];
  pay(billId: Id, source: PaySource): ChargeResult;
  /** What is cut off right now at the player's home, for whatever reason. */
  cutOff(): Bill['kind'][];
}
