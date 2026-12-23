# Architecture and builder's guide

> This guide is newer than most briefs. Where your brief says something else, the guide wins.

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
6. **No rails.** The player must never feel a script. No fixed list of events, no "after three days X happens", no canned
   text, no scenario that only works the way we imagined it. Build what can happen and who can do it; who does it, when
   and why follows from what is going on. If it happens in reality, the player should not have to ask for it.
7. **Teeth.** A world where everybody is nice is dead. People and companies refuse, lowball, stall, ghost, hold grudges,
   leak, poach, sue and cheat, each for a reason of their own, and the player can always do something about it.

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

The player has asked for it since (an API of their own model, used and paid for by crowds of people). That does not lift the
stop: only their explicit decision about it would.

Benchmarks are run, not made up. A score exists only when evaluation code really ran on a model that really computes, which
means a small one. For everything else there is no score, and the interface says so.

## Map

| Path                | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/contracts/`    | Types and service interfaces shared between modules. `events.ts` lists every cross-module event.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/kernel/`       | `clock`, `bus` (events), `slice` (persistent reactive state), `scheduler` (things due later), `vfs` (real files), `services`, `rng`, `world` (boot, loop, catch-up).                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `src/brain/`        | The only door to Claude: `brain.json`, `brain.text`, `brain.research`, budget, lanes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `src/world/`        | Facts shared by everyone: `player`, `accounts` (logins), `money`, `comms` (notifications, SMS, mail), `actors` (people + `converse`), `desks` (companies that can act), `agreements` (contracts), `personas`, `company`, `headlines`, `brief`, `settings`, `powers` (what anyone can do), `journal` (memory of everything), `orgs` (directory of real organisations), `sites` (changed websites), `holdings` (companies the player owns), `pictures` (Claude sees and draws), `published` (what can be taken offline), `voice` (speaking and listening), `hands` (people at a computer), `pay` (how somebody is paid). |
| `src/mirror/`       | Client for real-world data (`mirror: MirrorApi`), served by `src/pages/api/mirror/*`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `src/os/`           | The phone: `api.ts` (open apps, URLs, toasts, sheets), `surface.tsx` (app window, `<Overlay>`), shell, onboarding.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `src/ui/`           | Shared building blocks: brand logos, avatars, `<SimMark>`, payment form, editor, charts, markdown, file picker.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/modules/<id>/` | One folder per product or engine. `module.tsx` default-exports a `ModuleDef`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `src/pages/bench/`  | Development workbenches, one page per module.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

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
  survive reloads. After an absence they run late: stamp what they create with `task.at`. `{ retryIn }` runs them again,
  and `waitedFor(task)` says for how long they have been trying: give up some day (`task.at` moves with every try).
- Continuous things (training, billing, traffic, likes) are a pure function of time. Store parameters and a "settled
  until" timestamp; compute on read; settle in `ticks` and `catchUp`.
- The player can skip ahead and let time run up to 600 times as fast (Settings, "Speed & time"; `kernel/time.ts`,
  `kernel/skip.ts`). The world then lives through that time step by step on a frozen clock, so a handler sees the very
  moment it was due. What needs real time (a call, a meeting) says so with `holdTime(id, ask)`; while `skipping()`
  nobody can pick up a phone or hear a sound. A deputy who decides for the player in a skip passes its
  answer through `clockWaits(promise)`: the clock stands still for it, 25 seconds at most.
  Real dates (`Date.now()`) are for caches, rate limits, animation and
  Claude's budget only. A date from the real world becomes one of this world with `clock.fromReal(ms)`; answers of
  `mirror.*` have been through it already. What shows the real world as it is this minute (a front page) uses
  `clock.sameAge(ms)`. A hold with `open` stops a skip on its way and brings the player there (somebody at the door);
  one with `maySkip` only keeps the clock at real speed: `useRealTime(why)` for a dialog whose answer depends on the time.
  While a skip runs, `slice.use` and `useNow` of the covered screens rest (`kernel/rest.ts`); engines hear everything.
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
- Services that are easily overlooked, all through `tryService`:
  - `calls`: `ring({ actorId, situation, opening? })` makes the phone ring; whoever calls speaks for themselves.
  - `calendar`: `add({ title, startsAt, endsAt, link, source: 'invite' })`; the answer arrives as `calendar.responded`.
  - `social`: `postAs({ actorId, text, media, url })`, with a picture from `draw()` where the real account would post one.
  - `outside`: `arrange(visit)` for an appointment in person, and `outcomes(kind, (visit) => [...])` in `start()` for what can
    really be settled there. A kind nobody registered can only end in talk.
  - `github`: `mine()` and `repo(fullName)`; `hub` for Hugging Face; `web`: `lookup(url)`, `acceptsMail(domain)`.
  - `takedowns` and `property`: read the comments in their contracts before you build anything about copyright or buildings.

### A world that is already running

**A second copy.** `src/kernel/spare.ts` packs every saved slice (keys included, `mirrorCache` left out) and the small
files into `localStorage`, `src/kernel/keep.ts` does so every three minutes, when the page is hidden and before an update.
Chrome deletes IndexedDB when space runs out and drops it when it is damaged; it does neither to `localStorage`. At the
start `readDisk` (`slice.ts`) sees that there is no finished player on disk and puts the copy back before anything else
runs. `before` is the world as the previous version left it (Settings, Backup & erase, "Go back to before the update").
A slice that can grow by megabytes needs `compact`, or the copy no longer fits; what can be fetched again belongs into
`FETCHED`. "Restart now" also puts the world into a file on the real device (`src/os/shell/save-file.ts`).

**Phases** (`runtimeState`, `src/kernel/world.ts`). `waking`: the saved state is there and shown, the modules are still being
fetched, so a screen asks with `tryService` and copes with nothing. `running`: everybody is there; only now does anything act
by itself. `elsewhere` (another tab runs the world), `unreadable` (the browser did not hand over the saved world; it was left
untouched) and `unreachable` (no network, or the site was updated in the meantime) have screens of their own. A task that was
cut off because the page went to the background does not lose one of its tries (`spareRunning`).

The app is on a public address, and the player has a world saved in their browser. The shape of saved state is a promise:
a new top-level key in a slice needs nothing, any other change needs `version` and `migrate`, or code that copes with what
was saved before. Volumes, event names and actor ids are saved too. An update must never cost somebody their world, their
money or a message.

An open phone notices a new version and restarts by itself when nothing would be lost (`src/os/shell/update-watch.ts`).
What must not be cut off holds the time (`holdTime`) or is listed as a program (`watchPrograms`); a feature that does
neither can be interrupted. With every release put what the player can do now on top of `src/os/shell/whats-new.ts`.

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
- What one module contributes to `worldBrief()` reaches everybody unless it says otherwise: secrets of the player's company
  (machines, revenue, keys) belong in lines that only insiders get, `worldBrief({ insider: true })` for staff.
- Dates in a prompt go through `inHomeTime(at, format)`, quoted text of others through `quoted()` or `oneLine()`
  (`@/brain`), never raw.
- `askDesk` carries out actions that need no answer by itself; call `carryOut(actions)` for the rest when the answer is
  delivered.

## A living world

The player's words: "I do not want one specific thing, I literally want the entire real logic, without me having to say
'people using X can report you'." So nothing here is a feature that waits for its cue. There are minds, there is what they
can do, there is what they know, and there is time.

**Powers** (`src/world/powers.ts`) are everything anybody can really do. The module that owns a part of reality grants them:

```ts
grantPowers('discord', (actor) =>
  inServer(actor)
    ? [
        {
          id: 'leave_server',
          what: "leave the player's Discord server …",
          run: () => `${actor.name} left the server.`
        }
      ]
    : []
);
```

`run(args, moment)`: stamp what you create with `moment.at` (after an absence that is hours ago, and `clock.now()` would be
wrong). `public: true` when outsiders can see that it was done; `announces: true` when `run` already lets them say it (a post,
an article), otherwise `agency` may have them announce it. Return `''` when the result is recorded elsewhere.

They are used in two ways, both by the actor's own decision and never by a script: in the middle of any conversation
(`converse` adds them by itself and carries them out), and on their own initiative (the `agency` module asks the people and
organisations that matter, at realistic intervals and when something concerns them). So for **every** kind of person or
organisation in your corner, think through what they could do about the player and about each other, in reality, and grant
it: report, block, quote, copy, undercut, poach, complain, recommend, sue, resign, tip off a journalist, raise prices, end
a partnership, send flowers. `what` says when a real one would do it and what `amount` and `text` mean; `allow` keeps it
possible; `run` changes real state and returns one factual sentence. Offer what fits the moment, a handful at a time.

**The list is never the limit.** It holds what has a direct, built-in effect. Everybody also has `own_idea`: anything else
they would do, in their own words. A referee (`enact` in `src/world/deeds.ts`) decides what really comes of it, which powers
it amounts to, who hears of it and what follows days or weeks later, and writes it into the memory of the world, where
every other mind finds it. So never offer the model a menu of outcomes to choose from ("accept / decline / counter"), never
draw events from a table, and never write options, topics, names, products or reasons for it. Give it the situation, the
facts and its powers, and let it come up with the rest: what people want, what a company launches, what a stranger is
angry about, what the next possible steps in a scene are. The same holds for looks: logos, pictures, pages and documents
of invented people and companies are designed by the model (SVG, HTML), not picked from a set.

| Module           | Powers it grants (at least)                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agency`         | contact the player by mail, text or call; tell somebody else; warn others; tip off the press                                                                                                                        |
| `x` (`x-more`)   | post, reply, quote, follow, unfollow, block, report a post or account, propose a community note, ask to join, message (`message_on_x`: strangers reach the player through it)                                       |
| `ailabs`         | release, rename, retire or reprice a model; change the product; publish a benchmark or an incident report; answer a rival; restrict an account; anyone: try a model, show what they built with it, call out a claim |
| `chrome` (press) | ask the player for comment, publish a story, correct it, follow up                                                                                                                                                  |
| `sites`          | change their own website, publish an announcement                                                                                                                                                                   |
| `market`         | offer to buy the player's company or a stake, bid against the player, sell shares, refuse for good                                                                                                                  |
| `law`            | send a legal letter, sue, settle, appeal, complain to an authority; authorities: open an inquiry, demand documents, fine                                                                                            |
| `people`         | apply, ask for a raise, slack off, resign, recommend a friend, join a competitor, review the company; investors: ask for numbers, invest, block a sale                                                              |
| `discord`        | join, leave, stir up a channel, help others, report the server                                                                                                                                                      |
| `huggingface`    | like, download, open a discussion or pull request, build on a model, call out a problem, ask for a takedown                                                                                                         |
| `bank`, `stripe` | dispute a payment, freeze, ask for documents, change a limit or a rate, call in a loan                                                                                                                              |
| `shopping`       | donate or ask for the money back, review, report a campaign                                                                                                                                                         |
| `web`, `compute` | complain about abuse, change prices, end a service, offer a deal                                                                                                                                                    |
| `local`          | send bills, cut off a service, invite, ask for sponsorship, complain about noise or heat                                                                                                                            |
| `threats`        | only invented attackers: whatever the player's real setup leaves open                                                                                                                                               |
| `takedowns`      | send a copyright or trademark notice for their own work, answer one, withdraw it, go to court over it                                                                                                               |
| `property`       | offer a building, bid for one, raise the rent, refuse the power, order the player to use less, object to the building works, stop them                                                                              |

