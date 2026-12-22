import type { GripId } from './types';

/*
 * Who depends on whom, as published by the companies themselves or widely reported. Names and facts only: what anybody
 * makes of it is their own decision. One row each: who holds it | what | who needs it | what exactly, and why.
 */

export interface Tie {
  by: string;
  grip: GripId;
  on: string;
  thing: string;
}

const ties = (rows: string): Tie[] =>
  rows
    .trim()
    .split('\n')
    .flatMap((row) => {
      const [by, grip, whom, thing] = row.trim().split('|');
      return whom.split(' ').map((on) => ({ by, grip: grip as GripId, on, thing }));
    });

export const TIES: Tie[] = ties(`
  cloud.google.com|cloud|anthropic.com|TPUs and servers Claude runs on
  cloud.google.com|cloud|midjourney.com|TPUs and servers Midjourney runs on
  cloud.google.com|cloud|openai.com|part of the servers ChatGPT runs on
  cloud.google.com|cloud|spotify.com paypal.com salesforce.com|servers and data
  deepmind.google|model|apple.com|Gemini behind the new Siri
  deepmind.google|model|samsung.com|Gemini in Galaxy phones
  deepmind.google|model|cursor.com github.com perplexity.ai|Gemini models to choose from
  aws.amazon.com|cloud|anthropic.com|Trainium chips and servers, the largest part of what Claude runs on
  aws.amazon.com|cloud|openai.com|servers with NVIDIA chips
  aws.amazon.com|cloud|netflix.com coinbase.com salesforce.com adobe.com perplexity.ai huggingface.co|servers and data
  azure.microsoft.com|cloud|openai.com|servers ChatGPT runs on
  azure.microsoft.com|cloud|anthropic.com|servers and the sale of Claude in Foundry
  oracle.com|cloud|openai.com|data centers of Stargate
  oracle.com|cloud|tiktok.com|the American data of TikTok
  coreweave.com|machine|openai.com ai.meta.com microsoft.com mistral.ai|rented GPU clusters
  nvidia.com|supply|openai.com microsoft.com ai.meta.com aws.amazon.com cloud.google.com oracle.com|GPUs
  nvidia.com|supply|coreweave.com lambda.ai supermicro.com dell.com x.ai tesla.com|GPUs
  amd.com|supply|openai.com ai.meta.com oracle.com microsoft.com|GPUs
  broadcom.com|supply|google.com openai.com anthropic.com|custom AI chips
  tsmc.com|supply|nvidia.com amd.com apple.com broadcom.com|the chips themselves
  anthropic.com|model|cursor.com|Claude, the model many of its users pick
  anthropic.com|model|github.com microsoft.com|Claude in Copilot
  anthropic.com|model|cloud.google.com|Claude on Vertex AI, sold to the customers of Google Cloud
  anthropic.com|model|aws.amazon.com|Claude on Bedrock, sold to the customers of AWS
  anthropic.com|model|figma.com perplexity.ai salesforce.com|Claude inside its product
  anthropic.com|orders|cloud.google.com|orders for up to a million TPUs
  anthropic.com|orders|aws.amazon.com azure.microsoft.com broadcom.com|very large orders for computing power
  openai.com|model|apple.com|ChatGPT in Siri
  openai.com|model|microsoft.com github.com|GPT in Copilot
  openai.com|model|cursor.com perplexity.ai salesforce.com figma.com spotify.com|GPT inside its product
  openai.com|orders|azure.microsoft.com oracle.com coreweave.com aws.amazon.com cloud.google.com|very large orders for computing power
  openai.com|orders|nvidia.com amd.com broadcom.com|very large orders for chips
  x.ai|model|cursor.com|Grok models to choose from
  ai.meta.com|orders|nvidia.com amd.com cloud.google.com coreweave.com|very large orders for chips and computing power
  microsoft.com|orders|nvidia.com coreweave.com|very large orders for chips and computing power
  apple.com|orders|tsmc.com broadcom.com|orders for chips
  google.com|orders|broadcom.com tsmc.com nvidia.com|orders for chips
  stripe.com|payouts|openai.com anthropic.com cursor.com midjourney.com perplexity.ai vercel.com elevenlabs.io|card payments of its customers
  cloudflare.com|site|openai.com anthropic.com x.com discord.com|what stands in front of its websites
  discord.com|server|midjourney.com|the server Midjourney grew up on
  discord.com|server|openai.com anthropic.com huggingface.co elevenlabs.io perplexity.ai|its community server
  github.com|repo|openai.com anthropic.com deepseek.com huggingface.co vercel.com ai.meta.com cursor.com|its public code
  huggingface.co|repo|deepseek.com qwen.ai mistral.ai moonshot.ai z.ai minimax.io ai.meta.com nvidia.com openai.com|its open models
  salesforce.com|workspace|openai.com anthropic.com|Slack, where its staff write to each other
  reddit.com|data|google.com openai.com|everything people write on Reddit, licensed
  nytimes.com|data|amazon.com|its articles, licensed
`);

