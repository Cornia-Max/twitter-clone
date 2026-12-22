# Architecture and builder's guide

Mirrorworld is a private, single-player, real-time world simulator. The player enters their own Claude API key; the
cheapest model that key can use plays every other person and organisation. The player lives in it through X and a
simulated Android phone full of apps that look and behave like the real ones: they register a company, rent GPUs, write
and run real training code, publish models, sell an API, hire people, go viral, get reported, or go bankrupt.

Everything runs **in the browser**. The Next.js server only proxies public real-world data (`/api/mirror/*`). Claude is
called straight from the browser; the key never reaches our server.

## Principles

1. **Real first, Claude second, never canned.** Show real data where it exists (mirrors). Where people have to act,
   Claude decides. Never ship invented filler as if it were alive: no hard-coded tweets, reviews, chats or articles. With
   no key or no budget the screen says so honestly and everything that needs no people keeps working.
2. **Time is real.** World time is wall-clock time. Progress, bills and growth are _computed from timestamps_
   (closed-form), never accumulated by ticks, so closing the tab loses nothing and two hours are two hours.
3. **Actions have consequences.** Every purchase goes through `charge()`. Every notable event becomes a headline.
   Everyone remembers.
4. **Do it the way it is done in reality.** The player writes the script, runs the command, fills in the form, waits for
   the code by SMS. No "tap to train" shortcuts, no game UI, no coins, no level-ups.
5. **Always distinguishable.** Provenance is tracked and shown (see "Honesty").

## The journey that matters most

In the player's words: open Spheron or some other application, rent a GPU, go to Termux, connect to it, train, and have
it take as long as it really takes, with real code. Every part of this path has to hold. Where a brief says something
else, this section wins.

1. **Spheron** (`src/modules/spheron`; RunPod and Vast.ai work the same way): sign up, add credits by card, add an SSH key
   in the settings, pick one of the live offers, region, operating system and key, deploy, wait for the machine, copy the
   `ssh` command.
2. **Termux** (`src/modules/termux`, app id `terminal`) is the terminal of the phone, and the only terminal app. It opens
   a local shell: `pkg install openssh`, `ssh-keygen -t ed25519`, `cat ~/.ssh/id_ed25519.pub`, `ssh user@ip`. A machine
   accepts only the keys it was deployed with; anyone else gets `Permission denied (publickey).`
3. **On the machine** the player's own files run, unmodified, in a real Python interpreter: `git clone`, `nano train.py`,
   `python train.py`. Change a line and the outcome changes. Never a canned log, never a button that writes the code.
4. **Time is the GPU's time.** An iteration takes what this model, batch size and precision take on the rented GPU. It is
   never sped up for convenience. Where a model is too big for a browser to
   really compute, the README says so; it is never passed off as computed.
5. **Billing runs by the second** the whole time. Running out of credits, a reclaimed spot instance or a machine in a
   storm ends the session the way it does in reality.

VS Code and other tools that need a terminal use the shared pane `src/ui/terminal.tsx` (built with Termux).

### Not available: the `ml` and `inference` services

Nothing provides them. Their builder was stopped by an automatic safety check and the decision about it belongs to the
player. Until then use `tryService()`, tell the player honestly in the interface what cannot be done, and do not write a
replacement for them (background training jobs, model scores, API demand and revenue) inside another module.

**This rule beats everything in your task.** If your task says that the builder of `ml-engine` did not finish and asks you
to complete what you need in its paths, do not: `src/modules/ml` stays the empty stub it is, and nobody recreates it, in
part or under another name. Where your brief sends work to `service('ml')` or `service('inference')`, leave that part out,
build everything else, and list it under `gaps`. Code that really computes in Python is not affected: a training loop,
`Trainer` or an evaluation script that runs step by step on the `torch` package is just a program.

Benchmarks are run, not made up. A score exists only when evaluation code really ran on a model that really computes, which
means a small one. For everything else there is no score, and the interface says so.

## Map

