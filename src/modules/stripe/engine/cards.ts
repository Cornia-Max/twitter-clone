import { rng } from '@/kernel/rng';
import { looksLikeRealCard, resolveSource } from '@/world/money';
import type { PaySource } from '@/contracts/money';
import type { CardFacts, TestOutcome } from './types';

/** Stripe's published test numbers. They belong to nobody, so they are the only valid-looking numbers accepted. */
export const TEST_CARDS: {
  number: string;
  token: string;
  label: string;
  brand: CardFacts['brand'];
  outcome: TestOutcome;
  country?: string;
}[] = [
  { number: '4242424242424242', token: 'pm_card_visa', label: 'Visa', brand: 'visa', outcome: 'ok' },
  {
    number: '5555555555554444',
    token: 'pm_card_mastercard',
    label: 'Mastercard',
    brand: 'mastercard',
    outcome: 'ok'
  },
  {
    number: '378282246310005',
    token: 'pm_card_amex',
    label: 'American Express',
    brand: 'amex',
    outcome: 'ok'
  },
  {
    number: '6011111111111117',
    token: 'pm_card_discover',
    label: 'Discover',
    brand: 'discover',
    outcome: 'ok'
  },
  {
    number: '4000008260000000',
    token: 'pm_card_gb',
    label: 'United Kingdom (GB)',
    brand: 'visa',
    outcome: 'ok',
    country: 'GB'
  },
  {
    number: '4000002500003155',
    token: 'pm_card_authenticationRequired',
    label: '3D Secure required',
    brand: 'visa',
    outcome: '3ds'
  },
  {
    number: '4000000000000002',
    token: 'pm_card_visa_chargeDeclined',
    label: 'Generic decline',
    brand: 'visa',
    outcome: 'declined'
  },
  {
    number: '4000000000009995',
    token: 'pm_card_visa_chargeDeclinedInsufficientFunds',
    label: 'Insufficient funds decline',
    brand: 'visa',
    outcome: 'insufficient_funds'
  },
  {
    number: '4000000000000069',
    token: 'pm_card_chargeDeclinedExpiredCard',
    label: 'Expired card decline',
    brand: 'visa',
    outcome: 'expired'
  },
  {
    number: '4000000000000127',
    token: 'pm_card_chargeDeclinedIncorrectCvc',
    label: 'Incorrect CVC decline',
    brand: 'visa',
    outcome: 'cvc'
  },
  {
    number: '4000000000000119',
    token: 'pm_card_chargeDeclinedProcessingError',
    label: 'Processing error decline',
    brand: 'visa',
    outcome: 'processing'
  },
  {
    number: '4100000000000019',
    token: 'pm_card_radarBlock',
    label: 'Always blocked',
    brand: 'visa',
    outcome: 'blocked'
  },
  {
    number: '4000000000000259',
    token: 'pm_card_createDispute',
    label: 'Fraudulent dispute',
    brand: 'visa',
    outcome: 'dispute'
  }
];

const ALIASES: Record<string, string> = {
  pm_card_chargeDeclined: 'pm_card_visa_chargeDeclined',
  tok_visa: 'pm_card_visa',
  tok_mastercard: 'pm_card_mastercard',
  tok_amex: 'pm_card_amex',
  tok_chargeDeclined: 'pm_card_visa_chargeDeclined',
  tok_createDispute: 'pm_card_createDispute',
  pm_card_chargeDeclinedInsufficientFunds: 'pm_card_visa_chargeDeclinedInsufficientFunds'
};

export const testCard = (tokenOrNumber: string): (typeof TEST_CARDS)[number] | undefined => {
  const wanted = ALIASES[tokenOrNumber] ?? tokenOrNumber.replace(/\s/g, '');
  return TEST_CARDS.find(({ token, number }) => token === wanted || number === wanted);
};

export const testCardFacts = (card: (typeof TEST_CARDS)[number], year: number): CardFacts => ({
  brand: card.brand,
  last4: card.number.slice(-4),
  expMonth: 12,
  expYear: year + 2,
  country: card.country ?? 'US',
  funding: 'credit'
});

/** A number that could be somebody's real card: refused, never sent anywhere, never stored. */
export const isForbiddenNumber = (number: string): boolean =>
  looksLikeRealCard(number) && !testCard(number.replace(/\D/g, ''));

export const FAILURES: Record<
  Exclude<TestOutcome, 'ok' | 'dispute' | '3ds'>,
  { code: string; decline?: string; message: string }
> = {
  declined: { code: 'card_declined', decline: 'generic_decline', message: 'Your card was declined.' },
  insufficient_funds: {
    code: 'card_declined',
    decline: 'insufficient_funds',
    message: 'Your card has insufficient funds.'
  },
  expired: { code: 'expired_card', message: 'Your card has expired.' },
  cvc: { code: 'incorrect_cvc', message: "Your card's security code is incorrect." },
  processing: {
    code: 'processing_error',
    message: 'An error occurred while processing your card. Try again in a little bit.'
  },
  blocked: { code: 'card_declined', decline: 'fraudulent', message: 'Your card was declined.' }
};

/** The card of a fictional customer. */
export function personaCard(seed: string, country: string, year: number): CardFacts {
  const r = rng(`stripe-card:${seed}`);
  return {
    brand: r.weighted([
      { item: 'visa', weight: 56 },
      { item: 'mastercard', weight: 31 },
      { item: 'amex', weight: country === 'US' ? 10 : 3 },
      { item: 'discover', weight: country === 'US' ? 3 : 0 }
    ]),
    last4: String(r.int(0, 9999)).padStart(4, '0'),
    expMonth: r.int(1, 12),
    expYear: year + r.int(1, 5),
    country,
    funding: r.weighted([
      { item: 'debit', weight: 48 },
      { item: 'credit', weight: 47 },
      { item: 'prepaid', weight: 5 }
    ])
  };
}

/** What the merchant sees of the player's own card. */
export function sourceFacts(source: PaySource, year: number): CardFacts {
  const { card } = resolveSource(source);
  return {
    brand: card?.network ?? 'visa',
    last4: card?.last4 ?? '0000',
    expMonth: card?.expMonth ?? 12,
    expYear: card?.expYear ?? year + 3,
    country: 'US',
    funding: card?.kind === 'credit' ? 'credit' : 'debit'
  };
}

export const BRAND_NAMES: Record<CardFacts['brand'], string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
  discover: 'Discover'
};
