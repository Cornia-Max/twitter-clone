import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { findActor, noteAbout } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { actorOfDomain, openDesk } from '@/world/desks';
import { publishHeadline } from '@/world/headlines';
import { usd } from '@/world/money';
import { getPlayer } from '@/world/player';
import { grantCredits } from './deliver';
import { mailsWith, orderDraft } from './draft';
import { actingCompany, playerHosts, providerName } from './parties';
import { deals } from './state';
import type { Ability } from '@/contracts/actors';
import type { Company } from '@/contracts/company';
import type { Cents, Unsubscribe } from '@/contracts/common';
import type { ServerModel, Site } from '@/contracts/compute';

const FROM = { name: 'NVIDIA Enterprise', email: 'enterprisesales@nvidia.com' };
const INCEPTION = { name: 'NVIDIA Inception', email: 'inceptionprogram@nvidia.com' };

/** Countries the US does not license data centre GPUs to, or only case by case with little hope (EAR country groups). */
const RESTRICTED = new Set([
  'CN',
  'HK',
  'MO',
  'RU',
  'BY',
  'IR',
  'KP',
  'SY',
  'CU',
  'VE',
  'MM',
  'AF',
  'IQ',
  'LY',
  'SD'
]);
/** Cloud partners of the Inception programme that exist here, and the most a member gets there. */
const PARTNERS: Record<string, Cents> = { runpod: 100_000, vast: 50_000, spheron: 50_000 };
const NOT_FOR = /\b(consult\w*|outsourc\w*|resell\w*|reseller|crypto\w*|cloud provider|web3|agency)\b/i;

const datacenter = () => tryService('datacenter');
const nvidia = () => actorOfDomain('nvidia.com') ?? findActor('x', 'nvidia');

/** Systems NVIDIA itself sells; everything below that goes through partners. */
const systems = (): ServerModel[] =>
  (datacenter()?.catalogue() ?? []).filter(({ vendor }) => vendor === 'NVIDIA' || vendor === 'Supermicro');
const homes = (): Site[] => (datacenter()?.sites() ?? []).filter(({ status }) => status !== 'closed');
const realSites = (): Site[] => homes().filter(({ kind }) => kind !== 'home');

const spentHere = (): Cents =>
  (datacenter()?.quotes() ?? [])
    .filter(({ status, vendor }) => status === 'ordered' && vendor === 'NVIDIA')
    .reduce((sum, { totalCents }) => sum + totalCents, 0);

/** GPUs are allocated: a new customer waits behind the hyperscalers and gets a few systems at a time. */
export function allocation(): number {
  const spent = spentHere() / 100;
  if (spent > 50_000_000) return 128;
  if (spent > 5_000_000) return 32;
  if (spent > 0) return 8;
  return deals.get().nvidia.inception ? 4 : 2;
}

const country = (): string => (getPlayer()?.home.countryCode ?? '').toUpperCase();
const embargoed = (site?: Site): boolean => {
  const region =
    site &&
    tryService('compute')
      ?.regions()
      .find(({ id }) => id === site.regionId);
  return [country(), region?.countryCode?.toUpperCase()].some((code) => !!code && RESTRICTED.has(code));
};

/** Why a company cannot join Inception, by the programme's published rules; null when it qualifies. */
export function inceptionBar(company: Company | undefined): string | null {
  if (!company) return 'the programme is for incorporated startups, and the player has no company';
  if (company.status !== 'active') return `${company.name} is not in good standing`;
  if (clock.now() - (company.incorporatedAt ?? company.filedAt) > 3650 * DAY)
    return 'the company is older than ten years';
  if (NOT_FOR.test(`${company.sector} ${company.description}`))
    return 'consulting firms, crypto companies, cloud providers and resellers are not eligible';
  if (!playerHosts().length) return 'the company has no working website';
  return null;
}

function parse(text = ''): { model?: ServerModel; site?: Site } {
  const lower = text.toLowerCase();
  const byName = (item: { id: string; name: string }): boolean =>
    lower.includes(item.id.toLowerCase()) || lower.includes(item.name.toLowerCase());
  return { model: systems().find(byName), site: homes().find(byName) };
}

