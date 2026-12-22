import { clock } from '@/kernel/clock';
import { currentAccount, useAccount } from '@/world/accounts';
import { accountsState } from '@/world/accounts-state';
import { controls, holdings } from '@/world/holdings';
import { hub } from './state';
import type { SimAccount } from '@/contracts/identity';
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

/** The signed-in account, once its username is confirmed. */
export const me = (): (SimAccount & { username: string }) | null => {
  const account = currentAccount(SERVICE);
  return account?.username ? (account as SimAccount & { username: string }) : null;
};
/** Whose name stands on a token, also when somebody else is signed in on the phone. */
export const accountNamed = (username: string): (SimAccount & { username: string }) | null =>
  (Object.values(accountsState.get().accounts).find(
    (account) => account.service === SERVICE && account.username?.toLowerCase() === username.toLowerCase()
  ) as (SimAccount & { username: string }) | undefined) ?? null;
export const useMe = (): (SimAccount & { username: string }) | null => {
  const account = useAccount(SERVICE);
  return account?.username ? (account as SimAccount & { username: string }) : null;
};

export const myOrgs = (account = me()): HubOrg[] =>
  account ? Object.values(hub.get().orgs).filter((org) => org.ownerId === account.id) : [];

/** Real organisations the player bought: their Hub namespace comes with the company. */
export const boughtNamespaces = (): string[] =>
  Object.values(holdings.get().items)
    .filter(({ companyId, domain }) => domain && controls(companyId))
    .flatMap(({ domain }) => Object.entries(NAMESPACES).filter(([, known]) => known === domain))
    .map(([namespace]) => namespace);

/** Everywhere the player may create repos, their own name first. */
export function namespaces(account = me()): string[] {
  return account ? [account.username, ...myOrgs(account).map(({ name }) => name), ...boughtNamespaces()] : [];
}

export const owns = (owner: string, account = me()): boolean =>
  namespaces(account).some((name) => name.toLowerCase() === owner.toLowerCase());

export const asPerson = (account = me()): Person => ({
  name: account?.username ?? 'deleted',
  avatarUrl: account?.avatarUrl,
  provenance: 'player'
});

export const orgNamed = (name: string): HubOrg | undefined => hub.get().orgs[name.toLowerCase()];
export const isPro = ({ proSince, proUntil } = hub.get()): boolean =>
  proSince !== null && (proUntil === null || proUntil > clock.now());