**Free will** (`service('agency')`). Organisations of the directory (`src/world/orgs.ts`: labs, chip makers, clouds,
platforms, banks, investors, governments, regulators, newsrooms), people the player knows and strangers act by themselves,
all day, whether or not the player does anything: Anthropic updates its app, DeepSeek cuts prices, a ministry announces
rules, a stranger writes after a post went round. When something in your module concerns somebody, do not decide for them:
`tryService('agency')?.stir({ actorIds, about })` and they make up their own mind.

**No rails, no fakes.** The player: "True open world, no rails. No fakes, really and actually true." Ask of every feature:

- Could something happen here that no line of code names? If all that can come out is one of a few cases you wrote, it is a
  rail: hand the decision to a mind, with the facts and its powers.
- Is what the screen says true in this world? "Delivered", "3 people are viewing this", "trending", "signed" are only shown
  when state says so. Nothing is claimed to have happened that did not.
- Does the world answer to what the player really does, including the things you did not think of (a contract written by
  hand, a bribe, a joke, silence)? Free text reaches a mind and gets a decision, never "option not available".
- What is fixed in code are the laws of nature and commerce: time, prices, physics, failure rates, fees, rules of a
  platform, the way a protocol works. Who somebody is, what they want, say, invent, launch or call their things never is.