function quoteAbility(): Ability[] {
  const models = systems();
  const places = homes();
  if (!models.length || !places.length || embargoed()) return [];
  const most = allocation();
  const pick = (text?: string): { model?: ServerModel; site?: Site } => {
    const { model, site } = parse(text);
    const fitting = model?.datacenterOnly ? realSites() : places;
    return { model, site: site ?? fitting[0] };
  };
  return [
    {
      id: 'quote_hardware',
      what: `send a binding quote for systems, once you know what they run, who pays and where the systems will stand. text: "<system id> to <site name>". amount: number of systems, at most ${most} for this customer now. Systems: ${models
        .map(
          ({ id, name, priceCents, leadDays, datacenterOnly }) =>
            `${id} (${name}, about ${usd(priceCents, { compact: true })}, ${leadDays[0]}-${leadDays[1]} days${datacenterOnly ? ', needs a data centre' : ''})`
        )
        .join(
          '; '
        )}. Their sites: ${places.map(({ name, powerKw }) => `${name} (${powerKw} kW)`).join('; ')}.`,
      allow: ({ amount = 1, text }) => {
        const { model, site } = pick(text);
        if (!model) return 'name one of the systems by its id';
        if (!site)
          return `${model.name} needs three-phase power and a real rack, and they have no data centre or colocation`;
        if (embargoed(site)) return 'US export rules do not allow shipping there';
        if (model.datacenterOnly && site.kind === 'home') return `${model.name} cannot run in a home`;
        if (amount > most) return `the allocation for this customer is ${most} systems right now`;
        return (model.watts * amount) / 1000 > site.powerKw
          ? `${site.name} has only ${site.powerKw} kW`
          : true;
      },
      run: ({ amount = 1, text }) => {
        const { model, site } = pick(text);
        const service = datacenter();
        if (!model || !site || !service) return 'No quote could be made.';
        const quantity = Math.max(1, Math.round(amount));
        const quote = service.requestQuote({ siteId: site.id, items: [{ modelId: model.id, quantity }] });
        return `NVIDIA quoted ${quantity} x ${model.name} for ${site.name}: ${usd(quote.totalCents)}, quote ${quote.number}.`;
      }
    }
  ];
}

function inceptionAbilities(): Ability[] {
  const company = actingCompany();
  const { inception, credits, grantedAt } = deals.get().nvidia;
  const abilities: Ability[] = [];
  if (!inception) {
    const bar = inceptionBar(company);
    abilities.push({
      id: 'admit_inception',
      what: `accept the player's company into NVIDIA Inception, free of charge. What they write to you here is the application, there is no form or portal: once they told you what they build and who the technical people are, decide.${bar ? ` Not possible now, and you tell them so: ${bar}.` : ''}`,
      allow: () => bar ?? true,
      run: () => {
        if (!company) return '';
        deals.set((s) => void (s.nvidia.inception = { companyId: company.id, since: clock.now() }));
        const actor = nvidia();
        if (actor) noteAbout(actor.id, `${company.name} is a member of NVIDIA Inception`, 4, 6);
        deliverEmail({
          from: INCEPTION,
          actorId: actor?.id,
          subject: `${company.name} is now a member of NVIDIA Inception`,
          text: `Your application was accepted.\n\nMember: ${company.legalName || company.name}\nMember since: ${new Date(clock.now()).toLocaleDateString('en-US', { dateStyle: 'long' })}\n\nBenefits you can ask us for by replying to this mail:\n- Credits with cloud partners: ${Object.keys(PARTNERS).map(providerName).join(', ')}\n- A larger allocation and direct quotes for DGX and HGX systems\n- Technical questions to our developer relations team\n\nMembership is free and has no end date. We review it when a company stops building.\n\nNVIDIA Inception Program`,
          important: true
        });
        return `${company.name} was accepted into NVIDIA Inception.`;
      }
    });
    return abilities;
  }
  const left = Object.entries(PARTNERS).filter(([id]) => !credits[id]);
  if (left.length)
    abilities.push({
      id: 'grant_partner_credits',
      what: `arrange credits with a cloud partner for this Inception member, once per partner and only when they say what the GPUs are for. text: ${left.map(([id, most]) => `"${id}" (up to ${usd(most)})`).join(' or ')}. amount: dollars; a first request usually gets half or less.`,
      allow: ({ amount = 0, text = '' }) => {
        const found = left.find(([id]) => text.toLowerCase().includes(id));
        if (!found) return `one of: ${left.map(([id]) => id).join(', ')}`;
        return amount > 0 && amount * 100 <= found[1] ? true : `at most ${usd(found[1])} there`;
      },
      run: ({ amount = 0, text = '' }) => {
        const provider = left.find(([id]) => text.toLowerCase().includes(id))?.[0];
        if (!provider) return '';
        const amountCents = Math.round(amount * 100);
        deals.set((s) => void (s.nvidia.credits[provider] = amountCents));
        return grantCredits({
          provider,
          amountCents,
          from: { ...INCEPTION, actorId: nvidia()?.id },
          why: 'As a member of NVIDIA Inception you receive credits from one of our cloud partners.',
          at: clock.now()
        });
      }
    });
  const actor = nvidia();
  const proven = actor && actor.relation.sentiment >= 15 && actor.relation.familiarity >= 20;
  if (proven && !embargoed() && (!grantedAt || clock.now() - grantedAt > 365 * DAY))
    abilities.push({
      id: 'grant_hardware',
      what: 'give the player a GPU for free under the academic and developer grant programme. Perhaps one applicant in fifty gets it: only for work that is already public, that others use, and that you have looked at yourself. text: the card (rtx-pro-6000 or rtx-5090), how many (1 or 2) and what they commit to publish in return, with a deadline.',
      allow: ({ text }) => ((text?.length ?? 0) > 20 ? true : 'say which card, how many and for what'),
      run: ({ text }) => {
        deals.set((s) => void (s.nvidia.grantedAt = clock.now()));
        orderDraft({
          actorId: actor.id,
          email: 'hardwaregrant@nvidia.com',
          companyId: company?.id,
          transcript: mailsWith(actor),
          terms: `Hardware grant, no payment. NVIDIA ships the card, the player publishes in return: ${text}`
        });
        publishHeadline({
          title: `NVIDIA grants hardware to ${company?.name ?? 'an independent developer'}`,
          facts: `NVIDIA selected ${company?.name ?? 'an independent developer'} for a hardware grant: ${text}`,
          kind: 'research',
          about: 'player',
          actorId: actor.id,
          importance: 0.25,
          tags: ['nvidia', 'grant']
        });
        return `NVIDIA approved a hardware grant for the player: ${text}`;
      }
    });
  return abilities;
}

