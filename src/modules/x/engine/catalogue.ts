import { findOfficials, FRONT_ROW, officialOf } from '@/world/governments';
import { getPlayer } from '@/world/player';
import { isMisspelt } from './spelling';
import type { Actor } from '@/contracts/actors';
import type { Official } from '@/world/governments';
import type { Topic } from './types';

/**
 * Where the window onto the real X starts: handles of organisations and public figures with very large audiences.
 * Only handles and names live here; every number, word and picture comes from the mirror.
 */
export interface Listed {
  handle: string;
  name: string;
  topic: Topic;
  kind: Extract<Actor['kind'], 'org' | 'public_figure'>;
}

const list = (topic: Topic, kind: Listed['kind'], entries: string): Listed[] =>
  entries
    .trim()
    .split(/\s*,\s*/)
    .map((entry) => {
      const [handle, ...name] = entry.split('=');
      return { handle, name: name.join('=') || handle, topic, kind };
    });

/** Those who govern are in a directory of their own, which follows who holds the office. */
const inOffice = ({ handle, name, kind }: Official): Listed => ({
  handle,
  name,
  topic: 'politics',
  kind: kind === 'office' ? 'org' : 'public_figure'
});

export const CATALOGUE: Listed[] = [
  ...list(
    'ai',
    'org',
    'AnthropicAI=Anthropic, claudeai=Claude, OpenAI, ChatGPT, GoogleDeepMind=Google DeepMind, GeminiApp=Google Gemini, spacexsi=xAI, MistralAI=Mistral AI, deepseek_ai=DeepSeek, Alibaba_Qwen=Qwen, huggingface=Hugging Face, AIatMeta=AI at Meta, NVIDIAAI=NVIDIA AI, perplexity_ai=Perplexity, StabilityAI=Stability AI, midjourney=Midjourney, runwayml=Runway, elevenlabs=ElevenLabs, cohere, GroqLLC=Groq, togethercompute=Together AI, allen_ai=Ai2, EpochAIResearch=Epoch AI, arcprize=ARC Prize, PyTorch, runpod=Runpod'
  ),
  ...list(
    'ai',
    'public_figure',
    'sama=Sam Altman, karpathy=Andrej Karpathy, demishassabis=Demis Hassabis, ylecun=Yann LeCun, DarioAmodei=Dario Amodei, gdb=Greg Brockman, AndrewYNg=Andrew Ng, drfeifei=Fei-Fei Li, fchollet=François Chollet, geoffreyhinton=Geoffrey Hinton, JeffDean=Jeff Dean, ilyasut=Ilya Sutskever, ClementDelangue=clem'
  ),
  ...list(
    'dev',
    'org',
    'github=GitHub, vercel=Vercel, stripe=Stripe, Docker, nodejs=Node.js, typescript=TypeScript, rustlang=Rust Language, code=Visual Studio Code, supabase=Supabase, Cloudflare, awscloud=Amazon Web Services, googlecloud=Google Cloud, linuxfoundation=The Linux Foundation, XDevelopers=Developers'
  ),
  ...list(
    'dev',
    'public_figure',
    'levelsio=@levelsio, rauchg=Guillermo Rauch, ID_AA_Carmack=John Carmack, dhh=DHH'
  ),
  ...list(
    'tech',
    'org',
    'Google, Apple, Microsoft, nvidia=NVIDIA, Meta, intel=Intel, AMD, Tesla, SamsungMobile=Samsung Mobile, Android, googlechrome=Chrome, YouTube, discord=Discord, Reddit, LinkedIn, WhatsApp, verge=The Verge, TechCrunch, WIRED, arstechnica=Ars Technica, engadget=Engadget'
  ),
  ...list(
    'tech',
    'public_figure',
    'elonmusk=Elon Musk, sundarpichai=Sundar Pichai, satyanadella=Satya Nadella, tim_cook=Tim Cook, BillGates=Bill Gates, MKBHD=Marques Brownlee, LinusTech=Linus Tech Tips'
  ),
  ...list('startups', 'org', 'ycombinator=Y Combinator, ProductHunt=Product Hunt, a16z'),
  ...list('startups', 'public_figure', 'paulg=Paul Graham, naval=Naval, garrytan=Garry Tan'),
  ...list(
    'news',
    'org',
    'BBCBreaking=BBC Breaking News, BBCWorld=BBC News (World), CNN, nytimes=The New York Times, Reuters, AP=The Associated Press, guardian=The Guardian, AJEnglish=Al Jazeera English, washingtonpost=The Washington Post, NPR, axios=Axios, SkyNews=Sky News'
  ),
  ...list(
    'politics',
    'org',
    'WhiteHouse=The White House, StateDept=Department of State, EU_Commission=European Commission, UN=United Nations, politico=POLITICO, 10DowningStreet=UK Prime Minister'
  ),
  ...list('politics', 'public_figure', 'BarackObama=Barack Obama'),
  ...FRONT_ROW.flatMap((handle) => {
    const official = officialOf(handle);
    return official ? [inOffice(official)] : [];
  }),
  ...list(
    'finance',
    'org',
    'WSJ=The Wall Street Journal, business=Bloomberg, FT=Financial Times, TheEconomist=The Economist, CNBC, federalreserve=Federal Reserve, SECGov=U.S. Securities and Exchange Commission, Nasdaq'
  ),
  ...list('crypto', 'org', 'coinbase=Coinbase, CoinDesk, ethereum=Ethereum'),
  ...list(
    'science',
    'org',
    'Nature=nature, ScienceMagazine=Science Magazine, newscientist=New Scientist, sciam=Scientific American, CERN, QuantaMagazine=Quanta Magazine, NatGeo=National Geographic, MIT=Massachusetts Institute of Technology (MIT)'
  ),
  ...list('science', 'public_figure', 'neiltyson=Neil deGrasse Tyson'),
  ...list(
    'space',
    'org',
    'NASA, SpaceX, esa=European Space Agency, NASAWebb=NASA Webb Telescope, NASAHubble=Hubble, Space_Station=International Space Station, blueorigin=Blue Origin, RocketLab=Rocket Lab'
  ),
  ...list(
    'sport',
    'org',
    'espn=ESPN, NBA, NFL, FIFAWorldCup=FIFA World Cup, premierleague=Premier League, ChampionsLeague=UEFA Champions League, F1=Formula 1, ufc=UFC, Olympics=The Olympic Games, MLB, realmadrid=Real Madrid C.F., FCBarcelona=FC Barcelona, SkySportsNews=Sky Sports News, Lakers=Los Angeles Lakers'
  ),
  ...list(
    'sport',
    'public_figure',
    'FabrizioRomano=Fabrizio Romano, Cristiano=Cristiano Ronaldo, KingJames=LeBron James, LewisHamilton=Lewis Hamilton'
  ),
  ...list('music', 'org', 'billboard, Spotify, RollingStone=Rolling Stone, pitchfork=Pitchfork'),
  ...list(
    'music',
    'public_figure',
    'taylorswift13=Taylor Swift, bts_bighit=BTS_official, ladygaga=Lady Gaga, coldplay=Coldplay, Eminem=Marshall Mathers'
  ),
  ...list(
    'games',
    'org',
    'PlayStation, Xbox, NintendoAmerica=Nintendo of America, Steam, RockstarGames=Rockstar Games, Fortnite, IGN, Minecraft, EpicGames=Epic Games Store, UnrealEngine=Unreal Engine, godotengine=Godot Engine, LeagueOfLegends=League of Legends'
  ),
  ...list('games', 'public_figure', 'geoffkeighley=Geoff Keighley, HIDEO_KOJIMA_EN=HIDEO_KOJIMA'),
  ...list(
    'film',
    'org',
    'netflix=Netflix, A24, letterboxd=Letterboxd, TheAcademy=The Academy, starwars=Star Wars, MarvelStudios=Marvel Studios, Variety, THR=The Hollywood Reporter'
  ),
  ...list(
    'art',
    'org',
    'MuseumModernArt=MoMA The Museum of Modern Art, britishmuseum=British Museum, figma=Figma'
  ),
  ...list(
    'food',
    'org',
    "Wendys=Wendy's, Starbucks=Starbucks Coffee, McDonalds=McDonald's, CocaCola=Coca-Cola"
  ),
  ...list('life', 'org', 'duolingo=Duolingo, IKEAUSA=IKEA USA, LEGO_Group=LEGO, Nike, amazon=Amazon, X'),
  ...list('health', 'org', 'WHO=World Health Organization (WHO), CDCgov=CDC'),
  ...list(
    'weather',
    'org',
    'NWS=National Weather Service, fema=FEMA, weatherchannel=The Weather Channel, NHC_Atlantic=National Hurricane Center, USGS_Quakes=USGS Earthquakes'
  )
];