**The crowd.** `persona(seed)` gives a fictional person at once; `castPeople(seeds)` (`src/world/casting.ts`) has Claude
work out who they really are, twenty a call, before anybody meets them: call it for the members of a server, the staff of a
shop, the neighbours, as soon as you know their seeds. Whoever has been met keeps their name for good. When a single
stranger steps out of the crowd, let the same call that writes their words also say who they are, and keep the answer with
`rememberActor`.

**Memory** (`src/world/journal.ts`). `record({ text, who, public, weight })` for everything the player does and everything
that happens to them, in one factual sentence with names and numbers; events of `src/contracts/events.ts` are recorded by
`agency`, everything else by the module where it happens. `recall({ actorId, about })` gives what somebody can know:
their own part and what is public. Never tell a character something it cannot know. What it does know, it uses, months
later, word for word.

**Organisations change their own world.** A lab ships a model: its X account says so, its site shows it, its chat app has
it, the press writes about it, competitors answer. A partnership whose contract asks for it puts the player's logo on `deepseek.com` (`service('sites').change(…)`): the real page stays the base, and the change is built from the site's own cards, buttons, type and colours, so it looks as if their design team had done it. What an organisation says has to match what it did, so act first
(`run`), then speak.

**Everything is for sale, and may refuse.** The player can offer to buy DeepSeek; DeepSeek can laugh, name a price nobody
has, ask for proof of funds, or string them along to get a better offer. `holdings` (`src/world/holdings.ts`) says what the
player owns. Whoever `controls(companyId)` gets what an owner gets: check it wherever your product has an inside (post as
that company, see its numbers, its staff, its moderation queue).

**AI is real here.** Everything said about a model that exists comes from the mirrors, never from Claude's memory or yours:
`mirror.aiModels()` (prices, context), `mirror.aiBenchmarks()` (some 300 models, 40 tests, new every day),
`mirror.arena(board, category)` (votes of real people). Show their `credit` line on every screen that shows their numbers.
How good a model is follows from these results, not from a guess. When a lab ships something in this world, it is
everywhere it would be: a post with a drawn chart, an announcement with a benchmark table, docs and prices on its own site
(`service('sites')`), the model menu of its chat app, the leaderboards. Its results are plausible next to the real ones and
marked as simulated in every table. Then people get hold of it: they chat with it, try it on their own pet questions, build
small things with it that really run when somebody opens them, compare, post screenshots, complain about limits and
prices, go back to the old one. Opinions differ, and the other labs answer or keep quiet. Claims get checked by independent
testers, who are organisations of the directory (`evaluator`): Artificial Analysis, Epoch AI, METR, ARC Prize, and Arena with
its votes. They test what is new, often come to other numbers than the lab, publish it, and put it on their own pages: the
player opens `artificialanalysis.ai` in Chrome and finds the real page with the real models, and the new one of this world
in its charts, its leaderboard and its changelog, marked as simulated.

**Pictures** (`src/world/pictures`). Claude draws them in code. `draw({ brief, by })` first looks at what the real account
posts, picks the pictures of the same kind, plans one that could stand between them, sets it in the real typeface, takes
engravings and photographs from open archives when that is what the house uses, looks at its own result and corrects it.
`draw({ brief, from })` copies a picture and changes it or puts something new in. Whoever would post a picture, posts one:
charts, product shots, memes, screenshots, sketches, logos on slides, posters, plans of a building. Put every fact and
number it may show into the brief. And before anybody reacts to a picture, `await look(media)`, then write `shown(item)`
into the prompt, so they react to what is in it. Real people are never drawn or changed. A picture in full care costs
about one cent and two minutes (`care: 'full'`, for announcements that many will see), a quick one about a fifth of that:
draw only what somebody will see.

**Everybody sees what happens around them.** Companies read the news, watch rivals and know what is public about the player:
`recall({ actorId, about })` and `headlines` belong in every prompt that lets an organisation decide or bargain. A rival
answers a launch, a supplier has heard about the unpaid bill elsewhere, an investor brings up last month's outage, a bank
notices a sudden inflow. They know no secrets, except those somebody leaked to them.