function facts(): string {
  const company = actingCompany();
  const { inception, credits } = deals.get().nvidia;
  const quotes = (datacenter()?.quotes() ?? []).filter(({ vendor }) => vendor === 'NVIDIA').slice(0, 4);
  const sites = homes();
  return [
    company
      ? `Customer record: ${company.legalName || company.name}, ${company.type}, ${company.status}, ${company.sector}. ${company.valuationCents ? `Last valued at ${usd(company.valuationCents, { compact: true })}.` : 'No known funding.'}`
      : 'No company on record, only a private person.',
    inception ? 'Member of NVIDIA Inception.' : 'Not a member of Inception.',
    Object.keys(credits).length > 0 &&
      `Partner credits given: ${Object.entries(credits)
        .map(([id, cents]) => `${id} ${usd(cents)}`)
        .join(', ')}.`,
    `Bought from us so far: ${usd(spentHere())}. Allocation now: ${allocation()} systems per order.`,
    quotes.length > 0 &&
      `Quotes: ${quotes.map((q) => `${q.number} ${usd(q.totalCents, { compact: true })} (${q.status})`).join(', ')}.`,
    sites.length > 0
      ? `Their sites: ${sites.map((s) => `${s.name}, ${s.kind}, ${s.powerKw} kW`).join('; ')}.`
      : 'They have nowhere to put a server.',
    embargoed() &&
      'Export: their country is under US restrictions for data centre GPUs. Nothing may be sold or shipped there.'
  ]
    .filter(Boolean)
    .join(' ');
}

const ROLE = `NVIDIA's front office for customers: enterprise sales for DGX and HGX systems, the Inception programme for startups, and developer relations. Very busy; demand is far above supply, so nobody has to be persuaded to buy and small fish wait. Mail that does not say who, what for, how many and by when gets a short list of questions or no answer. Before any quote you want to know: the workload, the site with power and cooling, who pays and how, the end user and the country (export compliance). You ask uncomfortable questions when the numbers do not fit: a two-person company that wants 64 systems is asked for proof of funds. No discounts for asking; at most a better lead time for real volume. GeForce cards are sold in shops, not here. Partnerships, logos and joint announcements are decided rarely, for companies with real users, and never in the first mail. You never promise what is not among your abilities. Staff sign with the team name, no personal names of real employees.`;

export const openNvidia = (): Unsubscribe =>
  openDesk({
    id: 'nvidia.sales',
    org: 'NVIDIA',
    addresses: [FROM.email, 'nvidia.com'],
    role: ROLE,
    facts,
    abilities: () => [...quoteAbility(), ...inceptionAbilities()]
  });
