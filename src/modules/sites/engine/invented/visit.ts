import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { getActor, rememberActor } from '@/world/actors';
import { sendEmail } from '@/world/comms';
import { inHomeTime } from '@/world/brief';
import { inventedOwner, inventedSite, inventedWeb, pageAt, placeOf } from '@/world/sites';
import { isStaff, mailOf, publicFacts } from './facts';
import { documentOf, elsewhere, escapeHtml } from './shell';
import { typefaces } from './typefaces';
import { writeHome, writePage } from './write';
import type { OnDraft } from './write';
import type { Shell, Written } from './shell';
import type { Actor } from '@/contracts/actors';
import type { InventedPage, InventedSite, PageDraft, SitePage } from '@/contracts/sites';

const VOLUME = 'invented_web';
const MOST_FACTS = 40;

interface Leaf {
  title: string;
  css: string;
  main: string;
}

const shellFile = (host: string): string => `/${host}/site.json`;
const pageFile = (host: string, path: string): string => `/${host}/pages/${encodeURIComponent(path)}.json`;

async function read<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await vfs.readText(VOLUME, path)) as T;
  } catch {
    return null;
  }
}

/** The organisation behind an address of which only a member of staff was known until now. */
function organisationAt(host: string, name: string, about: string): Actor {
  return (
    getActor(`org:${host}`) ??
    rememberActor({
      id: `org:${host}`,
      kind: 'org',
      name,
      real: false,
      simulatable: true,
      handles: { email: `hello@${host}` },
      website: `https://${host}`,
      headline: about || undefined,
      interests: [],
      voice: 'like its website',
      traits: {
        warmth: 0.5,
        skepticism: 0.5,
        humor: 0.3,
        generosity: 0.3,
        techSavvy: 0.6,
        temper: 0.35,
        activity: 0.5
      },
      reach: 300,
      relation: { sentiment: 0, familiarity: 0, notes: [] }
    })
  );
}

const leafOf = ({ title, css, main }: Written): Leaf => ({ title, css, main });

/** The first sentences a page says, for search results. */
const excerptOf = (main: string): string =>
  [...new DOMParser().parseFromString(main, 'text/html').querySelectorAll('p, li, td')]
    .map((part) => part.textContent?.replace(/\s+/g, ' ').trim() ?? '')
    .filter((text) => text.length > 25)
    .join(' ')
    .slice(0, 600);

async function keep(host: string, path: string, leaf: Leaf, said: string[], missing = false): Promise<void> {
  await vfs.write(VOLUME, pageFile(host, path), JSON.stringify(leaf));
  inventedWeb.set((s) => {
    const site = s.items[host];
    if (!site) return;
    site.pages[path] = {
      title: leaf.title,
      at: clock.now(),
      excerpt: excerptOf(leaf.main),
      ...(missing && { missing: true })
    };
    if (!missing) site.facts = [...new Set([...site.facts, ...said])].slice(0, MOST_FACTS);
  });
}

async function found(host: string, owner: Actor, onDraft?: OnDraft): Promise<{ shell: Shell; home: Leaf }> {
  const written = await writeHome(host, publicFacts(owner, host), onDraft);
  const { colophon } = written;
  const own = isStaff(owner, host);
  const name = colophon.name || (own ? host : owner.name);
  const master = own ? organisationAt(host, name, colophon.about) : owner;
  const shell: Shell = {
    css: written.css,
    fonts: await typefaces(written.css),
    header: written.header,
    footer: written.footer,
    bodyClass: written.bodyClass,
    icon: written.icon,
    themeColor: written.themeColor
  };
  const home = { ...leafOf(written), css: '' };
  await vfs.write(VOLUME, shellFile(host), JSON.stringify(shell));
  const site: InventedSite = {
    host,
    ownerId: master.id,
    createdAt: clock.now(),
    name,
    facts: inventedWeb.get().said?.[host] ?? [],
    pages: {},
    themeColor: shell.themeColor
  };
  inventedWeb.set((s) => void (s.items[host] = site));
  await keep(host, '/', home, colophon.facts);
  // Their mark is their mark everywhere: in the browser tab, on X and in a mail.
  if (written.icon && !master.avatarUrl && master.kind !== 'persona')
    rememberActor({ ...getActor(master.id)!, avatarUrl: written.icon });
  return { shell, home };
}

