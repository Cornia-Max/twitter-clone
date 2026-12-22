import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { isStuck, noted } from './attempts';
import { bridge, loadDocument, request as follow } from './browser';
import { siteUrl } from './probe';
import { productionOf } from './resolve';
import { traffic, web } from './state';
import type { Jar, LoadedDocument } from './browser';
import type { Shopper, VisitorForm } from './shim';
import type { Buyer } from '@/contracts/billing';
import type { Deployment, Purchase, SimRequest, Till, TillWay, WebService } from '@/contracts/web';
import type { Id, Ms } from '@/contracts/common';

/**
 * Somebody who came to buy goes through the player's own site until they stand in front of a payment page: presses the
 * button, fills in what is asked, follows where the code sends them. So nobody can pay on a site whose checkout does not
 * work, and what the player's code asks Stripe for is what is sold.
 */

type Request = Partial<SimRequest> & { url: string };

interface FrameMessage {
  mw: 1;
  type: string;
  id: number;
  url?: string;
  text?: string;
  labels?: string[];
  kind?: 'local' | 'session';
  key?: string | null;
  value?: string | null;
  line?: string;
  level?: string;
  request?: Request;
}

/** Where a walk through the site ended. */
export interface Walk {
  /** The payment page they were sent to. */
  reached?: string;
  /** A form on the page itself: the intent it is about to confirm, or the one that was paid. */
  intent?: string;
  paid?: boolean;
  way?: TillWay;
  /** The page they pressed the button on. */
  from: string;
  /** Offers the first page shows. */
  labels: string[];
  /** What stopped them, as it could be read in a browser. */
  problem?: string;
}

const MOST_PAGES = 7;
const PATIENCE = 25_000;
const PAYMENT_PAGE = /^https:\/\/(checkout|buy|book|donate)\.stripe\.com\//;
const CONFIRM = /^https:\/\/api\.stripe\.com\/v1\/payment_intents\/(pi_\w+)\/confirm/;

interface Browser {
  jar: Jar;
  local: Record<string, string>;
  session: Record<string, string>;
}

interface Step {
  /** Leaves for this address. */
  to?: string;
  /** Sends a form there. */
  submit?: Request;
  intent?: string;
  paid?: boolean;
  problem?: string;
  labels: string[];
  /** The script's request that was answered with a payment page. */
  asked?: Request;
}

const messageIn = (body: string): string | undefined => /"message":\s*"([^"]+)"/.exec(body)?.[1];

/** One page, until the shopper leaves it, has paid, or does not get any further. `pays`: with a card in hand. */
function onPage(page: LoadedDocument & { kind: 'page' }, browser: Browser, pays: boolean): Promise<Step> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts allow-forms');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.title = 'visitor';
    frame.style.cssText =
      'position:absolute;left:-20000px;top:0;width:1280px;height:900px;border:0;pointer-events:none';
    const labels: string[] = [];
    const failures: string[] = [];
    const abort = { aborted: false };
    let asked: Request | undefined;
    const post = (message: Record<string, unknown>): void =>
      frame.contentWindow?.postMessage({ mw: 1, ...message }, '*');
    const done = (step: Omit<Step, 'labels'>): void => {
      clearTimeout(timer);
      abort.aborted = true;
      window.removeEventListener('message', listen);
      frame.remove();
      resolve({ ...step, labels, asked });
    };
    const answer = (request: Request, message: Record<string, unknown>): void => {
      const method = (request.method ?? 'GET').toUpperCase();
      const response = message.response as { status: number; body: string } | undefined;
      if (message.type === 'failed') failures.push(`${method} ${request.url} got no answer`);
      if (response) {
        if (/checkout\.stripe\.com|"cs_(live|test)_/.test(response.body)) asked = request;
        else if (response.status >= 400)
          failures.push(`${method} ${request.url} answered ${response.status}`);
        const intent = CONFIRM.exec(request.url)?.[1];
        if (intent && response.status === 200) return done({ intent, paid: true });
        if (intent && response.status === 402)
          return done({ intent, problem: messageIn(response.body) ?? 'Your card was declined.' });
      }
      post(message);
    };
    const listen = (event: MessageEvent<FrameMessage>): void => {
      if (event.source !== frame.contentWindow || event.data?.mw !== 1) return;
      const { type, id, url, text, request, key, value, kind } = event.data;
      if (type === 'shopfront') labels.push(...(event.data.labels ?? []));
      else if ((type === 'navigate' || type === 'open') && url && /^https?:/.test(url)) done({ to: url });
      else if (type === 'submit' && request) done({ submit: request });
      else if (type === 'stuck') done({ problem: failures.at(-1) ?? (text || undefined) });
      else if (type === 'log' && event.data.level === 'error' && text) failures.push(text.split('\n')[0]);
      else if (type === 'storage' && kind) {
        const store = browser[kind];
        if (key === null || key === undefined) for (const name of Object.keys(store)) delete store[name];
        else if (value === null || value === undefined) delete store[key];
        else store[key] = value;
      } else if (type === 'cookie' && event.data.line) {
        const { hostname } = new URL(page.url);
        const [name, ...rest] = event.data.line.split(';')[0].split('=');
        if (!browser.jar.has(hostname)) browser.jar.set(hostname, new Map());
        browser.jar.get(hostname)!.set(name.trim(), rest.join('=').trim());
      } else if (type === 'fetch' && request) {
        const intent = CONFIRM.exec(request.url)?.[1];
        // Just looking: the card stays in the pocket.
        if (intent && !pays) return done({ intent });
        const reply = (message: Record<string, unknown>): void => answer(request, message);
        void bridge(id, { ...request, origin: 'visitor' }, page.url, reply, abort, browser.jar);
      }
    };
    const timer = setTimeout(() => done({ problem: failures.at(-1) ?? 'the page did not react' }), PATIENCE);
    window.addEventListener('message', listen);
    frame.srcdoc = page.srcdoc;
    document.body.append(frame);
  });
}