const byHandle = new Map(CATALOGUE.map((entry) => [entry.handle.toLowerCase(), entry]));
export function listed(handle: string): Listed | undefined {
  const official = officialOf(handle);
  return byHandle.get(handle.toLowerCase()) ?? (official && inOffice(official));
}

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Presidents, ministers and offices a search means, those of the player's own country first. */
export const officialsMeant = (query: string): Official[] =>
  findOfficials(query, getPlayer()?.home.countryCode);

/** "Sam Altman", "anthropic", "hugging face" → handles worth mirroring, best match first. */
export function searchCatalogue(query: string, limit = 6): Listed[] {
  const wanted = plain(query);
  if (wanted.length < 2) return [];
  const governing = officialsMeant(query).map(inOffice);
  const have = new Set(governing.map(({ handle }) => handle));
  const others = CATALOGUE.map((entry) => {
    const [name, handle] = [plain(entry.name), plain(entry.handle)];
    const score =
      name === wanted || handle === wanted
        ? 3
        : name.startsWith(wanted) || handle.startsWith(wanted)
          ? 2
          : wanted.length > 2 && (name.includes(wanted) || (name.length > 3 && wanted.includes(name)))
            ? 1
            : isMisspelt(query, entry.name) || isMisspelt(query, entry.handle)
              ? 0.5
              : 0;
    return { entry, score };
  })
    .filter(({ entry, score }) => score && !have.has(entry.handle))
    .sort((a, b) => b.score - a.score)
    .map(({ entry }) => entry);
  return [...governing, ...others].slice(0, limit);
}