/** Words of the links on the pages written so far that lead to a path. */
async function linksTo(site: InventedSite, shell: Shell, path: string): Promise<string[]> {
  const leaves = await Promise.all(
    Object.entries(site.pages)
      .filter(([, { missing }]) => !missing)
      .slice(-30)
      .map(([known]) => read<Leaf>(pageFile(site.host, known)))
  );
  const words = new Set<string>();
  for (const html of [shell.header, shell.footer, ...leaves.map((leaf) => leaf?.main ?? '')]) {
    const page = new DOMParser().parseFromString(html, 'text/html');
    for (const link of page.querySelectorAll('a[href]')) {
      const href = link.getAttribute('href') ?? '';
      if (/^(#|mailto:|tel:)/i.test(href)) continue;
      const target = placeOf(
        /^https?:/i.test(href) ? href : `https://${site.host}/${href.replace(/^\.?\//, '')}`
      );
      if (target.host === site.host && target.path === path)
        words.add(link.textContent?.replace(/\s+/g, ' ').trim().slice(0, 100) || path);
    }
  }
  return [...words].slice(0, 5);
}

const HOSTING: Shell = {
  css: `body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f5f7;color:#30343a;font:16px/1.5 Arial,Helvetica,sans-serif}
main{max-width:560px;padding:32px 24px;text-align:center}h1{margin:0 0 12px;font-size:30px;line-height:1.2}p{margin:0 0 12px;color:#5b616a}`,
  fonts: '',
  header: '',
  footer: '',
  bodyClass: ''
};

/** What the hosting company shows in the place of a page it switched off. Nothing of the site is left on it. */
function notice({ title, body }: SitePage, address: string): InventedPage {
  const main = `<main><h1>${escapeHtml(title)}</h1>${body
    .split(/\n{2,}/)
    .map((part) => `<p>${escapeHtml(part)}</p>`)
    .join('')}</main>`;
  return {
    url: address,
    title,
    html: documentOf(HOSTING, { url: address, title, css: '', main }),
    main,
    footer: '',
    css: '',
    status: 'missing'
  };
}

/** Who is looking at an address while its page is being written. */
const watching = new Map<string, Set<(draft: PageDraft) => void>>();
const starts = new Map<string, string>();

function show(address: string, shell: Shell, written: Written): void {
  const { title, css, main } = written;
  const html =
    starts.get(address) ?? documentOf({ ...shell, footer: '' }, { url: address, title, css, main });
  starts.set(address, html);
  for (const watcher of watching.get(address) ?? []) watcher({ html, main, footer: '', css });
}

const hashOf = (url: string): string | undefined => /#[^#]+$/.exec(url)?.[0];

async function open(url: string): Promise<InventedPage | null> {
  const { host, path } = placeOf(url);
  const owner = inventedOwner(host);
  if (!owner) return null;
  const published = pageAt(url);
  if (published?.kind === 'notice') return notice(published, `https://${host}${path}`);
  const address = `https://${host}${path}`;
  let site = inventedSite(host);
  let shell = site && (await read<Shell>(shellFile(host)));
  if (!site || !shell) {
    let first: Shell | undefined;
    // Somebody who came for another page would be shown the wrong one.
    const showHome: OnDraft = (written) => {
      if (!written.header || path !== '/') return;
      first ??= { ...written, fonts: '', footer: '' };
      show(address, first, written);
    };
    ({ shell } = await found(host, owner, showHome));
    site = inventedSite(host)!;
  }
  let leaf = site.pages[path] && (await read<Leaf>(pageFile(host, path)));
  if (!leaf) {
    const home = await read<Leaf>(pageFile(host, '/'));
    const links = await linksTo(site, shell, path);
    const known = shell;
    const { page, missing } = await writePage(
      {
        host,
        path,
        facts: publicFacts(getActor(site.ownerId) ?? owner, host),
        said: site.facts,
        css: shell.css,
        header: shell.header,
        home: home?.main ?? '',
        links,
        ...(published && {
          text: {
            title: published.title,
            body: published.body,
            at: inHomeTime(published.publishedAt, { dateStyle: 'long' })
          }
        })
      },
      (written) => show(address, known, written)
    );
    leaf = leafOf(page);
    await keep(host, path, leaf, page.colophon.facts, missing && !published && !links.length);
  }
  const title = leaf.title || site.name;
  return {
    url: address,
    title,
    html: documentOf(shell, { url: address, title, css: leaf.css, main: leaf.main, hash: hashOf(url) }),
    main: leaf.main,
    footer: elsewhere(shell.footer, leaf.main),
    css: `${shell.fonts}\n${leaf.css}`,
    status: inventedSite(host)?.pages[path]?.missing ? 'missing' : 'ok',
    iconUrl: shell.icon,
    themeColor: shell.themeColor
  };
}

/** One author per site at a time: a second page needs the look of the first. */
const lines = new Map<string, Promise<unknown>>();

export function visit(url: string, onDraft?: (draft: PageDraft) => void): Promise<InventedPage | null> {
  const { host, path } = placeOf(url);
  const address = `https://${host}${path}`;
  const watchers = watching.get(address) ?? new Set();
  if (onDraft) watching.set(address, watchers.add(onDraft));
  const turn = (lines.get(host) ?? Promise.resolve()).catch(() => {}).then(() => open(url));
  lines.set(host, turn);
  void turn
    .catch(() => {})
    .then(() => {
      if (lines.get(host) === turn) lines.delete(host);
      if (onDraft) watchers.delete(onDraft);
      if (!watchers.size) watching.delete(address);
      starts.delete(address);
    });
  return turn;
}

export function submitForm(url: string, fields: [name: string, value: string][]): boolean {
  const { host, path } = placeOf(url);
  const site = inventedSite(host);
  if (!host || !fields.length) return false;
  const label = (name: string): string => name.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  const text = fields
    .slice(0, 20)
    .map(([name, value]) => `${label(name)}: ${value.trim().slice(0, 4000)}`)
    .join('\n');
  return !!sendEmail({
    to: [
      site ? { name: site.name, email: mailOf(site.ownerId, host) } : { name: host, email: `contact@${host}` }
    ],
    subject: `Form on ${host}${path === '/' ? '' : path}`,
    text
  });
}
