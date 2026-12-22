import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { isStuck, noted } from './attempts';
import { bridge, loadDocument } from './browser';
import { isText, mimeOf } from './files';
import { logRuntime } from './logs';
import { productionOf } from './resolve';
import { web } from './state';
import type { PageMeasure, VisitorForm } from './shim';
import type { SiteFacts } from './state';
import type { Deployment, HostingProject, SimRequest } from '@/contracts/web';
import type { BillingProduct } from '@/contracts/billing';

/** Opens the player's site out of sight, the way a visitor's browser would, and reports what is really there. */

interface Visit {
  page: PageMeasure | null;
  errors: string[];
  /** Requests the page's scripts made, with the status they got. */
  requests: { method: string; url: string; status: number }[];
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

const HUNG = 'The page stopped responding';

const visit = (deployment: Deployment, url: string, form?: VisitorForm): Promise<Visit> =>
  isStuck(deployment.id)
    ? Promise.resolve({ page: null, errors: [HUNG], requests: [] })
    : noted(deployment.id, () => open(url, form));

/** One look at a page without anybody watching: what it shows and what went wrong. */
export const peek = (deployment: Deployment, url: string): Promise<Visit> => visit(deployment, url);

async function open(url: string, form?: VisitorForm): Promise<Visit> {
  const errors: string[] = [];
  const requests: Visit['requests'] = [];
  let loaded = await loadDocument(
    { url },
    { visitor: true, probe: true, form, onProblem: (text) => errors.push(text) }
  );
  for (let hop = 0; loaded.kind === 'redirect' && hop < 5; hop++)
    loaded = await loadDocument(
      { url: loaded.url },
      { visitor: true, probe: true, form, onProblem: (text) => errors.push(text) }
    );
  if (loaded.kind !== 'page') return { page: null, errors, requests };
  if (loaded.status >= 400 || !loaded.status) errors.push(`GET ${loaded.url} ${loaded.status}`);
  const address = loaded.url;
  const { srcdoc } = loaded;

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
    const done = (page: PageMeasure | null): void => {
      clearTimeout(timer);
      abort.aborted = true;
      window.removeEventListener('message', listen);
      frame.remove();
      resolve({ page, errors, requests });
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
      else if (message.type === 'measured') done(message.page ?? null);
      else if ((message.type === 'fetch' || message.type === 'submit') && message.request) {
        const { request } = message;
        const method = (request.method ?? 'GET').toUpperCase();
        void bridge(
          message.id ?? 0,
          { ...request, origin: 'visitor' },
          address,
          track(method, request.url),
          abort
        );
      }
    };
    const timer = setTimeout(() => done(null), TIMEOUT);
    window.addEventListener('message', listen);
    frame.srcdoc = srcdoc;
    document.body.append(frame);
  });
}

/** The address visitors use: the first custom domain that works, else the *.vercel.app one. */
export function siteUrl(project: HostingProject): string {
  const domain = project.domains.find(({ verified, redirect }) => verified && !redirect);
  return `https://${domain?.name ?? project.defaultHost}/`;
}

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
    .filter(({ id, interval }) => interval !== 'metered' && text.includes(id));
  return [...new Set([...links.map(({ priceId }) => priceId), ...byId.map(({ id }) => id)])];
}

export async function inspect(project: HostingProject): Promise<SiteFacts | null> {
  const deployment = productionOf(project);
  if (!deployment) return null;
  const home = siteUrl(project);
  const { host } = new URL(home);
  const first = await visit(deployment, home);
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
  const fields = forms.flatMap((form) => form.fields);
  const text = await sourceText(deployment.volume, project.provider ? project.root : '/');
  const env = Object.values(web.get().deployedEnv[deployment.id] ?? {}).join('\n');
  const { page } = first;
  const errors = [...new Set([...first.errors, ...(next?.errors ?? [])])].slice(0, 6);
  const words = pages.reduce((sum, p) => sum + p.text.split(/\s+/).filter(Boolean).length, 0);
  const priceIds = pricesIn(`${text}\n${env}`);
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
  return {
    deploymentId: deployment.id,
    fingerprint: hash(digest + priceIds.join()).toString(36),
    title: page?.title || project.name,
    words,
    paths,
    emails: [
      ...new Set(
        [...text.matchAll(/mailto:([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g)].map(([, email]) => email.toLowerCase())
      )
    ].slice(0, 5),
    priceIds,
    canSignUp: fields.some(({ type, name }) => type === 'email' || /e-?mail/i.test(name)),
    hasMessageField: fields.some(({ type }) => type === 'textarea'),
    errors,
    digest
  };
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
    const { page, requests, errors } = await visit(deployment, new URL(path, home).href, form);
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
