import { mirror } from '@/mirror';
import { companies } from '@/world/company';
import { ORGS } from '@/world/orgs';
import { nameKey, sameName } from './names';
import { registry } from './state';
import type { Company } from '@/contracts/company';
import type { Id } from '@/contracts/common';
import type { RegisteredEntity } from './state';

/**
 * The public register of Delaware companies: those of this world, plus the real ones that the open Global LEI Index
 * knows (it carries their Delaware file numbers and registered agents).
 */

interface LeiRecord {
  attributes?: {
    entity?: {
      legalName?: { name?: string };
      legalAddress?: { addressLines?: string[]; city?: string; region?: string; postalCode?: string };
      registeredAs?: string | null;
      jurisdiction?: string;
      category?: string;
      legalForm?: { id?: string; other?: string | null };
      status?: string;
      creationDate?: string;
    };
  };
}

const KINDS: Record<string, string> = {
  XTIQ: 'Corporation',
  HZEH: 'Limited Liability Company',
  T91T: 'Limited Partnership',
  '4FSX': 'Statutory Trust'
};

function toEntity({ attributes }: LeiRecord): RegisteredEntity | null {
  const entity = attributes?.entity;
  if (!entity?.legalName?.name || !entity.registeredAs) return null;
  const { legalAddress } = entity;
  const lines = legalAddress?.addressLines ?? [];
  const agent = lines.find((line) => /^c\/o/i.test(line));
  return {
    fileNumber: entity.registeredAs.replace(/\D/g, ''),
    name: entity.legalName.name.toUpperCase(),
    kind:
      KINDS[entity.legalForm?.id ?? ''] ??
      (/\bL\.?L\.?C\b/i.test(entity.legalName.name) ? KINDS.HZEH : 'Corporation'),
    residency: 'Domestic',
    state: 'DELAWARE',
    formedAt: entity.creationDate ? Date.parse(entity.creationDate) : undefined,
    active: entity.status !== 'INACTIVE',
    agent: legalAddress && {
      name: (agent?.replace(/^c\/o\s*/i, '') ?? 'NOT LISTED').toUpperCase(),
      address: lines
        .filter((line) => line !== agent)
        .join(', ')
        .toUpperCase(),
      city: (legalAddress.city ?? '').toUpperCase(),
      state: (legalAddress.region ?? 'US-DE').replace('US-', ''),
      zip: legalAddress.postalCode ?? ''
    }
  };
}

const ownKind = (type: Company['type']): string =>
  type === 'LLC'
    ? 'Limited Liability Company'
    : type === 'Sole Proprietorship'
      ? 'Trade Name'
      : 'Corporation';

export const ownEntity = (company: Company): RegisteredEntity | null =>
  company.fileNumber
    ? {
        fileNumber: company.fileNumber,
        name: company.legalName.toUpperCase(),
        kind: ownKind(company.type),
        residency: 'Domestic',
        state: company.state.toUpperCase(),
        formedAt: company.incorporatedAt,
        active: company.status !== 'dissolved',
        companyId: company.id,
        agent: agentAddress(registry.get().papers[company.id]?.registeredAgent)
      }
    : null;

export const AGENTS = [
  {
    name: 'Legalinc Corporate Services Inc.',
    line: '131 Continental Dr, Suite 305',
    city: 'Newark',
    zip: '19713',
    yearly: 10_000
  },
  {
    name: 'Harvard Business Services, Inc.',
    line: '16192 Coastal Highway',
    city: 'Lewes',
    zip: '19958',
    yearly: 5_000
  },
  {
    name: 'The Corporation Trust Company',
    line: 'Corporation Trust Center, 1209 Orange St',
    city: 'Wilmington',
    zip: '19801',
    yearly: 32_100
  },
  {
    name: 'Northwest Registered Agent Service, Inc.',
    line: '8 The Green, Suite B',
    city: 'Dover',
    zip: '19901',
    yearly: 12_500
  }
];
const agentAddress = (name: string | undefined): RegisteredEntity['agent'] => {
  const agent = AGENTS.find((a) => a.name === name) ?? AGENTS[0];
  return {
    name: agent.name.toUpperCase(),
    address: agent.line.toUpperCase(),
    city: agent.city.toUpperCase(),
    state: 'DE',
    zip: agent.zip
  };
};

