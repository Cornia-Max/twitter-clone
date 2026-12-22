import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { isStuck, noted } from './attempts';
import { bridge, loadDocument } from './browser';
import { isText, mimeOf } from './files';
import { logRuntime } from './logs';
import { productionOf, siteHost } from './resolve';
import { web } from './state';
import type { Sight } from '@/brain';
import type { PageMeasure, VisitorForm } from './shim';
import type { SiteFacts } from './state';
import type { Deployment, HostingProject, SimRequest } from '@/contracts/web';
import type { BillingProduct } from '@/contracts/billing';

/** Opens the player's site out of sight, the way a visitor's browser would, and reports what is really there. */

interface Visit {
  page: PageMeasure | null;
  picture?: Sight;
  errors: string[];
  /** Requests the page's scripts made, with the status they got. */
  requests: { method: string; url: string; status: number }[];
  /** Where the page wanted to go when it was used. */
  went?: string;
}

interface FrameMessage {
  mw: 1;
  type: string;
  id: number;
  level?: string;
  text?: string;
  url?: string;
  page?: PageMeasure;
  request?: Partial<SimRequest> & { url: string };
}

const TIMEOUT = 15_000;
/** Whoever tries something waits for its answer, and models think. */
const PATIENCE = 60_000;

const HUNG = 'The page stopped responding';

interface Errand {
  form?: VisitorForm;
  /** Also take a picture of what is in view. */
  see?: boolean;
  /** What to type into the thing the page is for. */
  trial?: string;
}

const visit = (deployment: Deployment, url: string, errand: Errand = {}): Promise<Visit> =>
  isStuck(deployment.id)
    ? Promise.resolve({ page: null, errors: [HUNG], requests: [] })
    : noted(deployment.id, () => open(url, errand));

/** One look at a page without anybody watching: what it shows and what went wrong. */
export const peek = (deployment: Deployment, url: string): Promise<Visit> => visit(deployment, url);

async function open(url: string, { form, see, trial }: Errand): Promise<Visit> {
  const errors: string[] = [];
  const requests: Visit['requests'] = [];
  // Somebody who uses the page is a visitor. Everything else is only a look.
  const quiet = !form && trial === undefined;
  let loaded = await loadDocument(
    { url, quiet },
    { visitor: true, probe: true, form, trial, onProblem: (text) => errors.push(text) }
  );
  for (let hops = 1; loaded.kind === 'redirect'; hops++)
    loaded = await loadDocument(
      { url: loaded.url, quiet },
      { visitor: true, probe: true, form, trial, hops, onProblem: (text) => errors.push(text) }
    );
  if (loaded.kind !== 'page') return { page: null, errors, requests };
  if (loaded.failure) return { page: null, errors: [`${loaded.url} ${loaded.failure}`], requests };
  if (loaded.status >= 400) errors.push(`GET ${loaded.url} ${loaded.status}`);
  const address = loaded.url;
  const eyes = see ? await import('./picture') : null;
  const srcdoc = eyes ? eyes.withEyes(loaded.srcdoc) : loaded.srcdoc;

  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts allow-forms');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.title = 'visitor';
    // Has a real size so that layout and visibility can be measured.
    frame.style.cssText =
      'position:absolute;left:-20000px;top:0;width:1280px;height:900px;border:0;pointer-events:none';
    const post = (message: Record<string, unknown>): void =>
      frame.contentWindow?.postMessage({ mw: 1, ...message }, '*');
    const abort = { aborted: false };
    const done = async (page: PageMeasure | null, went?: string): Promise<void> => {
      clearTimeout(timer);
      const picture = page && (await eyes?.pictureOf(frame));
      abort.aborted = true;
      window.removeEventListener('message', listen);
      frame.remove();
      resolve({ page, errors, requests, ...(picture && { picture }), ...(went && { went }) });
    };
    const track =
      (method: string, target: string) =>
      (message: Record<string, unknown>): void => {
        if (message.type === 'head')
          requests.push({ method, url: target, status: (message.response as { status: number }).status });
        if (message.type === 'failed') requests.push({ method, url: target, status: 0 });
        post(message);
      };
    const listen = (event: MessageEvent<FrameMessage>): void => {
      if (event.source !== frame.contentWindow || event.data?.mw !== 1) return;
      const message = event.data;
      if (message.type === 'log' && message.level === 'error' && message.text)
        errors.push(message.text.split('\n')[0]);
      else if (message.type === 'measured') void done(message.page ?? null);
      else if (message.type === 'navigate' && trial !== undefined) void done(null, message.url);
      else if ((message.type === 'fetch' || message.type === 'submit') && message.request) {
        const { request } = message;
        const method = (request.method ?? 'GET').toUpperCase();
        void bridge(
          message.id ?? 0,
          { ...request, origin: 'visitor', quiet },
          address,
          track(method, request.url),
          abort
        );
      }
    };
    const timer = setTimeout(() => void done(null), trial === undefined ? TIMEOUT : PATIENCE);
    window.addEventListener('message', listen);
    frame.srcdoc = srcdoc;
    document.body.append(frame);
  });
}

