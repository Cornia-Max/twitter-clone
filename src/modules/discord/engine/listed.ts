import type { Category } from './catalogue';

/*
 * Well-known servers of the real Discord: invite, name, id and, where one stands behind it, the organisation. Only a list
 * of where to look. Pictures, descriptions and numbers are read from Discord when somebody sees the card, and every other
 * server is found by search or by its invite.
 */

export interface Listed {
  code: string;
  name: string;
  guildId: string;
  /** Domain of the organisation that runs it. */
  org?: string;
  category: Category;
}

const table = (category: Category, rows: string): Listed[] =>
  rows
    .trim()
    .split('\n')
    .map((row) => {
      const [code, name, guildId, org] = row.trim().split('|');
      return { code, name, guildId, org: org || undefined, category };
    });

/** Within a category the ones most people look for come first. */
export const LISTED: Listed[] = [
  ...table(
    'Science & Tech',
    `
    openai|OpenAI|974519864045756446|openai.com
    midjourney|Midjourney|662267976984297473|midjourney.com
    anthropic|Claude|1072196207201501266|anthropic.com
    hugging-face-879548962464493619|Hugging Face|879548962464493619|huggingface.co
    perplexity-ai|Perplexity|1047197230748151888|perplexity.ai
    cursor|Cursor|1074847526655643750|cursor.com
    ollama|Ollama|1128867683291627614|ollama.com
    stablediffusion|Stable Diffusion|1002292111942635562|stability.ai
    leonardo-ai|Leonardo.Ai|989166677390426132|leonardo.ai
    characterai|character.ai|1017072750386483332|character.ai
    suno|Suno|1069381916492562582|suno.com
    elevenlabs|ElevenLabs|1066739690436313158|elevenlabs.io
    pika|Pika|1123665496148017235|pika.art
    runwayml|Runway|948250142350376990|runwayml.com
    nvidiadeveloper|NVIDIA Developer|1019361803752456192|nvidia.com
    github|Github Community|1128669602344349757|github.com
    python|Python|267624335836053506|python.org
    cloudflaredev|Cloudflare Developers|595317990191398933|cloudflare.com
    supabase|Supabase|839993398554656828|supabase.com
    nousresearch|Nous Research|1053877538025386074|nousresearch.com
    eleutherai|EleutherAI|729741769192767510|eleuther.ai
    mistralai|Mistral|1144547040454508606|mistral.ai
    lmstudio|LM Studio|1110598183144399058|lmstudio.ai
    unsloth|Unsloth AI|1179035537009545276|unsloth.ai
    comfyorg|Comfy Org|1218270712402415686|comfy.org
    civitai|Civitai|1037799583784370196|civitai.com
    runpod|Runpod|912829806415085598|runpod.io
    openrouter|openrouter|1091220969173028894|openrouter.ai
    n8n|n8n|832547762716278804|n8n.io
    kaggle|Kaggle|1101210829807956100|kaggle.com
    figma|Friends of Figma|675194100147945497|
    framer|Framer|341919693348536320|framer.com
    qdrant|qdrant|907569970500743200|qdrant.tech
    netlify|Netlify Community|1511795107123298464|netlify.com
    railway|Railway|713503345364697088|railway.com
    archlinux|Arch Linux Community|399812551963049995|
    ubuntu|Ubuntu Hideout|268162480369303554|
    homelab|homelab.|184315303323238400|
    adafruit|adafruit|327254708534116352|adafruit.com
    typescript|TypeScript Community|508357248330760243|
    rust-lang|The Rust Programming Language|442252698964721669|rust-lang.org
    rust-lang-community|Rust Programming Language Community|273534239310479360|
    golang|Discord Gophers|118456055842734083|
    csharp|C#|143867839282020352|
    cpp|C++|1130464154344493166|
    nodejs|Node.js|425824580918181889|nodejs.org
    svelte|Svelte|457912077277855764|svelte.dev
    nextjs|Next.js|752553802359505017|vercel.com
    reactiflux|Reactiflux|102860784329052160|
    programming|The Programmer's Hangout|244230771232079873|
    discord-developers|Discord Developers|613425648685547541|discord.com
    solana|Solana Tech|428295358100013066|solana.com
    uniswap|Uniswap|597638925346930701|uniswap.org
    `
  ),
  ...table(
    'Gaming',
    `
    minecraft|MINECRAFT|302094807046684672|minecraft.net
    valorant|VALORANT|679875946597056683|playvalorant.com
    fortnite|Official Fortnite|322850917248663552|fortnite.com
    genshinimpact|Genshin Impact Official|522681957373575168|hoyoverse.com
    geometrydash|Geometry Dash|398627612299362304|
    honkaistarrail|Honkai: Star Rail Official|884849473329692723|hoyoverse.com
    helldivers|HELLDIVERS™ Official Discord|1102970375731691612|
    wutheringwaves|Wuthering Waves Official|963760374543450182|kurogames.com
    brawlstars|Brawl Stars|323822524586524685|supercell.com
    rocketleague|Rocket League|152517096104919042|rocketleague.com
    rainbow6|Rainbow 6|253581140072464384|ubisoft.com
    deadbydaylight|Dead by Daylight|153566829380370432|deadbydaylight.com
    overwatch|Overwatch|94882524378968064|blizzard.com
    clashroyale|Clash Royale|178281233233608705|supercell.com
    terraria|Terraria|251072485095636994|terraria.org
    callofduty|Call of Duty|136986169563938816|callofduty.com
    phasmophobia|Phasmophobia|435431947963990026|
    leagueoflegends|League of Legends|417825368062558219|riotgames.com
    eldenring|ELDEN RING|867784605293084702|bandainamcoent.com
    hytale|Hytale|523059903812599811|hytale.com
    warframe|Warframe|77176186148499456|warframe.com
    stardewvalley|Stardew Valley|137344473976799233|stardewvalley.net
    pokemon|r/Pokemon|111504456838819840|
    satisfactory|Satisfactory|370472939054956546|satisfactorygame.com
    monsterhunter|Monster Hunter Gathering Hall|120889695658967041|
    nomanssky|No Man's Sky|146101654981312513|nomanssky.com
    osu|osu! Game|98226572468690944|osu.ppy.sh
    playrust|/r/PlayRust Servers|315882426943406080|
    factorio|Factorio|139677590393716737|factorio.com
    chess|Chess Academy|692502629808603166|
    civ|/r/civ|235671423215992832|
    speedrun|Speedrunning Community|82567141361975296|
    `
  ),
  ...table(
    'Entertainment',
    `
    memes|Memeology|270613445177638922|
    discord-townhall|Discord Town Hall|169256939211980800|discord.com
    anime|Anime & IRL|148606162810568704|
    mrbeast|MrBeast|827279558314557480|
    marvel|Marvel Discord|281648235557421056|
    crunchyroll|Crunchyroll|319130662772801536|crunchyroll.com
    movies|Movies & Filmmaking|269145090016935936|
    starwars|/r/StarWars|228406572756369408|
    ludwig|Ludwig|449420729025298442|
    netflix|Netflix|741794683482538074|netflix.com
    art|Art Commissions|369798142289510401|
    photography|Photography Lounge|728905379274162177|
    wallstreetbets|Official wallstreetbets|725851172266573915|
    `
  ),
  ...table(
    'Music',
    `
    lofigirl|Lofi Girl|707230275175841915|lofigirl.com
    spotify|The Spotify Hangout|400455387855323137|
    music|Musicord|243129311421399050|
    `
  ),
  ...table(
    'Education',
    `
    study|Study Together ❄️|595999872222756885|
    english|English|363985050578190336|
    math|Mathematics|268882317391429632|
    cs50|cs50|393846237255696385|cs50.harvard.edu
    physics|Physics|298214543782576139|
    100devs|Learn w/ Leon & Friends|735923219315425401|
    blender|Blender Community|185590609631903755|
    duolingo|Unofficial Duolingo|193958989627785217|
    chemistry|Chemistry|1326515752676622378|
    `
  )
];

export const listedBy = (guildId: string): Listed | undefined =>
  LISTED.find((one) => one.guildId === guildId);
