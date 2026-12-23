import { isMine } from './reach';
import { PRODUCTS } from './ties';
import { holdsAt } from './state';
import type { GripId, Hold } from './types';

/*
 * Where everybody can see that something is held up. A lever nobody sees pulled is not real: every kind has one page, one
 * sentence that stands there, and people for whom something stops working.
 */

export interface Place {
  /** 'The sign-in page of Claude: "Continue with Google" leads to a page of Google that says no.' */
  text: string;
  /** Where the player can go and look. */
  url?: string;
}

/** Apps of the App Store by their number in its addresses. */
export const APP_STORE: Record<string, string> = {
  '6473753684': 'claude',
  '6448311069': 'chatgpt',
  '6670324846': 'grok',
  '333903271': 'x',
  '985746746': 'discord',
  '1477376905': 'github',
  '288429040': 'linkedin',
  '297606951': 'amazon',
  '1064216828': 'reddit.com',
  '324684580': 'spotify.com',
  '835599320': 'tiktok.com',
  '363590051': 'netflix.com'
};

const EVERYBODY: Partial<Record<GripId, (hold: Hold, host: string) => Place>> = {
  sign_in: ({ thing }, host) => ({
    text: `The sign-in page of ${thing}. “Continue with Google” leads to a page of Google that says no; an email address still works.`,
    url: `https://${host}/login`
  }),
  store_app: ({ thing, mode }) => ({
    text:
      mode === 'review'
        ? `Google Play. ${thing} gets no updates any more, on any phone.`
        : `Google Play. ${thing} cannot be installed, and phones that have it get no updates.`,
    url: 'https://play.google.com/store/apps'
  }),
  ios_app: ({ thing, mode, keys }) => ({
    text:
      mode === 'review'
        ? `The App Store. ${thing} stays there in its old version.`
        : `The App Store. The page of ${thing} says that the app is not available.`,
    url: `https://apps.apple.com/us/app/id${Object.keys(APP_STORE).find((id) => keys.includes(APP_STORE[id])) ?? ''}`
  }),
  search: ({ mode, onName }) => ({
    text:
      mode === 'gone'
        ? 'Google Search. The site is not among the results any more, whatever somebody looks for.'
        : 'Google Search. The site stands far below others.',
    url: `https://www.google.com/search?q=${encodeURIComponent(onName)}`
  }),
  safe_browsing: (_, host) => ({
    text: 'Chrome. A red page stands in front of the site, and people have to tap Details to go on.',
    url: `https://${host}/`
  }),
  mail: ({ mode }) => ({
    text:
      mode === 'bounce'
        ? 'Gmail. Mail from there does not arrive at all, and the sender gets it back.'
        : 'Gmail. Mail from there lies in the spam folder.'
  }),
  video: ({ onName }) => ({
    text: `YouTube. The channel of ${onName} says that the account has been terminated.`,
    url: 'https://www.youtube.com/'
  }),
  x_account: ({ keys, mode }) => ({
    text:
      mode === 'suspended'
        ? 'X. The profile says “Account suspended”.'
        : 'X. The profile can be read, but nothing new is posted and nobody is answered.',
    url: `https://x.com/${keys.at(-1)}`
  }),
  x_links: () => ({
    text: 'X. Whoever taps a link to the site gets a warning first.',
    url: 'https://x.com/'
  }),
  repo: ({ byName, keys }) => ({
    text: `${byName}. Every page of the organisation says that it is locked, and nothing can be downloaded or pushed.`,
    url: `https://${keys[0].split('/')[0]}/`
  }),
  server: ({ onName }) => ({
    text: `Discord. The invite of ${onName} is invalid, and whoever was in finds the server gone.`
  }),
  site: ({ mode }, host) => ({
    text:
      mode === 'off'
        ? 'Chrome. The site cannot be reached; what runs on it fails with it.'
        : 'The status page. Everything there is slower, and some requests fail.',
    url: `https://${host}/`
  }),
  domain: (_, host) => ({ text: 'Chrome. The address leads nowhere.', url: `https://${host}/` })
};