async function ask(query: string): Promise<RegisteredEntity[] | null> {
  const answer = await mirror.raw(
    `https://api.gleif.org/api/v1/lei-records?${query}&filter[entity.jurisdiction]=US-DE&page[size]=50`
  );
  if (answer?.status !== 200) return null;
  try {
    const { data } = JSON.parse(answer.body) as { data?: LeiRecord[] };
    const found = (data ?? []).map(toEntity).filter((e): e is RegisteredEntity => !!e);
    if (found.length)
      registry.set((s) => {
        for (const entity of found) s.seen[entity.fileNumber] = entity;
        const keys = Object.keys(s.seen);
        for (const old of keys.slice(0, Math.max(0, keys.length - 500))) delete s.seen[old];
      });
    return found;
  } catch {
    return null;
  }
}

const own = (): RegisteredEntity[] =>
  Object.values(companies.get().items)
    .map(ownEntity)
    .filter((e): e is RegisteredEntity => !!e);

const unique = (entities: RegisteredEntity[]): RegisteredEntity[] =>
  entities.filter((e, i) => entities.findIndex((x) => x.fileNumber === e.fileNumber) === i);

/** Search by the beginning of a name, as the state's own search does. `online` is false when only known names answer. */
export async function searchNames(name: string): Promise<{ entities: RegisteredEntity[]; online: boolean }> {
  const key = nameKey(name);
  if (!key) return { entities: [], online: true };
  const remote = await ask(`filter[entity.legalName]=${encodeURIComponent(name.trim())}`);
  const pool = [...own(), ...(remote ?? Object.values(registry.get().seen))];
  const entities = unique(pool)
    .filter((e) => nameKey(e.name).startsWith(key))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { entities: entities.slice(0, 50), online: remote !== null };
}

export async function searchNumber(fileNumber: string): Promise<RegisteredEntity | null> {
  const wanted = fileNumber.replace(/\D/g, '');
  const known = own().find((e) => e.fileNumber === wanted) ?? registry.get().seen[wanted];
  if (known) return known;
  return (await ask(`filter[entity.registeredAs]=${wanted}`))?.find((e) => e.fileNumber === wanted) ?? null;
}

/** Whoever already uses a name that cannot be told apart from this one. */
export async function takenBy(name: string, except?: Id): Promise<RegisteredEntity | null> {
  const mine = Object.values(companies.get().items).find(
    (c) => c.id !== except && c.status !== 'dissolved' && c.status !== 'filing' && sameName(c.legalName, name)
  );
  if (mine)
    return (
      ownEntity(mine) ?? {
        fileNumber: '',
        name: mine.legalName.toUpperCase(),
        kind: ownKind(mine.type),
        residency: 'Domestic',
        state: 'DELAWARE',
        active: true
      }
    );
  const { entities } = await searchNames(name);
  const found = entities.find((e) => e.active && e.companyId !== except && sameName(e.name, name));
  if (found) return found;
  const org = ORGS.find((o) => sameName(o.name, name));
  return org
    ? {
        fileNumber: '',
        name: org.name.toUpperCase(),
        kind: 'Corporation',
        residency: 'Domestic',
        state: 'DELAWARE',
        active: true
      }
    : null;
}

/** Well-known organisations whose name is part of this one: their lawyers may care. */
export const namesake = (name: string) => {
  const words = ` ${nameKey(name)} `;
  return ORGS.find(
    (o) => nameKey(o.name).length >= 4 && words.includes(` ${nameKey(o.name)} `) && !sameName(o.name, name)
  );
};