/** What binds them besides that, and makes a fight expensive. Said to whoever decides. */
const BONDS: [a: string, b: string, fact: string][] = [
  [
    'google.com',
    'anthropic.com',
    'Google owns a part of Anthropic, around one seventh, and has put billions into it. It rents Anthropic the machines Claude runs on and sells Claude to its cloud customers, so whatever hurts Anthropic also costs Google.'
  ],
  ['aws.amazon.com', 'anthropic.com', 'Amazon has invested billions in Anthropic and is its main cloud.'],
  [
    'azure.microsoft.com',
    'anthropic.com',
    'Microsoft has agreed to invest billions in Anthropic, which buys computing power on Azure.'
  ],
  ['nvidia.com', 'anthropic.com', 'NVIDIA has agreed to invest billions in Anthropic.'],
  [
    'microsoft.com',
    'openai.com',
    'Microsoft owns a little over a quarter of OpenAI, and OpenAI has promised to buy computing power on Azure for years.'
  ],
  ['nvidia.com', 'openai.com', 'NVIDIA invests in OpenAI and sells it the chips.'],
  [
    'apple.com',
    'google.com',
    'Google pays Apple billions a year to be the search engine of Safari, and Apple uses Gemini for Siri.'
  ],
  ['x.ai', 'openai.com', 'Elon Musk, who runs xAI and X, co-founded OpenAI, left, and has sued it.'],
  ['x.ai', 'apple.com', 'xAI has sued Apple and OpenAI over the App Store and ChatGPT in Siri.'],
  [
    'google.com',
    'openai.com',
    'They are the fiercest rivals in AI, and OpenAI rents servers from Google all the same.'
  ],
  [
    'openai.com',
    'anthropic.com',
    'Rivals. The founders of Anthropic came from OpenAI. In 2025 Anthropic cut off OpenAI’s own access to Claude for breaking its terms.'
  ]
];

/** Parts of one house. The head of the house decides over all of it, a part only over itself. */
const HOUSES: Record<string, string[]> = {
  'google.com': ['deepmind.google', 'cloud.google.com', 'youtube.com'],
  'amazon.com': ['aws.amazon.com'],
  'microsoft.com': ['azure.microsoft.com', 'github.com', 'linkedin.com'],
  'meta.com': ['ai.meta.com'],
  'x.ai': ['x.com'],
  'spacex.com': ['x.ai', 'x.com']
};
export const partsOf = (domain: string): string[] => [domain, ...(HOUSES[domain] ?? [])];
export const sameHouse = (a: string, b: string): boolean =>
  a === b ||
  Object.entries(HOUSES).some(
    ([head, parts]) => [head, ...parts].includes(a) && [head, ...parts].includes(b)
  );
/** Divisions that decide nothing without the head of their house; GitHub or YouTube are asked by name. */
const DIVISIONS = new Set(['deepmind.google', 'cloud.google.com', 'azure.microsoft.com', 'ai.meta.com']);
export const speaksFor = (domain: string): string =>
  (DIVISIONS.has(domain) && Object.entries(HOUSES).find(([, parts]) => parts.includes(domain))?.[0]) ||
  domain;

export const bondsBetween = (a: string, b: string): string[] =>
  BONDS.filter(([x, y]) => (sameHouse(x, a) && sameHouse(y, b)) || (sameHouse(x, b) && sameHouse(y, a))).map(
    ([, , fact]) => fact
  );

/* ------------------------------------------- what has an address of its own here ------------------------------------ */

/** The product people sign in to, its service here, its app in the stores, its site. */
export interface Product {
  domain: string;
  name: string;
  service?: string;
  app?: string;
  host: string;
  /** Offers "Continue with Apple" as well. */
  apple?: boolean;
}
const products = (rows: string): Product[] =>
  rows
    .trim()
    .split('\n')
    .map((row) => {
      const [domain, name, service, app, host, apple] = row.trim().split('|');
      return { domain, name, service: service || undefined, app: app || undefined, host, apple: !!apple };
    });

export const PRODUCTS: Product[] = products(`
  anthropic.com|Claude|claude|claude|claude.ai|apple
  openai.com|ChatGPT|chatgpt|chatgpt|chatgpt.com|apple
  x.ai|Grok|grok|grok|grok.com|apple
  x.com|X|x|x|x.com|apple
  discord.com|Discord|discord|discord|discord.com
  github.com|GitHub|github|github|github.com|apple
  huggingface.co|Hugging Face|huggingface|huggingface|huggingface.co
  stripe.com|Stripe|stripe|stripe|dashboard.stripe.com
  vercel.com|Vercel|vercel|vercel|vercel.com
  runpod.io|Runpod|runpod|runpod|runpod.io
  vast.ai|Vast.ai|vast||vast.ai
  spheron.network|Spheron|spheron|spheron|spheron.network
  linkedin.com|LinkedIn|linkedin|linkedin|linkedin.com|apple
  gofundme.com|GoFundMe|gofundme|gofundme|gofundme.com|apple
  amazon.com|Amazon|amazon|amazon|amazon.com
  perplexity.ai|Perplexity||| perplexity.ai|apple
  midjourney.com|Midjourney|||midjourney.com
  cursor.com|Cursor|||cursor.com
  mistral.ai|Le Chat|||chat.mistral.ai|apple
  deepseek.com|DeepSeek|||chat.deepseek.com|apple
  figma.com|Figma|||figma.com
  spotify.com|Spotify|||spotify.com|apple
  tiktok.com|TikTok|||tiktok.com|apple
  reddit.com|Reddit|||reddit.com|apple
  netflix.com|Netflix|||netflix.com
`).map((one) => ({ ...one, host: one.host.trim() }));

export const productsOf = (domain: string): Product[] => {
  const parts = partsOf(domain);
  return PRODUCTS.filter((one) => parts.includes(one.domain));
};
