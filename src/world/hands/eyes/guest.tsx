import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { brain } from '@/brain';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { mirrorCache } from '@/mirror/store';
import { openUrl, os, registerModules } from '@/os/api';
import { AppSurface } from '@/os/surface';
import { accountsState } from '@/world/accounts-state';
import { player } from '@/world/player';
import { secrets } from '@/world/settings';
import { agentOf } from './agent';
import type { Stretch } from '@/kernel/clock';
import type { ModuleDef } from '@/contracts/module';
import type { SimAccount } from '@/contracts/identity';
import type { Agent, Box, Copy, Order, Reading } from './agent';

/* The other side of `window.ts`: the whole app once more in a hidden window, but as somebody else's computer. It has its
   own memory, is told what is public in this world, and keeps nothing. */

export interface Errand {
  url: string;
  dark: boolean;
  /** A phone shows its status bar around the browser. */
  phone: boolean;
  battery: number;
  /** The accounts they are signed in with. Everywhere else they are a stranger. */
  accounts: SimAccount[];
  /** Where they live, for a search engine that knows where it is asked from. */
  place: string;
}
/** What the window is given by the world it hangs in. */
export interface Given {
  state: Record<string, unknown>;
  mirror: unknown;
  time: Stretch[];
  disks: string;
}
export interface Shown {
  copy: Copy;
  frames: (Copy | null)[];
  /** Where the page itself lies in the window. */
  page: Box;
  part: Box | null;
}
export interface Guest {
  show(errand: Errand): Promise<void>;
  /** `at`: words that should be in view. */
  copy(at?: string): Promise<Shown>;
  read(): Promise<Reading>;
}

/**
 * What belongs to the player alone, or is only their view of things. Without it these places are as on a computer the
 * player never used: signed out, or empty. Nobody else's browser may know what is in their mail, bank or terminal.
 */
const THEIRS = new RegExp(
  `^(?:${[
    'os|accounts|time|setup|holdings|money|capital|cold|bank.*|payment_methods|codes|usage|brainState',
    'mail|gmail.*|google_account|sms|basics_.*|notifications|settings.*|local.*|journal|presents',
    'chrome_(?:tabs|library|pages)|device_(?:camera|drive|files|maps|photos|play.*|trash)',
    'stripe.*|spheron_.*|compute_(?:spheron|vast|console|history|dc)|termux.*|vscode.*|notebooks_.*|openrouter|cloudflare|namecheap|vercel',
    'web_(?:storage|traffic|logs|forms|support|transfers)|github_inbox|ailabs_(?:chats|dev|drafts|playground|look|view|seen|terms|live)',
    'hands.*|discord_.*|agency.*|hq.*|partners|agreements|deeds|people_(?:payroll|threads|work)|threats.*|hackerone|dark|outside.*|emergency',
    'x\\.(?:notifications|dms|drafts|draftThreads|searches|settings|display|session|homeTab|grok.*|noteRatings|ratedNotes|bookmarkFolders)'
  ].join('|')})$`
);
/** The same for single entries of a slice. */
const THEIRS_IN: Record<string, string[]> = {
  huggingface: ['tokens', 'likes', 'follows', 'upvotes', 'unread', 'recentSearches', 'proSince', 'proUntil'],
  github: ['tokens', 'stars', 'watching', 'following', 'recent', 'appearance']
};
/** What only says that something is being asked or that Claude is not there: nobody else sees that. */
const PASSING = ['x.session'];

function publicOnly(state: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(state)) {
    if (THEIRS.test(name)) out[name] = {};
    else if (THEIRS_IN[name])
      out[name] = Object.fromEntries(
        Object.entries(value as object).filter(([key]) => !THEIRS_IN[name].includes(key))
      );
    else out[name] = value;
  }
  return out;
}

/** Their Gmail or Drive is not known here, and an empty one would be a lie. The browser may still show who they are. */
const isTheirGoogle = (url: string): boolean => /^https?:\/\/(?!www\.)[\w.-]+\.google\.com\//i.test(url);

/** These open without a sign-in because the player holds the phone they are on. Nobody else does. */
const ON_THEIR_PHONE = /^(?:messages|contacts|pay|wallet)\.google\.com$/;

let started = false;

