import { describeCompany, isAbroad } from '@/world/companies';
import { getActor } from '@/world/actors';
import { companies, currentCompany } from '@/world/company';
import { isLinkService } from '@/world/desks';
import { roleIn, roleLine } from '@/world/inname';
import { money } from '@/world/money';
import { orgOf } from '@/world/orgs';
import { talkWith } from '@/world/partners';
import { playerName } from '@/world/player';
import { isOwnStage, mayChange, placeOf, siteOf } from '@/world/sites';
import { tryService } from '@/kernel/services';
import { getBrand } from '@/ui/brands';
import type { Actor } from '@/contracts/actors';
import type { Agreement } from '@/contracts/agreements';
import type { Company } from '@/contracts/company';
import type { CloudProvider } from '@/contracts/compute';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Sector } from '@/world/orgs';
import type { Means } from './terms';

export const DEALS = 'deals';

export const companyOf = (id: Id | undefined): Company | undefined =>
  id ? companies.get().items[id] : undefined;

/** The company the player is acting for, unless it is gone. */
export function actingCompany(id?: Id): Company | undefined {
  const company = companyOf(id) ?? currentCompany() ?? undefined;
  return company && ['active', 'delinquent', 'chapter11'].includes(company.status) ? company : undefined;
}

/** How the player's side is named in a contract. */
export const partyName = (companyId?: Id): string =>
  companyOf(companyId)?.legalName || companyOf(companyId)?.name || roleIn(companyId)?.name || playerName();

export const hostOf = (actor: Actor): string | undefined => {
  const host = actor.website && placeOf(actor.website).host;
  // The link in a profile on X is often one to a list of links: that company is not theirs.
  return host && !isLinkService(host) ? host : orgOf(actor)?.domain;
};

/** Where contracts and letters of this side come from. */
export function writesFrom(actor: Actor, email?: string): string {
  if (email?.includes('@')) return email;
  const known = actor.handles.email;
  if (known?.includes('@')) return known;
  const domain = known ?? hostOf(actor);
  if (!domain && actor.real && isOrganisation(actor) && actor.handles.x)
    return `legal@${actor.handles.x.toLowerCase()}.com`;
  return domain ? `legal@${domain}` : `${actor.id.replace(/[^a-z0-9]/gi, '')}@gmail.com`;
}

/** What an organisation of this kind can put into one contract without asking its board: public orders of magnitude. */
const SIZE: Record<Sector, Cents> = {
  ai: 5_000_000_000,
  evaluator: 50_000_000,
  chips: 10_000_000_000,
  cloud: 5_000_000_000,
  platform: 5_000_000_000,
  software: 1_000_000_000,
  finance: 5_000_000_000,
  investor: 20_000_000_000,
  retail: 1_000_000_000,
  government: 10_000_000_000,
  regulator: 100_000_000,
  media: 100_000_000
};

export function capOf(actor: Actor): Cents {
  const org = orgOf(actor);
  if (org) return SIZE[org.sector];
  if (actor.kind === 'org' || actor.kind === 'service')
    return Math.round(Math.min(1_000_000_000, Math.max(2_500_000, actor.reach * 1000)));
  if (actor.kind === 'public_figure') return 500_000_000;
  return /investor|founder|partner|director|executive|owner|ceo/i.test(
    `${actor.occupation ?? ''} ${actor.headline ?? ''}`
  )
    ? 50_000_000
    : 1_000_000;
}

/** Clouds and labs where prepaid credits mean something here. */
const PROVIDERS = ['runpod', 'vast', 'spheron', 'anthropic', 'openai'];
export const creditProviders = (): string[] => [
  ...new Set([
    ...PROVIDERS,
    ...Object.values(money.get().accounts)
      .filter(({ kind }) => kind === 'prepaid')
      .map(({ institution }) => institution)
  ])
];
export const providerName = (id: string): string => getBrand(id)?.name ?? id;

export function playerNames(companyId?: Id): string[] {
  const company = companyOf(companyId);
  const me = tryService('social')?.me();
  const names = [company?.name ?? playerName(), company?.domain, me && `@${me.handle}`];
  return [...new Set(names.filter((n): n is string => !!n && n.length > 1))];
}

export const theirNames = (actor: Actor): string[] =>
  [actor.name, actor.handles.x && `@${actor.handles.x}`, hostOf(actor)].filter(
    (n): n is string => !!n && n.length > 1
  );

export const isOrganisation = (actor: Actor): boolean => actor.kind === 'org' || actor.kind === 'service';

/** GPU clouds whose consoles are in this phone, by the address of the company. */
const CLOUDS: Record<string, CloudProvider> = {
  'runpod.io': 'runpod',
  'vast.ai': 'vast',
  'spheron.network': 'spheron',
  'spheron.ai': 'spheron'
};
export const cloudOf = (actor: Actor): CloudProvider | undefined =>
  CLOUDS[hostOf(actor) ?? orgOf(actor)?.domain ?? ''];
