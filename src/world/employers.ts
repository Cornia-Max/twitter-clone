import { getActor, rememberActor } from './actors';
import { actorOfDomain } from './desks';
import { findOrg, orgActor } from './orgs';
import type { Actor } from '@/contracts/actors';

/** An organisation somebody could want to run, as a shelf shows it. */
export interface Employer {
  name: string;
  domain: string;
  about?: string;
  /** One true line that says what it is, for the shelf the player reads first. */
  line?: string;
}

/** A shelf to browse, nothing more: whatever is not on it is found by search and works the same. */
export const SHELVES: { title: string; items: Employer[] }[] = [
  {
    title: 'AI labs',
    items: [
      { name: 'Anthropic', domain: 'anthropic.com', line: 'Makes Claude. San Francisco.' },
      { name: 'OpenAI', domain: 'openai.com', line: 'Makes ChatGPT. San Francisco.' },
      { name: 'xAI', domain: 'x.ai', line: 'Makes Grok. Palo Alto.' },
      { name: 'Google DeepMind', domain: 'deepmind.google', line: 'Makes Gemini, inside Google. London.' },
      { name: 'Mistral AI', domain: 'mistral.ai', line: 'Open models and Le Chat. Paris.' },
      { name: 'DeepSeek', domain: 'deepseek.com', line: 'Open models at a low price. Hangzhou.' },
      { name: 'Perplexity', domain: 'perplexity.ai', line: 'Answers with sources. San Francisco.' },
      { name: 'Hugging Face', domain: 'huggingface.co', line: 'Where models and data are shared. New York.' }
    ]
  },
  {
    title: 'Chips',
    items: [
      { name: 'NVIDIA', domain: 'nvidia.com' },
      { name: 'AMD', domain: 'amd.com' },
      { name: 'TSMC', domain: 'tsmc.com' },
      { name: 'Intel', domain: 'intel.com' },
      { name: 'ASML', domain: 'asml.com' },
      { name: 'Arm', domain: 'arm.com' }
    ]
  },
  {
    title: 'Clouds',
    items: [
      { name: 'Spheron', domain: 'spheron.network' },
      { name: 'CoreWeave', domain: 'coreweave.com' },
      { name: 'RunPod', domain: 'runpod.io' },
      { name: 'Lambda', domain: 'lambda.ai' },
      { name: 'Cloudflare', domain: 'cloudflare.com' },
      { name: 'Vercel', domain: 'vercel.com' }
    ]
  },
  {
    title: 'On every phone',
    items: [
      { name: 'X', domain: 'x.com' },
      { name: 'Apple', domain: 'apple.com' },
      { name: 'Google', domain: 'google.com' },
      { name: 'Meta', domain: 'meta.com' },
      { name: 'Microsoft', domain: 'microsoft.com' },
      { name: 'Spotify', domain: 'spotify.com' },
      { name: 'TikTok', domain: 'tiktok.com' },
      { name: 'Discord', domain: 'discord.com' }
    ]
  },
  {
    title: 'Cars and rockets',
    items: [
      { name: 'Tesla', domain: 'tesla.com' },
      { name: 'SpaceX', domain: 'spacex.com' },
      { name: 'Ferrari', domain: 'ferrari.com' },
      { name: 'Toyota', domain: 'toyota.com' },
      { name: 'BMW', domain: 'bmw.com' },
      { name: 'Boeing', domain: 'boeing.com' }
    ]
  },
  {
    title: 'Film and games',
    items: [
      { name: 'Netflix', domain: 'netflix.com' },
      { name: 'Disney', domain: 'thewaltdisneycompany.com' },
      { name: 'Nintendo', domain: 'nintendo.com' },
      { name: 'Rockstar Games', domain: 'rockstargames.com' },
      { name: 'A24', domain: 'a24films.com' },
      { name: 'Epic Games', domain: 'epicgames.com' }
    ]
  },
  {
    title: 'Food and shops',
    items: [
      { name: 'KFC', domain: 'kfc.com' },
      { name: 'McDonald\u2019s', domain: 'mcdonalds.com' },
      { name: 'Coca-Cola', domain: 'coca-cola.com' },
      { name: 'Starbucks', domain: 'starbucks.com' },
      { name: 'Nike', domain: 'nike.com' },
      { name: 'Amazon', domain: 'amazon.com' }
    ]
  },
  {
    title: 'Clubs',
    items: [
      { name: 'Real Madrid', domain: 'realmadrid.com' },
      { name: 'Manchester United', domain: 'manutd.com' },
      { name: 'FC Barcelona', domain: 'fcbarcelona.com' },
      { name: 'Arsenal', domain: 'arsenal.com' },
      { name: 'Borussia Dortmund', domain: 'bvb.de' },
      { name: 'FC Bayern', domain: 'fcbayern.com' }
    ]
  },
  {
    title: 'Money',
    items: [
      { name: 'JPMorgan Chase', domain: 'jpmorganchase.com' },
      { name: 'Goldman Sachs', domain: 'goldmansachs.com' },
      { name: 'Visa', domain: 'visa.com' },
      { name: 'Stripe', domain: 'stripe.com' },
      { name: 'Coinbase', domain: 'coinbase.com' },
      { name: 'Robinhood', domain: 'robinhood.com' }
    ]
  }
];

export const hostOf = (address: string): string =>
  address
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');
/** A website address rather than a name. */
export const isAddress = (text: string): boolean =>
  /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(hostOf(text));

/** The one mind behind an organisation. Those outside of the directory get theirs here, with what was just read. */
export function employerActor({ name, domain, about }: Employer): Actor {
  const org = findOrg(domain);
  if (org) return orgActor(org);
  const known = actorOfDomain(domain);
  if (known) {
    if (about && !known.bio) return rememberActor({ ...known, bio: about });
    return known;
  }
  return (
    getActor(`org:${domain}`) ??
    rememberActor({
      id: `org:${domain}`,
      kind: 'org',
      name,
      real: true,
      simulatable: true,
      handles: { email: domain },
      website: `https://${domain}`,
      bio: about,
      interests: [],
      voice: 'official and to the point',
      traits: {
        warmth: 0.4,
        skepticism: 0.7,
        humor: 0.15,
        generosity: 0.2,
        techSavvy: 0.5,
        temper: 0.4,
        activity: 0.5
      },
      reach: 5000,
      relation: { sentiment: 0, familiarity: 0, notes: [] }
    })
  );
}