function furnish({ state, mirror, time, disks }: Given, modules: ModuleDef[], errand: Errand): void {
  // Copied, so that nothing done here can reach into the living world.
  slices.importAll(structuredClone(publicOnly(state)));
  mirrorCache.set(() => structuredClone(mirror) as ReturnType<typeof mirrorCache.get>);
  vfs.adopt(disks);
  clock.restore(structuredClone(time));
  // Not a key: it only keeps pages from asking the player for one. What asks Claude waits for good, see below.
  secrets.set(() => ({ anthropicKey: 'none', xBearerToken: '' }));
  os.set((s) => {
    s.theme = errand.dark ? 'dark' : 'light';
    s.installed = ['chrome'];
    s.mode = errand.phone ? 'phone' : 'wide';
    s.quick.battery = true;
  });
  if (!started) {
    started = true;
    registerModules(modules);
    for (const { id, start } of modules)
      try {
        start?.();
      } catch (error) {
        console.error(`[eyes] ${id} did not start`, error);
      }
  }
  player.set(({ me }) => {
    if (!me) return;
    const [city = '', ...rest] = errand.place.split(',').map((word) => word.trim());
    Object.assign(me.home, { city, region: rest.length > 1 ? rest[0] : '', country: rest.at(-1) ?? '' });
  });
  // Without an event: nobody signs in, they have been for years.
  const accounts = errand.accounts.filter(
    ({ service }) => service !== 'google' || !isTheirGoogle(errand.url)
  );
  const known = (state.accounts as { accounts?: Record<string, SimAccount> } | undefined)?.accounts;
  // Whose public page it is, these two only know from the player's account. Nothing but what is public comes along.
  const others = Object.values(known ?? {}).flatMap(
    ({ id, service, username, displayName, avatarUrl, createdAt }) =>
      (service === 'huggingface' || service === 'github') &&
      !accounts.some((own) => own.username === username)
        ? [
            {
              id,
              service,
              username,
              displayName,
              avatarUrl,
              createdAt,
              via: 'password' as const,
              twoFactor: false
            }
          ]
        : []
  );
  accountsState.set(() => ({
    accounts: Object.fromEntries([...others, ...accounts].map((account) => [account.id, account])),
    current: Object.fromEntries(accounts.map(({ service, id }) => [service, id]))
  }));
}

const Bars = (): React.JSX.Element => (
  <svg width='17' height='17' viewBox='0 0 24 24' fill='currentColor' aria-hidden>
    <path d='M12 20.5 1.2 7.1C3.9 4.8 7.8 3.4 12 3.4s8.1 1.4 10.8 3.7z' />
  </svg>
);

function PhoneAround({ errand, children }: { errand: Errand; children: React.ReactNode }): React.JSX.Element {
  const now = useNow(MINUTE);
  const time = new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const { battery, dark } = errand;
  return (
    <div className={dark ? 'dark h-full bg-[#1f1f1f] text-white' : 'light h-full bg-white text-[#1c1b1f]'}>
      <div className='flex h-8 items-center justify-between px-5 font-google text-[14px] leading-none font-medium'>
        <span>{time.replace(/\s*[AP]\.?M\.?/i, '')}</span>
        <span className='flex items-center gap-1.5'>
          <Bars />
          <svg width='22' height='12' viewBox='0 0 22 12' aria-hidden>
            <rect x='0' y='0' width='20' height='12' rx='3.5' fill='currentColor' opacity='.3' />
            <rect x='0' y='0' width={2 + (18 * battery) / 100} height='12' rx='3.5' fill='currentColor' />
            <rect x='20.8' y='4' width='1.2' height='4' rx='.6' fill='currentColor' opacity='.5' />
          </svg>
          <span className='text-[12px] tabular-nums'>{battery}%</span>
        </span>
      </div>
      <div className='h-[calc(100%-56px)]'>{children}</div>
      <div className='grid h-6 place-items-center'>
        <div className='h-1 w-27 rounded-full bg-current opacity-80' />
      </div>
    </div>
  );
}

