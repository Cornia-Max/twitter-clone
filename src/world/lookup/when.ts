import { fold, joined, share, SMALL, stem, wordsIn } from './words';

/*
 * Whether there can be anything to look up in what somebody wrote. Costs nothing and is asked for every message, so it says
 * no to most of them: thanks, papers, appointments, haggling, small talk. What passes is only a maybe.
 */

/** What is around the words: links, attachments, cards, the letter underneath. */
const bare = (text: string): string =>
  text
    .split(/\n\s*(?:On .{5,120} wrote:|-{3,}|_{3,}|>)/)[0]
    .replace(/^\s*Subject: ?(?:Re|Fwd?):.*$/gim, '')
    .replace(/^\s*Subject: ?/gim, '')
    .replace(/\[[^\]]{0,1200}\]/g, ' ')
    // Addresses, repositories, files and keys are the matter of the two.
    .replace(/\S+@\S+|https?:\/\/\S+|\bwww\.\S+|[\w.-]+\/[\w.-]*|\b\w{2,6}[_-]\w*…\w*/gi, ' ')
    .replace(
      /\b[\w-]+\.(?:py|js|ts|txt|md|csv|json|pdf|sh|html|zip|png|jpe?g|docx?|xlsx?|com|ai|io|dev|app|net|org)\b/gi,
      ' '
    )
    .replace(
      /\n\s*(?:best|regards|kind regards|thanks|thank you|cheers|sincerely|yours|love)\b[^\n]{0,30}\n[\s\S]{0,200}$/i,
      '\n'
    );

const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[.?!])\s+|\n+/)
    .map((one) => one.trim())
    .filter((one) => one.length > 3);

