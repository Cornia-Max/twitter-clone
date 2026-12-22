import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { getActor } from '@/world/actors';
import { overlap } from '@/world/journal';
import { ownerOf, siteOf } from '@/world/sites';
import { publish } from './read';
import { homeOf, isOurs, ownerOfSite } from './subjects';
import { watch } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { PageEdit, SiteChange, SitePage } from '@/contracts/sites';
import type { Deployment, HostingProject } from '@/contracts/web';

/* What stood on a page and what stands there now. */

const MOST = 3600;
const tidy = (text: string): string =>
  text
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
    .slice(0, MOST);

/** The words of the front page, and of the prices where it leads there, out of what a visitor's browser reports. */
export function wordsOf(digest: string): string {
  const [head, ...rest] = digest.split(/^Text of [^\n]*:\n/m);
  const title = /^Title: (?!\(none\))(.+)$/m.exec(head)?.[1] ?? '';
  return tidy([title, ...rest].join('\n'));
}

/** What a visitor runs into when the page is not usable at all. */
export function failureIn(digest: string): string | null {
  const status = /GET \S+ ([45]\d\d)\b/.exec(digest)?.[1];
  if (status) return `every visitor gets an error ${status}`;
  if (/^The page (shows nothing|stopped responding)/m.test(digest)) return 'the page stays blank';
  return null;
}

function plain(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const element of doc.querySelectorAll('script,style,noscript,template,svg')) element.remove();
  for (const block of doc.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,tr,div,section,br')) block.append('\n');
  return tidy(`${doc.title}\n${doc.body.textContent ?? ''}`);
}

/** Terms, prices and other pages that are plain files. */
async function innerPages(
  { root, provider }: HostingProject,
  { volume }: Deployment
): Promise<{ path: string; text: string }[]> {
  const base = provider ? root.replace(/\/$/, '') : '';
  const files = (await vfs.tree(volume, base || '/')).filter(
    ({ type, path, size }) =>
      type === 'file' &&
      /\.html?$/i.test(path) &&
      !/(^|\/)(index|404|500)\.html?$/i.test(path) &&
      size < 400_000
  );
  return Promise.all(
    files.slice(0, 6).map(async ({ path }) => ({
      path: path.slice(base.length).replace(/^(?!\/)/, '/'),
      text: plain((await vfs.readText(volume, path)) || '')
    }))
  );
}

const isTerms = (path: string): boolean => /terms|privacy|policy|legal|tos\b|agb|refund|imprint/i.test(path);

/** Keeps the version somebody could have saved, and hands in what is new. */
function turnPage(input: { by: Id; name: string; host: string; path: string; text: string; at: Ms }): void {
  const { by, name, host, path, text, at } = input;
  const key = `${host}${path}`;
  const last = watch.get().pages[key]?.versions.at(-1);
  if (last?.text === text || !text) return;
  watch.set((s) => {
    const page = (s.pages[key] ??= { by, versions: [] });
    page.by = by;
    page.versions = [...page.versions, { at, text }].slice(-5);
  });
  publish({
    by,
    name,
    place: isTerms(path) ? 'terms' : 'site',
    where: path === '/' ? host : `${host}${path}`,
    url: `https://${host}${path === '/' ? '' : path}`,
    at,
    text,
    ...(last && { before: last.text, beforeAt: last.at })
  });
}

/** Opens a site of the player the way anybody would and keeps what it says. */
export async function visitOwn(project: HostingProject, deployment: Deployment): Promise<void> {
  const host = homeOf(project);
  const digest = await tryService('web')?.read(`https://${host}/`);
  if (!digest) return;
  const failure = failureIn(digest);
  if (!!failure !== !!watch.get().broken[host])
    watch.set((s) => {
      if (failure) s.broken[host] = { at: deployment.readyAt ?? clock.now(), what: failure };
      else delete s.broken[host];
    });
  if (failure) return;
  const text = wordsOf(digest);
  const at = deployment.readyAt ?? clock.now();
  const owner = ownerOfSite(host, text);
  turnPage({ ...owner, host, path: '/', text, at });
  for (const page of await innerPages(project, deployment)) turnPage({ ...owner, host, at, ...page });
}

/* ------------------------------------------------- pages of companies -------------------------------------------- */

const stripped = (html: string): string =>
  /[<&]/.test(html) ? plain(html).replace(/^\n+/, '') : html.trim();

