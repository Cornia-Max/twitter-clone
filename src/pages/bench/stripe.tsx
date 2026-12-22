import google from '@/modules/google/module';
import market from '@/modules/market/module';
import runtime from '@/modules/runtime/module';
import stripeModule from '@/modules/stripe/module';
import web from '@/modules/web/module';
import { activate, openMerchant, saveActivation, submitApplication } from '@/modules/stripe/engine/account';
import { settle } from '@/modules/stripe/engine';
import * as catalog from '@/modules/stripe/engine/catalog';
import * as checkout from '@/modules/stripe/engine/checkout';
import { collect } from '@/modules/stripe/engine/collect';
import { createCustomer } from '@/modules/stripe/engine/customers';
import { openDispute } from '@/modules/stripe/engine/disputes';
import * as invoices from '@/modules/stripe/engine/invoices';
import * as risk from '@/modules/stripe/engine/risk';
import { changeMerchant, dev, flows, stripe } from '@/modules/stripe/engine/state';
import { companies } from '@/world/company';
import * as filings from '@/modules/stripe/registry/filings';
import { registry } from '@/modules/stripe/registry/state';
import { scheduleTaxes } from '@/modules/stripe/registry/taxes';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { Bench, devHandle } from '@/os/bench';
import { createAccount } from '@/world/accounts';
import { saveCompany } from '@/world/company';
import { money } from '@/world/money';

const EMAIL = 'alex.rivera.sim@gmail.com';

async function account(): Promise<void> {
  await createAccount({
    service: 'stripe',
    displayName: 'Alex Rivera',
    email: EMAIL,
    password: 'demo-password'
  });
  openMerchant({ email: EMAIL, name: 'Alex Rivera' });
}

/** Five months of a small software business. Numbers follow a fixed pattern, so screenshots can be compared. */
function business(): void {
  const now = clock.now();
  const start = now - 150 * DAY;
  const bank = Object.values(money.get().accounts).find((a) => a.kind === 'checking')!;
  saveCompany({
    id: 'cmp_tidewater',
    name: 'Tidewater',
    legalName: 'Tidewater Labs, Inc.',
    type: 'C Corporation',
    state: 'Delaware',
    status: 'active',
    sector: 'Software',
    description: 'Meeting notes that write themselves.',
    filedAt: start - 20 * DAY,
    incorporatedAt: start - 18 * DAY,
    fileNumber: '7419382',
    ein: '88-4019273',
    sharesAuthorized: 10_000_000,
    holders: [{ name: 'Alex Rivera', shares: 9_000_000, class: 'common' }]
  });
  registry.set(
    (s) =>
      void (s.papers.cmp_tidewater = {
        companyId: 'cmp_tidewater',
        via: 'atlas',
        registeredAgent: 'Legalinc Corporate Services Inc.',
        parCents: 0.001,
        signedAt: start - 20 * DAY,
        election: { dueAt: start + 12 * DAY, filedAt: start - 10 * DAY }
      })
  );
  scheduleTaxes(companies.get().items.cmp_tidewater, start);
  const address = {
    line1: '548 Market Street',
    city: 'San Francisco',
    state: 'CA',
    zip: '94104',
    country: 'US'
  };
  saveActivation({
    businessType: 'company',
    legalName: 'Tidewater Labs, Inc.',
    ein: '88-4019273',
    address,
    phone: '(415) 555-0142',
    industry: 'Software as a service',
    website: 'https://tidewater.app',
    productDescription: 'Monthly subscriptions to an app that writes meeting notes for small teams.',
    firstName: 'Alex',
    lastName: 'Rivera',
    email: EMAIL,
    birthday: '1994-05-12',
    homeAddress: address,
    ssnLast4: '0000',
    statementDescriptor: 'TIDEWATER',
    supportPhone: '(415) 555-0142',
    bankAccountId: bank.id
  });
  submitApplication();
  activate(start);
  changeMerchant((m) => {
    m.name = 'Tidewater';
    m.supportEmail = 'support@tidewater.app';
    m.branding = { color: '#403c52', accent: '#312e43' };
    m.firstPaymentAt = start;
  });
  const pro = catalog.createProduct(
    true,
    { name: 'Tidewater Pro', description: 'Unlimited meetings, summaries and exports.' },
    { amountCents: 2400, interval: 'month' }
  );
  const team = catalog.createProduct(
    true,
    { name: 'Tidewater Team', description: 'Shared spaces for up to ten people.' },
    { amountCents: 9900, interval: 'month' }
  );
  const pack = catalog.createProduct(
    true,
    { name: 'Transcription pack', description: '50 extra hours of audio, once.' },
    { amountCents: 6500, interval: 'one_time' }
  );
  catalog.createLink(true, [{ priceId: pro.defaultPriceId!, quantity: 1 }]);
  catalog.createLink(true, [{ priceId: pack.defaultPriceId!, quantity: 1 }], {
    allowPromotionCodes: true,
    adjustableQuantity: true
  });
  catalog.createCoupon(true, { name: 'Launch week', percentOff: 20, duration: 'once', code: 'LAUNCH20' });
  const sold = [
    { product: pro, cents: 2400, share: 1 },
    { product: team, cents: 9900, share: 0.34 },
    { product: pack, cents: 6500, share: 0.5 }
  ];
  for (let day = 150; day >= 0; day--) {
    const at = now - day * DAY - 40 * 60_000;
    const growth = (150 - day) / 24;
    for (const [i, { product, cents, share }] of sold.entries()) {
      const wave = 1 + 0.45 * Math.sin(day * 1.7 + i * 2) + 0.3 * Math.sin(day / 3.1 + i);
      const count = Math.max(0, Math.round(growth * share * wave));
      if (count)
        collect({
          amountCents: count * cents,
          payments: count,
          description: product.name,
          ref: `web:demo:${product.defaultPriceId}:${at}`,
          at
        });
    }
  }
  const buyer = createCustomer(true, {
    name: 'Maya Lindqvist',
    email: 'maya@northwind.studio',
    country: 'US'
  });
  const draft = invoices.createInvoice(true, {
    customerId: buyer.id,
    lines: [{ description: 'Onboarding workshop', quantity: 1, unitCents: 120_000 }],
    memo: 'Thanks for your business!'
  });
  invoices.finalizeInvoice(draft.id);
  const old = flows.get().payments.find((p) => p.at < now - 3 * DAY && p.status === 'succeeded');
  if (old)
    openDispute(
      old.id,
      'product_not_received',
      'I paid for this but never got access to my account, and nobody answered my emails.',
      now - 5 * HOUR
    );
  settle(now);
}

/** ?seed=new no account · ?seed=fresh an account that is not activated · otherwise a business with sales. */
async function seed(): Promise<void> {
  Object.assign(devHandle, {
    stripe: {
      stripe,
      flows,
      dev,
      registry,
      ...catalog,
      ...checkout,
      ...invoices,
      ...risk,
      ...filings,
      collect,
      activate,
      openDispute,
      submitApplication
    }
  });
  const wanted = new URLSearchParams(location.search).get('seed');
  if (wanted === 'new' || stripe.get().merchant) return;
  await account();
  if (wanted !== 'fresh') business();
}

const StripeBench = (): React.JSX.Element => (
  <Bench modules={[google, market, runtime, stripeModule, web]} seed={seed} />
);
export default StripeBench;
