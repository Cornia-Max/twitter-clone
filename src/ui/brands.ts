/**
 * Every brand that appears in the world, in one place. Icons come from simple-icons (`icon` is its slug; run
 * `node scripts/brand-icons.mjs` after adding one), otherwise the brand's own favicon is mirrored at runtime from
 * `domain`. Trademarks belong to their owners; this is a private, unaffiliated simulation. To publish a public build,
 * rebrand it here.
 */
export interface Brand {
  name: string;
  domain: string;
  /** Primary brand colour. */
  color: string;
  /** Launcher tile background; defaults to white. */
  tile?: string;
  /** Icon colour on the tile; defaults to `color`. */
  glyph?: string;
  icon?: string;
}

const b = (name: string, domain: string, color: string, extra: Partial<Brand> = {}): Brand => ({
  name,
  domain,
  color,
  ...extra
});

export const BRANDS = {
  x: b('X', 'x.com', '#000000', { icon: 'x', tile: '#000000', glyph: '#ffffff' }),
  google: b('Google', 'google.com', '#4285F4', { icon: 'google' }),
  chrome: b('Chrome', 'google.com/chrome', '#4285F4', { icon: 'googlechrome' }),
  gmail: b('Gmail', 'mail.google.com', '#EA4335', { icon: 'gmail' }),
  play: b('Play Store', 'play.google.com', '#01875F', { icon: 'googleplay' }),
  colab: b('Colab', 'colab.research.google.com', '#F9AB00', { icon: 'googlecolab' }),
  gemini: b('Gemini', 'gemini.google.com', '#8E75B2', { icon: 'googlegemini' }),
  calendar: b('Calendar', 'calendar.google.com', '#4285F4', { icon: 'googlecalendar' }),
  photos: b('Photos', 'photos.google.com', '#4285F4', { icon: 'googlephotos' }),
  news: b('Google News', 'news.google.com', '#174EA6', { icon: 'googlenews' }),
  messages: b('Messages', 'messages.google.com', '#1A73E8', { icon: 'googlemessages' }),
  wallet: b('Google Wallet', 'pay.google.com', '#4285F4', { icon: 'googlepay' }),
  phone: b('Phone', 'phone', '#1A73E8'),
  contacts: b('Contacts', 'contacts.google.com', '#1A73E8'),
  clock: b('Clock', 'clock', '#4285F4'),
  safety: b('Safety', 'safety', '#1A73E8'),
  googlehome: b('Google Home', 'home.google.com', '#4285F4', { icon: 'googlehome' }),
  calculator: b('Calculator', 'calculator', '#4285F4'),
  notes: b('Keep Notes', 'keep.google.com', '#FBBC04'),
  drive: b('Drive', 'drive.google.com', '#1967D2'),
  files: b('Files', 'files', '#4285F4'),
  camera: b('Camera', 'camera', '#5F6368'),
  weather: b('Weather', 'weather', '#FBBC04', { tile: '#4A90E2' }),
  outside: b('Outside', 'outside', '#0B6B5F', { tile: '#0B6B5F', glyph: '#ffffff' }),
  settings: b('Settings', 'settings', '#5F6368', { tile: '#E8EAED' }),
  story: b('Story', 'story', '#C8402F', { tile: '#FDFDFB', glyph: '#1F2A44' }),
  inpublic: b('In public', 'inpublic', '#7A3E9D', { tile: '#F4ECD8', glyph: '#1D1B16' }),
  notjustme: b('Not Just Me', 'notjustme.live', '#D6402B', { tile: '#D6402B', glyph: '#FFFFFF' }),
  partners: b('Partnerships', 'partners', '#1F6F54', { tile: '#1F6F54', glyph: '#FFFFFF' }),
  company: b('Company', 'company', '#2A4BD7', { tile: '#EEF1FB', glyph: '#2A4BD7' }),
  admin: b('Admin', 'admin', '#1F2937', { tile: '#1F2937', glyph: '#FFFFFF' }),
  slack: b('Slack', 'slack.com', '#4A154B', { tile: '#FFFFFF' }),
  discord: b('Discord', 'discord.com', '#5865F2', { icon: 'discord', tile: '#5865F2', glyph: '#ffffff' }),
  huggingface: b('Hugging Face', 'huggingface.co', '#FFD21E', {
    icon: 'huggingface',
    tile: '#ffffff',
    glyph: '#FF9D00'
  }),
  github: b('GitHub', 'github.com', '#181717', { icon: 'github', tile: '#0d1117', glyph: '#ffffff' }),
  vscode: b('VS Code', 'code.visualstudio.com', '#0078d4', { tile: '#1f1f1f' }),
  termux: b('Termux', 'termux.dev', '#000000', { tile: '#000000', glyph: '#ffffff' }),
  terminal: b('Terminal', 'terminal', '#22c55e', { tile: '#0b0f14', glyph: '#e6edf3' }),
  runpod: b('RunPod', 'runpod.io', '#673AB7', { tile: '#0b0b12' }),
  lambda: b('Lambda', 'lambda.ai', '#4027FF', { tile: '#ffffff' }),
  vast: b('Vast.ai', 'vast.ai', '#0B5FFF', { tile: '#ffffff' }),
  spheron: b('Spheron', 'spheron.network', '#1A6CFF', { tile: '#0A0F1F' }),
  datacenter: b('DCIM', 'datacenter', '#FF9830', { tile: '#111217' }),
  coreweave: b('CoreWeave', 'coreweave.com', '#2741E7', { tile: '#ffffff' }),
  nvidia: b('NVIDIA', 'nvidia.com', '#76B900', { icon: 'nvidia', tile: '#000000' }),
  wandb: b('Weights & Biases', 'wandb.ai', '#FFBE00', {
    icon: 'weightsandbiases',
    tile: '#1a1c1f',
    glyph: '#FFBE00'
  }),
  pytorch: b('PyTorch', 'pytorch.org', '#EE4C2C', { icon: 'pytorch' }),
  python: b('Python', 'python.org', '#3776AB', { icon: 'python' }),
  openrouter: b('OpenRouter', 'openrouter.ai', '#6566F1', { icon: 'openrouter' }),
  anthropic: b('Anthropic', 'anthropic.com', '#191919', {
    icon: 'anthropic',
    tile: '#f0eee6',
    glyph: '#191919'
  }),
  claude: b('Claude', 'claude.ai', '#D97757', { icon: 'claude', tile: '#f0eee6', glyph: '#D97757' }),
  openai: b('OpenAI', 'openai.com', '#000000', { tile: '#ffffff' }),
  chatgpt: b('ChatGPT', 'chatgpt.com', '#000000', { tile: '#ffffff' }),
  grok: b('Grok', 'grok.com', '#000000', { tile: '#000000' }),
  meta: b('Meta', 'meta.com', '#0467DF', { icon: 'meta' }),
  mistral: b('Mistral AI', 'mistral.ai', '#FA520F', { icon: 'mistralai' }),
  deepseek: b('DeepSeek', 'deepseek.com', '#5786FE', { icon: 'deepseek' }),
  perplexity: b('Perplexity', 'perplexity.ai', '#1FB8CD', { icon: 'perplexity' }),
  lmarena: b('LMArena', 'lmarena.ai', '#111111', { tile: '#ffffff' }),
  v0: b('v0', 'v0.app', '#000000', { icon: 'v0', tile: '#000000', glyph: '#ffffff' }),
  turso: b('Turso', 'turso.tech', '#4FF8D2', { icon: 'turso', tile: '#0B2B29', glyph: '#4FF8D2' }),
  resend: b('Resend', 'resend.com', '#000000', { icon: 'resend', tile: '#000000', glyph: '#ffffff' }),
  vercel: b('Vercel', 'vercel.com', '#000000', { icon: 'vercel', tile: '#000000', glyph: '#ffffff' }),
  cloudflare: b('Cloudflare', 'cloudflare.com', '#F38020', { icon: 'cloudflare' }),
  hackerone: b('HackerOne', 'hackerone.com', '#494649', { icon: 'hackerone' }),
  namecheap: b('Namecheap', 'namecheap.com', '#DE3723', { icon: 'namecheap' }),
  docusign: b('Docusign', 'docusign.com', '#4C00FF', { tile: '#ffffff' }),
  clio: b('Clio for Clients', 'clio.com', '#1A56FF', { tile: '#000000', glyph: '#ffffff' }),
  upcounsel: b('UpCounsel', 'upcounsel.com', '#009DDC', { tile: '#ffffff' }),
  stripe: b('Stripe', 'stripe.com', '#635BFF', { icon: 'stripe', tile: '#635BFF', glyph: '#ffffff' }),
  delaware: b('State of Delaware', 'delaware.gov', '#235294', { tile: '#ffffff' }),
  irs: b('IRS', 'irs.gov', '#00599C', { tile: '#ffffff' }),
  paypal: b('PayPal', 'paypal.com', '#003087', { icon: 'paypal' }),
  chase: b('Chase', 'chase.com', '#117ACA', { icon: 'chase' }),
  robinhood: b('Robinhood', 'robinhood.com', '#CCFF00', {
    icon: 'robinhood',
    tile: '#CCFF00',
    glyph: '#000000'
  }),
  acquire: b('Acquire', 'acquire.com', '#3E50F7', { tile: '#ffffff' }),
  mercury: b('Mercury', 'mercury.com', '#1c1c2b', { tile: '#ffffff' }),
  amazon: b('Amazon', 'amazon.com', '#FF9900', { tile: '#FF6200' }),
  gofundme: b('GoFundMe', 'gofundme.com', '#02A95C', { icon: 'gofundme' }),
  linkedin: b('LinkedIn', 'linkedin.com', '#0A66C2', { tile: '#0A66C2' }),
  gusto: b('Gusto', 'gusto.com', '#F45D48', { icon: 'gusto' }),
  carta: b('Carta', 'carta.com', '#1D1D1D', { tile: '#ffffff' }),
  meet: b('Google Meet', 'meet.google.com', '#00832D', { tile: '#ffffff' }),
  indeed: b('Indeed', 'indeed.com', '#003A9B', { icon: 'indeed' }),
  wikipedia: b('Wikipedia', 'wikipedia.org', '#000000', { icon: 'wikipedia' }),
  techcrunch: b('TechCrunch', 'techcrunch.com', '#029E74', { icon: 'techcrunch' }),
  crunchbase: b('Crunchbase', 'crunchbase.com', '#0288D1', { icon: 'crunchbase' }),
  hackernews: b('Hacker News', 'news.ycombinator.com', '#F0652F', {
    icon: 'ycombinator'
  }),
  producthunt: b('Product Hunt', 'producthunt.com', '#DA552F', { icon: 'producthunt' }),
  maps: b('Google Maps', 'maps.google.com', '#4285F4', { icon: 'googlemaps' }),
  youtube: b('YouTube', 'youtube.com', '#FF0000', { icon: 'youtube' }),
  jps: b('JPS', 'jpsco.com', '#0A4DA2'),
  digicel: b('Digicel', 'digicelgroup.com', '#E4002B'),
  flow: b('Flow', 'discoverflow.co', '#0A2F87'),
  coned: b('Con Edison', 'coned.com', '#0099D8'),
  pge: b('PG&E', 'pge.com', '#07679B'),
  spectrum: b('Spectrum', 'spectrum.com', '#003057'),
  verizon: b('Verizon', 'verizon.com', '#EE0000'),
  xfinity: b('Xfinity', 'xfinity.com', '#6138F5'),
  tmobile: b('T-Mobile', 't-mobile.com', '#E20074'),
  craigslist: b('craigslist', 'craigslist.org', '#551A8B'),
  loopnet: b('LoopNet', 'loopnet.com', '#C8102E'),
  crexi: b('Crexi', 'crexi.com', '#0A78D6'),
  rightmove: b('Rightmove', 'rightmove.co.uk', '#00DEB6'),
  immoscout: b('ImmoScout24', 'immobilienscout24.de', '#00FFD0'),
  propertyads: b('PropertyAdsJa', 'propertyadsja.com', '#2BA24C'),
  visa: b('Visa', 'visa.com', '#1A1F71', { icon: 'visa' }),
  mastercard: b('Mastercard', 'mastercard.com', '#EB001B', { icon: 'mastercard' }),
  amex: b('American Express', 'americanexpress.com', '#2E77BC', { icon: 'americanexpress' })
} satisfies Record<string, Brand>;