const ASKS =
  /\?|^\s*(?:so |and |but |also |ok |hey |btw |by the way |well )*(?:who'?s?|what'?s?|when'?s?|where'?s?|which|how'?s?|is|are|was|were|did|does|do you know|has|have you|can you tell)\b|\b(?:tell me (?:about|what|who|when|how)|do you know|i wonder|wondering|any (?:idea|news)|curious|what (?:do|did) you think (?:of|about))\b/i;
/** 'Can you fix the card and push it?' is no question about the world. */
const FAVOUR =
  /\b(?:can|could|would|will) (?:you|u|we|i)\b(?!.{0,30}\b(?:tell|say|explain|recommend|look up|check (?:if|whether|what|who|the)|find out|confirm))/i;
/** Something that happened out there, and whether the other one noticed. */
const NOTICED =
  /\b(?:did (?:you|u|ya) (?:see|hear|watch|catch|read)|have (?:you|u) (?:seen|heard|read|watched|tried)|(?:you |u )?(?:seen|heard) (?:about|of|that)|heard (?:about|of)|saw that|just (?:announced|released|launched|dropped|came out))\s+(?!(?:from )?(?:my|me|back|it\b|this\b|the (?:mail|email|message|file|attachment|contract|document|link|picture|photo|repo|page)))/i;
const NEWNESS =
  /\b(?:latest|newest|current(?:ly)?|right now|nowadays|these days|recent(?:ly)?|just (?:announced|released|launched|dropped|came out|won|lost|passed)|came out|new|last (?:night|week|weekend|month|year)|yesterday|today|tonight|this (?:week|weekend|month|year)|next (?:month|year)|upcoming|still|any ?more|as of|20[23]\d)\b/i;
/** Things of the world that change and that nobody carries around in their head. */
const WORLDLY =
  /\b(?:minimum wage|minister|president|prime minister|mayor|governor|chancellor|parliament|congress|senate|election|elected|statute|legislation|legal|illegal|law|laws|regulations?|act of|data protection|visa|customs|import duty|tariffs?|tax rate|income tax|interest rate|exchange rate|inflation|weather|forecast|hurricane|storm|earthquake|match|playoffs?|championship|league|world cup|olympics|scored|film|movie|cinema|box office|season finale|album|concert|festival|exhibition|premiere|flights?|airlines?|stock price|share price|shares|merger|acquired|takeover|ipo|supreme court|recall|outage|headline|news|benchmarks?|release date|ceo of|who runs|who owns|who won)\b/i;
/** Also what two people settle between themselves. Only together with a name or with 'latest'. */
const EITHER =
  /\b(?:prices?|costs?|how much|rates?|fees?|deadline|version|update|updates|launch|release|released|announced?|announcement|show|game|season|series|score|won|win|lost|play(?:ed|ing)?|rules?|specs?|available|availability|out yet|coming out|shipping|support(?:s|ed)?|compare|better than|difference|worth it|policy|terms|plans?|open|opened|closed|shut down)\b/i;

/** Names nobody has to look up. With 'latest' or 'news' beside them one may. */
const EVERYDAY = new Set(
  `i i'm i'll i've ok okay hi hey hello dear lol pdf ceo cto cfo coo hr it ai ml api sdk url usd jmd eur gbp us usa uk eu un llc inc ltd ein irs id faq asap
  ssh gpu gpus cpu ram vram ssd gb tb mb kb mhz ghz h100 h100s h200 h200s a100 a100s l40s v100 t4 rtx4090 4090 3090 b200 cuda pytorch tensorflow python linux
  ubuntu docker git json html css sql http https readme main google facebook whatsapp instagram youtube paypal zelle stripe visa mastercard chase docusign gmail
  github discord slack telegram zoom teams excel word iphone android windows mac netflix uber amazon twitter x tiktok linkedin huggingface hugging face
  monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december jan feb mar apr
  jun jul aug sep sept oct nov dec christmas easter boxing thanksgiving halloween new year eve day independence emancipation heroes english spanish french german jamaican american caribbean european sxm nvl pcie sla nda poc mou tos kyc soc2 gdpr
  mr mrs ms dr am pm est utc gmt cet pst nb ps re fwd cc subject lora sft rlhf gguf llm llms asr tts nlp ui ux qa pr prs patois mit apache`
    .split(/\s+/)
    .filter(Boolean)
);
/** What a number makes a product of, also when nobody uses capitals. */
const NUMBERED =
  /\b(?:iphone|ipad|galaxy|pixel|macbook|airpods|watch|rtx|gtx|rx|arc|radeon|geforce|ryzen|core|xeon|epyc|gpt|claude|gemini|llama|qwen|grok|mistral|windows|android|ios|macos|playstation|ps|xbox|switch|boeing|airbus|tesla model|model|python|node|cuda|pytorch|react|next|gta|fifa|cod|season|episode|part)\s?-?\d[\w.]*\b/i;
/** 'the fenix 9' in small letters, and what is only counted here: 'the step 2', 'the invoice 14'. */
const SMALL_NAME =
  /\b(?:the|an?|new|for|got|get|buy|seen?|tried|try|used?)\s+(?:new\s+)?([a-z]{4,})\s(?:\d{1,2}|\d0{2,3})\b(?![:.,]\d|\s?(?:%|am|pm|hours?|days?|weeks?|months?|years?|people|dollars|usd|min))/;
const ONLY_COUNTED =
  /^(?:options?|steps?|plans?|tiers?|versions?|pages?|phases?|rooms?|floors?|units?|apartments?|invoices?|orders?|tickets?|numbers?|lots?|clauses?|sections?|articles?|parts?|points?|questions?|levels?|weeks?|days?|months?|years?|first|last|next|past|other|over|under|about|around|only|least|most|than|with|from|till|until|before|after|at|by|jan|feb|march|april|june|july|sept|september|october|november|december|january|february|august|building|gate|table|line|number|round|series|class|grade|batch|group|team|node|nodes|server|servers|gpus?|extra|full|these|those|same|remaining|payment|draft|sprint|milestone|exhibit|schedule|chapter|issue|request|case|file)$/;
/** 'anyone tried the steam frame yet': whatever it is, it is new. Not what the two have between them: 'have you seen my mail yet'. */
const TRIED =
  /\b(?:tried|try|seen|see|watched|watch|played|play|heard|got|used|bought|ordered|read)\s+(?:out\s+)?(?:the|that|any of the|about the)\s+(?:new\s+)?(?!(?:e?mails?|messages?|texts?|dms?|files?|docs?|documents?|contracts?|drafts?|invoices?|money|payments?|receipts?|links?|codes?|keys?|papers?|forms?|agreements?|updates?|logs?|pictures?|photos?|others?|one|last|first|rest|same|list|repo|site|page|offer|proposal|report|ticket|package|parcel)\b)[\w' -]{3,40}?\s(?:yet|already)\b/i;
const smallName = (text: string): boolean => {
  if (TRIED.test(text)) return true;
  const name = SMALL_NAME.exec(text)?.[1];
  return !!name && !ONLY_COUNTED.test(name);
};
const GLUED = /^(?=.*\d)(?=.*[a-z])[a-z]{1,8}-?\d{1,4}[a-z]{0,3}$/i;
const COUNTED = /^\d+(?:st|nd|rd|th|x|k|m|h|d|gb|tb|kg|km|am|pm|min|hrs?|days?|usd|jmd|\w?)$|^[vqn]\d$/i;

/** Names in a sentence that are not everybody's daily bread. `known`: whom and what this conversation is about anyway. */
export function strange(sentence: string, known: Set<string>): string[] {
  const words = wordsIn(sentence);
  const capitals = words.filter((word) => /^\p{Lu}\p{Ll}/u.test(word)).length;
  // A headline, or somebody who writes every word with a capital: then a capital says nothing.
  const shouting = words.length > 4 && capitals / words.length > 0.7;
  return words.filter((raw, i) => {
    const word = raw.replace(/['’]s$|[.'’-]+$/g, '');
    const plain = fold(word);
    if (word.length < 2 || EVERYDAY.has(plain) || SMALL.has(plain) || known.has(joined(word))) return false;
    if (GLUED.test(word) && !COUNTED.test(word)) return true;
    if (!/^\p{Lu}/u.test(word) || shouting) return false;
    // The first word is always written like that. It is a name when it looks like one anyway.
    return (
      i > 0 ||
      /\p{Ll}\p{Lu}|^\p{Lu}{3,}$/u.test(word) ||
      (/^\p{Lu}/u.test(words[1] ?? '') && !SMALL.has(fold(words[1])))
    );
  });
}

/** `known`: words that need no looking up here, like the names of the two who talk. */
export function worthChecking(message: string, known: Iterable<string> = []): boolean {
  const familiar = new Set([...known].map(joined));
  return sentencesOf(bare(message)).some((sentence) => {
    const text = sentence.slice(0, 600);
    const asks = ASKS.test(text) && !FAVOUR.test(text);
    const noticed = NOTICED.test(text);
    if (noticed) return true;
    const fresh = NEWNESS.test(text);
    if (/\b(?:latest|newest|what'?s new|any news)\b/i.test(text)) return true;
    const worldly = WORLDLY.test(text);
    if (asks && worldly) return true;
    const named = strange(text, familiar).length > 0 || NUMBERED.test(text) || smallName(text);
    if (!named) return false;
    return asks || (fresh && (worldly || EITHER.test(text))) || (worldly && fresh);
  });
}

/** Whether what was found earlier is about these words. */
export function touches(query: string, text: string): boolean {
  const words = wordsIn(query).filter((word) => !SMALL.has(fold(word)) && !/^(19|20)\d\d$/.test(word));
  const wanted = words.map(fold).filter((word) => word.length > 3 || /\d/.test(word));
  const has = (word: string): boolean => share([stem(word)], text) === 1;
  // 'The S26' is enough, and so are two names. One name alone may be the one the two always talk about.
  const models = words.filter((word) => /\p{L}/u.test(word) && /\d/.test(word));
  if (models.some(has)) return true;
  // The S26 is no help with the Fold 8, however many names of the maker they share.
  if (models.length && /\b(?:\p{L}+\d+\w*|\p{Lu}\p{L}+ \d+)\b/u.test(text)) return false;
  if (words.filter((word) => /^\p{Lu}/u.test(word) && has(word)).length > 1) return true;
  return share(wanted.map(stem), text) >= (wanted.length > 2 ? 0.5 : 0.99);
}
