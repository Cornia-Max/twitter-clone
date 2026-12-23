import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { createAccount, currentAccount } from '@/world/accounts';
import { deliverEmail, greeting, notify } from '@/world/comms';
import { companies, currentCompany } from '@/world/company';
import { openAccount } from '@/world/money';
import { apiAccount } from './api-objects';
import { emitEvent } from './events';
import { stripeId } from './ids';
import { createStandardKeys } from './keys';
import { judgeApplication } from './review';
import { changeMerchant, getMerchant, stripe } from './state';
import type { Activation, Merchant } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'stripe.review': { round: number };
  }
}

export async function signUp(input: {
  email: string;
  name: string;
  password?: string;
  country?: string;
}): Promise<void> {
  await createAccount({
    service: 'stripe',
    displayName: input.name,
    email: input.email,
    password: input.password,
    via: input.password ? 'password' : 'google'
  });
  openMerchant(input);
}

/** Every Stripe login owns one merchant account. A second login works on the same business. */
export function openMerchant({
  email,
  name,
  country = 'US'
}: {
  email: string;
  name: string;
  country?: string;
}): void {
  const account = currentAccount('stripe');
  if (!account || getMerchant()) return;
  const company = currentCompany();
  const now = clock.now();
  const merchant: Merchant = {
    id: stripeId('acct_1').slice(0, 22),
    accountId: account.id,
    name: company?.name ?? (name ? `${name.split(' ')[0]}'s business` : 'New business'),
    country,
    createdAt: now,
    status: 'new',
    activation: {},
    answers: [],
    companyId: company?.id,
    payout: { interval: 'daily', weekday: 1, monthday: 1 },
    delayDays: 2,
    branding: { color: '#ffffff', accent: '#0074d4' },
    supportEmail: email,
    liveView: false,
    payoutsUntil: now
  };
  stripe.set((s) => void (s.merchant = merchant));
  createStandardKeys(false);
  deliverEmail({
    from: { name: 'Stripe', email: 'support@stripe.com' },
    subject: 'Confirm your email address',
    text: [
      greeting(),
      '',
      'Welcome to Stripe. Your account is ready to explore in a sandbox: create products, take test payments with test cards and build your integration.',
      '',
      'When you are ready to accept real payments, activate your account at https://dashboard.stripe.com/account/onboarding.',
      '',
      '- The Stripe team'
    ].join('\n'),
    category: 'updates',
    brand: 'stripe'
  });
}

export const saveActivation = (patch: Partial<Activation>): void =>
  changeMerchant((m) => void Object.assign(m.activation, patch));

const STEPS: { label: string; fields: (keyof Activation)[] }[] = [
  { label: 'Business type', fields: ['businessType'] },
  { label: 'Business details', fields: ['legalName', 'address', 'phone', 'industry'] },
  {
    label: 'Business representative',
    fields: ['firstName', 'lastName', 'email', 'birthday', 'homeAddress', 'ssnLast4']
  },
  { label: 'Products or services', fields: ['productDescription'] },
  { label: 'Public details', fields: ['statementDescriptor', 'supportPhone'] },
  { label: 'Bank account', fields: ['bankAccountId'] }
];
/** What is still empty, by section. */
export const missingSteps = (activation: Partial<Activation>): string[] =>
  STEPS.filter(({ fields }) =>
    fields.some((f) => !activation[f] || (f === 'address' && !activation.address?.line1))
  ).map(({ label }) => label);

export function submitApplication(): void {
  const merchant = getMerchant();
  if (!merchant || missingSteps(merchant.activation).length) return;
  const now = clock.now();
  changeMerchant((m) => {
    m.status = 'review';
    m.submittedAt = now;
    m.question = undefined;
    // Somebody who sells as themselves keeps the name of the shop: buyers do not know the owner's.
    if (m.activation.businessType !== 'individual') m.name = m.activation.legalName ?? m.name;
    const company = currentCompany();
    if (company) {
      m.companyId = company.id;
      m.name = company.name;
    }
  });
  schedule('stripe.review', { round: 1 }, { in: chaos.int(4, 55) * MINUTE, key: 'stripe.review' });
  deliverEmail({
    from: { name: 'Stripe', email: 'support@stripe.com' },
    subject: 'We are reviewing your account application',
    text: [
      greeting(),
      '',
      `Thanks for submitting the details of ${merchant.activation.legalName}. We are verifying your information now. This usually takes a few minutes, and can take up to a day.`,
      '',
      'We will email you as soon as you can start accepting payments, or if we need anything else.',
      '',
      '- The Stripe team'
    ].join('\n'),
    category: 'updates',
    brand: 'stripe'
  });
}