export type BrandKey = keyof typeof BRANDS;

export const getBrand = (key: string | undefined): Brand | undefined =>
  key ? (BRANDS as Record<string, Brand>)[key] : undefined;

/** Addresses from which a company writes besides the one it is known by. */
const ALSO: Partial<Record<BrandKey, string>> = { spheron: 'spheron.ai' };

/** The brand that signs with this one word, as in a text message: 'JPS'. */
export const brandNamed = (name: string): BrandKey | undefined =>
  (Object.keys(BRANDS) as BrandKey[]).find(
    (key) => BRANDS[key].domain.includes('.') && BRANDS[key].name.toLowerCase() === name.trim().toLowerCase()
  );

/** The site whose icon a picture is, if it is one. */
export const siteOfIcon = (src?: string): string | undefined =>
  src?.startsWith('/api/mirror/favicon?')
    ? (new URLSearchParams(src.split('?')[1]).get('domain') ?? undefined)
    : undefined;

/** A mark that is only black: on a dark page it has to turn white, as the real sites do it. */
export function isInk(key: string | undefined): boolean {
  const brand = getBrand(key);
  return Boolean(brand?.icon && [1, 3, 5].every((at) => parseInt(brand.color.slice(at, at + 2), 16) < 48));
}

/**
 * The company an address belongs to: mail.stripe.com is Stripe's. Only whole names count, so that whoever writes from
 * stripe-billing.com does not get Stripe's logo.
 */
export function brandOfHost(host: string): BrandKey | undefined {
  const wanted = host.trim().toLowerCase();
  let best: { key: BrandKey; length: number } | undefined;
  for (const key of Object.keys(BRANDS) as BrandKey[])
    for (const own of [BRANDS[key].domain, ALSO[key]])
      if (
        own?.includes('.') &&
        (wanted === own || wanted.endsWith(`.${own}`)) &&
        own.length > (best?.length ?? 0)
      )
        best = { key, length: own.length };
  return best?.key;
}
