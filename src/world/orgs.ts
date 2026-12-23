import { actors, findActor, rememberActor } from './actors';
import { actorOfDomain, ownHost } from './desks';
import type { Actor, Traits } from '@/contracts/actors';
import type { Ms } from '@/contracts/common';

export type Sector =
  | 'ai'
  | 'evaluator'
  | 'chips'
  | 'cloud'
  | 'platform'
  | 'software'
  | 'finance'
  | 'investor'
  | 'retail'
  | 'government'
  | 'regulator'
  | 'media';

/** A real organisation that plays a part in this world. Names and addresses only: everything else comes from the mirror. */
export interface Org {
  domain: string;
  /** X handle. */
  x?: string;
  name: string;
  sector: Sector;
  /** ISO country; 'EU' and 'UN' for the institutions. */
  country: string;
  /** Listed companies. Subsidiaries carry the ticker of their parent. */
  ticker?: string;
}

const table = (sector: Sector, rows: string): Org[] =>
  rows
    .trim()
    .split('\n')
    .map((row) => {
      const [domain, x, name, country, ticker] = row.trim().split('|');
      return { domain, x: x || undefined, name, sector, country, ticker: ticker || undefined };
    });

export const ORGS: Org[] = [
  ...table(
    'ai',
    `anthropic.com|AnthropicAI|Anthropic|US
     openai.com|OpenAI|OpenAI|US
     deepmind.google|GoogleDeepMind|Google DeepMind|GB|GOOGL
     x.ai|spacexsi|xAI|US
     ai.meta.com|AIatMeta|Meta AI|US|META
     deepseek.com|deepseek_ai|DeepSeek|CN
     mistral.ai|MistralAI|Mistral AI|FR
     qwen.ai|Alibaba_Qwen|Qwen|CN|BABA
     moonshot.ai|Kimi_Moonshot|Moonshot AI|CN
     z.ai|Zai_org|Z.ai|CN
     minimax.io|MiniMax__AI|MiniMax|CN
     cohere.com|cohere|Cohere|CA
     perplexity.ai|perplexity_ai|Perplexity|US
     huggingface.co|huggingface|Hugging Face|US
     thinkingmachines.ai|thinkymachines|Thinking Machines Lab|US
     ssi.inc|ssi|Safe Superintelligence|US
     midjourney.com|midjourney|Midjourney|US
     elevenlabs.io|elevenlabs|ElevenLabs|US`
  ),
  // Nobody's friend: they test what the labs release and publish what they find.
  ...table(
    'evaluator',
    `artificialanalysis.ai|ArtificialAnlys|Artificial Analysis|US
     epoch.ai|EpochAIResearch|Epoch AI|US
     metr.org|METR_Evals|METR|US
     arcprize.org|arcprize|ARC Prize|US
     arena.ai|arena|Arena.ai|US
     swebench.com||SWE-bench|US`
  ),
  ...table(
    'chips',
    `nvidia.com|nvidia|NVIDIA|US|NVDA
     amd.com|AMD|AMD|US|AMD
     intel.com|intel|Intel|US|INTC
     tsmc.com||TSMC|TW|TSM
     broadcom.com|Broadcom|Broadcom|US|AVGO
     supermicro.com|Supermicro|Supermicro|US|SMCI
     dell.com|Dell|Dell Technologies|US|DELL`
  ),
  ...table(
    'cloud',
    `aws.amazon.com|awscloud|Amazon Web Services|US|AMZN
     cloud.google.com|googlecloud|Google Cloud|US|GOOGL
     azure.microsoft.com|Azure|Microsoft Azure|US|MSFT
     oracle.com|Oracle|Oracle|US|ORCL
     coreweave.com|CoreWeave|CoreWeave|US|CRWV
     runpod.io|runpod|Runpod|US
     vast.ai|vast_ai|Vast.ai|US
     lambda.ai|LambdaAPI|Lambda|US
     spheron.network|spheroncloud|Spheron|IN
     vercel.com|vercel|Vercel|US
     cloudflare.com|Cloudflare|Cloudflare|US|NET
     namecheap.com|Namecheap|Namecheap|US`
  ),
  ...table(
    'platform',
    `x.com|X|X|US
     google.com|Google|Google|US|GOOGL
     apple.com|Apple|Apple|US|AAPL
     microsoft.com|Microsoft|Microsoft|US|MSFT
     meta.com|Meta|Meta|US|META
     reddit.com|Reddit|Reddit|US|RDDT
     discord.com|discord|Discord|US
     linkedin.com|LinkedIn|LinkedIn|US|MSFT
     youtube.com|YouTube|YouTube|US|GOOGL
     tiktok.com|tiktok_us|TikTok|US
     spotify.com|Spotify|Spotify|SE|SPOT
     netflix.com|netflix|Netflix|US|NFLX`
  ),
  ...table(
    'software',
    `github.com|github|GitHub|US|MSFT
     adobe.com|Adobe|Adobe|US|ADBE
     salesforce.com|salesforce|Salesforce|US|CRM
     figma.com|figma|Figma|US|FIG
     cursor.com||Cursor|US
     tesla.com|Tesla|Tesla|US|TSLA
     spacex.com|SpaceX|SpaceX|US`
  ),
  ...table(
    'finance',
    `stripe.com|stripe|Stripe|US
     paypal.com|PayPal|PayPal|US|PYPL
     chase.com|Chase|Chase|US|JPM
     coinbase.com|coinbase|Coinbase|US|COIN
     goldmansachs.com|GoldmanSachs|Goldman Sachs|US|GS`
  ),
  ...table(
    'investor',
    `ycombinator.com|ycombinator|Y Combinator|US
     a16z.com|a16z|Andreessen Horowitz|US
     sequoiacap.com|sequoia|Sequoia Capital|US
     lsvp.com|lightspeedvp|Lightspeed|US
     group.softbank|SoftBank_Group|SoftBank Group|JP
     mgx.ae||MGX|AE`
  ),
  ...table(
    'retail',
    `amazon.com|amazon|Amazon|US|AMZN
     walmart.com|Walmart|Walmart|US|WMT
     samsung.com|SamsungMobile|Samsung|KR
     gofundme.com|gofundme|GoFundMe|US`
  ),
  ...table(
    'government',
    `whitehouse.gov|WhiteHouse|The White House|US
     commerce.gov|CommerceGov|U.S. Department of Commerce|US
     ec.europa.eu|EU_Commission|European Commission|EU
     gov.uk|GOVUK|UK Government|GB
     elysee.fr|Elysee|Élysée|FR
     bundesregierung.de||German Federal Government|DE
     canada.ca|Canada|Government of Canada|CA
     english.www.gov.cn||State Council of China|CN
     japan.kantei.go.jp|JPN_PMO|Prime Minister's Office of Japan|JP
     meity.gov.in|GoI_MeitY|Ministry of Electronics and IT, India|IN
     jis.gov.jm|JISNews|Government of Jamaica|JM
     opm.gov.jm||Office of the Prime Minister of Jamaica|JM
     gob.mx|GobiernoMX|Government of Mexico|MX
     gov.br|govbr|Government of Brazil|BR
     governo.it|Palazzo_Chigi|Government of Italy|IT
     president.gov.ua||Office of the President of Ukraine|UA
     gov.il|IsraeliPM|Government of Israel|IL
     president.go.ke|StateHouseKenya|State House Kenya|KE
     statehouse.gov.ng|NigeriaGov|Government of Nigeria|NG
     thepresidency.gov.za|PresidencyZA|The Presidency of South Africa|ZA
     un.org|UN|United Nations|UN`
  ),
  ...table(
    'regulator',
    `ftc.gov|FTC|Federal Trade Commission|US
     sec.gov|SECGov|U.S. Securities and Exchange Commission|US
     justice.gov|TheJusticeDept|U.S. Department of Justice|US
     bis.gov|BISgov|Bureau of Industry and Security|US
     irs.gov||Internal Revenue Service|US
     nist.gov|NIST|National Institute of Standards and Technology|US
     aisi.gov.uk|AISecurityInst|AI Security Institute|GB
     ico.org.uk|ICOnews|Information Commissioner's Office|GB
     cma.gov.uk|CMAgovUK|Competition and Markets Authority|GB`
  ),
  ...table(
    'media',
    `bbc.com|BBCNews|BBC News|GB
     reuters.com|Reuters|Reuters|GB
     apnews.com|AP|The Associated Press|US
     nytimes.com|nytimes|The New York Times|US
     bloomberg.com|business|Bloomberg|US
     cnn.com|CNN|CNN|US
     theverge.com|verge|The Verge|US
     techcrunch.com|TechCrunch|TechCrunch|US
     wired.com|WIRED|WIRED|US
     engadget.com|engadget|Engadget|US
     fortune.com|FortuneMagazine|Fortune|US
     marketwatch.com|MarketWatch|MarketWatch|US
     cnbc.com|CNBC|CNBC|US
     theguardian.com|guardian|The Guardian|GB
     aljazeera.com|AJEnglish|Al Jazeera|QA`
  )
];

