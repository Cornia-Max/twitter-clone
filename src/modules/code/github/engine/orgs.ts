import { controls, holdings } from '@/world/holdings';
import { findOrg, orgOf } from '@/world/orgs';
import { getActor } from '@/world/actors';
import type { Id } from '@/contracts/common';

/** Whose GitHub name belongs to which real organisation. The first name of each is the main one. */
const NAMES: Record<string, string> = {
  qwenlm: 'qwen.ai',
  'xai-org': 'x.ai',
  moonshotai: 'moonshot.ai',
  'zai-org': 'z.ai',
  'minimax-ai': 'minimax.io',
  facebookresearch: 'ai.meta.com',
  'meta-llama': 'ai.meta.com',
  'google-deepmind': 'deepmind.google',
  mistralai: 'mistral.ai',
  'cohere-ai': 'cohere.com',
  perplexityai: 'perplexity.ai',
  aws: 'aws.amazon.com',
  'deepseek-ai': 'deepseek.com',
  anthropics: 'anthropic.com',
  openai: 'openai.com',
  huggingface: 'huggingface.co',
  nvidia: 'nvidia.com',
  microsoft: 'microsoft.com',
  google: 'google.com',
  apple: 'apple.com',
  vercel: 'vercel.com',
  stripe: 'stripe.com',
  cloudflare: 'cloudflare.com',
  netflix: 'netflix.com',
  spotify: 'spotify.com',
  discord: 'discord.com',
  slackhq: 'slack.com',
  github: 'github.com'
};

export const domainOf = (login: string): string | undefined => NAMES[login.toLowerCase()];

/** The accounts of a company there. */
export const loginsOf = (companyId: Id): string[] => {
  const actor = getActor(companyId);
  const domain = holdings.get().items[companyId]?.domain ?? (actor && orgOf(actor)?.domain);
  return domain
    ? Object.entries(NAMES)
        .filter(([, known]) => known === domain)
        .map(([login]) => login)
    : [];
};

/** The company behind an account there, when the player runs it. */
export function leads(login: string): Id | null {
  const domain = domainOf(login);
  if (!domain) return null;
  const known = Object.values(holdings.get().items).find(
    ({ companyId }) => controls(companyId) && loginsOf(companyId).includes(login.toLowerCase())
  );
  return known?.companyId ?? null;
}

export const orgNamed = (login: string): ReturnType<typeof findOrg> => {
  const domain = domainOf(login);
  return domain ? findOrg(domain) : undefined;
};