/** Another look, for example after support asked for it. */
export function reviewSoon(minutes = 2): void {
  schedule('stripe.review', { round: 9 }, { in: minutes * MINUTE, key: 'stripe.review' });
}

export function answerQuestion(answer: string): void {
  const merchant = getMerchant();
  if (!merchant?.question || !answer.trim()) return;
  const { question } = merchant;
  changeMerchant((m) => {
    m.answers.push({ question, answer: answer.trim().slice(0, 4000), at: clock.now() });
    m.question = undefined;
    m.status = 'review';
  });
  schedule(
    'stripe.review',
    { round: getMerchant()!.answers.length + 1 },
    { in: chaos.int(12, 150) * MINUTE, key: 'stripe.review' }
  );
}

export function activate(at = clock.now()): void {
  const merchant = getMerchant();
  if (!merchant || merchant.status === 'active') return;
  const company = merchant.companyId ? companies.get().items[merchant.companyId] : null;
  const account = openAccount({
    kind: 'merchant',
    institution: 'stripe',
    name: 'Stripe balance',
    owner: company ? 'business' : 'personal',
    holder: merchant.activation.legalName ?? merchant.name
  });
  changeMerchant((m) => {
    m.status = 'active';
    m.activatedAt = at;
    m.question = undefined;
    m.rejection = undefined;
    m.moneyAccountId = account.id;
    m.payoutsUntil = at;
    m.liveView = true;
  });
  createStandardKeys(true);
  emitEvent(true, 'account.updated', apiAccount(getMerchant()!), at);
  tell(
    'You can start accepting payments',
    `${merchant.name} is ready to accept payments`,
    [
      `Your account is active: you can now accept live payments for ${merchant.name}.`,
      '',
      `Your first payout arrives 7 days after your first live payment. After that, payouts reach your bank account every business day, two business days after the payment.`,
      '',
      'Your live API keys: https://dashboard.stripe.com/apikeys',
      'Create a payment link without code: https://dashboard.stripe.com/payment-links'
    ],
    '/',
    at
  );
  bus.emit('billing.ready', { accountId: merchant.id });
}

/** Mail and notification from Stripe about the account. */
export function tell(title: string, subject: string, lines: string[], path: string, at = clock.now()): void {
  deliverEmail({
    from: { name: 'Stripe', email: 'support@stripe.com' },
    subject,
    text: [greeting(), '', ...lines, '', '- The Stripe team'].join('\n'),
    category: 'updates',
    important: true,
    brand: 'stripe',
    at
  });
  notify({ appId: 'stripe', title, body: subject, path, at });
  stripe.set((s) => {
    s.notices.unshift({ id: stripeId('ntc_'), at, title, body: subject, path, read: false });
    s.notices.length = Math.min(s.notices.length, 80);
  });
}

export const startReviews = (): (() => void) =>
  onTask('stripe.review', async (_payload, task) => {
    const merchant = getMerchant();
    if (merchant?.status !== 'review') return;
    const verdict = await judgeApplication(merchant);
    if (verdict === 'later') return { retryIn: HOUR };
    if (getMerchant()?.status !== 'review') return;
    if (verdict.outcome === 'approve') return activate(Math.max(task.at, merchant.submittedAt ?? 0));
    if (verdict.outcome === 'ask') {
      changeMerchant((m) => {
        m.status = 'question';
        m.question = verdict.text;
      });
      return tell(
        'Action required',
        'We need more information about your business',
        [
          `We are almost done reviewing ${merchant.name}, and have a question:`,
          '',
          verdict.text,
          '',
          'Answer it here to continue: https://dashboard.stripe.com/account/onboarding'
        ],
        '/account/onboarding'
      );
    }
    changeMerchant((m) => {
      m.status = 'rejected';
      m.rejection = verdict.text;
    });
    tell(
      'Your application was declined',
      `We are unable to support ${merchant.name}`,
      [
        'After reviewing your application we are unable to offer payments to this business.',
        '',
        verdict.text,
        '',
        'If you think this is a mistake, reply to this email or contact support in the Dashboard.'
      ],
      '/account/onboarding'
    );
  });