const TEMPER: Record<Sector, Partial<Traits>> = {
  ai: { skepticism: 0.75, techSavvy: 1, activity: 0.8 },
  evaluator: { skepticism: 0.95, techSavvy: 1, generosity: 0.2, activity: 0.8 },
  chips: { skepticism: 0.8, techSavvy: 0.95 },
  cloud: { skepticism: 0.6, techSavvy: 0.95, activity: 0.8 },
  platform: { skepticism: 0.8, techSavvy: 0.9 },
  software: { skepticism: 0.65, techSavvy: 0.95 },
  finance: { skepticism: 0.9, generosity: 0.1 },
  investor: { skepticism: 0.9, generosity: 0.2, activity: 0.7 },
  retail: { skepticism: 0.6 },
  government: { skepticism: 0.8, generosity: 0.1, activity: 0.5 },
  regulator: { skepticism: 0.95, generosity: 0, warmth: 0.2, activity: 0.4 },
  media: { skepticism: 0.9, activity: 0.9 }
};

const VOICE: Partial<Record<Sector, string>> = {
  ai: 'a lab that chooses its words carefully in public and is blunt about terms in private',
  evaluator: 'independent testers: numbers first, method always named, no favours and no hype',
  investor: 'brief, curious about numbers, noncommittal until suddenly not',
  government: 'formal, slow, quotes programmes and dates, commits to nothing',
  regulator: 'formal, cites the rule and the deadline, does not negotiate by mail',
  media: 'a newsroom: wants facts, documents and an answer before the deadline'
};

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^(www\.|@)/, '')
    .split('/')[0]
    .trim();