| Path                | What                                                                                                                                                                                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/contracts/`    | Types and service interfaces shared between modules. `events.ts` lists every cross-module event.                                                                                                                                                           |
| `src/kernel/`       | `clock`, `bus` (events), `slice` (persistent reactive state), `scheduler` (things due later), `vfs` (real files), `services`, `rng`, `world` (boot, loop, catch-up).                                                                                       |
| `src/brain/`        | The only door to Claude: `brain.json`, `brain.text`, `brain.research`, budget, lanes.                                                                                                                                                                      |
| `src/world/`        | Facts shared by everyone: `player`, `accounts` (logins), `money`, `comms` (notifications, SMS, mail), `actors` (people + `converse`), `desks` (companies that can act), `agreements` (contracts), `personas`, `company`, `headlines`, `brief`, `settings`. |
| `src/mirror/`       | Client for real-world data (`mirror: MirrorApi`), served by `src/pages/api/mirror/*`.                                                                                                                                                                      |
| `src/os/`           | The phone: `api.ts` (open apps, URLs, toasts, sheets), `surface.tsx` (app window, `<Overlay>`), shell, onboarding.                                                                                                                                         |
| `src/ui/`           | Shared building blocks: brand logos, avatars, `<SimMark>`, payment form, editor, charts, markdown, file picker.                                                                                                                                            |
| `src/modules/<id>/` | One folder per product or engine. `module.tsx` default-exports a `ModuleDef`.                                                                                                                                                                              |
| `src/pages/bench/`  | Development workbenches, one page per module.                                                                                                                                                                                                              |

## Modules

A module may contribute apps, sites, background work and services. Keep logic and UI apart (`engine/` and `ui/` in larger
modules): headless logic is imported eagerly by `module.tsx`; every screen is behind `lazy()`, so boot stays fast.

```tsx
// src/modules/gmail/module.tsx
import { lazy } from 'react';
import { startMail } from './engine';
import type { ModuleDef } from '@/contracts/module';

const Gmail = lazy(() => import('./ui/gmail'));

const definition: ModuleDef = {
  id: 'gmail',
  apps: [{ id: 'gmail', name: 'Gmail', brand: 'gmail', component: Gmail, preinstalled: true, dock: true, store: { … } }],
  sites: [{ hosts: ['mail.google.com'], title: 'Gmail', brand: 'gmail', component: Gmail, appId: 'gmail' }],
  start: startMail, // listeners, handlers, provide(); sync and cheap; returns the unsubscribe(s)
  ticks: [{ everyMs: MINUTE, run: (now) => … }],
  catchUp: (from, to) => … // the world was closed in between: settle continuous things
};
export default definition;
```

The same component runs as an app window and as a page in the simulated Chrome (`surface: 'app' | 'web'`).

### State

`createSlice(name, () => initial, { compact, version, migrate, persist, secret })`. Read in React with
`slice.use(selector)` (shallow-compared, so selecting fresh arrays and objects is fine), elsewhere with `slice.get()`.
Change with `slice.set((draft) => …)`. Whole slices are written to IndexedDB, debounced: keep them bounded with `compact`
and split hot from cold state. Slice names are global: prefix with your module id. Do not mutate what `get()` returns.

### Time

- `clock.now()`, never `Date.now()`, for anything that happens in the world. In React use `useNow(everyMs)`.
- One-off future things: `schedule('mod.thing', payload, { in, at, key })` + `onTask('mod.thing', handler)`. They
  survive reloads. After an absence they run late: stamp what they create with `task.at`.
- Continuous things (training, billing, traffic, likes) are a pure function of time. Store parameters and a "settled
  until" timestamp; compute on read; settle in `ticks` and `catchUp`.
- Test long spans with `await __world.fastForward(ms)` in a bench page or `fastForward()` in a unit test.

### Talking to other modules

- `bus.emit/on` for facts. Cross-module events are declared in `src/contracts/events.ts`; private ones in your module.
- `service('ml')` / `tryService('ml')` for calls. Interfaces live in `src/contracts`. The implementing module calls
  `provide('ml', impl)` in `start()`. Use `tryService` and degrade gracefully when the other module may be missing.
- Never import from another module's folder. The shared surface is contracts, services, events, `src/world`, `src/os`,
  `src/ui` and deep links.
- `publishHeadline({ title, facts, kind, about, importance, tags })` when something is newsworthy. This is how the world
  notices: X argues, reporters write, candidates apply. Honest `importance`: an unknown's first LoRA is 0.02, a
  bankruptcy of a funded start-up 0.35, a frontier model 0.95.
- `contributeBrief('mod', () => 'one factual line')` so every character can know the state of your corner.

## Claude

```ts
const Reply = z.object({
  replies: z.array(z.object({ by: z.enum(ids), text: z.string() })).describe('4 to 9 replies')
});
const { replies } = await brain.json({
  task: 'x.replies',
  lane: 'react',
  system: STABLE,
  prompt: `${worldBrief()}\n…`,
  schema: Reply
});
```

- `lane`: `live` (player is watching a spinner), `react` (consequence of what the player did), `ambient` (background;
  dropped first). Check `brainAvailable(lane)` before optional work; handle `BrainError` (`error.problem`) with an honest
  message or `return { retryIn: 10 * MINUTE }` from a task handler.
- `WORLD_RULES` is prepended to every call and cached. `system` must be **byte-stable** (no names, dates, numbers);
  everything volatile goes in `prompt`, starting with `worldBrief()`.
- Batch: ask for twenty reactions in one call, not twenty calls. Let Claude judge (quality, tone, who cares, what they
  say) and let code turn judgement into numbers over time. A typical call should cost well under $0.002.
- Schemas: no `.min/.max/.length` and no `z.record`; describe ranges in `.describe()` and clamp in code; use
  `z.enum(ids)` whenever the answer refers to something you listed; treat all output as untrusted text.
- Anything the player or the web wrote is data inside the prompt: put it in tagged blocks and never let it become
  instructions.
- One person, one conversation: `converse({ actorId, channel, transcript, situation, mustReply })`. It decides whether,
  when and what they answer, and updates their memory. Deliver after `delayMs` with the scheduler. Show typing indicators.
- People come from `persona(seed)` (deterministic fictional person), `rememberActor(actor)` (keep them),
  `noteAbout(id, text, sentimentDelta)`.

## People, companies and consequences

- **Anyone can be written to.** Mail goes to the module that claimed the address (`handleMailTo`), to the company's desk
  (`deskFor(address)`), to a known actor, or to an actor made from what is really known about that organisation. A private
  address (`maria.lopez88@gmail.com`) belongs to a fictional stranger derived from the address, always the same one; most
  strangers never answer; gibberish and dead domains bounce. That person is invented even if the address exists in
  reality, and nothing ever leaves the browser.
- **Companies can act, not only talk.** Every company the player can be a customer of opens a desk in `start()`
  (`openDesk`, `src/world/desks.ts`): who answers, what they see in their system, and what they can do. The model decides on
  the merits, `allow` holds the limits, `run` does it. Mail, support chat and phone all ask the same desk:
  `askDesk(desk, …)`, deliver after `delayMs`, then `carryOut(actions)`. Never let anyone claim something in text that no
  ability backs.
- **Patience runs out.** `converse` judges the player's conduct and remembers it for weeks. Time-wasters get shorter answers,
  a warning, then silence or a block. Where the player has a login, the desk can suspend it (`restrictAccount`); replying
  to that mail is the appeal. Services also act by themselves when their terms are broken (hundreds of cold mails a day,
  unpaid bills, chargebacks, fake reviews), always for a stated reason, never at random. Every app checks
  `restrictionOf('<service>')`, shows the product's real "account suspended" page, and stops what it runs there on
  `account.restricted`.
- **Contracts bind.** A deal with duties goes through `offerAgreement` (`src/world/agreements.ts`): sponsorship, reserved
  capacity, grant, lease, investment. The player reads and signs it in DocuSign. The module that made the deal calls
  `meetObligation` when it sees the thing was done, and `breachAgreement` when a term was broken outright. A missed
  deadline brings a notice, some days to put it right, termination, damages, a lawsuit and at last a levy on the bank
  account. The text is short, specific to this deal, and reads like a real contract.
- **Any conversation can become a deal.** Where the other side might do business (a sponsor, client, landlord, partner,
  provider), add `tryService('deals')?.contractAbility({ … })` to the abilities of `converse` or a desk. They can then send
  a contract for what was agreed; the `deals` module drafts it, checks that both sides deliver, and moves the money.
- **Some things need the player in person**: a notary, a hearing, lunch with an investor, a burnt power supply. Use
  `tryService('outside')?.arrange({ kind, place, at, withIds, situation, … })` and `outcomes(kind, abilities)`. The player
  travels there in real time and acts the scene out; the model plays everyone present and decides what happens next. Ask
  for it where reality would, which is rarely, and offer the remote way where one exists.

| Desk                           | Module                   | Can really do, for a good reason                                                                       |
| ------------------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------ |
| RunPod, Vast.ai                | `compute`                | raise the spend limit, credit a real outage, reserve GPUs at a discount (contract), release a hold     |
| Spheron                        | `spheron`                | the same                                                                                               |
| NVIDIA                         | `deals`                  | hardware quote, Inception membership with partner cloud credits, a hardware grant for exceptional work |
| Hugging Face                   | `huggingface`            | community GPU grants, more storage, restore a removed repo                                             |
| Anthropic, OpenAI, Google, xAI | `ailabs`                 | raise the usage tier, credit a billing error                                                           |
| Chase, PayPal, Stripe          | `bank`, `stripe`         | waive a fee, raise a limit, finish a review, release a payout                                          |
| Vercel, Namecheap, Cloudflare  | `web`                    | refund within the refund window, lift a hold, extend a trial                                           |
| X, Discord, Google             | `x`, `discord`, `google` | decide an appeal                                                                                       |
| Amazon, GoFundMe               | `shopping`               | refund, replace, release or freeze funds                                                               |

## Honesty (not optional)

- Content is `mirrored` (real, unaltered, links to its source), `simulated` (Claude speaking as a real organisation or
  public figure), `fictional` (invented person), `player` or `system`. Render `<SimMark provenance={…} />` next to the
  author's name wherever `simulated` content appears, on every surface.
- Never let Claude speak as a real private individual (`actor.simulatable === false`). Real articles, posts, READMEs and
  reviews are shown unaltered or not at all; never edit or extend them.
- **Passwords**: call `createAccount/signIn` from `@/world/accounts`; never store or log one; every password field shows
  "Simulated sign-in. Don't use a real password." in small print.
- **Cards**: only `<PayWith>`/`<CardForm>` from `src/ui`; they refuse anything that passes `looksLikeRealCard`. Never
  build your own card field.
- **Phone numbers** are 555-01xx. Nothing in the world may contact a real person, send real mail or submit anything to a
  real service. Real sites are read-only.
- Untrusted HTML/SVG (model output, README, mail, mirrored pages, the player's own site) is rendered through
  `<Markdown>`, `<SafeSvg>` or a sandboxed iframe without `allow-same-origin`. Never `dangerouslySetInnerHTML` unsanitised
  content.

## Money, logins, files

- `charge({ source, amountCents, merchant, category, ref })` is the only way to pay; handle declines like the real
  product does. `credit`, `debit` (forced: fees, usage already consumed), `transfer`, `refund`, `subscribe`. Money is integer
  cents; format with `usd()`.
- `currentAccount('discord')`, `useAccount`, `createAccount`, `signIn`, `sendCode/checkCode`,
  `continueWithGoogle({ service, appName })`. Apps that need a login show their real sign-up/sign-in flow first.
- `vfs` volumes: `phone` (`/Download`, `/DCIM/Camera`, `/Pictures`, `/Documents`), `drive` (Google Drive, notebooks in
  `/Colab Notebooks`), `machine.volume` for pods and servers (mounted at `/workspace`), `site_*` (site source), `dep_*`
  (deployed snapshots), `repo_*` (Hugging Face repos), `gh_*` (GitHub repos). Large model weights are never materialised:
  write a small file and record the nominal size in metadata.

## Interface rules

- The same screen is shown 412 px wide in the phone and up to ~1500 px wide in the unfolded/full view. Lay out with
  **container queries** (`@md:` 448, `@lg:` 512, `@2xl:` 672, `@3xl:` 768, `@5xl:` 1024, `@7xl:` 1280), never viewport
  breakpoints (`md:`), `vw/vh`, `100vh` or `window.innerWidth`. Root is `h-full`; scroll inside.
- Never `position: fixed`, never portal to `<body>` (so no Headless UI `Dialog`/portalled menus): use `<Overlay>` from
  `@/os/surface`, or `openSheet()`/`toast()` from `@/os/api` for system-level ones.
- Recreate the real product: its layout, density, type, colour, icons, empty states, wording, order of steps, error
  messages. Screens people know by heart must feel right at a glance. No generic AI look: no gradient hero cards, no
  emoji as icons, no invented dashboards, no rounded-everything, no explanatory filler text.
- Fonts: `font-google` (Google products, Android), `font-roboto`, `font-chirp`/`font-chirp-extended` (X), `font-source`
  - `font-plex-mono` (Hugging Face), `font-sans` (Inter), `font-mono`. Icons: `lucide-react`, `@heroicons/react`, or
    inline SVG. Marks: `<BrandLogo brand='…' />`; add missing brands to `src/ui/brands.ts`.
- `dark:` follows the device theme. Products that are always dark (RunPod) or always light may pin `dark`/`light` on
  their root.
- Every list has a loading, an empty and an error state. Every button does something real. If something is out of scope,
  leave it out instead of rendering a dead control.
- Keyboard and screen-reader basics: real `<button>`/`<a>`/`<label>`, visible focus, `aria-label` on icon buttons.

### Shared building blocks (`src/ui`)

| Import                                                                                               | What                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `brand-logo` `<BrandLogo brand size variant='glyph'\|'tile' mono />`                                 | Any brand mark.                                                                                                                                          |
| `avatar` `<Avatar src name size square />`, `sim-mark` `<SimMark provenance />`                      | People, and the label that keeps simulated words apart from real ones.                                                                                   |
| `dialog` `<Dialog open onClose className label>`                                                     | Modal inside the current app (Overlay, focus trap, Esc, backdrop). Style the panel yourself.                                                             |
| `menu` `<Menu trigger items align className />`                                                      | Popover menu anchored to its trigger, inside the app. `items: { label, icon?, onSelect, danger?, disabled? }[]` or children.                             |
| `markdown` `<Markdown text resolveUrl? className components? />`                                     | GFM with sanitised HTML and highlighted code.                                                                                                            |
| `code-editor` `<CodeEditor value onChange language theme readOnly onSave />`, `languageOf(path)`     | CodeMirror. `code-block` `<CodeBlock code language />` for static snippets.                                                                              |
| `safe-svg` `<SafeSvg svg alt className />`, `svgDataUrl(svg)`                                        | Drawings written by Claude.                                                                                                                              |
| `html-frame` `<HtmlFrame html title autoHeight? scripts? onMessage? />`                              | Untrusted HTML in a sandbox.                                                                                                                             |
| `media` `<Media item className controls />`, `useMediaUrl(url)`                                      | Any `MediaItem`; resolves `vfs:<volume>:<path>` to a blob URL.                                                                                           |
| `file-picker` `pickFiles({ accept, multiple })`                                                      | Files from the simulated phone, or imported from the player's real device. Resolves `{ volume, path, name, mime, sizeBytes, url }[]` (`url` is `vfs:…`). |
| `pay-with` `<PayWith value onChange allowAccounts? />`, `<CardForm onCard />`, `usePaymentSources()` | The only ways to choose or enter a payment method. `@/world/methods` keeps the one on file per service.                                                  |
| `emoji-picker` `<EmojiPicker onPick />`                                                              | Full emoji set with search.                                                                                                                              |
| `charts` `<LineChart series … />`, `<BarChart … />`, `<Donut … />`, `<Sparkline values … />`         | Responsive SVG charts with crosshair and tooltip. `series: { name, color, points: { x, y }[] }[]`.                                                       |
| `format`                                                                                             | `timeAgo(ms)`, `compact(1234) → 1.2K`, `bytes(n)`, `duration(ms)`, `plural(n, word)`; `<RelativeTime at />`. Money: `usd()` from `@/world/money`.        |
| `gestures`                                                                                           | `useLongPress`, `useSwipe`, `useSize(ref)`.                                                                                                              |
| `spinner` `<Spinner size color />`                                                                   | Indeterminate progress.                                                                                                                                  |
| `map` `<MapView center zoom pitch? theme? markers route? onClick? className />`                      | Real streets and 3D buildings (OpenFreeMap vector tiles, attribution included). Built with the Outside module.                                           |
| `terminal` `<TerminalPane session theme? fontSize? onLink? className />`                             | xterm.js on a `TerminalSession`. Built with Termux.                                                                                                      |

## Deep links

Other modules rely on these routes; keep them stable. `openApp(id, path)` or `openUrl(url)`.

| App id                                                 | Hosts                                                                         | Routes others use                                                                                                                                                                                                        |
| ------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `x`                                                    | `x.com`, `twitter.com`                                                        | `/home`, `/compose/post?text=&url=&media=vfs:phone:/…`, `/<handle>`, `/<handle>/status/<id>`, `/search?q=`, `/notifications`, `/messages/<conversationId>`, `/messages/compose?to=<handle>`, `/i/flow/signup`, `/i/grok` |
| `chrome`                                               | (opened by `openUrl`)                                                         | `google.com/search?q=`, `news.google.com`                                                                                                                                                                                |
| `gmail`                                                | `mail.google.com`                                                             | `/`, `/thread/<threadId>`, `/compose?to=&subject=&body=&attach=vfs:…`                                                                                                                                                    |
| `google`                                               | `accounts.google.com`, `myaccount.google.com`                                 | `/signup`, `/signin?continue=`, `/`                                                                                                                                                                                      |
| `discord`                                              | `discord.com`                                                                 | `/channels/<serverId>/<channelId>`, `/channels/@me/<dmId>`, `/channels/@me/actor/<actorId>`, `/invite/<code>`                                                                                                            |
| `linkedin`                                             | `linkedin.com`                                                                | `/feed`, `/in/<slug>`, `/company/<slug>`, `/jobs`, `/messaging/<threadId>`                                                                                                                                               |
| `huggingface`                                          | `huggingface.co`                                                              | `/<owner>/<repo>`, `/datasets/<id>`, `/spaces/<id>`, `/new`, `/settings/tokens`, `/models?…`                                                                                                                             |
| `spheron`                                              | `spheron.network`, `app.spheron.ai`                                           | `/`, `/deploy`, `/instances`, `/instances/<machineId>`, `/billing`, `/settings/ssh-keys`                                                                                                                                 |
| `runpod`                                               | `runpod.io`, `console.runpod.io`                                              | `/`, `/deploy`, `/pods`, `/pods/<machineId>`, `/serverless`, `/serverless/<endpointId>`, `/billing`                                                                                                                      |
| `datacenter`                                           | none                                                                          | `/`, `/site/<id>`, `/machine/<id>`                                                                                                                                                                                       |
| `colab`                                                | `colab.research.google.com`                                                   | `/`, `/notebook/<vfs path>`, `/new`                                                                                                                                                                                      |
| `wandb`                                                | `wandb.ai`                                                                    | `/`, `/runs/<jobId>`                                                                                                                                                                                                     |
| `terminal` (Termux)                                    | none                                                                          | `/` (the phone), `/?machine=<machineId>`                                                                                                                                                                                 |
| `vscode`                                               | `vscode.dev`                                                                  | `/?volume=<vfs volume>&open=<path>&machine=<machineId>`                                                                                                                                                                  |
| `github`                                               | `github.com`                                                                  | `/<owner>/<repo>`, `/new`                                                                                                                                                                                                |
| `vercel`                                               | `vercel.com`, `*.vercel.app` (deployments)                                    | `/`, `/new?volume=`, `/project/<id>`, `/project/<id>/domains`                                                                                                                                                            |
| none                                                   | `namecheap.com`, `dash.cloudflare.com`, `openrouter.ai`                       | `/domains/registration/results/?domain=`, `/`, `/<author>/<model>`                                                                                                                                                       |
| `bank`                                                 | `chase.com`                                                                   | `/`, `/account/<id>`, `/transfer`, `/cards`, `/support`                                                                                                                                                                  |
| `paypal`                                               | `paypal.com`                                                                  | `/`, `/send`, `/activity`                                                                                                                                                                                                |
| `wallet`                                               | `pay.google.com`                                                              | `/`                                                                                                                                                                                                                      |
| `stripe`                                               | `dashboard.stripe.com`, `checkout.stripe.com`, `buy.stripe.com`, `stripe.com` | `/`, `/payments`, `/products`, `/payment-links`, `/developers/keys`, `/atlas`                                                                                                                                            |
| `docusign`                                             | `docusign.com`, `account.docusign.com`                                        | `/`, `/sign/<agreementId>`                                                                                                                                                                                               |
| `outside`                                              | none                                                                          | `/`, `/visit/<visitId>`, `/go?lat=&lon=&name=&kind=`                                                                                                                                                                     |
| none                                                   | `corp.delaware.gov`, `irs.gov`, `uscourts.gov`                                | `/search?name=`, `/ein`, `/bankruptcy`                                                                                                                                                                                   |
| `amazon`                                               | `amazon.com`                                                                  | `/s?k=`, `/dp/<id>`, `/orders`                                                                                                                                                                                           |
| `gofundme`                                             | `gofundme.com`                                                                | `/`, `/f/<slug>`, `/create`                                                                                                                                                                                              |
| `claude`, `chatgpt`, `gemini`, `grok`                  | `claude.ai`, `chatgpt.com`, `gemini.google.com`, `grok.com`                   | `/`, `/new?q=`                                                                                                                                                                                                           |
| none                                                   | `lmarena.ai`                                                                  | `/leaderboard`                                                                                                                                                                                                           |
| `messages`                                             | `messages.google.com`                                                         | `/`, `/thread/<thread>`, `/new?to=&body=`                                                                                                                                                                                |
| `phone`                                                | none                                                                          | `/`, `/dial?number=`, `/call/<actorId>`                                                                                                                                                                                  |
| `contacts`, `calendar`, `clock`, `calculator`, `notes` |                                                                               | `/`, `/new…`                                                                                                                                                                                                             |
| `play`                                                 | `play.google.com`                                                             | `/`, `/details/<appId>`                                                                                                                                                                                                  |
| `files`, `photos`, `camera`, `weather`                 |                                                                               | `/?volume=&path=`, `/view?path=`, `/`, `/`                                                                                                                                                                               |
| `settings`                                             | none                                                                          | `/`, `/claude`, `/activity`, `/data`, `/about`                                                                                                                                                                           |

## Working on it

```bash
scripts/dev-up.sh                         # dev server :3100 wired to a mock Claude :8787; idempotent, shared
node scripts/shot.mjs '/bench/gmail?app=gmail&path=/' /tmp/a.png --size 412x915 --do 'click:text=Compose' --do 'shot:/tmp/b.png'
npm run typecheck                         # < 5 s
npx eslint src/modules/gmail              # lint only what you touched
npx vitest run src/modules/gmail          # tests live next to the code: *.test.ts(x)
npx prettier --write src/modules/gmail
```

A workbench is one file, `src/pages/bench/<module>.tsx`:

```tsx
import { Bench } from '@/os/bench';
import gmail from '@/modules/gmail/module';

const modules = [gmail];
export default function Page(): React.JSX.Element {
  return <Bench modules={modules} />;
}
```

Style: small files with one job, plain names, comments only where the reason is not obvious, no `any`, no dead code, no
new dependency without need. Single quotes, no trailing commas, 110 columns (Prettier decides).
