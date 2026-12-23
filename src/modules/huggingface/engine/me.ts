import { clock } from '@/kernel/clock';
import { currentAccount, useAccount } from '@/world/accounts';
import { accountsState } from '@/world/accounts-state';
import { controls, holdings } from '@/world/holdings';
import { createSlice } from '@/kernel/slice';
import { hub } from './state';
import type { SimAccount } from '@/contracts/identity';
import type { Id } from '@/contracts/common';
import type { HubOrg, Person } from './types';

export const SERVICE = 'huggingface';

/** Whose Hub namespace belongs to which real organisation. Names only; everything else comes from the mirror. */
const NAMESPACES: Record<string, string> = {
  'deepseek-ai': 'deepseek.com',
  qwen: 'qwen.ai',
  mistralai: 'mistral.ai',
  'meta-llama': 'ai.meta.com',
  facebook: 'ai.meta.com',
  'meta-models': 'ai.meta.com',
  google: 'deepmind.google',
  openai: 'openai.com',
  anthropic: 'anthropic.com',
  'xai-org': 'x.ai',
  moonshotai: 'moonshot.ai',
  'zai-org': 'z.ai',
  minimaxai: 'minimax.io',
  coherelabs: 'cohere.com',
  'perplexity-ai': 'perplexity.ai',
  huggingface: 'huggingface.co',
  huggingfacetb: 'huggingface.co',
  huggingfacefw: 'huggingface.co',
  huggingfaceh4: 'huggingface.co',
  nvidia: 'nvidia.com',
  microsoft: 'microsoft.com',
  apple: 'apple.com',
  amazon: 'amazon.com',
  intel: 'intel.com',
  amd: 'amd.com',
  'ibm-granite': 'ibm.com',
  databricks: 'databricks.com',
  snowflake: 'snowflake.com'
};

export const domainOf = (namespace: string): string | undefined => NAMESPACES[namespace.toLowerCase()];
/** The namespace a lab publishes under: its first one in the table, or its name. */
export const namespaceOf = (domain: string): string | undefined =>
  Object.entries(NAMESPACES).find(([, known]) => known === domain)?.[0];

/** Everywhere it publishes, the main one first. */
export const namespacesOf = (domain = ''): string[] =>
  Object.entries(NAMESPACES)
    .filter(([, known]) => known === domain)
    .map(([namespace]) => namespace);

/** The signed-in account, once its username is confirmed. */
export const me = (): (SimAccount & { username: string }) | null => {
  const account = currentAccount(SERVICE);
  return account?.username ? (account as SimAccount & { username: string }) : null;
};
/** Why Hugging Face locked the account, if it did: no new repositories and no discussions, but what is there can be put right. */
export const lockOf = (account: SimAccount | null = me()): string | undefined =>
  account?.restriction && account.restriction.kind !== 'limited' ? account.restriction.reason : undefined;
export const LOCKED = '403 Forbidden: Your account has been locked. Write to website@huggingface.co.';

/** People of this world who have an account of their own there, because they work with the player. */
export const colleagues = createSlice('huggingface.colleagues', () => ({
  byName: {} as Record<string, { actorId: Id; username: string; avatarUrl?: string }>
}));
const colleagueNamed = (username: string): (SimAccount & { username: string }) | null => {
  const found = colleagues.get().byName[username.toLowerCase()];
  return found
    ? {
        id: found.actorId,
        service: SERVICE,
        username: found.username,
        displayName: found.username,
        avatarUrl: found.avatarUrl,
        via: 'password',
        twoFactor: false,
        createdAt: 0
      }
    : null;
};

/** Whose name stands on a token, also when somebody else is signed in on the phone. */
export const accountNamed = (username: string): (SimAccount & { username: string }) | null =>
  (Object.values(accountsState.get().accounts).find(
    (account) => account.service === SERVICE && account.username?.toLowerCase() === username.toLowerCase()
  ) as (SimAccount & { username: string }) | undefined) ?? colleagueNamed(username);
export const useMe = (): (SimAccount & { username: string }) | null => {
  const account = useAccount(SERVICE);
  return account?.username ? (account as SimAccount & { username: string }) : null;
};

export const myOrgs = (account = me()): HubOrg[] =>
  account
    ? Object.values(hub.get().orgs).filter(
        (org) => org.ownerId === account.id || org.members?.some(({ actorId }) => actorId === account.id)
      )
    : [];
const mayWrite = (org: HubOrg, accountId: Id): boolean =>
  org.ownerId === accountId ||
  !!org.members?.some(({ actorId, role }) => actorId === accountId && role !== 'read');

/** Real organisations the player bought: their Hub namespace comes with the company. */
export const boughtNamespaces = (): string[] =>
  Object.values(holdings.get().items)
    .filter(({ companyId, domain }) => domain && controls(companyId))
    .flatMap(({ domain }) => Object.entries(NAMESPACES).filter(([, known]) => known === domain))
    .map(([namespace]) => namespace);

/** Everywhere the player may create repos, their own name first. */
export function namespaces(account = me()): string[] {
  if (!account) return [];
  const orgs = myOrgs(account).filter((org) => mayWrite(org, account.id));
  const theirs = !!colleagues.get().byName[account.username.toLowerCase()];
  return [account.username, ...orgs.map(({ name }) => name), ...(theirs ? [] : boughtNamespaces())];
}
/** In an organisation they belong to, whatever they may do there. */
export const belongs = (owner: string, account = me()): boolean =>
  myOrgs(account).some(({ name }) => name.toLowerCase() === owner.toLowerCase());

export const owns = (owner: string, account = me()): boolean =>
  namespaces(account).some((name) => name.toLowerCase() === owner.toLowerCase());

export const asPerson = (account = me()): Person => {
  const colleague = account && colleagues.get().byName[account.username.toLowerCase()];
  return {
    name: account?.username ?? 'deleted',
    avatarUrl: account?.avatarUrl,
    ...(colleague
      ? { actorId: colleague.actorId, provenance: 'fictional' as const }
      : { provenance: 'player' as const })
  };
};

export const orgNamed = (name: string): HubOrg | undefined => hub.get().orgs[name.toLowerCase()];
export const isPro = ({ proSince, proUntil } = hub.get()): boolean =>
  proSince !== null && (proUntil === null || proUntil > clock.now());