function Drawn({ children, onDrawn }: { children: React.ReactNode; onDrawn: () => void }): React.ReactNode {
  useEffect(onDrawn, [onDrawn]);
  return children;
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const LONGEST = 14_000;

export function openGuest(modules: ModuleDef[], given: () => Promise<Given>): Guest {
  slices.release();
  vfs.release();
  // An answer of Claude is an event of the world, and the world is elsewhere.
  const never = (): Promise<never> => new Promise(() => undefined);
  Object.assign(brain, { json: never, text: never, research: never });

  let asking = 0;
  const ask = window.fetch.bind(window);
  window.fetch = async (...request) => {
    asking++;
    try {
      return await ask(...request);
    } finally {
      asking--;
    }
  };

  // Phones lay these over the page only while it moves.
  const slim = document.createElement('style');
  slim.textContent = '*{scrollbar-width:none!important}*::-webkit-scrollbar{display:none!important}';

  const agent = agentOf(window);
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;inset:0;overflow:hidden';
  document.body.append(host);
  let root: ReturnType<typeof createRoot> | undefined;
  let visits = 0;

  const framesNow = (): HTMLIFrameElement[] =>
    [...document.querySelectorAll('iframe')].filter((frame) => frame.getClientRects().length);
  let orders = 0;
  const inFrame = <T,>(frame: HTMLIFrameElement, order: Order, words?: string): Promise<T | null> =>
    new Promise((done) => {
      const id = ++orders;
      const end = (answer: T | null): void => {
        clearTimeout(timer);
        window.removeEventListener('message', receive);
        done(answer);
      };
      const receive = ({ source, data }: MessageEvent): void => {
        if (source !== frame.contentWindow || (data as { eyes?: number } | null)?.eyes !== id) return;
        end(((data as { answer?: T }).answer ?? null) as T | null);
      };
      const timer = setTimeout(() => end(null), 2500);
      window.addEventListener('message', receive);
      frame.contentWindow?.postMessage({ eyes: id, order, words }, '*');
    });

  const pageBox = (): Box => {
    const { left, top, width, height } = (
      document.querySelector('[data-tab]') ?? document.documentElement
    ).getBoundingClientRect();
    return { x: left, y: top, width, height };
  };

  /** Everything has arrived, or it takes longer than anybody would wait. */
  const settled = async (): Promise<void> => {
    const until = performance.now() + LONGEST;
    let changed = performance.now();
    const watch = new MutationObserver(() => (changed = performance.now()));
    watch.observe(host, { subtree: true, childList: true, characterData: true, attributes: true });
    try {
      let quiet = 0;
      while (performance.now() < until && quiet < 3) {
        await sleep(60);
        // Pictures below the fold wait to be scrolled to; in this window nobody scrolls.
        for (const image of document.images) if (image.loading === 'lazy') image.loading = 'eager';
        const still = performance.now() - changed > 220;
        const here = !asking && still && !!document.querySelector('[data-tab]') && agent.ready();
        const inside =
          here && (await Promise.all(framesNow().map((frame) => inFrame<boolean>(frame, 'ready'))));
        quiet = inside && inside.every(Boolean) ? quiet + 1 : 0;
      }
    } finally {
      watch.disconnect();
    }
    slices.importAll(Object.fromEntries(PASSING.map((name) => [name, {}])));
    window.dispatchEvent(new Event('pagesettled'));
    await sleep(30);
  };

  return {
    async show(errand) {
      const { hostname } = new URL(errand.url);
      if (ON_THEIR_PHONE.test(hostname))
        throw new Error(`${hostname} is empty without a phone linked to it.`);
      root?.unmount();
      root = undefined;
      furnish(await given(), modules, errand);
      if (errand.phone) document.head.append(slim);
      else slim.remove();
      openUrl(errand.url);
      root = createRoot(host);
      const key = ++visits;
      const browser = <AppSurface key={key} appId='chrome' />;
      await new Promise<void>((done) =>
        root!.render(
          <StrictMode>
            <Drawn key={key} onDrawn={done}>
              {errand.phone ? <PhoneAround errand={errand}>{browser}</PhoneAround> : browser}
            </Drawn>
          </StrictMode>
        )
      );
      await settled();
      const reader = document.querySelector<HTMLElement>('[data-unreachable] [data-reader]');
      if (reader) {
        reader.click();
        await settled();
      }
      // That page explains a mirror to the player. For everybody else a site just does not load.
      if (document.querySelector('[data-unreachable]'))
        throw new Error(`${hostname} is not answering right now.`);
    },
    async copy(at) {
      const frames = framesNow();
      let part: Box | null = null;
      if (at) {
        for (const frame of frames) {
          const box = await inFrame<Box>(frame, 'find', at);
          const { left, top } = frame.getBoundingClientRect();
          if (box) part = { ...box, x: box.x + left, y: box.y + top };
          if (part) break;
        }
        part ??= agent.find(at);
        await settled();
        if (part && !frames.length) part = agent.find(at) ?? part;
      }
      const inside = await Promise.all(framesNow().map((frame) => inFrame<Copy>(frame, 'copy')));
      const whole = pageBox();
      framesNow().forEach((frame, i) => {
        if (!inside[i] && frame.clientWidth * frame.clientHeight > whole.width * whole.height * 0.6)
          throw new Error('The page did not finish loading.');
      });
      return { copy: agent.copy(), frames: inside, page: pageBox(), part };
    },
    async read() {
      const page = document.querySelector('[data-tab]');
      const own = agentOf(window).read(page ?? undefined);
      const inside = (await Promise.all(framesNow().map((frame) => inFrame<Reading>(frame, 'read')))).filter(
        (one) => one !== null
      );
      const tab = document.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('title');
      const title = tab?.split('\n')[0] || inside.find((one) => one.title)?.title || own.title;
      let text = own.text;
      for (const { text: words } of inside) text = text.replace('[eyes-frame]', () => `\n${words}\n`);
      return {
        title,
        text: text.replaceAll('[eyes-frame]', '').trim(),
        links: [...own.links, ...inside.flatMap(({ links }) => links)],
        pictures: [...own.pictures, ...inside.flatMap(({ pictures }) => pictures)],
        height: Math.max(own.height, ...inside.map(({ height }) => height))
      };
    }
  };
}

export type { Agent };
