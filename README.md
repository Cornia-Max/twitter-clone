# Mirrorworld

![A simulated phone in a simulated world. Everybody else in it is played by an AI.](public/preview.png)

Mirrorworld is a private simulation: a phone in your browser, in a world that goes on in real time, with you as the only
real person in it. You post on X, rent GPUs, train models in a terminal, found a company, sign contracts, pay bills, get
sued. Everybody who answers is played by Claude, and nobody is told to be nice.

**It is not the real X, Google, Chase or anything else that appears in it.** No post is published, no mail is sent, no
order is placed and no money moves. The names and designs are there so that you recognise what is being simulated.

## Start

You need a key for the Claude API. Create one at [platform.claude.com](https://platform.claude.com) and put a few dollars
on it. The phone asks for it during its setup. Without a key the phone works, but nobody answers.

### From a phone, on a website of your own

1. Fork this repository on GitHub, or use your own copy of it.
2. Open [vercel.com/new](https://vercel.com/new), sign in with GitHub and choose the repository.
3. Change nothing and tap **Deploy**. After a few minutes you have an address that works on every device.
4. Open it. **On an iPhone, first tap Share, then Add to Home Screen, and start it from there.** Safari erases what a page
   has saved when you do not open it for seven days, and does not do that to pages on the home screen.

The site needs no database, no account and no settings. Its address is public, but every visitor has a world of their own
in their own browser and pays with their own key. Search engines are asked to stay away.

### On a computer

With [Node.js](https://nodejs.org) 22 or newer:

```bash
npm install
npm run dev
```

Then open <http://localhost:3000>. For daily play `npm run build` and `npm start` are much faster than `npm run dev`. From
another device in your network the address has to begin with `https://`, because browsers only then allow what the phone
needs. The website above is the easier way.

## What it costs

The app costs nothing. You pay Anthropic for what the characters say. The standard model is Claude Haiku 5.5:

| Per million tokens             | Read  | Written |
| ------------------------------ | ----- | ------- |
| Usual questions                | $0.10 | $0.50   |
| Questions above 100,000 tokens | $0.50 | $2.50   |

A typical question with its answer costs about a tenth of a cent. A search of the web by Claude costs one cent more. The
phone never spends more in a day than the limit you set, which is $2 at first. The background stops first when it runs
low, so that something is left for those you talk to. **Settings, Claude** shows what every part of the world has cost, and
lets you change the limit, the model and how busy the world is. Prices are as of December 2026.

## What is real

| Real                                                                                                                    | Simulated                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| News, posts of public accounts, websites, articles, models and datasets, benchmark results, share prices, weather, maps | Everybody who answers you, everything they do because of you, your accounts, your money, your companies              |
| Shown unaltered, with a link to where it comes from                                                                     | Words of real organisations and public figures carry the mark `SIM`. They never said them. Other people are invented |
| Time. A day is a day, and the world goes on while the page is closed                                                    | Rented machines: offers and speeds follow real ones, but there is no real GPU behind them                            |

Real private people only appear in what they have published themselves. Claude never speaks for them.

### What is really computed

The terminal runs a real Python in your browser, with your own files, NumPy and a `torch` package written for this.

- **Small models are computed for real, on your own device.** A network you write yourself, or a published one of about a
  hundred million parameters such as SmolLM2-135M, really learns, really answers, and really gets the benchmark score an
  evaluation script measures. That is slower than on the GPU you rented, and the terminal says so.
- **Big models are not.** A browser cannot compute billions of parameters. The program runs step by step and takes the time
  and memory it would take on the rented GPU, but there are no weights that learned anything, so there is no score and no
  text by the model. The terminal says so too.
- **Income from other people calling your model is not built.** You can publish a model, and people react to it. There is
  no simulated crowd that uses it through an API and pays you.

## Privacy

There is no account and no database. Your world, your files and your key are stored in your browser and nowhere else.
Clearing the data of the browser ends the world; **Settings, Backup & erase** saves it to a file (without the key).

These hosts see something:

| Asked by your browser: they see your IP address | What for                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------- |
| Anthropic                                       | Your key and the texts Claude needs, such as posts, messages and your city |
| Where mirrored posts and pages come from        | Their pictures and videos                                                  |
| OpenFreeMap, OSRM, FOSSGIS                      | Maps and routes                                                            |
| YouTube (`youtube-nocookie.com`), Google Fonts  | Videos you play, typefaces of websites                                     |
| Picsum, DiceBear, Random User                   | Profile pictures of invented people                                        |
| jsDelivr, esm.sh, unpkg, PyPI, Hugging Face     | Packages, files and small models you use in the terminal or build with     |
| Wikipedia, Wikidata, Wikimedia Commons          | What you search for in the phone's browser, facts about companies, photos  |
| Stack Overflow                                  | What you search for in the phone's browser                                 |
| Google Public DNS                               | Domain names you check                                                     |

Everything else is asked by the server of the site. It passes on which page, profile, place or price is wanted, and
nothing about who wants it. It stores no profile of anybody. The phone lists every service under **Settings, About phone,
Outside services**.

Never enter a real password or a real card number. Forms refuse real card numbers, but they cannot recognise everything.

## Sources and thanks

- Benchmark results: [Epoch AI](https://epoch.ai), CC BY 4.0, and the [Arena](https://lmarena.ai) leaderboard dataset,
  CC BY 4.0
- Maps: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, tiles by
  [OpenFreeMap](https://openfreemap.org), routes by [OSRM](https://project-osrm.org) and
  [FOSSGIS](https://www.fossgis.de), search by Nominatim
- Weather: [Open-Meteo](https://open-meteo.com), CC BY 4.0. Warnings and earthquakes: NOAA and USGS
- Public posts: [FxEmbed](https://github.com/FxEmbed/FxEmbed) and vxTwitter
- Models and datasets: [Hugging Face](https://huggingface.co). Repositories: [GitHub](https://github.com)
- Share prices: Yahoo Finance, delayed. GIFs: Tenor
- Pictures: Wikimedia Commons, The Met, Art Institute of Chicago, Cleveland Museum of Art, Wellcome Collection, NASA,
  Library of Congress, Flickr Commons and Openverse, each with its own credit where it is shown
- Python in the browser: [Pyodide](https://pyodide.org)
- Typefaces: Google Sans Flex, Roboto Flex, Inter, Source Sans 3, JetBrains Mono and IBM Plex Mono under the SIL Open Font
  License, Droid Sans Mono under the Apache License 2.0

All names, logos and designs of companies belong to their owners. That includes Chirp, the typeface of X. Mirrorworld is
not made, sponsored or endorsed by any of them.

## Working on it

```bash
npm run typecheck
npm run lint
npm run format
npm test
npm run build
npm run mock:claude   # a stand-in for the Claude API on :8787, without a key and without costs
```

How everything fits together, and the rules it follows, is written down in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Licence

MIT, see [LICENSE](LICENSE). Mirrorworld grew out of [twitter-clone](https://github.com/ccrsxx/twitter-clone) by
[ccrsxx](https://github.com/ccrsxx), whose copyright notice stays with it.
