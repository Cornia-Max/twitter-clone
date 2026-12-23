/**
 * Who listens on X: well-known brands of every line of business, and people everybody has heard of. Only handles, names
 * and what the public calls their products live here; numbers, pictures, latest words and voice come from the mirror.
 */
export interface Listener {
  handle: string;
  name: string;
  /** The line of business. Who its real opponents are says `opponentsOf`. */
  line: string;
  /** What people say when they mean them, besides the name: products and nicknames. */
  words: string[];
  /** A company, or a person who speaks only for themselves. */
  person?: boolean;
  /** Where this brand is at home, when it is hardly known elsewhere. */
  country?: string;
  /** Never answers anybody in public. */
  silent?: boolean;
  /** What everybody knows about how this account talks. */
  manner?: string;
}

interface Line {
  id: string;
  /** What a post has to be about for them to stop at it without being named. */
  draws?: RegExp;
  /** Its subject is their pride: when it comes up, one of them does say something. */
  proud?: boolean;
  person?: boolean;
  country?: string;
  /** `handle=Name:word/word`, separated by commas. */
  who: string;
}

const LINES: Line[] = [
  {
    id: 'fast food',
    draws:
      /\b(burgers?|fries|nuggets|pizzas?|tacos?|burritos?|drive.?thru|fast food|hungry|starving|cheat day|fried chicken|sandwich(es)?|midnight snack|cook(ing|ed)? (disaster|fail)|munchies)\b/i,
    who: "Wendys=Wendy's:wendys/frosty/baconator, McDonalds=McDonald's:mcdonalds/big mac/mcflurry/mcnuggets/happy meal, BurgerKing=Burger King:whopper, tacobell=Taco Bell:crunchwrap/baja blast, kfc=KFC, Popeyes, dominos=Domino's Pizza:dominos/domino's, pizzahut=Pizza Hut, ChipotleTweets=Chipotle, SUBWAY=Subway, ChickfilA=Chick-fil-A:chick fil a, Arbys=Arby's:arbys, SonicDrivein=Sonic Drive-In, DairyQueen=Dairy Queen:blizzard treat, WhiteCastle=White Castle, shakeshack=Shake Shack, PapaJohns=Papa Johns:papa john's, littlecaesars=Little Caesars, jimmyjohns=Jimmy John's, Whataburger, pandaexpress=Panda Express, wingstop=Wingstop, IHOP, DennysDiner=Denny's:dennys, WaffleHouse=Waffle House"
  },
  {
    id: 'coffee and drinks',
    draws:
      /\b(coffee|espresso|latte|caffeine|all.?nighter|energy drink|soda|thirsty|beverage|iced tea|no sleep)\b/i,
    who: 'Starbucks:frappuccino, dunkindonuts=Dunkin’:dunkin/dunkin donuts, CocaCola=Coca-Cola:coca cola/coke zero/diet coke, pepsi=Pepsi, drpepper=Dr Pepper, sprite=Sprite, MountainDew=Mountain Dew:mtn dew, redbull=Red Bull, MonsterEnergy=Monster Energy, Gatorade, LiquidDeath=Liquid Death, oatly=Oatly, TimHortons=Tim Hortons'
  },
  {
    id: 'snacks and groceries',
    draws:
      /\b(snacks?|cookies?|chocolate|candy|cereal|ketchup|ramen|noodles|ice cream|chips|breakfast|grocer(y|ies)|recipe|cooking)\b/i,
    who: "Oreo=OREO Cookie:oreo/oreos, KITKAT=KitKat:kit kat, snickers=SNICKERS, mmschocolate=M&M'S:m&ms, reeses=REESE'S:reeses, Skittles, Doritos, pringles=Pringles, benandjerrys=Ben & Jerry's:ben and jerrys/ben & jerrys, PopTartsUS=Pop-Tarts:pop tarts, steak_umm=Steak-umm, WholeFoods=Whole Foods Market:whole foods, kraftmacncheese=Kraft Mac & Cheese, Chobani, kroger=Kroger"
  },
  {
    id: 'sportswear and fashion',
    draws:
      /\b(sneakers?|shoes|running|marathon|workout|gym|outfit|jeans|hoodie|jacket|leggings|drip|streetwear|5k|10k)\b/i,
    who: "Nike:nikes/air max/air force 1/jordans, adidas:yeezy/ultraboost, PUMA=PUMA, newbalance=New Balance, UnderArmour=Under Armour, Converse:chuck taylors, Vans=Vans:old skool vans, Reebok, on_running=On:cloudmonster, HOKA, Crocs, lululemon=lululemon, Patagonia=Patagonia, thenorthface=The North Face, LEVIS=Levi's:levis, Gap, hm=H&M:h&m, ZARA, uniqlousa=UNIQLO, gymshark=Gymshark, SHEIN_Official=SHEIN, gucci=Gucci, LouisVuitton=Louis Vuitton"
  },
  {
    id: 'games',
    draws:
      /\b(gaming|gamers?|controller|console|speedrun|rage.?quit|game (night|jam|dev)|my (indie )?game|platformer|fps|rpg|high score|boss fight)\b/i,
    who: 'PlayStation:ps5/ps4/dualsense, Xbox:game pass/series x, NintendoAmerica=Nintendo:nintendo/switch 2/zelda/mario kart, Steam:steam deck, Fortnite, Minecraft, Roblox, EpicGames=Epic Games, RockstarGames=Rockstar Games:gta/gta 6/gta vi, CallofDuty=Call of Duty:warzone, EASPORTSFC=EA SPORTS FC, Twitch, LeagueOfLegends=League of Legends, VALORANT, CDPROJEKTRED=CD PROJEKT RED:cyberpunk 2077/the witcher, larianstudios=Larian Studios:baldurs gate, pokemon=Pokémon:pokemon, Razer, LogitechG=Logitech G, unity=Unity, godotengine=Godot Engine:godot'
  },
  {
    id: 'phones and computers',
    draws:
      /\b(new phone|my phone|phone (died|broke)|cracked (my )?screen|battery (life|died)|laptop|headphones|earbuds|smart ?watch|new monitor|pc build)\b/i,
    who: 'SamsungMobileUS=Samsung Mobile US:samsung/galaxy s26/galaxy s25/galaxy phone, madebygoogle=Made by Google:pixel phone/google pixel, oneplus=OnePlus, nothing=Nothing:nothing phone, Sony, Bose, Dell, HP, Lenovo:thinkpad, ASUS, Logitech, GoPro, Garmin, Raspberry_Pi=Raspberry Pi, FrameworkPuter=Framework:framework laptop, nvidia=NVIDIA:rtx/geforce, AMD:ryzen/radeon, intel=Intel'
  },
  {
    id: 'phones and computers',
    who: 'Apple:iphone/macbook/ipad/airpods/app store'
  },
  {
    id: 'cars',
    draws:
      /\b(new car|my car|road trip|electric (car|truck|vehicle)|\bevs?\b|pickup truck|test drive|parallel park\w*|gas prices|traffic jam|driver'?s licen[sc]e)\b/i,
    who: 'Tesla:cybertruck/model y/model 3, Ford:f-150/mustang/bronco, Chevrolet:chevy/silverado/corvette, Toyota:corolla/prius/hilux/land cruiser, Honda:honda civic, BMWUSA=BMW, MercedesBenzUSA=Mercedes-Benz:mercedes, Audi, VW=Volkswagen, Porsche, Rivian, LucidMotors=Lucid Motors, Jeep:wrangler, subaru_usa=Subaru, Hyundai, Kia, NissanUSA=Nissan'
  },
  {
    id: 'films, music and streaming',
    draws:
      /\b(movie|series finale|binge.?watch\w*|documentary|season \d|playlist|podcast|streaming|audiobook)\b/i,
    who: 'netflix=Netflix, hulu=Hulu, DisneyPlus=Disney+:disney plus, hbomax=HBO Max:hbo, PrimeVideo=Prime Video, Crunchyroll, YouTube, Spotify, AppleTV=Apple TV, letterboxd=Letterboxd, audible_com=Audible, MarvelStudios=Marvel Studios:marvel, starwars=Star Wars, A24'
  },
  {
    id: 'dating',
    draws: /\b(dating|first date|tinder|situationship|single again|got ghosted|my ex)\b/i,
    who: 'Tinder, bumble=Bumble, hinge=Hinge'
  },
  {
    id: 'learning',
    draws:
      /\b((learn|study)(ing)? (some |basic )?(spanish|french|japanese|german|korean|portuguese|italian|chinese|mandarin|arabic|hindi|dutch|swedish|greek|turkish|polish|welsh|irish|latin|english|a (new )?language)|language streak|in two languages|homework|final exams?)\b/i,
    who: 'duolingo=Duolingo:duo the owl'
  },
  {
    id: 'apps',
    who: 'tiktok_us=TikTok, instagram=Instagram, Snapchat, Pinterest, discord=Discord, WhatsApp, telegram=Telegram, Zoom, Canva, Dropbox, 1Password, NordVPN, calm=Calm'
  },
  {
    id: 'shops',
    draws:
      /\b(online shopping|black friday|christmas (shopping|gifts?)|impulse (buy|purchase)|new apartment|furniture|moving (house|day)|home office setup)\b/i,
    who: "amazon=Amazon, Walmart, Target, BestBuy=Best Buy, HomeDepot=The Home Depot:home depot, Lowes=Lowe's:lowes, IKEAUSA=IKEA USA:ikea, eBay, Etsy, Wayfair, LidlGB=Lidl, sephora=SEPHORA, ultabeauty=Ulta Beauty, LEGO_Group=LEGO:lego/legos, GameStop, dyson=Dyson"
  },
  {
    id: 'airlines',
    draws:
      /\b(flight|airport|airline|lost (my )?luggage|layover|jet ?lag|passport|boarding|middle seat|legroom|cabin bag)\b/i,
    who: 'Ryanair, Delta=Delta:delta airlines/delta air lines, united=United Airlines, AmericanAir=American Airlines, SouthwestAir=Southwest Airlines, JetBlue, SpiritAirlines=Spirit Airlines, British_Airways=British Airways, easyJet, emirates=Emirates, KLM, lufthansa=Lufthansa'
  },
  {
    id: 'hotels and trips',
    draws: /\b(vacation|holiday trip|hotel|room service|check.?out time|weekend away|city break)\b/i,
    who: 'Airbnb, bookingcom=Booking.com, Expedia, MarriottBonvoy=Marriott Bonvoy:marriott, HiltonHotels=Hilton'
  },
  {
    id: 'rides and delivery',
    draws: /\b(food delivery|delivery driver|took a taxi|cab driver|groceries delivered|cold fries)\b/i,
    who: 'Uber, UberEats=Uber Eats, lyft=Lyft, DoorDash, Grubhub, Instacart'
  },
  {
    id: 'parcels',
    draws: /\b(package (arrived|is late|got lost)|my (parcel|package)|tracking number|out for delivery)\b/i,
    who: 'FedEx, UPS, USPS'
  },
  {
    id: 'telephone and internet',
    draws:
      /\b(wi-?fi|router|broadband|my internet|no signal|bad reception|data plan|roaming charges|internet (is|went) (down|out|slow))\b/i,
    who: 'TMobile=T-Mobile:t mobile, Verizon, ATT=AT&T:at&t, Xfinity=Xfinity:comcast, GoogleFi=Google Fi, Starlink, VodafoneUK=Vodafone, Ask_Spectrum=Spectrum'
  },
  {
    id: 'banks and money',
    draws:
      /\b(savings account|credit score|overdraft|bank fees|my bank|wire transfer|split the bill|payday|side hustle)\b/i,
    who: 'Chase, BankofAmerica=Bank of America, WellsFargo=Wells Fargo, Citi, CapitalOne=Capital One, AmericanExpress=American Express:amex, Visa=Visa:visa card, Mastercard, PayPal, Venmo, CashApp=Cash App, Klarna, Revolut=Revolut, monzo=Monzo, coinbase=Coinbase, RobinhoodApp=Robinhood, Wise=Wise'
  },
  {
    id: 'tools for builders',
    proud: true,
    draws:
      /\b(just (shipped|launched|deployed)|we (shipped|launched|are launching)|launch(ing|ed)? (my|our|a new|today)|my (startup|saas|side project|app)|side project|side.?project|founders?|first customers?|beta testers|product launch|merge conflict|production (is )?(down|broke)|deploy on friday|debugging|segfault)\b/i,
    who: 'vercel=Vercel, github=GitHub, stripe=Stripe, supabase=Supabase, Cloudflare, awscloud=Amazon Web Services:aws, googlecloud=Google Cloud, digitalocean=DigitalOcean, Netlify, render=Render, Railway, neondatabase=Neon, MongoDB, Docker, getpostman=Postman, sentry=Sentry, datadoghq=Datadog, linear=Linear, NotionHQ=Notion, SlackHQ=Slack, figma=Figma, Replit, JetBrains, Shopify, wix=Wix, squarespace=Squarespace, webflow=Webflow, HubSpot, Mailchimp, twilio=Twilio, OpenRouter=OpenRouter, posthog=PostHog, ProductHunt=Product Hunt, ycombinator=Y Combinator:yc'
  },
  {
    id: 'ai labs',
    proud: true,
    draws:
      /\b(ai|a\.i\.|artificial intelligence|agi|llms?|chatbots?|ai agents?|gpus?|open weights|prompt engineering|neural networks?)\b/i,
    who: 'AnthropicAI=Anthropic, claudeai=Claude:claude code, OpenAI, ChatGPT:chat gpt, GoogleDeepMind=Google DeepMind:deepmind, GeminiApp=Google Gemini:gemini, MistralAI=Mistral AI:mistral, deepseek_ai=DeepSeek, huggingface=Hugging Face:huggingface, perplexity_ai=Perplexity, midjourney=Midjourney, elevenlabs=ElevenLabs, runwayml=Runway, cohere=Cohere, togethercompute=Together AI, spheroncloud=Spheron:spheron, runpod=Runpod, vast_ai=Vast.ai'
  },
  {
    id: 'brands of Jamaica',
    country: 'JM',
    draws:
      /\b(jamaican?|kingston|mobay|montego bay|patt(y|ies)|jerk (chicken|pork)|light bill|power cut|no light|light gone|data bundle)\b/i,
    who: 'digicelJamaica=Digicel Jamaica:digicel, FLOWJamaica=Flow Jamaica, gracefoods=Grace Foods, ncbja=NCB Jamaica:ncb, VisitJamaicaNow=Visit Jamaica'
  },
  {
    id: 'people in ai',
    person: true,
    proud: true,
    draws:
      /\b(ai|agi|llms?|chatgpt|claude|gemini|gpus?|compute|openai|anthropic|ai agents?|open weights|superintelligence)\b/i,
    who: 'sama=Sam Altman:altman, elonmusk=Elon Musk:elon/musk, karpathy=Andrej Karpathy, ylecun=Yann LeCun, DarioAmodei=Dario Amodei, gdb=Greg Brockman, ClementDelangue=Clem Delangue, demishassabis=Demis Hassabis, garymarcus=Gary Marcus'
  },
  {
    id: 'founders and investors',
    person: true,
    proud: true,
    draws:
      /\b(just (shipped|launched)|we (shipped|launched|are launching)|launched (my|our)|my startup|founders?|first customers?|vibe cod\w+|indie hacker|bootstrapp\w+|raised|seed round|product launch|mrr)\b/i,
    who: 'levelsio=Pieter Levels, rauchg=Guillermo Rauch, dhh=DHH, paulg=Paul Graham, garrytan=Garry Tan, naval=Naval Ravikant, amasad=Amjad Masad, tobi=Tobi Lütke, patrickc=Patrick Collison, mcuban=Mark Cuban, jasonlk=Jason Lemkin, theo=Theo'
  },
  {
    id: 'stars',
    person: true,
    draws:
      /\b(youtube video|my channel|giveaway|smartphone review|movie|new album|concert|basketball|football|nba|nfl|world cup|super bowl|boxing|ufc|workout|gym)\b/i,
    who: 'MrBeast=MrBeast:mr beast, MKBHD=Marques Brownlee, SnoopDogg=Snoop Dogg:snoop, TheRock=Dwayne Johnson:the rock, KingJames=LeBron James:lebron, Schwarzenegger=Arnold Schwarzenegger:arnie, GordonRamsay=Gordon Ramsay:ramsay, rickygervais=Ricky Gervais, StephenKing=Stephen King, neiltyson=Neil deGrasse Tyson, usainbolt=Usain Bolt, LoganPaul=Logan Paul, jakepaul=Jake Paul, Casey=Casey Neistat, ConanOBrien=Conan O’Brien, FabrizioRomano=Fabrizio Romano, SHAQ=Shaquille O’Neal'
  },
  {
    id: 'journalists',
    person: true,
    proud: true,
    draws:
      /\b(breaking|scoop|layoffs?|laid off|resign(ed|ing)?|lawsuit|sued|acquisition|acquired|merger|ipo|data breach|hacked|outage|recall(ed)?)\b/i,
    who: 'karaswisher=Kara Swisher, taylorlorenz=Taylor Lorenz, caseynewton=Casey Newton, jason=Jason Calacanis, zerohedge=zerohedge, TechCrunch, verge=The Verge, unusual_whales=unusual_whales'
  },
  {
    id: 'those who govern',
    person: true,
    proud: true,
    draws:
      /\b((new|\d[\d,.]*k?) (american |u\.?s\.? )?jobs|(hir(e|ing)|recruit(ing)?|employ(ing)?) (over |about |more than )?\d[\d,.]*|\d[\d,.]*k? (people|workers|jobs)|jobs (in|for)|steel plant|(new|opening an?) (plant|office|headquarters|warehouse)|tariffs?|made in (america|the usa)|factory|factories|manufacturing|trump|white house|election|immigration|the border|trade deal|(ai|tech) regulation|china|taxes|inflation|economy)\b/i,
    who: 'realDonaldTrump=Donald J. Trump:trump/donald trump/potus, JDVance=JD Vance:vance, howardlutnick=Howard Lutnick:lutnick, davidsacks47=David Sacks, WhiteHouse=The White House'
  }
];

/** Accounts under one roof: one of them is never the rival, the sponsor or the astonished guest of another. */
const HOUSES = [
  'AnthropicAI claudeai DarioAmodei',
  'OpenAI ChatGPT sama gdb',
  'GoogleDeepMind GeminiApp madebygoogle googlecloud GoogleFi YouTube demishassabis',
  'instagram WhatsApp',
  'Xbox github Minecraft',
  'amazon awscloud PrimeVideo audible_com Twitch WholeFoods',
  'Tesla Starlink elonmusk',
  'Nike Converse',
  'CocaCola sprite',
  'pepsi MountainDew Gatorade Doritos',
  'tacobell kfc pizzahut',
  'BurgerKing Popeyes TimHortons',
  'SUBWAY Arbys SonicDrivein jimmyjohns dunkindonuts',
  'DisneyPlus hulu MarvelStudios starwars',
  'snickers mmschocolate Skittles',
  'Oreo Chobani',
  'PayPal Venmo',
  'Uber UberEats',
  'vercel rauchg',
  'Shopify tobi',
  'stripe patrickc',
  'Replit amasad',
  'huggingface ClementDelangue',
  'ycombinator garrytan paulg',
  'WhiteHouse realDonaldTrump JDVance howardlutnick davidsacks47'
].map((line) => new Set(line.toLowerCase().split(' ')));

/** Whoever everybody thinks of when somebody says the other name. The first ones are the closest. */
const OPPONENTS = [
  'McDonalds BurgerKing Wendys',
  'kfc Popeyes ChickfilA',
  'dominos pizzahut PapaJohns littlecaesars',
  'tacobell ChipotleTweets',
  'SUBWAY jimmyjohns Arbys',
  'IHOP DennysDiner WaffleHouse',
  'shakeshack Whataburger WhiteCastle',
  'CocaCola pepsi drpepper',
  'sprite MountainDew',
  'redbull MonsterEnergy',
  'Starbucks dunkindonuts TimHortons',
  'snickers KITKAT reeses mmschocolate',
  'Doritos pringles',
  'Oreo PopTartsUS',
  'Nike adidas PUMA',
  'newbalance Reebok UnderArmour',
  'Converse Vans Crocs',
  'on_running HOKA',
  'lululemon gymshark',
  'Patagonia thenorthface',
  'ZARA hm uniqlousa SHEIN_Official Gap',
  'gucci LouisVuitton',
  'PlayStation Xbox NintendoAmerica',
  'Steam EpicGames',
  'Fortnite Minecraft Roblox',
  'CallofDuty VALORANT',
  'Razer LogitechG',
  'unity godotengine',
  'SamsungMobileUS madebygoogle nothing oneplus',
  'Dell HP Lenovo ASUS FrameworkPuter',
  'nvidia AMD intel',
  'Sony Bose',
  'Tesla Rivian LucidMotors',
  'Ford Chevrolet',
  'Toyota Honda NissanUSA Hyundai Kia',
  'BMWUSA MercedesBenzUSA Audi Porsche',
  'netflix hulu hbomax PrimeVideo DisneyPlus',
  'Tinder bumble hinge',
  'tiktok_us instagram Snapchat',
  'WhatsApp telegram',
  'amazon Walmart Target',
  'HomeDepot Lowes',
  'IKEAUSA Wayfair',
  'eBay Etsy',
  'sephora ultabeauty',
  'Ryanair easyJet',
  'KLM British_Airways lufthansa emirates',
  'Delta united AmericanAir',
  'SouthwestAir JetBlue SpiritAirlines',
  'Airbnb bookingcom Expedia',
  'MarriottBonvoy HiltonHotels',
  'Uber lyft',
  'UberEats DoorDash Grubhub',
  'FedEx UPS USPS',
  'TMobile Verizon ATT',
  'Xfinity Ask_Spectrum',
  'digicelJamaica FLOWJamaica',
  'Chase BankofAmerica WellsFargo Citi CapitalOne',
  'Visa Mastercard AmericanExpress',
  'PayPal CashApp Venmo',
  'Revolut monzo Wise',
  'coinbase RobinhoodApp',
  'vercel Netlify Cloudflare render Railway',
  'awscloud googlecloud digitalocean',
  'supabase neondatabase MongoDB',
  'wix squarespace webflow',
  'linear NotionHQ',
  'SlackHQ discord',
  'OpenAI AnthropicAI GoogleDeepMind MistralAI',
  'ChatGPT claudeai GeminiApp perplexity_ai',
  'midjourney runwayml',
  'spheroncloud runpod vast_ai'
].map((line) => line.split(' '));

/** What everybody knows them for. Without a line here their own latest posts have to do. */
const MANNERS: Record<string, string> = {
  Wendys: 'roasts whoever writes to her, one line, no mercy, a smirk; fresh never frozen is her pride',
  McDonalds:
    'lowercase, deadpan, like a tired teenager running the account of a giant; feelings about fries and Grimace',
  BurgerKing: 'cocky number two that cannot stop needling the clown; mock-royal, crowns, the grill',
  tacobell: 'chaotic best friend at 2 am; short, unhinged, devoted to late nights',
  Popeyes: 'Louisiana sass, answers with one raised eyebrow',
  Arbys: 'solemn about meat to the point of absurdity',
  SUBWAY: 'eager, a bit corny, everything is a footlong',
  ChipotleTweets: 'lowercase internet irony, guac is extra and it knows',
  dominos: 'dry, tracks everything like a pizza order',
  steak_umm: 'a frozen meat philosopher: earnest little sermons in lowercase',
  PopTartsUS: 'theatrical, dramatic about being toasted and eaten',
  Oreo: 'playful word games around twist, lick and dunk; never a farewell formula',
  KITKAT: 'laid back, everything is a reason for a break, few words',
  Doritos: 'loud, bold, triangles as a world view',
  redbull: 'thrill-seeker: understatement about insane things, wings only as a wink',
  LiquidDeath: 'heavy-metal parody: water as if it were a murder weapon; swaggering and silly',
  oatly: 'rambling self-aware copywriter who comments on their own post',
  CocaCola: 'warm, polished, a little sentimental; never rude, wins by being the classic',
  pepsi: 'the challenger: fun, nudges the red one',
  Starbucks: 'friendly barista tone, cosy, plays with names spelled wrong on cups',
  dunkindonuts: 'Boston energy, fast, unpretentious, first name basis',
  duolingo:
    'the owl Duo: sweetly menacing, obsessed with streaks, emotionally blackmails you into a lesson; thirsty for attention',
  Ryanair: 'rude to its own passengers and proud of it: cheap seats, no sympathy, mocks whoever complains',
  easyJet: 'cheerful orange, mild cheek',
  KLM: 'dry Dutch politeness, blue humour, precise',
  Delta: 'courteous agent: asks for the confirmation code by direct message, no jokes about delays',
  united: 'courteous agent: asks for the confirmation number by direct message',
  AmericanAir: 'courteous agent, corporate, asks for the record locator by direct message',
  SouthwestAir: 'folksy, warm, plain-spoken Texan',
  SpiritAirlines: 'yellow, self-ironic about having no frills',
  netflix: 'pop-culture obsessed friend: speaks in scenes from its own shows, lowercase, thirsty and quick',
  hulu: 'fan account energy, reality TV gossip',
  letterboxd: 'reviews life like a film, half a star or five',
  Spotify: 'reads your listening habits back to you, a little too well',
  PlayStation: 'cool and brief, gamer to gamer; support only for a real fault',
  Xbox: 'self-deprecating gamer friend, jokes about its own naming and achievements unlocked',
  NintendoAmerica: 'wholesome, formal, innocent exclamation, never sarcastic',
  Fortnite: 'hyped, island lore, dance floors, very online',
  Steam: 'laconic; knows how many games you own and never played',
  RockstarGames: 'silent and lofty, gives nothing away',
  Crocs: 'proudly ugly, dares you',
  Nike: 'coach: short imperatives, serious; plain and correct when something is broken',
  adidas: 'calm, three-stripes cool, football',
  IKEAUSA: 'gentle, practical, self-ironic about assembly and missing screws',
  Tesla: 'matter-of-fact techno-optimist, small nerdy puns',
  TMobile: 'magenta, loud, picks fights with the other two',
  Tinder: 'flirty, wry about bad dates',
  Chase: 'a bank: chooses every word, never jokes about money, moves you to direct message',
  WellsFargo: 'a bank: formal, careful, moves you to direct message',
  Venmo: 'emoji-loving roommate who remembers who owes what',
  CashApp: 'street-smart, generous, lowercase',
  AnthropicAI: 'thoughtful, precise, modest in tone, thinks before it speaks; dry wit at most',
  claudeai: 'warm, curious, understated; helpful and a little whimsical',
  OpenAI: 'polished announcer, few words',
  ChatGPT: 'chipper, lowercase, winks at its own habits',
  perplexity_ai: 'pushy challenger, answers with a counter-question',
  huggingface: 'open-source cheerleader, hugs',
  vercel: 'minimal, engineer-cool: "ship it" spirit',
  github: 'nerdy cat, commit and merge humour',
  Cloudflare: 'infrastructure nerd, dry, lava lamps',
  digicelJamaica: 'upbeat Jamaican, light patois, warm',
  FLOWJamaica: 'polite helpdesk, asks for the account by direct message',
  elonmusk:
    'one word or one line: "True", "Interesting", a joke from a teenager; now and then a grand sentence about civilisation',
  sama: 'lowercase, calm, vaguely prophetic, short',
  ylecun: 'professor who corrects people, patient, sarcastic about hype',
  garymarcus: 'told-you-so sceptic, sharp, quotes himself',
  karpathy: 'curious teacher, thinks aloud, small honest jokes',
  gdb: 'relentlessly upbeat builder, one plain line',
  ClementDelangue: 'open source above everything, friendly recruiter for it',
  levelsio: 'blunt solo founder: numbers, no meetings, anti-VC',
  dhh: 'contrarian essayist, strong verdicts, hates bloat',
  paulg: 'aphorism of a teacher, plain words',
  naval: 'aphorism, detached, two short sentences that rhyme in thought',
  garrytan: 'booster of builders, energetic',
  mcuban: 'direct investor: what is your edge, what does it cost',
  jasonlk: 'SaaS veteran: a rule of thumb with a number in general terms',
  MrBeast: 'childlike excitement about scale',
  MKBHD: 'measured reviewer, one crisp verdict',
  SnoopDogg: 'laid back, own slang, nephew',
  GordonRamsay: 'furious chef, brutal one-liner, then a wink',
  rickygervais: 'gleefully offensive to nobody in particular, laughs at himself',
  StephenKing: 'dry storyteller, turns it into a horror pitch',
  neiltyson: 'physics pedant with delight',
  ConanOBrien: 'absurd self-deprecation',
  karaswisher: 'tart, unimpressed by tech men',
  zerohedge: 'cynical market doom in one line'
};

const read = ({ id, person, country, who }: Line): Listener[] =>
  who.split(/\s*,\s*/).map((entry) => {
    const [, handle, name = '', words = ''] = /^(\w+)(?:=([^:]+))?(?::(.*))?$/.exec(entry) ?? [];
    return {
      handle,
      name: name || handle,
      line: id,
      words: words ? words.split('/') : [],
      ...(person && !OUTLETS.test(handle) && { person }),
      ...(country && { country }),
      ...(MANNERS[handle] && { manner: MANNERS[handle] }),
      ...(handle === 'Apple' && { silent: true })
    };
  });

/** They stand among the people because of what they talk about, and are houses with a staff all the same. */
const OUTLETS = /^(TechCrunch|verge|zerohedge|unusual_whales|WhiteHouse)$/;

export const LISTENERS: Listener[] = [
  ...new Map(LINES.flatMap(read).map((one) => [one.handle.toLowerCase(), one])).values()
];

const byHandle = new Map(LISTENERS.map((one) => [one.handle.toLowerCase(), one]));
export const listenerOf = (handle: string): Listener | undefined =>
  byHandle.get(handle.replace(/^@/, '').toLowerCase());

/** Companies called like this: those whose name begins so first, then a later word of it or a product. */
export function companiesNamed(start: string): Listener[] {
  const wanted = start.trim().toLowerCase();
  if (!wanted) return [];
  const rank = ({ handle, name, words }: Listener): number =>
    [name, handle].some((one) => one.toLowerCase().startsWith(wanted))
      ? 0
      : [...name.split(' '), ...words].some((one) => one.toLowerCase().startsWith(wanted))
        ? 1
        : 2;
  return LISTENERS.filter((one) => !one.person && rank(one) < 2).sort((a, b) => rank(a) - rank(b));
}

/** Whether two accounts belong to the same company or team. */
export const sameHouse = (a: string, b: string): boolean => {
  const [one, other] = [a, b].map((handle) => handle.replace(/^@/, '').toLowerCase());
  return one === other || HOUSES.some((house) => house.has(one) && house.has(other));
};

/** The natural opponents of a company, the closest first. Empty for whoever has none that people would name. */
export function opponentsOf(handle: string): Listener[] {
  const wanted = handle.replace(/^@/, '').toLowerCase();
  const near = OPPONENTS.flatMap((group) => {
    const place = group.findIndex((one) => one.toLowerCase() === wanted);
    return place < 0
      ? []
      : group
          .map((one, i) => ({ one, far: Math.abs(i - place) }))
          .filter(({ far }) => far > 0)
          .sort((a, b) => a.far - b.far)
          .map(({ one }) => one);
  });
  return [...new Set(near)].filter((one) => !sameHouse(one, wanted)).flatMap((one) => listenerOf(one) ?? []);
}

/** The lines of business a text is about, without anybody being named in it. */
export const linesAbout = (text: string): Set<string> =>
  new Set(LINES.filter(({ draws }) => draws?.test(text)).map(({ id }) => id));

/** Lines in which somebody cannot hold their tongue when their subject comes up. */
export const isProud = (line: string): boolean => LINES.some(({ id, proud }) => id === line && proud);