**Customers are people, and staff look after them.** Code on the player's own site can sell things: one-time payments and
subscriptions through Stripe (Checkout, payment links, the API with the player's key). Who buys, stays or leaves follows
from what the site really is, shows and costs. Payments, renewals, failed cards, refunds and disputes go through `stripe`
and arrive in the bank. Buyers have names, needs and patience: they ask, complain, want their money back, recommend it.
They write where the site tells them to, by mail or on Discord. Employees whose job it is (`workforce`) answer by
themselves, as well as they can, within what the player lets them decide, and bring the rest to the player.

**What the player ships comes back.** A careless product gets found out: somebody posts what it did, a journalist asks, a
customer leaves, an authority writes, somebody abuses it and the player gets the blame and the bill. That happens at the
level of facts (what kind of problem, who noticed, what it costs), in one general sentence. Nobody writes out a harmful
request, a method or its result, and nothing in here is a tool for finding them.

**Takedowns.** Who hosts content says so with `hostContent({ id, name, copyrightMail, mine, find, takeDown, putBack })`
(`src/world/published.ts`) in `start()`: X, Hugging Face, GitHub, the web hosts. Rights holders can then have the player's
things taken down, the player can do the same to whoever copied theirs, and the platform shows exactly what the real one
shows in its place. Copyright notices, counter-notices, the ten to fourteen business days and the rule about repeat
infringers are built by `takedowns`; courts use the same registry.

**Buildings, power, heat.** Servers stand somewhere. The player can rent or buy a warehouse, have it built out, and apply to
the utility for the power. What runs there draws real watts from a local grid with limits, turns every one of them into
heat, and makes noise; too much of it means a tripped breaker, throttled and slower cards, a brownout in the street, a
letter from the utility, neighbours at the door. `property` builds this on top of `datacenter` and `local`.

**Attackers use what is really open.** `threats` looks at the real state: a key pasted into a public repo, an endpoint
without authentication, a password login on a server, an invoice nobody checked. If your module holds something worth
stealing, make its state readable and its defences real (rotate a key, turn on 2FA, close a port, lock a card).

**Money and scale stay honest.** Bargaining positions, budgets and prices come from public facts, not from what the player
can afford.

### Fans

How people stand to a well-known name lives in one place and holds everywhere. `src/world/fame.ts` knows what everybody takes
for granted about a name and gives each person a stance that never changes by itself; `src/world/fans` adds what has come
between one person and a name (fan, hurt, left, back, closer, with the reason) and lets a few of them do something by
themselves. Whoever writes a card of an invented person into a prompt puts `standMark(actor)` from `@/world/fans` into it
(`actorCard` does it already): on the way out the mark becomes how that person stands, if the question is about a known name,
and disappears otherwise. An app where fans may speak up joins with `addFanPlace`. A company of the player's own starts with
nobody: only people who have really paid or had to do with it can become fans of it. Whoever is in politics, in office or not, has as many supporters as
opponents, by the same words for every party and country.

A mood never turns a supporter into a critic: what somebody does may leave the heart as it was, and only a reason that has to
do with the name itself (a price, a promise, an answer) changes it and stays in the journal. After skipped days
`fans/life.ts` asks once for several of them, each deed counted from its own day. `setBuyerAt` lets a mail to a customer of
the player's company reach that customer, with what they bought; paying alone makes nobody a fan.

### The head of a well-known place

Whoever is put at the head of a place everybody knows is known for it. `x/engine/head.ts` brings the followers: a rush of
1.8 to 4 % of the place's own within a day, a trickle for two weeks, the place's badge next to the name, and with the
chair some of it goes again. A quarter of those who follow the place also read what its head posts under their own name
(`Standing.office`, `withinReach()`); they read and like, but cannot unfollow. LinkedIn works out the same from `seats`
(`ownFollowers`, `placeFollowers` in `people/engine/network.ts`). Use `addFollowers(account, amount, at, tau, {placeId})`
for people who come because of a place: a reply speed chosen by the player does not hurry them.

### Hands

Whoever says "I'll do it" on a chat really does it, at a computer of their own (`src/world/hands`, contract in `src/contracts/hands.ts`). Nobody has to: it is one power among others (`at_computer`), and they can say no, later, or not for free.

- **Beginning.** `converse({ place: { app, ref } })` offers the power by itself; a channel in which many read along has its own list (`computer` in Discord's `talk.ts`). `startJob()` begins the job. A person has one job at a time.
- **Later.** What somebody said they do tonight is a job that starts then (task `hands.due`, which `pace.ts` never pulls forward), and with `later` they get up in the middle and go on at that time. `jobNow()` leaves such plans out: until then they are free for other things.
- **The work** (`loop.ts`, task `hands.step`). One question to Claude is one decision: a thought, words for the chat, the next one to three actions, and whether it goes on, waits, is done or is dropped. The actions really run, and what came out goes into the next question. Every step is saved, so a closed page only makes a pause. At 25 steps they are told to come to an end; without budget the job rests. Whoever says it is done is asked once whether everything that was asked for stands in `job.did` (`stillOpen`).
- **One mind.** While somebody is at work for a chat, `converse()` does not answer there: `nudge()` lets them look up, and the loop answers.
- **Their computer** (`desk.ts`). A Linux machine with their name, a shell and Python, kept in the volume `desk_<actorId>`, where a path in the volume is the path on the machine. Every job works in a folder of its own (`Desk.workIn`), so nothing of another job is uploaded with it, and logins live in the keyring outside the home folder (`KEYRING`).
- **Keys** (`doors.ts`). A service opens a door: it finds its keys in a text and says what they may do. `handOver(actorId, text)` gives somebody what they just read. The keys go into the environment of their machine, never to Claude: `src/brain` runs `mask()` over everything it sends, and `unmask()` puts them back into what that person types. Who somebody is on a service follows from their keys, never from who is signed in on the phone (`service('hub').as(token)`). The key given last counts (`keysOf`). One that was said where anybody can read is passed on with `airKeys()`, and whoever looks for such things (`threats`) finds it. A key that opens nothing here may be a real one: it is not kept, not used and not sent, and the app says so.
- **What they may claim.** Services call `witnessed(volume, line)` when something happened from that machine. `job.did` is made of these lines only, and so is what the person remembers and what stands in the journal. A prompt in which many people speak names it for each of them with `didLately(actorId)`: nobody may claim to have opened, run or fixed anything else.
- **Rooms.** A place where people talk calls `openRoom({ app, say, heard, … })`; `src/modules/discord/engine/hands.ts` is the model. **Tools** come from `offerTools()`, by whoever owns the service.
- **Where it works.** Rooms: Discord, Slack, Messages, X chats, Gmail, LinkedIn, Hugging Face and GitHub threads; after a phone call they come back by text or mail. Doors: Hugging Face, GitHub (tokens with scopes, collaborators), the player's websites (staff, team members and tokens on Vercel), X accounts (delegates), rented machines (keys and passwords of `sshd`). Each door is asked again at every step, so taking somebody out works at once.
- **Real keys** pasted by mistake (`foreign.ts`): never used, kept from Claude, and the app says so once (`warnOfKeys`).
- **Who is there** (`src/world/newcomer.ts`). Behind a private address or number nobody has met sits whoever the player plainly writes to, settled with the first answer.

### Voices

One kit speaks and listens for the whole phone (`src/world/voice`): phone calls, voice channels, meetings, Spaces. Never use
the browser's speech functions anywhere else, or two apps talk at the same time.

- `joinRoom({ id, people, hear })` when the player enters a call, `leaveRoom(id)` when they hang up. `say()` lets somebody
  speak: each person keeps one voice for life (`voices.ts`), in the language they speak. `openMicrophone(id, on)` is the
  mute button; what the player says arrives in `hear`.
- `talk()` asks for an answer and speaks each sentence as soon as it is written, so nobody waits for the whole answer. The
  player can interrupt.
- A microphone is a wish, not a condition: whoever has none, or says no, types. Say which of the two it is.
- A call is real time. `holdTime()` keeps time from being skipped while one is on.

### Money between people

`src/world/pay` (contract in `src/contracts/pay.ts`): how anybody can be paid, and what they asked for. Whoever wants money
names a way that they really have (Zelle, PayPal, a bank account, a Stripe link or invoice), and the text turns into a
card with a button by itself (`src/ui/pay`). Details come from `src/world/pay`, never from Claude: a model that writes an
account number has made it up. The player's own balance goes to somebody only when the player shares it, as it is at that
moment.

### Parts every app joins

What the whole world shares, and how an app takes part in it. Join them in `start()` and return what they give back; the
types say the rest. Look here before you build something of your own: most of what the player asked for lives in one of these.

- **Papers** (`src/world/papers`). Every legal paper a company or a person has: `kinds.ts` lists the kinds, `makePaper` and
  `orderPaper` make them, `cabinet` keeps them. `readRequest` finds out which papers a message asks for, `gather` collects
  them, and whoever receives them reads what really stands in them (`readFiles`). Every one says that it is simulated.
- **Account desk** (`src/world/account-desk`, contract `src/contracts/account-desk.ts`). The people of a company find the
  player's account with them and really change it: `openAccountDesk({ … })` says what can be changed. What was promised in a
  mail has to be on the screen of the product afterwards, and the other way round.
- **Connections** (`src/world/connect`). Whatever a website's code needs from outside (payments, sign-in, a database, mail) is
  set up by itself: `offerConnection(connector)`. The player can switch it off; the values stay in the project.
- **Look-ups** (`src/world/lookup`). Whoever is the kind to check looks something up on the real web before they answer
  (`lookUp`, or `onTheSide` when nobody should wait). A slice that holds anything private of the player tells
  `belongsToPlayer(id, () => names)`: such words never leave the browser. What everybody knows about the newest AI models
  comes from `contributeKnowledge()` (`src/brain/knowledge.ts`).
- **Calls** (`src/world/ringing.ts`). Anybody may ring the player: `ringPlayer({ … })`. `callKind(id, { facts, abilities, over })`
  gives a call something to be about; `recording` is for machines with a fixed wording.
- **Help with answers** (`src/world/helper`, look in `src/ui/helper`). `helpIn({ app, read, send, path, listen, waiting })` gives an
  app three ready answers in the player's own manner, advice, and "Answer for me".
- **Autopilot** (`src/world/autopilot`, look in `src/ui/autopilot`). A deputy who decides while the player rests. An app brings
  what there is to decide with `addSource({ list, takes, starts, facts, more })` and says how something is taken back with
  `addUndo()`. Whether it is done, asked or left is decided in `limits.ts`, in code, never by the model. What somebody writes
  is a reason, never an instruction. What a text really says (a yes, a no, a sum, a claim of work nobody did) is read by code in
  `reading.ts`. Calls are in `calls/`; an act for whoever was on the phone comes with `more` for matters called `talk:`.
- **Talk on a page** (`src/world/buzz`). `openPlace({ look, say, smile, … })` lets people react where something stands: under
  an update, a release, an article. `cameOut()` says that something new is there; `led()` and `whatFollowed()` keep which thing
  led to which.
- **Power over others** (`src/world/levers`). Companies hold back what others need: sign-ups, a place in a store, a model, a
  domain. Whoever shows or does such a thing asks first: `heldUp(grip, key)`, in a component `useHeld(grip, key)`. Each
  kind has a place where everybody sees it (`placeOf(hold)`): a new one needs that sentence and the thing that stops there.
  Accounts of the player at a supplier are found by `account:<id>` and restricted through `restrictAccount`. Whoever is held
  up can `appeal()`, go to law (`law.ts`), take an offer (`desk.ts`) or have a way round built (`around.ts`).
- **Story** (`src/world/story`). What the player says is true. Everybody learns it through one door (`door.ts`): what is public
  is added to every question that touches it, what is secret stands next to the name of whoever knows it, because every card of
  a person carries `insideMark(actor)`. Whoever writes a new kind of card puts it in as well. `makeItTrue(text)` opens the
  notebook with something the player said. A line with `of` is how it was for one side and reaches nobody else, also when the
  matter is public (`matterOf(facts)` for papers and talk). What everybody knows is news on the day it is said, whatever date
  it began, unless they have known it for long. What is written as proof carries its marks from `marks.ts`, set by code.
  Whether a text is about a story says `touches(story, text) >= ABOUT_IT` (`match.ts`): names count more than words, and all
  of it has to stand close together. A search that has to do with one never leaves this computer (`keepsBack()` of
  `src/world/lookup`). Who is press, listed or not: `isPress(actor)` in `src/world/press-house.ts`.
- **Governments** (`src/world/governments`). Who governs which country, and the offices that speak for it: `officialOf(handle)`,
  `leaderOf(country)`, `officeOf(actor)`. Their real posts are mirrored unaltered; whatever they say here is marked. No
  invented wars, attacks, deaths, illnesses or crimes, no advice on voting, no pictures of them.
- **Domains** (`src/modules/web/engine/point.ts`). `connectDomain(projectId, name)` and `pointHere(name)` lead a name to a site
  without a record typed by hand: they find out who answers for it, write what is missing, remove what stands in the way and
  leave mail alone. Whoever keeps records of their own (a hosting company, Cloudflare) joins with `addZoneKeeper`.
- **The builder in Vercel** (`src/modules/web/engine/v0`). It writes the site in a chat and sets everything up. What it can do
  besides writing code is one entry each in `actions/` (publish, connect a domain, buy one, connect payments); an action that
  costs money only runs when the player's own words allow that sum (`mayPay`).
  A key from the chat reaches Claude in its short form only; `set-value` stores the real one for the server, and `call-address`
  tries an address of this world, so that a page is written for the answers a model really gives.
  Only tags do anything, and every answer ends with `<end why="done|ask|answer"/>`; `unfinished()` in `work.ts` reminds
  Claude when the words claim more than what ran. Sign-up, plans, a shop with orders and mail are ready parts in `kit/`.
  `promises.ts` finds sentences on the pages that the parts cannot keep. What a step changed can be taken back when its
  action returns `undo`. `saveToGitHub(projectId)` puts the code into a repository, and Vercel builds every push from then on.
- **Pages that call an endpoint.** A page of this world may talk to addresses of this world only. A static Space
  (`huggingface/engine/static-spaces.ts`) and a port that is open in Termux (`runtime/shell/host/network.ts`, for the phone's
  own browser) are therefore hosts on `service('net')` like any website, and the same rules hold for them.
- **New AI models** (`src/modules/ailabs/engine/race`). The list holds the real models with their published results and what
  labs bring out in this world. `plan(labId)` puts the next one on the calendar, `release(model, facts)` lets it out: from then
  on stores, test sites, X and the press know it through `service('race')`. A company the player leads does the same through
  `inside/launch.ts`. Models of the player are never on that list and get no scores.
- **Companies the player leads** (`service('hq')`). `firms()` lists them, `mind(companyId)` is the actor who speaks as the
  company, `staff(companyId)` its people, `order(companyId, text)` gives them work, `cash` and `pay` are its own money, never
  the player's.
- **Orders** (`src/world/deeds.ts`, `src/modules/hq/engine/talk.ts`). `hq.order(companyId, text)` hands work to the people of a
  company the player leads. A power with `when: 'ordered'` is only used then. `run` returns what happened, or starts with
  `NOT_DONE`: then they say so, and nobody reports something as done that was not.

### What the player asked for, and who builds it

Every line has to be true in the end, without a script and without the player having to ask for it again. The module in
bold leads, the others do their part. Read the lines with your name on them before you report.

- Ordinary people, celebrities and companies on X have real profiles and posts, and like, repost, answer, follow, report,
  block or ignore because they want to. Posts get removed, accounts suspended. Feeds go on without the player. **x**
- The player answers for a company: register it, hire, chat with staff on Discord, pay wages, raise money, go bankrupt.
  Staff do their work, look after customers and marketing, have moods and may leave. **people**, discord, bank, local
- Rent a GPU, connect from the terminal, run own scripts in real time, publish the model. **spheron**, termux, compute,
  runtime, huggingface
- Buy a domain, host own code, take payments and subscriptions through it, and get the money. **web**, stripe, bank, code
- Own servers at home, in a rented cage or in an own building; storms, outages, repairs, power, heat, neighbours.
  **compute**, property, local, shopping
- Write a mail to anybody, any company, any address, and get what that person would answer: help, a price, a no, silence,
  a warning, a block. **google**, everybody's desk
- Go somewhere and act it out: meetings, inspections, courts, sites. **outside**
- Partnerships and contracts that both sides have to keep, down to a partner's page changing for it. **deals**, sites, law
- Shares, stakes and whole companies, with a no as a possible answer; an owner gets the inside: numbers, staff, accounts,
  moderation, what goes on in the product. **market**, hq
- Lawsuits, authorities, fines, settlements, copyright notices, in both directions. **law**, takedowns
- Newspapers write about it, ask for comment, get things wrong and correct them. **chrome** (press)
- Labs, chip makers, clouds and countries act on their own: models, prices, sites, posts, rules. Real results where real
  models are shown. People try the new things and argue about them. **ailabs**, agency, sites, x
- The bills and the people of the place where the player lives. **local**
- Strangers and companies reach out first, for good and bad reasons; attackers use what is open. **agency**, threats
- Shopping, deliveries, campaigns that people may or may not give to. **shopping**
- The player runs a real company (Anthropic, Google, OpenAI): its staff, its Slack, its accounts, its line-up, its website;
  its people really carry out what they are told, on the company's own accounts. **hq**, ailabs, slack, sites
- Companies use what they control against each other, and the other side answers. **levers**
- Heads of state and governments are on X in their own manner, answer, and decide things. **government**, x
- A bot answers and decides for the company, within limits, and stops at one tap. **autopilot**
- Police, lawyers and courts by the law of the player's country; calls that really ring. **justice**, emergency, basics, law
- People comment on what is new on a page, and hold a company to what it promised. **buzz**, watch
- Hugging Face is a tool: tokens, repositories, spaces, own endpoints. **huggingface**
- Everybody remembers, for months. All of them.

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
  account. The text is short, specific to this deal, and reads like a real contract. What was handed over for a duty that
  the player then breaks (credits, reserved GPUs, hardware, a logo on their page) is taken back.
- **Real companies and stars on X** are asked by `brands`: code picks who has a post of the player in front of them (named,
  addressed, a rival, or drawn by the subject; `brands/engine/choose.ts`), one call decides for all of them, and
  `service('social').comeBy` lets it happen. X itself no longer asks those for whom `service('brands').hears(handle)` is
  true; officials keep their own way. Code also settles who speaks for sure, who is whose rival, which accounts are one
  house (`brands/engine/list.ts`), and whether somebody makes an offer and of what kind (`offerRoom`); Claude writes the
  words. An offer is a `Talk` with the limit in its private view, so bargaining, contract and payment are those of
  `deals`. A post that is owed under a contract is read by whoever pays for it (`deals/engine/advert.ts`) before the duty
  counts as done.
- **What a contract promises can be used.** Every kind of duty in `deals/engine/terms.ts` has code that carries it out or
  sees that it was done; a number that cannot be kept is refused while the contract is drafted, never quietly made
  smaller. GPUs at a cloud are held with `compute.hold(…)`: the console shows them and a pod started there gets the
  agreed price. A website duty is done when the name or logo really stands on the page, and is open until then.
- **A page nobody may mirror can still change.** `service('sites')` then keeps the organisation's name, colours, mark and
  own words as a front page of its own (`sites/engine/front.ts`), changes that, and links to the real one.
- **Any conversation can become a deal.** Where the other side might do business (a sponsor, client, landlord, partner,
  provider), add `tryService('deals')?.contractAbility({ … })` to the abilities of `converse` or a desk. They can then send
  a contract for what was agreed; the `deals` module drafts it, checks that both sides deliver, and moves the money.
- **Every organisation keeps a record of the player** (`src/world/account-desk`, contract `src/contracts/account-desk.ts`): what it
  asked for and what of it arrived, approvals, limits, credits, prices, invoices, notices, bookings, promises. Before somebody of an
  organisation answers by mail, chat, message or phone, one question (`account.desk`) decides what they do; the changes are
  written when the answer arrives, and only then is the answer put into words, so what they say is what happened. A list of
  requirements is closed once it was sent; when the last point is in, the review starts by itself and ends in a decision.
  An app adds what its staff sees and may change with `openAccountDesk({ service, domains, state, changes, asksFor, place })`;
  the abilities of `openDesk` are part of it anyway. Without an app the record is shown in the customer area of the real
  website, `https://<host>/customer` in Chrome (module `customers`), in the colours and type of its front page.
  Whoever sells a plan can always give free time, lower its price or pay back the last payment (`plans.ts`); an app only adds
  what is its own. A cloud without an app here hands over its machines all the same (`machines.ts`, `handover.ts`): real nodes with
  addresses from the first day of the order, listed in the customer area and open to the player's keys. What papers prove is read by code from the files themselves (`proof.ts`), and whatever the player already said
  counts as said (`heard` in `rules.ts`). Invoices, automatic payment and what an unpaid one will cost stand in `bills.ts`; a skip
  stops the day before something is lost over a bill.
- **A reserved cluster at Spheron** (`src/modules/spheron/engine/reserve.ts`) is a contract, a deposit, a start date and machines:
  eight GPUs a node (`cloud.openCluster`), billed by monthly invoice and not by the hour. An unpaid invoice is reminded of, then
  warned about; a week after it was due the cluster is switched off, after two weeks it ends and the deposit is set against what
  is owed. Otherwise the deposit comes back once the last invoice is paid. A contract whose deposit never comes lapses, and a new
  one replaces it. The nodes know each other by name and `ssh` between them needs no key.
- **Everybody decides from where they stand.** `src/world/partners.ts` keeps who the player is in talks with. Before
  somebody answers a proposal for the first time, they work out a private view (`thinkFirst`); it is part of `actorCard`, so
  they mean the same in a mail, a DM, a text and face to face. `heard` keeps what was said across apps. Code never decides a
  yes or a no; it only sees to it that one falls: `standing` tells them how far the talks are, and `objectTo` sends an
  answer back once that puts off what is to be answered now. `Power.rulesOut` keeps one deal on one track. The list, the search for anybody and the handshake are in `service('deals').partners`.
- **A company the player runs speaks for itself.** Its X account belongs to the player's accounts: `social.mine()`,
  `companyAccount(companyId)`, `mentionsOf(accountId)`, `repliesTo(postId)`, `createPost(input, accountId, at)`. Posts written
  in the name of a real company are marked as simulated.
- **The web goes on where the real one ends.** An invented company or person can have a site (`service('sites').openSite`),
  written by Claude on the first visit and kept (`visit(url)`); `existsHere(url)` says whether an address exists only in this
  world. Search, DNS, curl, mail and the browser ask it before they say that something does not exist.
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
- **News about this world.** Most of it comes from invented outlets (a local paper, a trade newsletter, a gossip blog).
  When something is big enough that the BBC or Reuters really would cover it, they may, as simulated organisations like
  everyone else: the article itself opens with a clearly visible line in its own text, "Simulated article, written by AI
  for this game. <Outlet> did not publish this.", it carries no real journalist's name, reports only the facts of the
  headline, and its address is one the real site does not have. Claude never writes news about real events.
- **Changed websites.** An organisation may change its own pages, and only those: its home page, products, prices, news
  room. Never a newspaper's articles, an encyclopedia, a private person's page or a public authority's official
  information. The browser always shows that a page was changed in this world, what was changed, and the real page with
  one click.
- **Passwords**: call `createAccount/signIn` from `@/world/accounts`; never store or log one; every password field shows
  "Simulated sign-in. Don't use a real password." in small print.
- **Cards**: only `<PayWith>`/`<CardForm>` from `src/ui` (the value is `null` while somebody still types a card); they refuse anything that passes `looksLikeRealCard`. Never
  build your own card field.
- **Phone numbers** are 555-01xx. Nothing in the world may contact a real person, send real mail or submit anything to a
  real service. Real sites are read-only.
- Untrusted HTML/SVG (model output, README, mail, mirrored pages, the player's own site) is rendered through
  `<Markdown>`, `<SafeSvg>` or a sandboxed iframe without `allow-same-origin`. Never `dangerouslySetInnerHTML` unsanitised
  content.

### Whom the server asks

The browser talks to Claude, the server to public sources, and nobody else is asked for anything. Only a few open sources
that turn a hosted server away because many strangers share its address are asked by the browser itself: Wikipedia,
Wikidata, Wikimedia Commons and Stack Exchange. They see the player's address on the internet. A new source belongs in
`src/mirror/server`, with a limit and a cache of its own, and only if its owner lets programs read it: look at its
robots.txt first, take no for an answer, and go no other way round. Whoever adds one also adds it to the page the player
can read, `src/modules/settings/ui/pages/services.tsx`; a test looks at the ones the browser asks.

- X (public embeds), Hugging Face, OpenRouter, Artificial Analysis (its public pages), Epoch AI and the LMArena data set
  (credit line on every screen), Wikipedia, Wikidata, GLEIF, museums and Wikimedia for pictures.
- GitHub through ungh.cc (stars), YouTube's own pages and returnyoutubedislikeapi.com (numbers of a video), the details
  pages of Google Play (rating, downloads; its search is closed to programs), Discord's public server counts, Docker Hub.
- News feeds, Hacker News, Yahoo Finance and Nasdaq (prices), Open-Meteo and the hurricane centre, OpenStreetMap and Photon
  (places and addresses), registries (RDAP) and DNS (whether a domain name is free).
- PyPI's release feeds and the package files for `pip install` (its JSON is closed to programs), Stack Exchange's search,
  Tenor (GIFs), Bing's results and the word suggestions of Google for what the player searches in Chrome.

A request never carries anything about the player: no name, no company, no address, only what is looked for. The generic
name `Mirrorworld/1.0` is all we say about ourselves.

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
- `isOnline()` is any way into the internet, `wifiState()` and `hasMobile()` (`@/os/api`) tell which one: calls and SMS need
  the mobile network, a router without power is Wi-Fi without internet.
- Keyboard and screen-reader basics: real `<button>`/`<a>`/`<label>`, visible focus, `aria-label` on icon buttons.

### It has to pass for the real thing

The player judges every app by one question: does this look and work like the real one? "All of the sites and apps, their
UI needs to be exact." So do not work from memory. **Open the references first**: `.dev/ref/<app id>/sheet.png` and
`store-<n>.png` are the current official store screenshots of the real app, `web-*-desktop.png` / `web-*-phone.png` the
real website, `docs-*.png` official pictures of the signed-in product, `spec.md` and `*.md` measured fonts, sizes,
colours and wording (local files, not in git, more arrive all the time; look again before you polish). For what is
missing, `node .dev/tools/measure.mjs <url> <out-prefix>` measures any public page; a site that refuses automated visitors
is left alone. Rebuild those screens first, then the ones behind them in the same
language. Before you report, lay your screenshot and the reference side by side in one image
(`python3 .dev/tools/side-by-side.py <ours> <real> <out>`), list every difference and fix it, until the list is empty. Go
through:
the exact order and names of tabs, rows and buttons; type sizes, weights and line heights; spacing and corner radii;
icon shapes and stroke; hairlines and hover, pressed and selected states; what sits in the top bar at each scroll
position; what a long press, a swipe, a double tap and a right click do; the sheet or menu behind every "…"; skeletons
while loading; the wording of every label. Everything the real app offers on that screen is there and works, down to
the settings pages people actually use. Test pages, buttons with bare words, placeholder boxes and half-styled lists never
reach the player.

### Always polish

The player: "It doesn't look good, it needs more polishing. Always polish." The first version is never the one you report.
Look at your screen at full size next to the real one, ask what a designer of that company would send back, fix it, and
look again, at least twice. This also goes for what Claude makes: pictures, logos, pages and documents are judged by the
question whether that company would have published them.

### Real, not a template

The player: "Real screens should be real, not just templates, and it should be real and logical while also being
efficient." A screen that only looks right is a template. Before you report, go through every screen with these four
questions:

- **Where does this come from?** Every number, row, name, chart, badge and date has a cause in this world or comes from a
  mirror. If you cannot name the cause, take it off the screen. No sample rows, no fixed "recommended" lists, no curve
  from a formula that means nothing, no counter that only looks alive. A new account is as empty as in reality.
- **What does this do?** Every button, switch, field, filter and menu entry has a consequence, and it shows wherever it
  would show in reality: a payment appears in the bank, as a receipt by mail and in the company's books; a setting changes
  how something behaves; a deleted file frees its space. A button that only shows a toast is a bug.
- **Is it logical?** Order and conditions hold: no deployment without credits, no payout of money that has not settled, no
  answer from a machine that is off, no reply from someone who blocked the player. The same fact has the same value in
  every app because there is one source for it; read it, never copy it.
- **Is it cheap?** An app shows its content within a second and typing never lags. Long lists are virtualised, heavy
  libraries load when they are needed, nothing polls or animates while it is hidden, `slice.use` selects only what the
  component draws, and one `useNow` serves a screen. Mirrored data is fetched again only when it is stale. Claude is asked
  once for many things, and only when somebody will see or feel the answer. What is stored has a limit. An idle world
  costs next to no processor time and only cents.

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
| `@/world/pictures` `draw({ brief, by?, from? })`, `look(media)`, `shown(item)`                       | Claude draws a picture (a `MediaItem`), looks at pictures, and tells what is in them.                                                                    |
| `live-page` `<LivePage url theme? original? onMessage? className ref />`                             | A real page in its sandbox, with what its owner changed in this world, or a page that exists only here. The only way to show a website.                  |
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
| `partners`                                             | none (the same page is a section of every company console)                    | `/`, `/new`, `/new/<actorId>`, `/with/<actorId>`                                                                                                                                                                         |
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
| `settings`                                             | none                                                                          | `/`, `/claude`, `/activity`, `/data`, `/about`, `/time`, `/cash`, `/system/update`, `/system/whats-new`                                                                                                                  |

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