export const siteUrl = (project: HostingProject): string => `https://${siteHost(project)}/`;

async function sourceText(volume: string, root: string): Promise<string> {
  let text = '';
  for (const entry of await vfs.tree(volume, root))
    if (
      entry.type === 'file' &&
      isText(mimeOf(entry.path)) &&
      entry.size < 2_000_000 &&
      text.length < 6_000_000
    )
      text += `\n${await vfs.readText(volume, entry.path)}`;
  return text;
}

/** Another design is another page, even with the same words. */
async function styleOf(volume: string): Promise<string> {
  const sheets = (await vfs.tree(volume, '/')).filter(
    ({ type, path }) => type === 'file' && /\.css$/.test(path)
  );
  return (await Promise.all(sheets.map(({ path }) => vfs.readText(volume, path)))).join('\n');
}

/** Which of the player's own prices the site sells: by payment link, or by price id in code or environment. */
function pricesIn(text: string): string[] {
  const billing = tryService('billing');
  if (!billing?.ready()) return [];
  const links = billing
    .paymentLinks()
    .filter(({ url, active }) => active && text.includes(url.replace(/^https:\/\//, '')));
  const byId = billing
    .products()
    .filter(({ active }) => active)
    .flatMap(({ prices }: BillingProduct) => prices)
    .filter(
      ({ id, interval, soldAt }) =>
        interval !== 'metered' && (text.includes(id) || soldAt?.some((site) => text.includes(site)))
    );
  return [...new Set([...links.map(({ priceId }) => priceId), ...byId.map(({ id }) => id)])];
}

export async function inspect(
  project: HostingProject
): Promise<{ facts: SiteFacts; picture?: Sight } | null> {
  const deployment = productionOf(project);
  if (!deployment) return null;
  const home = siteUrl(project);
  const { host } = new URL(home);
  const first = await visit(deployment, home, { see: true });
  const inner = (first.page?.links ?? [])
    .map((link) => new URL(link))
    .filter(
      (link) =>
        link.host === host &&
        link.pathname !== '/' &&
        !/\.\w{2,5}$/.test(link.pathname.replace(/\.html$/, ''))
    )
    .map(({ pathname }) => pathname);
  const paths = ['/', ...new Set(inner)].slice(0, 12);
  const second = paths.find((path) => /pric|plan|sign|start|contact|buy|order/i.test(path));
  const next = second ? await visit(deployment, new URL(second, home).href) : null;
  const pages = [first.page, next?.page].filter((page) => !!page);
  const forms = pages.flatMap(({ forms: list }) => list);
  const isMail = ({ type, name }: { type: string; name: string }): boolean =>
    type === 'email' || /e-?mail/i.test(name);
  const contact = forms.filter((form) => form.fields.some(isMail)).flatMap((form) => form.fields);
  const text = await sourceText(deployment.volume, project.provider ? project.root : '/');
  const env = Object.values(web.get().deployedEnv[deployment.id] ?? {}).join('\n');
  const { page } = first;
  const tool = first.page?.tool ?? next?.page?.tool;
  const errors = [...new Set([...first.errors, ...(next?.errors ?? [])])].slice(0, 6);
  const words = pages.reduce((sum, p) => sum + p.text.split(/\s+/).filter(Boolean).length, 0);
  const priceIds = pricesIn(`${text}\n${env}\n${host}`);
  const digest = page
    ? [
        `Address: ${host}`,
        `Title: ${page.title || '(none)'}`,
        page.description && `Meta description: ${page.description}`,
        `Layout: font ${page.fontFamily.slice(0, 80)}, text ${page.color} on ${page.background}, ${page.images} images (${page.brokenImages} broken), ${page.stylesheets} stylesheets, ${page.viewport ? 'mobile viewport set' : 'no mobile viewport'}${page.overflow ? ', content overflows sideways' : ''}`,
        `Buttons: ${page.buttons.join(' | ') || 'none'}`,
        `Forms: ${forms.map((f) => `[${f.fields.map(({ name, type }) => name || type).join(', ')}]`).join(' ') || 'none'}`,
        `Inner pages: ${paths.slice(1).join(' ') || 'none'}`,
        errors.length ? `Errors visitors run into: ${errors.join(' ; ').slice(0, 600)}` : 'No errors.',
        `Text of the front page:\n${page.text.slice(0, 2600)}`,
        next?.page ? `Text of ${second}:\n${next.page.text.slice(0, 1400)}` : ''
      ]
        .filter(Boolean)
        .join('\n')
    : `Address: ${host}\n${errors.includes(HUNG) ? HUNG : 'The page shows nothing'}.`;
  const facts: SiteFacts = {
    deploymentId: deployment.id,
    fingerprint: hash(digest + priceIds.join() + (await styleOf(deployment.volume))).toString(36),
    title: page?.title || project.name,
    words,
    paths,
    emails: [
      ...new Set(
        [
          ...text.matchAll(/mailto:([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g),
          ...pages.flatMap((p) => [...p.text.matchAll(/([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g)])
        ].map(([, email]) => email.toLowerCase())
      )
    ].slice(0, 5),
    priceIds,
    canSignUp: contact.length > 0,
    hasMessageField: contact.some(({ type }) => type === 'textarea'),
    ...(tool && { tool: { ...tool, path: first.page?.tool ? '/' : second! } }),
    errors,
    digest
  };
  return { facts, ...(first.picture && { picture: first.picture }) };
}

/** Somebody writes into the comment form a page has. Returns null when it worked, or what went wrong. */
export async function writeComment(
  project: HostingProject,
  url: string,
  form: Omit<VisitorForm, 'comment'>
): Promise<string | null> {
  const deployment = productionOf(project);
  if (!deployment) return null;
  const { page, requests, errors } = await visit(deployment, url, {
    form: { ...form, comment: true }
  });
  if (!page?.submitted) return 'the comment form could not be submitted';
  const failed = requests.find(({ method, status }) => method !== 'GET' && (status === 0 || status >= 400));
  if (failed) return `${failed.method} ${failed.url} answered ${failed.status || 'nothing'}`;
  return errors.find((text) => /^Uncaught/.test(text)) ?? null;
}

/**
 * One visitor fills in the site's own form and presses its button, so the player's code really receives it. Returns
 * null when it worked, or what went wrong.
 */
export async function fillInForm(
  project: HostingProject,
  facts: SiteFacts,
  form: VisitorForm
): Promise<string | null> {
  const deployment = productionOf(project);
  if (!deployment) return null;
  const home = siteUrl(project);
  const candidates = [
    '/',
    ...facts.paths.filter((path) => /sign|start|contact|order|join|wait|pric/i.test(path))
  ].slice(0, 3);
  for (const path of candidates) {
    const { page, requests, errors } = await visit(deployment, new URL(path, home).href, { form });
    if (!page?.submitted) continue;
    const sent = requests.filter(({ method }) => method !== 'GET');
    const failed = sent.find(({ status }) => status === 0 || status >= 400);
    const problem = failed
      ? `${failed.method} ${failed.url} answered ${failed.status || 'nothing'}`
      : errors.find((text) => /^Uncaught/.test(text));
    if (problem)
      logRuntime(project.id, {
        level: 'error',
        source: 'browser',
        path,
        message: `${problem} (visitor at ${new Date(clock.now()).toISOString()})`,
        deploymentId: deployment.id
      });
    return problem ?? null;
  }
  return 'no form with an email field could be submitted';
}

/** One visitor uses what the page is for. Null when that could not be found any more. */
export async function tryTool(
  project: HostingProject,
  path: string,
  typed: string
): Promise<{ saw: string; ok: boolean } | null> {
  const deployment = productionOf(project);
  if (!deployment) return null;
  const { href, host } = new URL(path, siteUrl(project));
  const { page, requests, errors, went } = await visit(deployment, href, { trial: typed });
  if (went) {
    const there = new URL(went);
    if (there.host !== host) return { ok: true, saw: `It led to ${there.host}.` };
    const next = await visit(deployment, went);
    return next.page
      ? { ok: !next.errors.length, saw: `It opened ${there.pathname}: "${next.page.text.slice(0, 900)}"` }
      : { ok: false, saw: `It opened ${there.pathname}, which shows nothing.` };
  }
  if (page && !page.submitted) return null;
  const failed = requests.find(({ status }) => status === 0 || status >= 400);
  const broken = failed
    ? `${failed.method} ${new URL(failed.url, href).pathname} answered ${failed.status || 'nothing'}`
    : errors.find((text) => /^Uncaught/.test(text));
  const shown = page?.appeared
    ? `It showed: "${page.appeared.slice(0, 900)}"`
    : 'Nothing happened on the page.';
  return { ok: !broken && !!page?.appeared, saw: broken ? `${shown} (${broken})` : shown };
}
