import { clock } from '@/kernel/clock';
import { takePayment } from './payments';
import type { Cents, Id } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { CardFacts, Customer, Payment, TestOutcome } from './types';

/** A payment typed in by the merchant. */
export const chargeCard = (input: {
  live: boolean;
  amountCents: Cents;
  description: string;
  customer?: Customer;
  card: CardFacts;
  source?: PaySource;
  outcome?: TestOutcome;
  methodId?: Id;
  inPerson?: boolean;
}): Payment => {
  const { customer, description, ...rest } = input;
  return takePayment({
    ...rest,
    description: description.trim() || 'Payment',
    name: customer?.name,
    email: customer?.email,
    customerId: customer?.id,
    at: clock.now()
  });
};
