import type { MirrorXProfile } from '@/contracts/mirror';

type Badge = MirrorXProfile['verified'];

/** Used only when the source that knows the real check mark did not answer. */
const GOLD =
  'anthropicai claudeai openai chatgpt googledeepmind geminiapp google googleai googleresearch microsoft github msftresearch meta metaai aiatmeta nvidia nvidiaai amd intel apple amazon awscloud netflix spotify tesla spacex starlink spacexsi grok x premium support creators mistralai huggingface cohere perplexity_ai deepseek_ai alibaba_qwen stabilityai midjourney runwayml elevenlabs scale_ai databricks snowflake runpod lambdaapi coreweave vercel cloudflare stripe paypal visa coinbase discord linkedin notionhq figma cursor_ai replit ycombinator sequoia a16z nytimes washpost wsj ft reuters ap bloomberg business cnn cnbc bbcnews bbcworld bbcbreaking guardian theeconomist forbes time wired verge techcrunch engadget arstechnica axios politico npr foxnews nbcnews abc cbsnews espn nba nfl fifacom ufc playstation xbox nintendoamerica gofundme amazonhelp netflixisajoke duolingo wendys mcdonalds cocacola nike adidas'.split(
    ' '
  );
const GREY =
  'whitehouse potus vp statedept deptofdefense deptofwar thejusticedept fbi cia nsagov secgov ftc fda_gov us_fda cdcgov who un nasa noaa nws nhc_atlantic fema irsnews uscert cisagov federalreserve ustreasury dhsgov ice uscourts senate houseofreps 10downingstreet gchq eu_commission europarl_en ecb nato elysee bundeskanzler usgs usgs_quakes'.split(
    ' '
  );
const BLUE =
  'elonmusk spheroncloud sama gdb karpathy darioamodei danielaamodei jackclarksf amandaaskell ylecun demishassabis jeffdean sundarpichai satyanadella tim_cook jensenhuang billgates jeffbezos zuck ilyasut mirathaisen miramurati geoffreyhinton andrewyng drfeifei fchollet lexfridman joerogan paulg naval garrytan patrickc levie rauchg clementdelangue julien_c thom_wolf simonw swyx emollick garymarcus goodside alexandr_wang aravsrinivas arthurmensch emostaque mckaywrigley levelsio dhh balajis pmarca vitalikbuterin barackobama joebiden realdonaldtrump jdvance kamalaharris narendramodi emmanuelmacron zelenskyyua billieeilish taylorswift13 rihanna justinbieber kingjames cristiano mrbeast mkbhd kimkardashian ladygaga oprah stephenking neiltyson conanobrien'.split(
    ' '
  );

const TABLE = new Map<string, Badge>([
  ...BLUE.map((handle) => [handle, 'blue'] as const),
  ...GREY.map((handle) => [handle, 'grey'] as const),
  ...GOLD.map((handle) => [handle, 'gold'] as const)
]);

export const guessBadge = (handle: string, followers: number, subscribes = false): Badge =>
  TABLE.get(handle.toLowerCase()) ?? (subscribes || followers > 100_000 ? 'blue' : 'none');