/** A payment link is the same for everybody; a Checkout session is made for one buyer. */
const wayTo = (url: string, asked?: Request): TillWay =>
  asked
    ? { kind: 'request', request: asked }
    : url.startsWith('https://checkout.')
      ? { kind: 'walk' }
      : { kind: 'link', url };

async function walk(start: string, person: VisitorForm, nth: number, card?: string): Promise<Walk> {
  const browser: Browser = { jar: new Map(), local: {}, session: {} };
  let next: Request = { url: start };
  let from = start;
  let first: string[] | undefined;
  for (let hop = 0; hop < MOST_PAGES; hop++) {
    const labels = first ?? [];
    const shopper: Shopper = { ...person, nth: first ? 0 : nth, card };
    const loaded = await loadDocument(next, {
      visitor: true,
      probe: true,
      shopper,
      referrer: from,
      jar: browser.jar,
      local: browser.local,
      session: browser.session
    });
    if (loaded.kind === 'redirect') {
      if (PAYMENT_PAGE.test(loaded.url))
        return { reached: loaded.url, way: { kind: 'request', request: next }, from, labels };
      next = { url: loaded.url };
      continue;
    }
    if (loaded.kind !== 'page') return { from, labels, problem: `${next.url} is not a page` };
    if (loaded.status >= 400 || !loaded.status)
      return { from, labels, problem: `${next.method ?? 'GET'} ${next.url} answered ${loaded.status}` };
    from = loaded.url;
    const step = await onPage(loaded, browser, !!card);
    first ??= step.labels;
    if (step.intent)
      return { intent: step.intent, paid: step.paid, way: { kind: 'walk', card: true }, from, labels: first };
    if (step.submit) next = step.submit;
    else if (step.to && PAYMENT_PAGE.test(step.to))
      return { reached: step.to, way: wayTo(step.to, step.asked), from, labels: first };
    else if (step.to) next = { url: step.to };
    else return { from, labels: first, problem: step.problem };
  }
  return { from, labels: first ?? [], problem: 'the way to pay never ends' };
}

/** Whether the code or its environment mentions Stripe at all. Other sites are left in peace. */
async function takesMoney({ id, volume }: Deployment): Promise<boolean> {
  if (/stripe|[ps]k_live_|price_1/i.test(JSON.stringify(web.get().deployedEnv[id] ?? {}))) return true;
  for (const entry of await vfs.tree(volume, '/'))
    if (entry.type === 'file' && entry.size < 1_000_000 && /\.(html?|[cm]?[jt]sx?)$/.test(entry.path))
      if (/stripe/i.test((await vfs.readText(volume, entry.path)) ?? '')) return true;
  return false;
}

const LOOKING: VisitorForm = { name: 'Dana Whitlock', email: 'dana.whitlock@example.com', message: '' };
const MOST_OFFERS = 4;

