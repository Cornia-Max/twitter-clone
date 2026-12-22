import { TOPICS } from './types';
import type { Topic } from './types';

/** Coarse subject of a text. Only used to decide who might care, never shown. */
const WORDS: Record<Topic, RegExp> = {
  ai: /\b(a\.?i\.?|llms?|gpt|claude|gemini|chatgpt|openai|anthropic|deepmind|mistral|qwen|llama|deepseek|grok|agents?|prompts?|fine.?tun\w*|loras?|transformers?|neural|machine learning|deep learning|inference|gpus?|h100|weights|benchmarks?|evals?|tokens?|hugging ?face|alignment|robots?|papers?|quantiz\w*)\b/gi,
  dev: /\b(code|coding|developers?|programming|rust|python|typescript|javascript|react|linux|kernel|database|sql|api|sdk|github|open.?source|foss|deploy\w*|docker|kubernetes|compiler|debug\w*|refactor\w*|backend|frontend|godot|networking|homelab|infosec|ctf|ros)\b/gi,
  tech: /\b(iphone|android|apple|google|microsoft|chips?|semiconductors?|laptops?|gadgets?|smartphones?|software|hardware|fpgas?|nvidia|intel|amd|samsung|tesla|privacy|security|cameras?|smart home|wearables?|update)\b/gi,
  startups:
    /\b(start.?ups?|founders?|vc|venture|seed round|series [a-d]|saas|seo|growth|ship(ped|ping)?|launch\w*|revenue|mrr|arr|customers?|hiring|side hustles?|small business|markets?|brands?|marketing)\b/gi,
  news: /\b(breaking|reports?|police|court|investigation|local news|media|journalis\w*|earthquake|fire|crash|killed|arrested|officials?)\b/gi,
  politics:
    /\b(president|congress|senate|parliament|elections?|votes?|minister|policy|government|labor|unions?|housing|taxes|tariffs?|law|supreme court|democrats?|republicans?|trump|white house|eu|war|ceasefire|transit)\b/gi,
  science:
    /\b(scien\w+|physics|biology|chemistry|research(ers)?|stud(y|ies)|telescope|quantum|climate|genes?|vaccine|fossil|math|statistics|psychology|experiment)\b/gi,
  space:
    /\b(space\w*|nasa|esa|rocket|launchpad|orbit|moon|mars|satellites?|astronauts?|starship|galaxy|hubble|webb)\b/gi,
  sport:
    /\b(football|soccer|nba|nfl|mlb|f1|formula 1|goals?|match|league|cup|tennis|golf|ufc|mma|basketball|olympics?|coach|transfer|playoffs?|quarterback|cycling|climbing|yoga|running|skating|fishing|chess)\b/gi,
  music:
    /\b(music|albums?|songs?|tour(ing)?|concert|singers?|bands?|spotify|kpop|k-pop|bts|taylor swift|vinyl|guitar|jazz|rap|grammys?|country music|streaming)\b/gi,
  games:
    /\b(games?|gaming|gamers?|playstation|xbox|nintendo|steam|gta|minecraft|fortnite|esports|dlc|pixel art|ttrpgs?|speedrun)\b/gi,
  film: /\b(films?|movies?|cinema|trailer|netflix|actors?|actress|oscars?|series|episode|season|tv|hbo|marvel|disney|anime|sci-fi)\b/gi,
  art: /\b(art|artists?|illustrat\w+|design(er|ers)?|typography|photograph\w*|museum|paint\w*|crochet|books?|novel|poet\w*|copyright|woodworking|edits)\b/gi,
  finance:
    /\b(stocks?|nvda|earnings|inflation|fed|interest rates?|economy|macro|options|invest\w*|banks?|bonds?|recession|personal finance|excel|bankrupt\w*|ipo|shares)\b/gi,
  crypto:
    /\b(crypto\w*|bitcoin|btc|ethereum|eth|solana|nfts?|defi|blockchain|stablecoins?|wallet|charts)\b/gi,
  food: /\b(food|cook\w*|bak(e|ing)|recipe|restaurants?|coffee|wine|pizza|barista|dinner|lunch)\b/gi,
  health:
    /\b(health|doctors?|nurses?|hospitals?|medicine|patients?|sleep|gym|diet|therapy|mental|night shifts|pharmacist)\b/gi,
  weather: /\b(weather|storms?|hurricane|tornado|snow|heat ?wave|flood\w*|rain|forecast|blizzard)\b/gi,
  life: /\b(cats?|dogs?|kids?|parent\w*|school|college|dorm|dating|landlord|rent|commute|weekend|birthday|holiday|christmas|travel|hiking|plants|grandkids|memes?|job|boss|work)\b/gi
};

export function topicScores(text: string): Partial<Record<Topic, number>> {
  const scores: Partial<Record<Topic, number>> = {};
  for (const topic of TOPICS) {
    const hits = text.match(WORDS[topic])?.length ?? 0;
    if (hits) scores[topic] = hits;
  }
  return scores;
}

export function topicOf(text: string): Topic | undefined {
  let best: Topic | undefined;
  let most = 0;
  for (const [topic, score] of Object.entries(topicScores(text)) as [Topic, number][])
    if (score > most) [best, most] = [topic, score];
  return best;
}