/** The line of the one who is hit, on top of their own site: for what outsiders cannot see on any page by themselves. */
const ON_THEIR_SITE: Partial<Record<GripId, string>> = {
  cloud: 'fewer requests get through than usual',
  machine: 'fewer requests get through than usual',
  model: 'the models are missing from what it offers',
  payouts: 'new customers cannot pay by card there',
  workspace: 'its staff write to each other elsewhere',
  supply: 'it gets the chips later or dearer',
  data: 'the content is missing from its results',
  orders: 'it sells less from now on',
  contract: 'what was promised does not come'
};

const OWN: Partial<Record<GripId, string>> = {
  payouts: 'Your Stripe Dashboard. The balance stays there, and no payout leaves.',
  repo: 'The site itself, once you are signed in. Pushing, pulling and downloading fail with its own message.',
  site: 'Vercel or Cloudflare, and every visitor of your sites, who sees the page of the host instead.',
  server: 'Discord, once you are signed in.',
  machine: 'The console with your machines. What the message there names does not work any more.',
  model: 'The app and the API. Requests with your account are refused.',
  x_account: 'Your profile on X.',
  domain: 'Chrome. Nobody reaches anything under this name.'
};

/** Where the player finds the account itself, by the name it has there. */
const OWN_PAGE: Record<string, (name: string) => string> = {
  Stripe: () => 'https://dashboard.stripe.com/',
  GitHub: (name) => `https://github.com/${name}`,
  'Hugging Face': (name) => `https://huggingface.co/${name}`,
  Vercel: () => 'https://vercel.com/dashboard',
  Discord: () => 'https://discord.com/channels/@me',
  X: (name) => `https://x.com/${name}`
};

/** What of theirs somebody would type into a browser. */
const hostOf = ({ keys, thing }: Hold): string =>
  keys.find((key) => /^[\w-]+(\.[\w-]+)+$/.test(key)) ??
  PRODUCTS.find(({ name, service }) => name === thing || (service && keys.includes(service)))?.host ??
  keys[0];

export function placeOf(hold: Hold): Place {
  const own = hold.keys[0]?.startsWith('account:') || (hold.grip === 'domain' && isMine(hold.on));
  if (own) {
    const url =
      hold.grip === 'domain'
        ? `https://${hold.keys[0]}/`
        : OWN_PAGE[hold.byName]?.(/@([\w.-]+)/.exec(hold.thing)?.[1] ?? '');
    return { text: OWN[hold.grip] ?? 'Your account there.', ...(url && { url }) };
  }
  const host = hostOf(hold);
  const place = EVERYBODY[hold.grip]?.(hold, host);
  if (place) return place;
  return {
    text: `The website of ${hold.onName}, once it has told its users: ${ON_THEIR_SITE[hold.grip] ?? 'something does not work'}.`,
    ...(host.includes('.') && { url: `https://${host}/` })
  };
}

/** Everything about the machines behind a large service. Some have several of them, and stay up with fewer. */
const PARTLY = /^part of|the largest part|TPUs|Stargate|sale of/;

/** Chrome's word for a site that is down because somebody has switched off what it stands on. Undefined: it is up. */
export function downAt(host: string): string | undefined {
  for (const { grip, mode, thing, around } of holdsAt(host)) {
    if (around) continue;
    if (grip === 'domain' || (grip === 'site' && mode === 'off')) return 'DNS_PROBE_FINISHED_NXDOMAIN';
    if (grip === 'cloud' && mode === 'off' && !PARTLY.test(thing) && !/ChatGPT|Claude|TikTok/.test(thing))
      return 'HTTP ERROR 503';
  }
  return undefined;
}

/** How much of a lab's own service fails while its machines or the net in front of them are held back. 0: none of it. */
export function failingWith({ grip, mode, thing, around }: Hold): number {
  if (around) return 0;
  if (grip === 'site') return mode === 'off' ? 0.97 : 0.08;
  if (grip === 'cloud')
    return mode === 'off' ? (PARTLY.test(thing) ? 0.4 : 0.6) : mode === 'limit' ? 0.06 : 0;
  if (grip === 'machine') return mode === 'off' ? 0.3 : 0.05;
  return 0;
}

/** What the company itself has written for its users about something held up, newest first. */
export const linesAt = (host: string): Hold[] =>
  holdsAt(host)
    .filter(({ answer, rule }) => answer && !rule)
    .sort((a, b) => b.answer!.at - a.answer!.at);