/** Whoever has so many GPUs, or so much money for them, that they can put a cluster at somebody's disposal elsewhere. */
const GIVES_COMPUTE: Sector[] = ['chips', 'cloud', 'platform', 'investor', 'government', 'ai'];

function cloudsOf(actor: Actor, sector: Sector | undefined): Means['clouds'] {
  const own = cloudOf(actor);
  const cloud = tryService('cloud');
  const ids = own ? [own] : sector && GIVES_COMPUTE.includes(sector) ? Object.values(CLOUDS) : [];
  return cloud
    ? [...new Set(ids)]
        .map((id) => ({
          id,
          name: providerName(id),
          skus: cloud.listPrices(id).map((one) => ({ id: one.skuId, hourlyCents: one.hourlyCents }))
        }))
        .filter(({ skus }) => skus.length)
    : [];
}

export function meansOf(actor: Actor, companyId?: Id): Means {
  const org = isOrganisation(actor);
  const sector = orgOf(actor)?.sector;
  // Many a star links to a shop or a list of links, but gets their mail at their own address.
  const site = siteOf(actor.id);
  const host = site && (org || isOwnStage(actor, site)) ? site : undefined;
  const own = cloudOf(actor);
  return {
    capCents: capOf(actor),
    host: host && mayChange(actor.id, host) === true ? host : undefined,
    theirNames: theirNames(actor),
    playerNames: playerNames(companyId),
    playerHasShares: !!companyOf(companyId),
    theyHaveShares: org && sector !== 'government' && sector !== 'regulator',
    // A cloud gives credits at home, not at a competitor.
    providers: own ? [own] : creditProviders(),
    // A private person who sells work sells exactly that: the logo, the website, the photographs.
    partners: !!talkWith(actor.id) || actor.kind === 'persona',
    skus: (tryService('compute')?.skus() ?? []).map(({ id, name, msrpUsd }) => ({ id, name, msrpUsd })),
    clouds: cloudsOf(actor, sector),
    shipsNothing: !!cloudOf(actor)
  };
}

/** Addresses under which something of the player's is really online. */
export const playerHosts = (): string[] => [
  ...new Set(
    (tryService('web')?.projects() ?? []).flatMap(({ defaultHost, domains, productionId }) =>
      productionId
        ? [
            ...domains.filter(({ verified, redirect }) => verified && !redirect).map(({ name }) => name),
            defaultHost
          ]
        : []
    )
  )
];

/** What the other side can look up about the player's side: names, addresses, public numbers. */
export function playerFacts(companyId?: Id): string {
  const role = roleIn(companyId);
  if (role) return `${roleLine(role)} The contract is one with ${role.name}, which signs through them.`;
  const company = companyOf(companyId);
  const sites = playerHosts();
  const hub = tryService('hub')?.whoami();
  const me = tryService('social')?.me();
  return [
    company
      ? `The player signs for ${company.legalName || company.name}, a ${isAbroad(company) ? describeCompany(company) : `${company.state} ${company.type}`}${company.fileNumber ? `, file number ${company.fileNumber}` : ''}. ${company.description}`
      : `The player signs personally as ${playerName()}.`,
    sites.length > 0 && `Websites of the player that are online: ${sites.slice(0, 4).join(', ')}.`,
    me && `On X: @${me.handle}, ${me.followers.toLocaleString('en-US')} followers.`,
    hub && `On Hugging Face: ${hub.username}.`
  ]
    .filter(Boolean)
    .join(' ');
}

const date = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });

/** Numbered duties with their state, as every prompt about a contract shows them. */
export function stateOf(agreement: Agreement): string {
  const { title, status, signedAt, endsAt, obligations } = agreement;
  return [
    `"${title}" (${status}${signedAt ? `, signed ${date(signedAt)}` : ''}${endsAt ? `, runs until ${date(endsAt)}` : ''})`,
    ...obligations.map((o, i) =>
      [
        `#${i + 1} ${o.by === 'player' ? 'player' : 'they'}: ${o.text}`,
        o.check?.kind === 'payment' && `$${(o.check.amountCents / 100).toLocaleString('en-US')}`,
        o.check?.kind === 'exclusivity' ? 'standing' : o.status,
        o.done && o.everyMs && `${o.done} times so far`,
        o.status !== 'met' && o.dueAt && `due ${date(o.dueAt)}`
      ]
        .filter(Boolean)
        .join(', ')
    )
  ].join('\n');
}

export const actorFor = (agreement: Agreement): Actor | undefined => getActor(agreement.counterpartyId);