/** The words an edit took away and the words it put there. */
export function wordsOfEdits(edits: PageEdit[]): { was: string; now: string } {
  const was: string[] = [];
  const now: string[] = [];
  const read = ({ op, was: before = '', value }: Omit<PageEdit, 'inside'>): void => {
    if (op === 'style' || op === 'link' || op === 'image') return;
    if (before.trim() && op !== 'copy' && op !== 'bar' && op !== 'before' && op !== 'after')
      was.push(before.trim());
    const text = stripped(value);
    if (text) now.push(text);
  };
  for (const edit of edits) {
    read(edit);
    edit.inside?.forEach(read);
  }
  return { was: tidy(was.join('\n')), now: tidy(now.join('\n')) };
}

/** Rounds about companies the player has nothing to do with, a day. */
const OTHERS = 4;
const TOUCHY =
  /[$€£¥]|\d+ ?%|\b(price|pricing|cost|free|plan|terms|policy|privacy|refund|guarantee|never|always)\b/i;

function mayFollow(by: Id, text: string): boolean {
  if (isOurs(by)) return true;
  const now = clock.now();
  if (!TOUCHY.test(text) || watch.get().others.filter((at) => Math.abs(now - at) < DAY).length >= OTHERS)
    return false;
  watch.set((s) => void s.others.push(now));
  return true;
}

export function companyChanged(host: string, { edits, path, at, byId, summary }: SiteChange): void {
  const by = ownerOf(host)?.id ?? byId;
  const { was, now } = wordsOfEdits(edits);
  if (!was && !now) return;
  if (!mayFollow(by, `${was} ${now}`)) return;
  publish({
    by,
    name: getActor(by)?.name ?? host,
    place: isTerms(path) ? 'terms' : 'site',
    where: host,
    url: `https://${host}${path === '/' || path === '*' ? '' : path}`,
    at,
    text: now || `(taken off the page: ${summary})`,
    before: was || '(nothing about it)'
  });
}

/** Where companies keep their rules, most common first. */
const RULES: [RegExp, string[]][] = [
  [/usage|acceptable|weapon|prohibit|aup/i, ['/legal/aup', '/policies/usage-policies', '/acceptable-use']],
  [/privacy|personal data/i, ['/legal/privacy', '/policies/privacy-policy', '/privacy']],
  [/./, ['/legal/consumer-terms', '/policies/terms-of-use', '/terms']]
];

/** The sentences of the real rules that a change is about, so that people can hold the two next to each other. */
async function rulesBefore(host: string, notice: string): Promise<string> {
  // Every sentence of a policy speaks of the policy: that is no match.
  const plainer = (words: string): string =>
    words.replace(
      /\b(usage polic(y|ies)|terms( of (use|service))?|privacy policy|products?|services?|claude|update[ds]?|changes?)\b/gi,
      ' '
    );
  const text = plainer(notice);
  const paths = RULES.find(([topic]) => topic.test(notice))?.[1] ?? [];
  for (const path of paths) {
    const page = await mirror.article(`https://www.${host.replace(/^www\./, '')}${path}`);
    const sentences =
      page?.text.split(/(?<=[.;:])\s+|\n+/).filter((s) => s.length > 25 && s.length < 500) ?? [];
    const near = sentences
      .map((sentence) => ({ sentence, score: overlap(plainer(sentence), text) }))
      .filter(({ score }) => score >= 0.45)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
    if (near.length) return near.map(({ sentence }) => sentence.trim()).join('\n');
  }
  return '';
}

const TURNS =
  /\b(instead of|no longer|until now|from today|used to|previously|up from|down from|moving (to|from)|chang(es?|ing) (to|from)|discontinu\w*|retir\w*|end(s|ing) (of|on)|remov\w*)\b/i;

export async function companyAnnounced(host: string, page: SitePage): Promise<void> {
  const { byId, title, body, url, publishedAt, kind } = page;
  const by = ownerOf(host)?.id ?? byId;
  const text = tidy(`${title}\n${body.replace(/[#*_`>]/g, '')}`);
  if (!mayFollow(by, text)) return;
  const legal = kind === 'legal' || isTerms(url);
  const before = legal && isOurs(by) ? await rulesBefore(siteOf(by) ?? host, text) : '';
  publish({
    by,
    name: getActor(by)?.name ?? host,
    place: legal ? 'terms' : 'site',
    where: host,
    url,
    at: publishedAt,
    text,
    // "It costs $25 instead of $20": the page itself says what it was like before.
    ...((legal || TURNS.test(text)) && {
      before: before
        ? `(from the rules as they were)\n${before}`
        : '(only what the notice itself says about it)'
    })
  });
}
