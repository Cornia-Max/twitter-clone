import {
  BadgeCheck,
  Banknote,
  ChartNoAxesColumn,
  FastForward,
  Gavel,
  GitBranch,
  Globe,
  Handshake,
  HardDriveDownload,
  LayoutGrid,
  MessageCircleReply,
  PhoneCall,
  RefreshCw,
  ShipWheel,
  Siren,
  Sparkles,
  UserPlus,
  Users
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Seen } from './updates';

/**
 * What a new version brings, for the player. NEWEST FIRST: with a release, put its entries on top of the list. The phone
 * shows everybody what stands above the last entry they had.
 *
 * - `id`    never used before and never changed again
 * - `at`    when it went online
 * - `title`, `text`  as a phone would say it: one or two short sentences, no jargon, no exclamation marks
 * - `app` or `icon`  the app it belongs to, or a picture when it belongs to none
 * - `open`  where the button leads: a screen of an app, a page on the web, or the home screen. Try it before you add it.
 */
export interface WhatsNew {
  id: string;
  at: string;
  title: string;
  text: string;
  app?: string;
  icon?: LucideIcon;
  open: { label: string } & ({ app: string; path?: string } | { url: string } | { home: true });
}

export const WHATS_NEW: WhatsNew[] = [
  {
    id: 'models-of-your-story',
    at: '2026-12-23T12:08Z',
    title: 'A model from your story is really out',
    text: 'Say in Story that a lab has brought out a new model. It stands on the lab’s own site, on Hugging Face, OpenRouter and Artificial Analysis, and people talk about it. Take the story back and it is gone again.',
    app: 'story',
    open: { label: 'Open Story', app: 'story', path: '/' }
  },
  {
    id: 'youtube-shorts',
    at: '2026-12-23T12:07Z',
    title: 'YouTube has Shorts',
    text: 'Swipe through real Shorts of real channels. Search shows large pictures with views and age, and the bell tells you what is new.',
    app: 'youtube',
    open: { label: 'Watch Shorts', app: 'youtube', path: '/shorts' }
  },
  {
    id: 'undo-that',
    at: '2026-12-23T12:06Z',
    title: 'Tell your team to undo it',
    text: '“Undo that” or “the other one” is enough, and they take back what they really did last. Several things in one order each get done, or they tell you why not.',
    app: 'admin',
    open: { label: 'Open your console', app: 'admin' }
  },
  {
    id: 'your-logo-shows',
    at: '2026-12-23T12:05Z',
    title: 'Your logo shows up everywhere',
    text: 'The picture you choose for your company, your team on Vercel or your organization on Hugging Face now stands there, instead of a colored field.',
    app: 'huggingface',
    open: { label: 'Open Hugging Face', app: 'huggingface' }
  },
  {
    id: 'labs-work-while-you-skip',
    at: '2026-12-23T12:04Z',
    title: 'Skip a month, and the labs did not wait',
    text: 'While you jump ahead, AI labs bring out models and tell the news of those weeks on X and on their own sites.',
    icon: FastForward,
    open: { label: 'Skip ahead', app: 'settings', path: '/time' }
  },
  {
    id: 'phone-and-maps',
    at: '2026-12-23T12:03Z',
    title: 'Phone and Maps look like the new ones',
    text: 'Phone opens with favorites and calls on one page, next to the keypad and voicemail. Maps shows when a place opens, its number and its website.',
    app: 'phone',
    open: { label: 'Open Phone', app: 'phone' }
  },
  {
    id: 'go-and-look-where-it-hurts',
    at: '2026-12-23T12:02Z',
    title: 'Pull a lever, then go and look',
    text: 'What one company holds back from another now shows where it happens: in the store, in search, on the site, on GitHub or on the status page. Your suppliers can do it to you as well, and you can appeal, pay, build a way round or go to court.',
    app: 'admin',
    open: { label: 'Open Company', app: 'company' }
  },
  {
    id: 'a-thousand-gpus',
    at: '2026-12-23T11:24Z',
    title: 'A thousand GPUs, from mail to login',
    text: 'Ask Spheron for 1,000 GPUs or more in one mail. They look at your papers, send a contract, and your bank raises the transfer limit when you show it. On the first day every machine is ready for ssh.',
    app: 'spheron',
    open: { label: 'Write to them', app: 'gmail', path: '/' }
  },
  {
    id: 'court-to-the-end',
    at: '2026-12-23T11:23Z',
    title: 'Court, to the very end',
    text: 'Nobody calls while you stand before the judge, and a sentence counts from the moment it is spoken. Appeal by mail, keep your hours of community service, or miss them and see what happens.',
    icon: Gavel,
    open: { label: 'Look around town', app: 'outside', path: '/find?q=court' }
  },
  {
    id: 'buy-any-company',
    at: '2026-12-23T11:22Z',
    title: 'Buy any company, your way',
    text: 'Write an offer from your company mailbox, tell your staff to write it, or search the deal room by name. Your own board votes first, and what a bought company earns, pays out or sells for goes to the company that owns it.',
    icon: Handshake,
    open: { label: 'Open the deal room', url: 'https://fairbairnvale.com' }
  },
  {
    id: 'rented-gpu-to-own-model',
    at: '2026-12-23T11:21Z',
    title: 'From a rented GPU to your own model',
    text: 'Rent a machine, train a small model with real code, and it lands on Hugging Face by itself. Then talk to it on its page, in Termux or on your own endpoint. The whole way now works on a phone screen.',
    app: 'spheron',
    open: { label: 'Rent a GPU', app: 'spheron', path: '/deploy' }
  },
  {
    id: 'v0-tests-the-site',
    at: '2026-12-23T11:20Z',
    title: 'v0 tests your site before it says done',
    text: 'What visitors write into a form comes to you by mail, going back to an older version changes the site online too, and the code can move into a GitHub repository of yours.',
    app: 'v0',
    open: { label: 'Open v0', app: 'v0' }
  },
  {
    id: 'bank-counter',
    at: '2026-12-23T11:19Z',
    title: 'Open an account at the counter',
    text: 'Walk into a bank of your town with a photo ID and a bill, and walk out with an account and a card. Without the papers they send you home.',
    app: 'outside',
    open: { label: 'Find a bank', app: 'outside', path: '/find?q=bank' }
  },
  {
    id: 'staff-keep-the-hour',
    at: '2026-12-23T11:17Z',
    title: 'Your team keeps the hour you name',
    text: 'Order a post for tomorrow at nine and it goes out at nine. One request may name several places, a mail or a text to a colleague is enough, and the team of your own company does it too. What they changed comes with a link.',
    app: 'admin',
    open: { label: 'Open your console', app: 'admin' }
  },
  {
    id: 'discord-events',
    at: '2026-12-23T11:16Z',
    title: 'Events on Discord',
    text: 'Servers have events now, above the channels, with an Interested button. Create one yourself, or tell your team to.',
    app: 'discord',
    open: { label: 'Open Discord', app: 'discord' }
  },
  {
    id: 'x-tells-the-phone',
    at: '2026-12-23T11:16Z',
    title: 'X rings through to your phone',
    text: 'When somebody on X answers, follows or writes to you, your phone says so. Search finds a name with a typo in it, and an answer from somebody famous brings you followers.',
    app: 'x',
    open: { label: 'Open X', app: 'x', path: '/notifications' }
  },
  {
    id: 'x-of-today-after-a-skip',
    at: '2026-12-23T11:15Z',
    title: 'Skip a week, and X is up to date',
    text: 'After a skip your timeline starts with posts of the last hours, and numbers under a post never go back. Until the morning means the very next morning.',
    app: 'settings',
    open: { label: 'Skip ahead', app: 'settings', path: '/time' }
  },
  {
    id: 'companies-with-the-right-books',
    at: '2026-12-23T11:14Z',
    title: 'Real companies, real money',
    text: 'Who runs Nintendo or another company abroad now sees its money in dollars a month, worked out from what it really earns. Your badge says President, not Board. Books that were wrong are put right.',
    app: 'company',
    open: { label: 'Open Company', app: 'company' }
  },
  {
    id: 'v0-builds-a-real-shop',
    at: '2026-12-23T09:14Z',
    title: 'The AI builds a real shop',
    text: 'Tell v0 what you sell. Buyers give an address and pay, everybody gets a letter, and you have a page with all orders. It also says plainly when something could not be done.',
    app: 'v0',
    open: { label: 'Open v0', app: 'v0' }
  },
  {
    id: 'numbers-climb-while-you-watch',
    at: '2026-12-23T09:12Z',
    title: 'Watch a post take off',
    text: 'Views and likes climb in front of you, also when answers come at once. Pictures people draw for a post no longer get lost, and nobody talks about an outage that is over.',
    app: 'x',
    open: { label: 'Open X', app: 'x', path: '/' }
  },
  {
    id: 'rent-machines-from-any-cloud',
    at: '2026-12-23T08:58Z',
    title: 'Rent GPUs from any cloud',
    text: 'Mail CoreWeave, Lambda or another cloud and order machines. Sign, pay, and on the first day every node waits in the customer area on their website, ready for ssh.',
    app: 'gmail',
    open: { label: 'Write a mail', app: 'gmail', path: '/' }
  },
  {
    id: 'your-own-network-runs',
    at: '2026-12-23T08:35Z',
    title: 'Test a model you built yourself',
    text: 'Train a network of your own design, push the weights, then open its page on Hugging Face and tap Make it loadable. Claude writes the missing files from your training code, and the model answers from your weights.',
    app: 'huggingface',
    open: { label: 'Open Hugging Face', app: 'huggingface' }
  },
  {
    id: 'companies-look-after-your-account',
    at: '2026-12-23T07:48Z',
    title: 'Every company can change your account',
    text: 'Write to Spheron, your bank, X, GitHub, Cloudflare or anybody else. They look at your account and your papers, say yes or no with a reason, and what they say really happens: machines reserved, limits raised, credits added.',
    app: 'spheron',
    open: { label: 'Open Spheron', app: 'spheron' }
  },
  {
    id: 'everybody-thinks-at-once',
    at: '2026-12-23T07:36Z',
    title: 'Skipped days fill up faster',
    text: 'Many more people think and write at the same time now. Skip a day or a week and far more has happened when you come back, and a busy thread fills up sooner.',
    icon: FastForward,
    open: { label: 'Skip ahead', app: 'settings', path: '/time' }
  },
  {
    id: 'newspapers-check-your-tip',
    at: '2026-12-23T07:27Z',
    title: 'Newspapers check what you send them',
    text: 'Send a log or a tip to any newsroom: they look into it, ask the people it is about, and print what is proven or confirmed. A secret has somebody who carries it, and it can come out while you skip days.',
    app: 'story',
    open: { label: 'Open Story', app: 'story', path: '/' }
  },
  {
    id: 'autopilot-settles-on-the-phone',
    at: '2026-12-23T07:11Z',
    title: 'Autopilot settles it on the phone',
    text: 'Daily business is decided right there in the call, and it stands by what it said, in mails too. A second caller waits in line, and after a skip you read what was decided.',
    icon: PhoneCall,
    open: { label: 'Open Company', app: 'company' }
  },
  {
    id: 'your-word-in-the-office-counts',
    at: '2026-12-23T07:09Z',
    title: 'What the boss says gets done, anywhere',
    text: 'Give an order in the console, on Slack or standing in your own office: your people really post, delete, open a repository or change the status page, and say honestly what did not work. A change of your website is ready in under a minute.',
    app: 'company',
    open: { label: 'Open Company', app: 'company' }
  },
  {
    id: 'mail-goes-by-your-words',
    at: '2026-12-23T07:05Z',
    title: 'Gmail goes by what you type',
    text: 'When you write something else than the prepared letter, the prepared paper no longer goes along; one tap writes it again from your own text. Customers you mail know what they bought from you.',
    app: 'gmail',
    open: { label: 'Open Gmail', app: 'gmail' }
  },
  {
    id: 'brands-bid-and-send',
    at: '2026-12-23T06:19Z',
    title: 'Brands send things and outbid each other',
    text: 'A free parcel really gets shipped, credits land on your account, and a rival may offer more than the first one. Partnerships shows what is on its way, what is due, and lets you propose a deal in your own words.',
    app: 'x',
    open: { label: 'Open Partnerships', app: 'x', path: '/i/monetization/partnerships' }
  },
  {
    id: 'autopilot-works-while-you-skip',
    at: '2026-12-23T06:18Z',
    title: 'Autopilot works while you skip days',
    text: 'It decides on every day you skip, in time, and sits in your calls and meetings. On the phone it knows your prices, keeps its word and sends the invoice it promised.',
    icon: ShipWheel,
    open: { label: 'Open Company', app: 'company' }
  },
  {
    id: 'a-gif-says-enough',
    at: '2026-12-23T06:12Z',
    title: 'A GIF says enough',
    text: 'Send a GIF without a word on X, LinkedIn, Slack, Discord or in a mail. People answer what you said with it, not what can be seen in it.',
    app: 'x',
    open: { label: 'Open X', app: 'x', path: '/' }
  },
  {
    id: 'prices-by-one-sentence',
    at: '2026-12-23T06:10Z',
    title: 'Change a price with one sentence',
    text: 'On the Line-up page of your lab, say what a model that is out costs from now on. Your rivals see it and may answer.',
    app: 'company',
    open: { label: 'Open Company', app: 'company', path: '/' }
  },
  {
    id: 'python-from-packages',
    at: '2026-12-23T06:08Z',
    title: 'Python finds what you install',
    text: 'pkg install python-numpy in Termux and apt install python3-numpy on a rented server really bring the package into Python. pandas, scipy, matplotlib and many more are there now.',
    app: 'terminal',
    open: { label: 'Open Termux', app: 'terminal', path: '/' }
  },
  {
    id: 'your-site-asks-your-model',
    at: '2026-12-23T06:03Z',
    title: 'Your website can ask your own model',
    text: 'Give v0 the address of your endpoint and its token, and it builds a page that asks your model and shows the answer. A static Space and a page you serve from Termux can do it too.',
    app: 'huggingface',
    open: { label: 'Open v0', url: 'https://v0.app/' }
  },
  {
    id: 'messages-for-every-lab',
    at: '2026-12-23T05:05Z',
    title: 'Every lab has its messages',
    text: 'Run DeepSeek, Mistral or a small lab and read what people write to its models. Say open weights in your own words and the plan has them. And a new model keeps its changes while the team still talks about it.',
    app: 'company',
    open: { label: 'Open Company', app: 'company', path: '/' }
  },
  {
    id: 'people-know-the-boss',
    at: '2026-12-23T04:55Z',
    title: 'Run a big company and people follow you',
    text: 'Take over a company everybody knows, and thousands follow you on X and LinkedIn for it. What you post there under your own name reaches its followers too. Lose the job and some of them leave.',
    app: 'x',
    open: { label: 'Open X', app: 'x', path: '/' }
  },
  {
    id: 'faces-of-their-own',
    at: '2026-12-23T04:20Z',
    title: 'Everybody has their own face',
    text: 'New people get a photo that fits their age, and nobody else has it. And the papers write about one event once, not twice in other words.',
    app: 'x',
    open: { label: 'Open X', app: 'x', path: '/' }
  },
  {
    id: 'fans-everywhere',
    at: '2026-12-23T04:10Z',
    title: 'Companies have fans now, everywhere',
    text: 'Run a company people love and some write to you by themselves: thanks, a drawing, a wish. Answer one and they show it around. Raise the price and some leave. The same people are on X, LinkedIn, Discord and in your mail.',
    app: 'gmail',
    open: { label: 'Open Gmail', app: 'gmail', path: '/' }
  },
  {
    id: 'plan-a-new-model',
    at: '2026-12-23T03:35Z',
    title: 'Plan a new model, read what people write to it',
    text: 'Run a lab, open Line-up in the Company app and tap New model: name, purpose, price, day. Messages shows whole chats, How it behaves lets you try new instructions side by side, and rivals answer with charts your model stands in.',
    app: 'company',
    open: { label: 'Open Company', app: 'company', path: '/' }
  },
  {
    id: 'governments-meet-you',
    at: '2026-12-23T03:35Z',
    title: 'Presidents are themselves, and you can visit them',
    text: 'Write to a president or minister on X and agree on a day: it stands in your calendar, as a call or a visit to their office. They lose patience, block, take an apology and post about it. What governments decide stands on one page, where you can write to the office.',
    app: 'x',
    open: { label: 'What governments decided', url: 'https://acts.governments.sim' }
  },
  {
    id: 'feed-knows-the-names',
    at: '2026-12-23T03:05Z',
    title: 'The feed knows who is who',
    text: 'When a big company has news, its fans are happy, its users make plans and fans of a rival roll their eyes. Nobody asks for proof of what everybody knows. An hour later people talk about something else.',
    app: 'x',
    open: { label: 'Open X', app: 'x', path: '/home' }
  },
  {
    id: 'more-test-sites',
    at: '2026-12-23T03:05Z',
    title: 'Three more test sites follow new models',
    text: 'Epoch AI, ARC Prize and SWE-bench now list the models of this world too, each in its own time. SWE-bench only takes what a lab hands in: if you run one, tap Hand in under Products. Their charts and tables work now.',
    app: 'chrome',
    open: { label: 'Open ARC Prize', url: 'https://arcprize.org/leaderboard' }
  },
  {
    id: 'story-of-this-world',
    at: '2026-12-23T03:05Z',
    title: 'Say what is true',
    text: 'Write down what is true in this world, who knows it, and attach proof. Everybody lives with it.',
    app: 'story',
    open: { label: 'Open Story', app: 'story', path: '/' }
  },
  {
    id: 'gifs-are-understood',
    at: '2026-12-23T03:05Z',
    title: 'Everybody gets your GIFs',
    text: 'A GIF counts as what it says: answer a company with a dumb Patrick Star and it knows you called it stupid. Irony is heard too. And when a company gets cheeky, people laugh, or cringe.',
    app: 'x',
    open: { label: 'Open X', app: 'x' }
  },
  {
    id: 'anthropic-has-fans',
    at: '2026-12-23T02:15Z',
    title: 'Famous companies have fans',
    text: 'People know Anthropic and use Claude every day. They cheer, joke, moan about limits or swear by a rival, and nobody asks it to prove who it is.',
    app: 'x',
    open: { label: 'Open X', app: 'x', path: '/AnthropicAI' }
  },
  {
    id: 'test-sites-follow',
    at: '2026-12-23T02:15Z',
    title: 'New models show up on the test sites',
    text: 'When a lab releases a model, Artificial Analysis and Arena test it in their own time and list it between the real ones. If you run the lab, Products says where it stands. LiveBench, SWE-bench and Terminal-Bench now open with their full tables.',
    app: 'chrome',
    open: { label: 'Open Artificial Analysis', url: 'https://artificialanalysis.ai/leaderboards/models' }
  },
  {
    id: 'papers-in-every-country',
    at: '2026-12-23T02:15Z',
    title: 'Papers for companies outside the US',
    text: 'Legal said there were none ready. Now the certificate and the tax number are there, and Gmail attaches them.',
    app: 'company',
    open: { label: 'Open Legal', app: 'company', path: '/legal' }
  },
  {
    id: 'autopilot-decides',
    at: '2026-12-23T01:00Z',
    title: 'Autopilot decides by itself',
    text: 'One switch, and it answers mails, offers, bills and your team without asking. Turn on "Accept by itself" and it settles the big things too. Stop ends it at once.',
    icon: ShipWheel,
    open: { label: 'Turn it on', app: 'company' }
  },
  {
    id: 'autopilot-on-the-phone',
    at: '2026-12-23T01:00Z',
    title: 'Autopilot takes your calls',
    text: 'It picks up, haggles, writes down what came of it and rings people for you. Tap the green line to follow every word, whisper what to say, listen or take over.',
    app: 'phone',
    open: { label: 'Choose which calls', app: 'phone', path: '/settings' }
  },
  {
    id: 'brands-answer',
    at: '2026-12-23T01:00Z',
    title: 'Brands and famous people answer your posts',
    text: 'Name a brand in a post, with or without the @, and it answers in its own voice. Others drop by on their own. Some write to you with something free or a paid post: bargain, sign, post, get paid.',
    app: 'x',
    open: { label: 'Open X', app: 'x', path: '/compose/post' }
  },
  {
    id: 'hugging-face-to-use',
    at: '2026-12-23T01:00Z',
    title: 'Try, host and open models on Hugging Face',
    text: 'Try a model right on its page. Deploy puts it on an address of your own that your code and your website can call, billed by the minute. Run a lab, and you can give the weights of its models away, for good.',
    app: 'huggingface',
    open: { label: 'Try a model', app: 'huggingface', path: '/Qwen/Qwen3-8B' }
  },
  {
    id: 'company-mailbox',
    at: '2026-12-23T01:00Z',
    title: 'The company you run has its own Gmail and papers',
    text: 'Its IT writes you the address and a first password. Mails from there come from the company, and what you promise counts for it. When somebody asks for papers, Gmail attaches those of the company.',
    app: 'gmail',
    open: { label: 'Open Gmail', app: 'gmail' }
  },
  {
    id: 'travel-and-head-offices',
    at: '2026-12-23T01:00Z',
    title: 'Travel, and companies that move',
    text: 'Book a trip as one thing: flights, hotel, visa, boarding pass. Your company can pay. And tell your people "we move to Austin": you see what it costs, who comes and who says no. Other companies may move too.',
    app: 'outside',
    open: { label: 'Plan a trip', app: 'outside', path: '/travel' }
  },
  {
    id: 'companies-in-any-country',
    at: '2026-12-23T01:00Z',
    title: 'A company in any country',
    text: 'Jamaica, Germany, Singapore or anywhere else: with the forms, fees, tax number, papers and banks of that country. What is due there stands under Duties.',
    app: 'company',
    open: { label: 'Start one', app: 'company', path: '/new' }
  },
  {
    id: 'every-reply-is-there',
    at: '2026-12-23T01:00Z',
    title: 'Every reply on X can be opened',
    text: 'Where a number stands under a post or a comment, a tap shows who wrote what, also under the posts of OpenAI or Elon Musk and under quotes. Answer anybody, and they answer back.',
    app: 'x',
    open: { label: 'Open X', app: 'x', path: '/' }
  },
  {
    id: 'staff-run-the-rest',
    at: '2026-12-23T01:00Z',
    title: 'Your team runs Hugging Face, GitHub and the rest',
    text: 'Tell them in Slack to delete a dataset, close an issue, post on LinkedIn or change your page on Google Play. They really do it, and they say so when they think it is a bad idea.',
    app: 'slack',
    open: { label: 'Open Slack', app: 'slack' }
  },
  {
    id: 'thieves-and-dark-streets',
    at: '2026-12-23T01:00Z',
    title: 'Thieves, stolen cables and dark streets',
    text: 'Somebody may take the cable in your street, or your server. Cameras, locks, batteries and copies help. Settings has a switch for quiet.',
    app: 'googlehome',
    open: { label: 'Open Google Home', app: 'googlehome', path: '/' }
  },
  {
    id: 'companies-keep-their-money',
    at: '2026-12-23T01:00Z',
    title: 'The company you run keeps its money',
    text: 'After skipping a day it could suddenly be out of money. That is fixed, also in worlds where it already happened.',
    app: 'admin',
    open: { label: 'Open Admin', app: 'admin' }
  },
  {
    id: 'governments-on-x',
    at: '2026-12-22T23:40Z',
    title: 'Trump and the others answer you on X',
    text: 'Presidents, prime ministers and ministers of the whole world are on X. Write to them, they answer in their own manner, played by AI. They remember you, and now and then their government decides something.',
    app: 'x',
    open: { label: 'Find Trump', app: 'x', path: '/search?q=Trump' }
  },
  {
    id: 'autopilot-runs-your-company',
    at: '2026-12-22T23:40Z',
    title: 'Autopilot runs your company',
    text: 'Turn it on and lean back. It answers the mail, haggles, signs, pays, hires and posts within your limits, asks you about the big things and writes down everything it did. One tap stops it.',
    icon: ShipWheel,
    open: { label: 'Turn it on', app: 'company' }
  },
  {
    id: 'use-what-you-control',
    at: '2026-12-22T23:40Z',
    title: 'Companies use what they control',
    text: 'Run Google and pause sign-ups for Claude, or run Anthropic and cut a rival off. Your people tell you what it costs first, the other side hits back, and users are in the middle. In the Company app it is called Leverage.',
    app: 'admin',
    open: { label: 'Open Company', app: 'company' }
  },
  {
    id: 'people-talk-back-on-your-site',
    at: '2026-12-22T23:40Z',
    title: 'People comment right on your site',
    text: 'Ask v0: "let people comment on my updates". Visitors read what you publish and answer it, and you answer, pin, hide or ban. On any page, the menu in Chrome shows what people say about it and what it set off.',
    app: 'v0',
    open: { label: 'Open v0', app: 'v0' }
  },
  {
    id: 'help-me-answer',
    at: '2026-12-22T22:40Z',
    title: 'Answers in your own voice',
    text: 'Open a message and tap one of three short answers, or say it in your words: "no too expensive". "What should I do?" thinks an offer through with you. It can also answer for you, within your limits.',
    icon: Sparkles,
    open: { label: 'See writing help', app: 'settings', path: '/helper' }
  },
  {
    id: 'comments-of-their-own',
    at: '2026-12-22T22:40Z',
    title: 'People say what they really think',
    text: 'Under your posts on X everybody has a comment of their own, with GIFs, pictures, old posts of yours held against you, and bait. More come over days. Hide a reply or change who may answer with the three dots.',
    app: 'x',
    open: { label: 'Open X', app: 'x', path: '/notifications' }
  },
  {
    id: 'run-the-lab',
    at: '2026-12-22T22:40Z',
    title: 'Really run an AI company',
    text: 'Tell an engineer what the app should do and it arrives in a few days. Read what users did, plan which model comes when, and change the website with one sentence. You can move to where the company is.',
    app: 'company',
    open: { label: 'Open Company', app: 'company' }
  },
  {
    id: 'the-public-watches',
    at: '2026-12-22T22:40Z',
    title: 'People hold you to your word',
    text: 'They notice when your site changes, a promise breaks or something is down. In public shows who says what, and lets you answer.',
    app: 'inpublic',
    open: { label: 'Open In public', app: 'inpublic' }
  },
  {
    id: 'police-and-court',
    at: '2026-12-22T22:40Z',
    title: 'Police, lawyers and court',
    text: 'Waste the time of the police and they come: siren, arrest, station. Call a lawyer, free or $495 an hour, and speak for yourself at the hearing.',
    icon: Gavel,
    open: { label: 'Open Outside', app: 'outside' }
  },
  {
    id: 'they-look-it-up',
    at: '2026-12-22T22:40Z',
    title: 'People look things up first',
    text: 'Ask anybody about a new AI model, a price or a law. Whoever is the kind to check looks it up before they answer you.',
    app: 'gmail',
    open: { label: 'Open Gmail', app: 'gmail' }
  },
  {
    id: 'let-people-in',
    at: '2026-12-22T22:40Z',
    title: 'Let people work in your accounts',
    text: 'Give a freelancer or a friend access to your GitHub repository, your site on Vercel, your X account or a server. They really do the work and write back. One tap takes it away again.',
    icon: UserPlus,
    open: { label: 'Open GitHub', url: 'https://github.com' }
  },
  {
    id: 'rivals-bid',
    at: '2026-12-22T22:40Z',
    title: 'Others want the company too',
    text: 'When you make an offer for a company, rivals can outbid you, and staff you ignore can leave. A company that cannot pay can go to court and come back with a plan.',
    icon: ChartNoAxesColumn,
    open: { label: 'Open Company', app: 'company' }
  },
  {
    id: 'staff-run-accounts',
    at: '2026-12-22T21:20Z',
    title: 'Your staff run the company’s X account',
    text: 'Tell anybody at a company you lead to post, delete, pin, answer or change the profile on X. They do it, and you see what was really done.',
    app: 'x',
    open: { label: 'Open Company', app: 'company', path: '/run' }
  },
  {
    id: 'replies-you-can-read',
    at: '2026-12-22T21:20Z',
    title: 'Every reply on your posts is one you can read',
    text: 'The number under your posts on X now only counts replies that are really there. Open the post and read each of them.',
    app: 'x',
    open: { label: 'Open X', app: 'x' }
  },
  {
    id: 'domains-at-once',
    at: '2026-12-22T21:20Z',
    title: 'Domains work at once',
    text: 'No more waiting for records. Add a domain of yours to a site on Vercel, or tap Connect on Namecheap, and every record is set for you.',
    icon: Globe,
    open: { label: 'Open Vercel', url: 'https://vercel.com/dashboard' }
  },
  {
    id: 'vercel-ask-v0',
    at: '2026-12-22T21:20Z',
    title: 'Ask v0 to set everything up',
    text: 'On every page of Vercel you can write what you want in a chat. It writes the code, repairs domains, connects payments and sign-up, publishes and tests it.',
    icon: Sparkles,
    open: { label: 'Open Vercel', url: 'https://vercel.com/dashboard' }
  },
  {
    id: 'discord-any-server',
    at: '2026-12-22T21:20Z',
    title: 'Join any Discord server',
    text: 'OpenAI, Midjourney, Anthropic or a small one: pick it in Discover, search its name or paste an invite link.',
    app: 'discord',
    open: { label: 'Open Discord', app: 'discord' }
  },
  {
    id: 'people-from-everywhere',
    at: '2026-12-22T21:20Z',
    title: 'People come from everywhere',
    text: 'Most people you meet online now live in the United States, the rest all over the world. Your neighbours stay your neighbours.',
    icon: Users,
    open: { label: 'Open X', app: 'x' }
  },
  {
    id: 'second-copy',
    at: '2026-12-22T20:25Z',
    title: 'Your world is backed up by itself',
    text: 'The phone keeps a second copy every few minutes. If your browser deletes your world, it comes back from that copy. You can also save it to a file on your real phone.',
    icon: HardDriveDownload,
    open: { label: 'Open Backup', app: 'settings', path: '/data' }
  },
  {
    id: 'comments-stay',
    at: '2026-12-22T20:25Z',
    title: 'Comments no longer jump around',
    text: 'On X, comments under a post keep their place while you read them. New ones come in below.',
    app: 'x',
    open: { label: 'Open X', app: 'x' }
  },
  {
    id: 'phone-rings',
    at: '2026-12-22T19:30Z',
    title: 'People and companies call you',
    text: 'Your bank, companies you deal with and people you know now ring your phone and talk to you. What you agree on really happens.',
    app: 'phone',
    open: { label: 'Open Phone', app: 'phone' }
  },
  {
    id: 'emergency-stays',
    at: '2026-12-22T19:30Z',
    title: 'Emergency calls stay in the game',
    text: 'Report a break-in at your own house and they come to you. You hear the siren and see the lights before they knock.',
    icon: Siren,
    open: { label: 'Open Phone', app: 'phone' }
  },
  {
    id: 'whole-scripts',
    at: '2026-12-22T19:30Z',
    title: 'Long startup scripts run to the end',
    text: 'Upload a script of any length on Spheron or copy it over with scp. Your machine runs it line by line like real bash, sudo included.',
    app: 'terminal',
    open: { label: 'Open Spheron', url: 'https://app.spheron.ai' }
  },
  {
    id: 'vercel-import',
    at: '2026-12-22T19:30Z',
    title: 'Vercel imports your GitHub repository',
    text: 'Pick your own repository and it is online in a minute. Every push builds the site again.',
    icon: GitBranch,
    open: { label: 'Open Vercel', url: 'https://vercel.com/new' }
  },
  {
    id: 'v0-builder',
    at: '2026-12-22T19:30Z',
    title: 'v0 builds the site you describe',
    text: 'Sign-up, payments and a database included. Auto-connect fills in the keys by itself, and you can turn it off at any time.',
    icon: Sparkles,
    open: { label: 'Open v0', url: 'https://v0.app' }
  },
  {
    id: 'namecheap-more',
    at: '2026-12-22T19:30Z',
    title: 'More from Namecheap',
    text: 'Make an offer for a name somebody owns, bid at auctions, sell your own, and get hosting with cPanel, email on your name and a logo.',
    icon: Globe,
    open: { label: 'Open Namecheap', url: 'https://www.namecheap.com' }
  },
  {
    id: 'pay-from-chat',
    at: '2026-12-22T19:30Z',
    title: 'Pay people from any chat',
    text: 'Somebody shares their bank, PayPal or Stripe, you tap the card and it opens filled in. You can share your own wallet too.',
    icon: Banknote,
    open: { label: 'Open Messages', app: 'messages' }
  },
  {
    id: 'gmail-autofill',
    at: '2026-12-22T19:00Z',
    title: 'Gmail fills out the paperwork',
    text: 'When a mail asks for papers, Gmail fills them all out by itself, signs them and attaches them to a reply. You check it and tap Send.',
    app: 'gmail',
    open: { label: 'Open Gmail', app: 'gmail' }
  },
  {
    id: 'spheron-business',
    at: '2026-12-22T19:00Z',
    title: 'Spheron can approve your company',
    text: 'The new Business page shows which papers arrived and what Spheron decided, and runs a big GPU reservation from the contract to the cluster.',
    icon: BadgeCheck,
    open: { label: 'Open Spheron', url: 'https://app.spheron.ai/verification' }
  },
  {
    id: 'legal-papers',
    at: '2026-12-22T19:00Z',
    title: 'Every paper your company needs',
    text: 'Legal in the Company app has them all: EIN letter, owners, incumbency certificate, proof of funds and more. It also makes any other one.',
    app: 'company',
    open: { label: 'Open Legal', app: 'company', path: '/legal' }
  },
  {
    id: 'run-a-company',
    at: '2026-12-22T19:00Z',
    title: 'Run Anthropic, or any other company',
    text: 'Take the top job of a company that exists. Its people bring you decisions, and what you decide has consequences.',
    app: 'company',
    open: { label: 'Choose a company', app: 'company', path: '/run' }
  },
  {
    id: 'slack-with-staff',
    at: '2026-12-22T19:00Z',
    title: 'Slack with the people who work for you',
    text: 'They talk to each other and to you. Ask for something, and they do it or tell you why not.',
    app: 'slack',
    open: { label: 'Open Slack', app: 'slack' }
  },
  {
    id: 'internal-models',
    at: '2026-12-22T19:00Z',
    title: 'Models nobody else has seen',
    text: 'As the head of an AI lab you chat with its internal models, hear what each team says, and decide what comes out.',
    app: 'claude',
    open: { label: 'Open Claude', app: 'claude' }
  },
  {
    id: 'newest-models',
    at: '2026-12-22T18:16Z',
    title: 'Everybody knows the newest AI models',
    text: 'Ask Anthropic about Claude Mythos 5 or 5.1 again: people now look up the real, current models before they answer.',
    app: 'gmail',
    open: { label: 'Open Gmail', app: 'gmail' }
  },
  {
    id: 'x-checkmark',
    at: '2026-12-22T18:15Z',
    title: 'Your checkmark on X',
    text: 'Subscribe to Premium and it is there at once, together with a page of everything you get. If you had already paid, you have it now.',
    icon: BadgeCheck,
    open: { label: 'See what you get', app: 'x', path: '/i/premium_sign_up' }
  },
  {
    id: 'sender-logos',
    at: '2026-12-22T18:15Z',
    title: 'Real logos and blue ticks in Gmail',
    text: 'Mail from a company shows its own logo, and a tick when the address really belongs to it. Lookalikes get neither.',
    app: 'gmail',
    open: { label: 'Open Gmail', app: 'gmail' }
  },
  {
    id: 'places-nearby',
    at: '2026-12-22T18:15Z',
    title: 'Places near you in Chrome',
    text: 'Search for coffee near me and you get a map with real cafes. PDFs from the web land in Files and open there.',
    app: 'chrome',
    open: { label: 'Try it', url: 'https://www.google.com/search?q=coffee+near+me' }
  },
  {
    id: 'faster-skip',
    at: '2026-12-22T18:15Z',
    title: 'Skipping time is faster',
    text: 'A month passes in under a minute and a half. It stops when somebody is at your door, and first shows what needs you.',
    icon: FastForward,
    open: { label: 'Skip ahead', app: 'settings', path: '/time' }
  },
  {
    id: 'free-domains',
    at: '2026-12-22T17:35Z',
    title: 'Domains you can really have',
    text: 'Namecheap, Cloudflare and Vercel show names that are free first. Names that belong to somebody stand at the end.',
    icon: Globe,
    open: { label: 'Find a name', url: 'https://www.namecheap.com/' }
  },
  {
    id: 'cash-anytime',
    at: '2026-12-22T17:30Z',
    title: 'Cash for the world you are in',
    text: 'Bring your account up to 1, 4 or 140 million dollars, or to any amount you like. You keep everything else.',
    icon: Banknote,
    open: { label: 'Choose an amount', app: 'settings', path: '/cash' }
  },
  {
    id: 'system-update',
    at: '2026-12-22T17:30Z',
    title: 'Updates come by themselves',
    text: 'The phone looks for new versions and installs them when nothing is running. Afterwards it shows you what is new.',
    icon: RefreshCw,
    open: { label: 'See your version', app: 'settings', path: '/system/update' }
  },
  {
    id: 'gpu-scripts',
    at: '2026-12-22T16:54Z',
    title: 'GPU machines run your scripts',
    text: 'Paste or upload a script of any size and start it, with sudo too. Machines you rented before keep their files.',
    app: 'terminal',
    open: { label: 'Open Termux', app: 'terminal' }
  },
  {
    id: 'push-weights',
    at: '2026-12-22T16:54Z',
    title: 'Your small model, on Hugging Face by itself',
    text: 'Give Spheron your Hugging Face token when you rent a GPU. What you train there is uploaded without logging in.',
    app: 'spheron',
    open: { label: 'Open Spheron', app: 'spheron' }
  },
  {
    id: 'x-closer',
    at: '2026-12-22T16:01Z',
    title: 'X looks and works like the real app',
    text: 'Timeline, posts, profiles and menus were rebuilt after the original.',
    app: 'x',
    open: { label: 'Open X', app: 'x', path: '/home' }
  },
  {
    id: 'start-140m',
    at: '2026-12-22T16:01Z',
    title: 'Start with 140 million dollars',
    text: 'A new world can begin with enough for a data center of your own.',
    app: 'bank',
    open: { label: 'Open your bank', app: 'bank' }
  },
  {
    id: 'company-app',
    at: '2026-12-22T15:48Z',
    title: 'Company app',
    text: 'Give your company a name and a logo, file it, and it exists. Everything about it stays in one place.',
    app: 'company',
    open: { label: 'Open Company', app: 'company' }
  },
  {
    id: 'emergency',
    at: '2026-12-22T15:48Z',
    title: '911 and the Safety app',
    text: 'Call for help and somebody picks up. Police, fire and ambulance really come to your door.',
    app: 'safety',
    open: { label: 'Open Safety', app: 'safety' }
  },
  {
    id: 'partnerships',
    at: '2026-12-22T15:48Z',
    title: 'Partnerships',
    text: 'Propose one to anybody: a company, a lab, a country or a star. They decide from their own point of view.',
    app: 'partners',
    open: { label: 'Open Partnerships', app: 'partners' }
  },
  {
    id: 'discord-hands',
    at: '2026-12-22T15:48Z',
    title: 'People who really do things',
    text: 'Ask somebody on Discord to look at a page or to try something out. They do it and send you a screenshot.',
    app: 'discord',
    open: { label: 'Open Discord', app: 'discord' }
  },
  {
    id: 'home-folders',
    at: '2026-12-22T15:38Z',
    title: 'Folders and widgets',
    text: 'Drop one app on another to make a folder. Hold an empty spot on the home screen to add a widget.',
    icon: LayoutGrid,
    open: { label: 'Go to the home screen', home: true }
  },
  {
    id: 'artificial-analysis',
    at: '2026-12-22T15:38Z',
    title: 'Artificial Analysis',
    text: 'Compare AI models on the real site. New models of your world appear in its charts, marked as simulated.',
    icon: ChartNoAxesColumn,
    open: { label: 'Open the site', url: 'https://artificialanalysis.ai/' }
  },
  {
    id: 'skip-time',
    at: '2026-12-22T15:23Z',
    title: 'Skip ahead in time',
    text: 'Jump an hour, a week or a month ahead, or let time run faster. The world lives through all of it.',
    icon: FastForward,
    open: { label: 'Open Speed & time', app: 'settings', path: '/time' }
  },
  {
    id: 'voice-calls',
    at: '2026-12-22T15:12Z',
    title: 'Real voice calls',
    text: 'Call anybody and talk. They hear you and answer with a voice of their own.',
    icon: PhoneCall,
    open: { label: 'Open Phone', app: 'phone' }
  },
  {
    id: 'real-numbers',
    at: '2026-12-22T14:41Z',
    title: 'Real follower counts and ratings',
    text: 'Followers, posts, stars and app ratings now come from the real sources.',
    icon: BadgeCheck,
    open: { label: 'See a profile', app: 'x', path: '/AnthropicAI' }
  },
  {
    id: 'reply-speed',
    at: '2026-12-22T14:03Z',
    title: 'How fast others reply',
    text: 'At once, after a minute, after your own delay, or in real time.',
    icon: MessageCircleReply,
    open: { label: 'Choose the speed', app: 'settings', path: '/time' }
  }
];

export const latest = (list = WHATS_NEW): Seen | null => list[0] && { id: list[0].id, at: list[0].at };

/** What came after an entry; everything for a world that is older than this list. */
export function newSince(seen: Seen | null, list = WHATS_NEW): WhatsNew[] {
  if (!seen) return list;
  const at = list.findIndex(({ id }) => id === seen.id);
  // The entry has been taken out since.
  return at < 0 ? list.filter((entry) => entry.at > seen.at) : list.slice(0, at);
}