/** Finds out what can really be bought on the site, by going up to the till and leaving again. */
export const tills: WebService['tills'] = async (projectId) => {
  const project = web.get().projects[projectId];
  const deployment = project && productionOf(project);
  const billing = tryService('billing');
  if (!deployment || !billing?.ready() || isStuck(deployment.id) || !(await takesMoney(deployment)))
    return null;
  return noted(deployment.id, async () => {
    const home = siteUrl(project);
    const inner = traffic.get().byProject[projectId]?.facts?.paths ?? [];
    const pages = ['/', ...inner.filter((path) => /pric|plan|buy|shop|order|donat|upgrade/i.test(path))];
    const list: Till[] = [];
    let problem: string | undefined;
    for (const path of pages.slice(0, 3)) {
      let offers = 1;
      for (let nth = 0; nth < Math.min(offers, MOST_OFFERS); nth++) {
        const found = await walk(new URL(path, home).href, LOOKING, nth);
        offers = Math.max(1, found.labels.length);
        const page = billing.checkout(found.reached ?? found.intent ?? '');
        if (!page) {
          // A page without anything to press is not broken, it just sells nothing.
          if (found.problem && (found.labels.length || found.way)) problem ??= found.problem;
          continue;
        }
        if (!page.live) {
          problem ??= 'Your card was declined. Your request was in test mode, but used a non test card.';
          continue;
        }
        if (list.some((till) => till.priceId === page.priceId && till.amountCents === page.amountCents))
          continue;
        const { amountCents, interval, priceId, name } = page;
        list.push({
          label: found.labels[nth] ?? name,
          name,
          priceId,
          amountCents,
          interval,
          from: found.from,
          nth,
          way: found.way!
        });
      }
      if (list.length) break;
    }
    return { deploymentId: deployment.id, list, ...(!list.length && { problem }) };
  });
};

const personal = (text: string, buyer: Buyer): string =>
  text
    .replaceAll(LOOKING.email, buyer.email)
    .replaceAll(encodeURIComponent(LOOKING.email), encodeURIComponent(buyer.email))
    .replaceAll(LOOKING.name, buyer.name)
    .replaceAll(encodeURIComponent(LOOKING.name), encodeURIComponent(buyer.name));

/** Sends the request that led to the payment page once more, for somebody else. Undefined when that is not enough. */
async function askAgain(request: Request, from: string, buyer: Buyer): Promise<string | undefined> {
  const body = typeof request.body === 'string' ? personal(request.body, buyer) : request.body;
  const headers = { ...request.headers, origin: new URL(from).origin, referer: from };
  const url = personal(request.url, buyer);
  const answer = await ask({ ...request, url, headers, body });
  if (PAYMENT_PAGE.test(answer.url)) return answer.url;
  const link = /https:\/\/(?:checkout|buy|book|donate)\.stripe\.com\/[^\s"'\\<>]+/.exec(answer.body)?.[0];
  const id = /"(cs_(?:live|test)_\w+)"/.exec(answer.body)?.[1];
  return link ?? (id && `https://checkout.stripe.com/c/pay/${id}`);
}

async function ask(request: Request): Promise<{ url: string; body: string }> {
  try {
    const { response, url } = await follow({ ...request, origin: 'visitor' }, new Map());
    return { url, body: response.body };
  } catch {
    return { url: request.url, body: '' };
  }
}

const textOf = (html: string): string =>
  new DOMParser()
    .parseFromString(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ''), 'text/html')
    .body.innerText.replace(/\s+/g, ' ')
    .trim()
    .slice(0, 700);

/** One person buys at a till that was found before. */
export async function buyAt(projectId: Id, till: Till, buyer: Buyer, at: Ms): Promise<Purchase | null> {
  const project = web.get().projects[projectId];
  const deployment = project && productionOf(project);
  const billing = tryService('billing');
  if (!deployment || !billing?.ready()) return null;
  const { way } = till;
  const person: VisitorForm = { name: buyer.name, email: buyer.email, message: '' };
  let address = way.kind === 'link' ? way.url : undefined;
  if (way.kind === 'request') address = await askAgain(way.request, till.from, buyer);
  if (!address) {
    if (isStuck(deployment.id)) return null;
    const card = way.kind === 'walk' && way.card ? billing.cardOf(buyer) : undefined;
    const gone = await noted(deployment.id, () => walk(till.from, person, till.nth, card));
    if (gone.intent)
      return gone.paid
        ? {
            intent: gone.intent,
            amountCents: billing.checkout(gone.intent)?.amountCents ?? till.amountCents
          }
        : {
            intent: gone.intent,
            amountCents: 0,
            problem: gone.problem ?? 'the card was declined',
            fault: 'card'
          };
    if (!gone.reached)
      return { amountCents: 0, problem: gone.problem ?? 'nothing happens after the button', fault: 'site' };
    address = gone.reached;
  }
  const paid = billing.pay(address, buyer, at);
  if (!paid.ok) return { amountCents: 0, problem: paid.message, fault: paid.declined ? 'card' : 'site' };
  // Their browser goes back to the site, where the player's code may do something for them.
  const back = paid.returnUrl && !PAYMENT_PAGE.test(paid.returnUrl) ? paid.returnUrl : undefined;
  const after = back && textOf((await ask({ url: back })).body);
  return { amountCents: paid.amountCents, ...(after && { after }) };
}
