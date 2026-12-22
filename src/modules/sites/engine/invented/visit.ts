import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { getActor, rememberActor } from '@/world/actors';
import { sendEmail } from '@/world/comms';
import { inHomeTime } from '@/world/brief';
import { inventedOwner, inventedSite, inventedWeb, pageAt, placeOf } from '@/world/sites';
import { isStaff, mailOf, publicFacts } from './facts';
import { documentOf } from './shell';
import { typefaces } from './typefaces';
import { writeHome, writePage } from './write';
import type { Shell, Written } from './shell';
import type { Actor } from '@/contracts/actors';
import type { InventedPage, InventedSite } from '@/contracts/sites';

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

async function keep(host: string, path: string, leaf: Leaf, said: string[], missing = false): Promise<void> {
  await vfs.write(VOLUME, pageFile(host, path), JSON.stringify(leaf));
  inventedWeb.set((s) => {
    const site = s.items[host];
    if (!site) return;
    site.pages[path] = { title: leaf.title, at: clock.now(), ...(missing && { missing: true }) };
    if (!missing) site.facts = [...new Set([...site.facts, ...said])].slice(0, MOST_FACTS);
  });
}

async function found(host: string, owner: Actor): Promise<{ shell: Shell; home: Leaf }> {
  const written = await writeHome(host, publicFacts(owner, host));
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
    facts: [],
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

async function open(url: string): Promise<InventedPage | null> {
  const { host, path } = placeOf(url);
  const owner = inventedOwner(host);
  if (!owner) return null;
  let site = inventedSite(host);
  let shell = site && (await read<Shell>(shellFile(host)));
  if (!site || !shell) {
    ({ shell } = await found(host, owner));
    site = inventedSite(host)!;
  }
  let leaf = site.pages[path] && (await read<Leaf>(pageFile(host, path)));
  if (!leaf) {
    const announced = pageAt(url);
    const home = await read<Leaf>(pageFile(host, '/'));
    const links = await linksTo(site, shell, path);
    const { page, missing } = await writePage({
      host,
      path,
      facts: publicFacts(getActor(site.ownerId) ?? owner, host),
      said: site.facts,
      css: shell.css,
      header: shell.header,
      home: home?.main ?? '',
      links,
      ...(announced && {
        text: {
          title: announced.title,
          body: announced.body,
          at: inHomeTime(announced.publishedAt, { dateStyle: 'long' })
        }
      })
    });
    leaf = leafOf(page);
    await keep(host, path, leaf, page.colophon.facts, missing && !announced && !links.length);
  }
  const address = `https://${host}${path}`;
  const title = leaf.title || site.name;
  return {
    url: address,
    title,
    html: documentOf(shell, { url: address, title, css: leaf.css, main: leaf.main }),
    status: inventedSite(host)?.pages[path]?.missing ? 'missing' : 'ok',
    iconUrl: shell.icon,
    themeColor: shell.themeColor
  };
}

/** One author per site at a time: a second page needs the look of the first. */
const lines = new Map<string, Promise<unknown>>();

export function visit(url: string): Promise<InventedPage | null> {
  const { host } = placeOf(url);
  const turn = (lines.get(host) ?? Promise.resolve()).catch(() => {}).then(() => open(url));
  lines.set(host, turn);
  void turn.catch(() => {}).then(() => lines.get(host) === turn && lines.delete(host));
  return turn;
}

export function submitForm(url: string, fields: [name: string, value: string][]): boolean {
  const { host, path } = placeOf(url);
  const site = inventedSite(host);
  if (!site || !fields.length) return false;
  const label = (name: string): string => name.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  const text = fields
    .slice(0, 20)
    .map(([name, value]) => `${label(name)}: ${value.trim().slice(0, 4000)}`)
    .join('\n');
  return !!sendEmail({
    to: [{ name: site.name, email: mailOf(site.ownerId, host) }],
    subject: `Form on ${host}${path === '/' ? '' : path}`,
    text
  });
}