/** By domain (subdomains included), X handle or name. */
export function findOrg(key: string): Org | undefined {
  const wanted = plain(key);
  return (
    ORGS.find(({ domain, x, name }) =>
      [domain, x?.toLowerCase(), name.toLowerCase()].some((known) => known === wanted)
    ) ??
    ORGS.filter(({ domain }) => wanted.endsWith(`.${domain}`)).sort(
      (a, b) => b.domain.length - a.domain.length
    )[0]
  );
}

/** One zone per country: where the people sit who decide. */
const ZONES: Record<string, string> = {
  US: 'America/Los_Angeles',
  CA: 'America/Toronto',
  GB: 'Europe/London',
  FR: 'Europe/Paris',
  DE: 'Europe/Berlin',
  SE: 'Europe/Stockholm',
  EU: 'Europe/Brussels',
  CN: 'Asia/Shanghai',
  TW: 'Asia/Taipei',
  JP: 'Asia/Tokyo',
  KR: 'Asia/Seoul',
  IN: 'Asia/Kolkata',
  AE: 'Asia/Dubai',
  QA: 'Asia/Qatar',
  JM: 'America/Jamaica',
  MX: 'America/Mexico_City',
  BR: 'America/Sao_Paulo',
  IT: 'Europe/Rome',
  UA: 'Europe/Kyiv',
  IL: 'Asia/Jerusalem',
  SA: 'Asia/Riyadh',
  NG: 'Africa/Lagos',
  KE: 'Africa/Nairobi',
  ZA: 'Africa/Johannesburg',
  UN: 'America/New_York'
};
const EAST_COAST: Sector[] = ['government', 'regulator', 'finance', 'media'];

export const zoneOf = (org: Org): string =>
  org.country === 'US' && EAST_COAST.includes(org.sector)
    ? 'America/New_York'
    : (ZONES[org.country] ?? 'UTC');

const formats = new Map<string, Intl.DateTimeFormat>();

/** Wall clock somewhere: hour 0..24 with minutes as fraction, weekday 0 (Sunday) .. 6. */
export function localTime(zone: string, at: Ms): { hour: number; weekday: number; text: string } {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    });
    formats.set(zone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, value]));
  return {
    hour: Number(parts.hour) + Number(parts.minute) / 60,
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday),
    text: `${parts.weekday} ${parts.hour}:${parts.minute}`
  };
}

export const orgsIn = (...sectors: Sector[]): Org[] => ORGS.filter(({ sector }) => sectors.includes(sector));

/** What the directory knows about an actor. */
export const orgOf = (actor: Actor): Org | undefined =>
  (actor.handles.x && findOrg(actor.handles.x)) ||
  (actor.website && findOrg(ownHost(actor.website) ?? '')) ||
  (actor.handles.email && findOrg(actor.handles.email.split('@').pop() ?? '')) ||
  undefined;

/**
 * The one mind behind an organisation of the directory, whichever app met it first. New ones start with what the
 * directory knows; the mirror fills in the rest as soon as somebody looks at them.
 */
export function orgActor(org: Org): Actor {
  const known = (org.x && findActor('x', org.x)) || actorOfDomain(org.domain);
  if (known) {
    const complete = known.handles.email && (known.handles.x || !org.x) && known.website;
    if (complete) return known;
    actors.set((s) => {
      const actor = s.byId[known.id];
      actor.handles = { ...(org.x && { x: org.x }), email: org.domain, ...actor.handles };
      actor.website ??= `https://${org.domain}`;
    });
    return actors.get().byId[known.id];
  }
  return rememberActor({
    id: `org:${org.domain}`,
    kind: 'org',
    name: org.name,
    real: true,
    simulatable: true,
    handles: { ...(org.x && { x: org.x }), email: org.domain },
    website: `https://${org.domain}`,
    interests: [],
    voice: VOICE[org.sector] ?? 'official and to the point',
    traits: {
      warmth: 0.4,
      skepticism: 0.7,
      humor: 0.15,
      generosity: 0.2,
      techSavvy: 0.6,
      temper: 0.4,
      activity: 0.6,
      ...TEMPER[org.sector]
    },
    reach: 1_000_000,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });
}
