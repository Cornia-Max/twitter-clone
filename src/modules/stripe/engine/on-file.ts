import { tryService } from '@/kernel/services';
import { currentCompany } from '@/world/company';
import { playerEmail } from '@/world/comms';
import { money } from '@/world/money';
import { getPlayer } from '@/world/player';
import { registry } from '../registry/state';
import { missingSteps, saveActivation, submitApplication } from './account';
import { homeAddress } from './address';
import { getMerchant } from './state';
import type { Site } from '@/contracts/connect';
import type { Activation, Address } from './types';

/* The application for live payments, filled in from what the player and the company have on file. */

const FORM = 'https://dashboard.stripe.com/account/onboarding';

const INDUSTRY: [RegExp, string][] = [
  [/\b(ai|artificial|model|machine)\b/i, 'Artificial intelligence'],
  [/educat|course|school/i, 'Online courses and education'],
  [/design|market|agency/i, 'Design and marketing agency'],
  [/consult|professional|legal|account/i, 'Consulting and professional services'],
  [/game/i, 'Games'],
  [/health|fitness|sport/i, 'Health and fitness'],
  [/food|drink|coffee|restaurant|baker/i, 'Food and drink'],
  [/travel|event/i, 'Travel and events'],
  [/cloth|fashion/i, 'E-commerce: clothing and accessories'],
  [/shop|retail|goods|commerce|pottery/i, 'E-commerce: other goods'],
  [/developer|hosting|infrastructure/i, 'Developer tools and hosting']
];

/** Stripe wants a street. A company without an office is where its owner lives. */
function addressOf(company: ReturnType<typeof currentCompany>): Address {
  const base = homeAddress();
  const given = company?.address?.trim();
  const street = given && /\d/.test(given) ? given : tryService('outside')?.home?.().address;
  const zip = /\b(\d{5})(?:-\d{4})?\s*$/.exec(given ?? '')?.[1];
  return { ...base, line1: (street ?? '').split(',')[0].trim(), ...(zip && { zip }) };
}

/** What the site says about itself, when nothing is on file about the company. */
function sells(site?: Site): string {
  const tagline = /"?tagline"?:\s*"([^"]+)"/.exec(site?.file('/lib/site.ts') ?? '')?.[1];
  const plans = [...(site?.file('/lib/plans.json') ?? '').matchAll(/"name":\s*"([^"]+)"/g)].map(
    ([, name]) => name
  );
  return site && (tagline || plans.length)
    ? `${site.name}${tagline ? `: ${tagline}` : ''}.${plans.length ? ` Sold on the website as a subscription: ${plans.join(', ')}.` : ''}`
    : '';
}

function known(site?: Site): Partial<Activation> {
  const me = getPlayer();
  const company = currentCompany();
  const single = !company || company.type === 'Sole Proprietorship';
  const accounts = Object.values(money.get().accounts).filter(
    ({ kind, status }) => (kind === 'checking' || kind === 'savings') && status === 'active'
  );
  const bank =
    accounts.find(({ owner }) => owner === (single ? 'personal' : 'business')) ??
    accounts.find(({ kind }) => kind === 'checking') ??
    accounts[0];
  const name = company?.name ?? site?.name ?? me?.lastName ?? '';
  const words = `${company?.sector ?? ''} ${company?.description ?? ''}`;
  return {
    businessType: single ? 'individual' : company.type === 'LLC' ? 'llc' : 'company',
    legalName: company?.legalName ?? (me ? `${me.firstName} ${me.lastName}` : ''),
    ein: company?.ein ?? '',
    phone: me?.phone ?? '',
    industry: INDUSTRY.find(([match]) => match.test(words))?.[1] ?? 'Software as a service',
    website: company?.domain ? `https://${company.domain}` : (site?.address ?? ''),
    productDescription: company?.description ?? sells(site),
    firstName: me?.firstName ?? '',
    lastName: me?.lastName ?? '',
    email: playerEmail()?.email ?? '',
    birthday: me?.birthday ?? '',
    address: addressOf(company),
    homeAddress: addressOf(null),
    ssnLast4: registry.get().draft?.ssnLast4 ?? '',
    statementDescriptor: name
      .replace(/[^A-Za-z0-9 .-]/g, '')
      .toUpperCase()
      .slice(0, 22)
      .trim()
      .padEnd(5, '.'),
    supportPhone: me?.phone ?? '',
    ...(bank && { bankAccountId: bank.id })
  };
}

export function sendWhatIsOnFile(site?: Site): { ok: boolean; text: string; open?: string } {
  const merchant = getMerchant();
  if (!merchant) return { ok: false, text: 'There is no Stripe account yet.' };
  if (merchant.status === 'active') return { ok: true, text: 'Stripe takes live payments already.' };
  if (merchant.status === 'review')
    return { ok: true, text: 'The application is with Stripe. They decide, usually within the hour.' };
  if (merchant.status === 'question')
    return { ok: false, text: `Stripe wants to know: ${merchant.question}`, open: FORM };
  if (merchant.status === 'rejected')
    return { ok: false, text: `Stripe declined: ${merchant.rejection}`, open: FORM };
  const { activation } = merchant;
  // What the player typed at Stripe before is theirs; only what is empty is filled in.
  saveActivation(
    Object.fromEntries(
      Object.entries(known(site)).filter(([key, value]) => {
        const there = activation[key as keyof Activation];
        return value && (!there || (typeof there === 'object' && !there.line1));
      })
    )
  );
  const { activation: now } = getMerchant()!;
  const left = missingSteps(now);
  if (left.length) {
    const what = [
      !now.ssnLast4 && 'four made-up digits for the owner’s Social Security number (never your real ones)',
      !now.bankAccountId && 'a bank account for the payouts',
      !now.birthday && 'the owner’s date of birth',
      !now.address?.line1 && 'a street address',
      !now.productDescription && 'a sentence about what you sell'
    ].filter(Boolean);
    return {
      ok: false,
      text: `Everything else is filled in at Stripe. Only this is missing: ${(what.length ? what : left).join(', ')}.`,
      open: FORM
    };
  }
  submitApplication();
  return {
    ok: true,
    text: 'The application for live payments is with Stripe, with the papers of the company. They usually decide within the hour. Until then the site takes test payments.'
  };
}
