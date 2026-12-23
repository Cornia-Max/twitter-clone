/**
 * Who listens on X: well-known brands of every line of business, and people everybody has heard of. Only handles, names
 * and what the public calls their products live here; numbers, pictures, latest words and voice come from the mirror.
 */
export interface Listener {
  handle: string;
  name: string;
  /** Rivals are whoever stands in the same line. */
  line: string;
  /** What people say when they mean them, besides the name: products and nicknames. */
  words: string[];
  /** A company, or a person who speaks only for themselves. */
  person?: boolean;
  /** Where this brand is at home, when it is hardly known elsewhere. */
  country?: string;
  /** Never answers anybody in public. */
  silent?: boolean;
}

interface Line {
  id: string;
  /** What a post has to be about for them to stop at it without being named. */
  draws?: RegExp;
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
    who: "Oreo=OREO Cookie:oreo/oreos, KITKAT=KitKat:kit kat, snickers=SNICKERS, mmschocolate=M&M'S:m&ms, reeses=REESE'S:reeses, Skittles, Doritos, pringles=Pringles, benandjerrys=Ben & Jerry's:ben and jerrys/ben & jerrys, PopTartsUS=Pop-Tarts:pop tarts, RealMoonPie=MoonPie, steak_umm=Steak-umm, traderjoes=Trader Joe's:trader joes, WholeFoods=Whole Foods Market:whole foods, kraftmacncheese=Kraft Mac & Cheese, Chobani, kroger=Kroger"
  },
  {
    id: 'sportswear and fashion',
    draws:
      /\b(sneakers?|shoes|running|marathon|workout|gym|outfit|jeans|hoodie|jacket|leggings|drip|streetwear|5k|10k)\b/i,
    who: "Nike:nikes/air max/air force 1/jordans, adidas:yeezy/ultraboost, PUMA=PUMA, newbalance=New Balance, UnderArmour=Under Armour, Converse:chuck taylors, VANS_66=Vans:old skool vans, Reebok, on_running=On:cloudmonster, HOKA, Crocs, lululemon=lululemon, Patagonia=Patagonia, thenorthface=The North Face, LEVIS=Levi's:levis, Gap, hm=H&M:h&m, ZARA, uniqlousa=UNIQLO, gymshark=Gymshark, SHEIN_Official=SHEIN, gucci=Gucci, LouisVuitton=Louis Vuitton"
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
    who: 'SamsungMobileUS=Samsung Mobile US:samsung/galaxy s26/galaxy s25/galaxy phone, madebygoogle=Made by Google:pixel phone/google pixel, oneplus=OnePlus, nothing=Nothing:nothing phone, Sony, Bose, Dell, HP, Lenovo:thinkpad, ASUS, Logitech, GoPro, Garmin, fitbit=Fitbit, AnkerOfficial=Anker, Raspberry_Pi=Raspberry Pi, FrameworkPuter=Framework:framework laptop, nvidia=NVIDIA:rtx/geforce, AMD:ryzen/radeon, intel=Intel'
  },
  {
    id: 'phones and computers',
    who: 'Apple:iphone/macbook/ipad/airpods/app store'
  },
  {
    id: 'cars',
    draws:
      /\b(new car|my car|road trip|electric (car|truck|vehicle)|\bevs?\b|pickup truck|test drive|parallel park\w*|gas prices|traffic jam|driver'?s licen[sc]e)\b/i,
    who: 'Tesla:cybertruck/model y/model 3, Ford:f-150/mustang/bronco, Chevrolet:chevy/silverado/corvette, Toyota:corolla/prius/hilux/land cruiser, Honda:honda civic, BMWUSA=BMW, MercedesBenzUSA=Mercedes-Benz:mercedes, Audi, VW=Volkswagen, Porsche, Rivian, LucidMotors=Lucid Motors, Jeep:wrangler, SubaruOfAmerica=Subaru, Hyundai, Kia, volvocars=Volvo, NissanUSA=Nissan'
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
      /\b(learning (spanish|french|japanese|german|korean|a language)|language streak|homework|final exams?)\b/i,
    who: 'duolingo=Duolingo:duo the owl'
  },
  {
    id: 'apps',
    who: 'tiktok_us=TikTok, instagram=Instagram, Snapchat, Pinterest, discord=Discord, WhatsApp, telegram=Telegram, Zoom, Canva, Dropbox, 1Password, NordVPN, calm=Calm'
  },
  {
    id: 'shops',
    draws:
      /\b(online shopping|black friday|christmas (shopping|gifts?)|impulse (buy|purchase)|new apartment|furniture|moving (house|day)|home office setup|package (arrived|is late|got lost))\b/i,
    who: "amazon=Amazon, Walmart, Target, Costco=Costco:kirkland, BestBuy=Best Buy, HomeDepot=The Home Depot:home depot, Lowes=Lowe's:lowes, IKEAUSA=IKEA USA:ikea, eBay, Etsy, Wayfair, Aldi_US=ALDI:aldi, LidlGB=Lidl, sephora=SEPHORA, ultabeauty=Ulta Beauty, LEGO_Group=LEGO:lego/legos, Wayfair, GameStop, scrubdaddy=Scrub Daddy, dyson=Dyson, TonkaBeans=Tonka"
  },
  {
    id: 'travel and delivery',
    draws:
      /\b(flight|airport|airline|lost (my )?luggage|layover|vacation|hotel|jet ?lag|passport|boarding|middle seat|food delivery)\b/i,
    who: 'Ryanair, Delta=Delta:delta airlines/delta air lines, united=United Airlines, AmericanAir=American Airlines, SouthwestAir=Southwest Airlines, JetBlue, SpiritAirlines=Spirit Airlines, British_Airways=British Airways, easyJet, emirates=Emirates, KLM, lufthansa=Lufthansa, Airbnb, bookingcom=Booking.com, Expedia, MarriottBonvoy=Marriott Bonvoy:marriott, HiltonHotels=Hilton, Uber, UberEats=Uber Eats, lyft=Lyft, DoorDash, Grubhub, Instacart, FedEx, UPS, USPS'
  },
  {
    id: 'telephone and internet',
    draws:
      /\b(my (wi-?fi|internet)|wi-?fi (is )?(down|slow|dead)|no signal|bad reception|data plan|roaming charges|internet (is|went) (down|out|slow))\b/i,
    who: 'TMobile=T-Mobile:t mobile, Verizon, ATT=AT&T:at&t, Xfinity=Xfinity:comcast, GoogleFi=Google Fi, Starlink, VodafoneUK=Vodafone, Ask_Spectrum=Spectrum'
  },
  {
    id: 'banks and money',
    draws:
      /\b(savings account|credit score|overdraft|bank fees|my bank|wire transfer|split the bill|payday|side hustle)\b/i,
    who: 'Chase, BankofAmerica=Bank of America, WellsFargo=Wells Fargo, Citi, CapitalOne=Capital One, AmericanExpress=American Express:amex, Visa=Visa:visa card, Mastercard, PayPal, Venmo, CashApp=Cash App, Klarna, RevolutApp=Revolut, monzo=Monzo, coinbase=Coinbase, RobinhoodApp=Robinhood, WiseAccount=Wise'
  },
  {
    id: 'tools for builders',
    draws:
      /\b(just (shipped|launched|deployed)|we (shipped|launched|are launching)|launch(ing|ed)? (my|our|a new|today)|my (startup|saas|side project|app)|side project|side.?project|founders?|first customers?|beta testers|product launch|merge conflict|production (is )?(down|broke)|deploy on friday|debugging|segfault)\b/i,
    who: 'vercel=Vercel, github=GitHub, stripe=Stripe, supabase=Supabase, Cloudflare, awscloud=Amazon Web Services:aws, googlecloud=Google Cloud, digitalocean=DigitalOcean, Netlify, render=Render, Railway, neondatabase=Neon, MongoDB, Docker, getpostman=Postman, sentry=Sentry, datadoghq=Datadog, linear=Linear, NotionHQ=Notion, SlackHQ=Slack, figma=Figma, Replit, cursor_ai=Cursor, JetBrains, Shopify, wix=Wix, squarespace=Squarespace, webflow=Webflow, HubSpot, Mailchimp, twilio=Twilio, OpenRouterAI=OpenRouter, posthog=PostHog, ProductHunt=Product Hunt, ycombinator=Y Combinator:yc'
  },
  {
    id: 'ai labs',
    draws:
      /\b(ai|a\.i\.|artificial intelligence|agi|llms?|chatbots?|ai agents?|gpus?|open weights|prompt engineering|neural networks?)\b/i,
    who: 'AnthropicAI=Anthropic, claudeai=Claude:claude code, OpenAI, ChatGPT:chat gpt, GoogleDeepMind=Google DeepMind:deepmind, GeminiApp=Google Gemini:gemini, MistralAI=Mistral AI:mistral, deepseek_ai=DeepSeek, huggingface=Hugging Face:huggingface, perplexity_ai=Perplexity, midjourney=Midjourney, elevenlabs=ElevenLabs, runwayml=Runway, cohere=Cohere, GroqInc=Groq, togethercompute=Together AI, spheron=Spheron, runpod_io=Runpod'
  },
  {
    id: 'brands of Jamaica',
    country: 'JM',
    draws:
      /\b(jamaican?|kingston|mobay|montego bay|patt(y|ies)|jerk (chicken|pork)|light bill|power cut|no light|light gone|data bundle)\b/i,
    who: 'digicelJamaica=Digicel Jamaica:digicel, FLOWJamaica=Flow Jamaica, gracefoods=Grace Foods, juicibeef=Juici Patties:juici, JPSCo=JPS:jps, ncbja=NCB Jamaica:ncb, RedStripe=Red Stripe, KFCJA=KFC Jamaica, VisitJamaicaNow=Visit Jamaica, WrayandNephew=Wray & Nephew, islandgrilljm=Island Grill, flyairjamaica=Air Jamaica'
  },
  {
    id: 'people in ai',
    person: true,
    draws:
      /\b(ai|agi|llms?|chatgpt|claude|gemini|gpus?|compute|openai|anthropic|ai agents?|open weights|superintelligence)\b/i,
    who: 'sama=Sam Altman:altman, elonmusk=Elon Musk:elon/musk, karpathy=Andrej Karpathy, ylecun=Yann LeCun, DarioAmodei=Dario Amodei, gdb=Greg Brockman, ClementDelangue=Clem Delangue, demishassabis=Demis Hassabis, garymarcus=Gary Marcus'
  },
  {
    id: 'founders and investors',
    person: true,
    draws:
      /\b(just (shipped|launched)|we (shipped|launched|are launching)|launched (my|our)|my startup|founders?|first customers?|vibe cod\w+|indie hacker|bootstrapp\w+|raised|seed round|product launch|mrr)\b/i,
    who: 'levelsio=Pieter Levels, rauchg=Guillermo Rauch, dhh=DHH, paulg=Paul Graham, garrytan=Garry Tan, naval=Naval Ravikant, amasad=Amjad Masad, tobi=Tobi Lütke, patrickc=Patrick Collison, mcuban=Mark Cuban, jasonlk=Jason Lemkin, theo=Theo'
  },
  {
    id: 'stars',
    person: true,
    draws:
      /\b(youtube video|my channel|giveaway|smartphone review|movie|new album|concert|basketball|football|nba|nfl|world cup|super bowl|boxing|ufc|workout|gym)\b/i,
    who: 'MrBeast=MrBeast:mr beast, MKBHD=Marques Brownlee, SnoopDogg=Snoop Dogg:snoop, TheRock=Dwayne Johnson:the rock, KingJames=LeBron James:lebron, Schwarzenegger=Arnold Schwarzenegger:arnie, GordonRamsay=Gordon Ramsay:ramsay, rickygervais=Ricky Gervais, StephenKing=Stephen King, neiltyson=Neil deGrasse Tyson, usainbolt=Usain Bolt, KSI, LoganPaul=Logan Paul, jakepaul=Jake Paul, Casey=Casey Neistat, ConanOBrien=Conan O’Brien, FabrizioRomano=Fabrizio Romano, SHAQ=Shaquille O’Neal'
  },
  {
    id: 'journalists',
    person: true,
    draws:
      /\b(breaking|scoop|layoffs?|laid off|resign(ed|ing)?|lawsuit|sued|acquisition|acquired|merger|ipo|data breach|hacked|outage|recall(ed)?)\b/i,
    who: 'karaswisher=Kara Swisher, taylorlorenz=Taylor Lorenz, caseynewton=Casey Newton, jason=Jason Calacanis, zerohedge=zerohedge, TechCrunch, verge=The Verge, unusual_whales=unusual_whales'
  },
  {
    id: 'those who govern',
    person: true,
    draws:
      /\b((new|\d[\d,.]*k?) (american |u\.?s\.? )?jobs|hir(e|ing) \d[\d,.]*|jobs in|tariffs?|made in (america|the usa)|factory|factories|manufacturing|trump|white house|election|immigration|the border|trade deal|(ai|tech) regulation|china|taxes|inflation|economy)\b/i,
    who: 'realDonaldTrump=Donald J. Trump:trump/donald trump/potus, JDVance=JD Vance:vance, howardlutnick=Howard Lutnick:lutnick, davidsacks47=David Sacks, WhiteHouse=The White House'
  }
];

const read = ({ id, person, country, who }: Line): Listener[] =>
  who.split(/\s*,\s*/).map((entry) => {
    const [, handle, name = '', words = ''] = /^(\w+)(?:=([^:]+))?(?::(.*))?$/.exec(entry) ?? [];
    return {
      handle,
      name: name || handle,
      line: id,
      words: words ? words.split('/') : [],
      ...(person && { person }),
      ...(country && { country }),
      ...(handle === 'Apple' && { silent: true })
    };
  });

export const LISTENERS: Listener[] = [
  ...new Map(LINES.flatMap(read).map((one) => [one.handle.toLowerCase(), one])).values()
];

const byHandle = new Map(LISTENERS.map((one) => [one.handle.toLowerCase(), one]));
export const listenerOf = (handle: string): Listener | undefined =>
  byHandle.get(handle.replace(/^@/, '').toLowerCase());

/** The lines of business a text is about, without anybody being named in it. */
export const linesAbout = (text: string): Set<string> =>
  new Set(LINES.filter(({ draws }) => draws?.test(text)).map(({ id }) => id));
