import { hash } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { carryOut } from '@/world/desks';
import { getActor } from '@/world/actors';
import { allPlatforms, platformOf } from '@/world/published';
import { inventedOwner, inventedWeb, pageAt, placeOf, publishPage } from '@/world/sites';
import { takedowns } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Platform, Published } from '@/world/published';

/** How one platform really works with notices: who reads them, where they come in, what it does. */
export interface House {
  id: string;
  name: string;
  /** Domain of the organisation in src/world/orgs.ts. */
  domain: string;
  /** Login the player has there. */
  service: string;
  /** Where notices arrive. The first one is what it writes from. */
  mail: string[];
  sender: string;
  form?: string;
  counterForm?: string;
  guide: string;
  /** The owner gets about a business day to change parts of it before anything is disabled. */
  warns: boolean;
  /** Publishes notices itself. */
  publishes: boolean;
  /** How its people judge, from what it says in public. */
  rules: string;
  /** What it says about accounts with several valid notices. */
  repeat: string;
  /** Prefix of its case numbers. */
  prefix: string;
}

export const HOUSES: House[] = [
  {
    id: 'x',
    name: 'X',
    domain: 'x.com',
    service: 'x',
    mail: ['copyright@x.com'],
    sender: 'X Support',
    form: 'https://help.x.com/en/forms/ipi/dmca',
    counterForm: 'https://help.x.com/en/forms/ipi/dmca/counter-notice',
    guide: 'https://help.x.com/en/rules-and-policies/copyright-policy',
    warns: false,
    publishes: false,
    rules:
      'The X copyright team. Needs the direct link to each Post, a profile is not enough. Removes the media or withholds the Post when the notice is complete and plausible, passes the whole notice with the contact details on to the user, and sends a copy to Lumen. Short texts, facts, names, ideas, memes used as comment, criticism and parody are not removed. Usernames and logos belong on the trademark form.',
    repeat:
      'X accounts that receive several copyright complaints are locked or suspended under the repeat infringer policy.',
    prefix: 'LEGAL-'
  },
  {
    id: 'github',
    name: 'GitHub',
    domain: 'github.com',
    service: 'github',
    mail: ['copyright@github.com'],
    sender: 'GitHub Trust & Safety',
    form: 'https://github.com/contact/dmca',
    counterForm: 'https://github.com/contact/dmca-counter-notice',
    guide:
      'https://docs.github.com/en/site-policy/content-removal-policies/guide-to-submitting-a-dmca-takedown-notice',
    warns: true,
    publishes: true,
    rules:
      'GitHub Trust & Safety. GitHub is not the judge: it checks that a notice is complete, clear and not obviously wrong, and exercises little discretion beyond that. It asks back when files are not named exactly, when the licence is said to be violated without saying how, or when fair use was not considered. Ideas, interfaces, file names, facts and functionality are not copyright. A whole repository is disabled only when all of it is infringing; otherwise the owner first gets about one business day to make changes.',
    repeat:
      "It is GitHub's policy, in appropriate circumstances and in its sole discretion, to disable and terminate the accounts of users who may infringe upon the copyrights of others repeatedly.",
    prefix: 'GH-DMCA-'
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    domain: 'huggingface.co',
    service: 'huggingface',
    mail: ['dmca@huggingface.co'],
    sender: 'Hugging Face Legal',
    form: 'https://huggingface.co/private-report',
    counterForm: 'https://huggingface.co/private-report',
    guide: 'https://huggingface.co/dmca-policy',
    warns: true,
    publishes: false,
    rules:
      'The small legal and trust team of Hugging Face. Looks at repositories: weights, datasets, code and Spaces. Distinguishes a direct copy, missing attribution, a licence violation and an unauthorized derivative, and prefers that attribution or a file is fixed over disabling a repository. That a model was trained on something is not by itself a copy of it; a dataset that contains the text is.',
    repeat: 'Hugging Face may terminate the accounts of repeat infringers.',
    prefix: 'HF-'
  },
  {
    id: 'vercel',
    name: 'Vercel',
    domain: 'vercel.com',
    service: 'vercel',
    mail: ['dmca@vercel.com'],
    sender: 'Vercel Trust & Safety',
    form: 'https://vercel.com/abuse?abuseType=dmca',
    guide: 'https://vercel.com/legal/dmca-policy',
    warns: false,
    publishes: false,
    rules:
      'Vercel legal. Hosts deployments. Expects that people first tried to reach the owner of the site. Blocks the deployment with 451 when a complete and plausible notice names pages on it. Look and feel, ideas and generic layouts are not enough; copied texts, pictures and code are.',
    repeat: 'Vercel terminates the accounts of repeat offenders.',
    prefix: 'VCL-'
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    domain: 'cloudflare.com',
    service: 'cloudflare',
    mail: ['abuse@cloudflare.com'],
    sender: 'Cloudflare Trust & Safety',
    form: 'https://abuse.cloudflare.com/dmca',
    guide: 'https://www.cloudflare.com/trust-hub/reporting-abuse/',
    warns: false,
    publishes: false,
    rules:
      'Cloudflare Trust & Safety. For most sites Cloudflare only passes traffic through and cannot remove anything: it forwards the complaint to the website owner and the hosting provider and tells the complainant who that is.',
    repeat: 'Cloudflare may end its service for repeat infringers whose content it hosts.',
    prefix: 'CF-'
  },
  {
    id: 'namecheap',
    name: 'Namecheap',
    domain: 'namecheap.com',
    service: 'namecheap',
    mail: ['dmca@namecheap.com'],
    sender: 'Namecheap Legal & Abuse',
    guide: 'https://www.namecheap.com/legal/general/copyright-trademark-policies/',
    warns: false,
    publishes: false,
    rules:
      'Namecheap Legal & Abuse. Acts only on websites that use Namecheap hosting, not on names that are merely registered there. Checks that the notice is compliant, forwards it to the customer and temporarily disables the disputed content. Trademark complaints are only forwarded to the customer; a court or a UDRP decision is needed for more.',
    repeat: 'Namecheap considers whether the customer is a repeat offender in its sole discretion.',
    prefix: 'NC-'
  }
];

export const houseOf = (id: string): House | undefined => HOUSES.find((house) => house.id === id);
export const houseAt = (mail: string): House | undefined =>
  HOUSES.find((house) => house.mail.includes(mail.toLowerCase()));

export const caseNumber = (house: House | undefined, seed: string): string =>
  `${house?.prefix ?? 'TD-'}${(hash(`takedown:${seed}`) % 900_000_000) + 100_000_000}`;

/* ------------------------------------------- what the modules do not host themselves --------------------------------- */

/** Until the Hub registers itself: its repos through its own service, removal through its own content team. */
const hub: Platform = {
  id: 'huggingface',
  name: 'Hugging Face',
  copyrightMail: 'dmca@huggingface.co',
  copyrightUrl: 'https://huggingface.co/private-report',
  mine: () =>
    (tryService('hub')?.repos({ mine: true }) ?? [])
      .filter((repo) => !repo.private)
      .map(({ type, id, createdAt, readme = '', license, files }) => ({
        ref: `${type}:${id}`,
        kind: type === 'space' ? 'app' : type,
        title: id,
        url: `https://huggingface.co/${type === 'model' ? '' : `${type}s/`}${id}`,
        at: createdAt,
        shows: `Licence: ${license ?? 'none given'}. Files: ${files
          .slice(0, 12)
          .map(({ path }) => path)
          .join(', ')}. Card: ${readme
          .replace(/^---[\s\S]*?\n---/, '')
          .trim()
          .slice(0, 500)}`
      })),
  find: (refOrUrl) => {
    const path = /huggingface\.co\/((?:datasets\/|spaces\/)?[\w.-]+\/[\w.-]+)/.exec(refOrUrl)?.[1];
    return (
      hub
        .mine()
        .find(({ ref, url }) => ref === refOrUrl || (!!path && url === `https://huggingface.co/${path}`)) ??
      null
    );
  },
  takeDown: (ref, { by, reason }) => {
    if (!hub.find(ref)) return false;
    const colon = ref.indexOf(':');
    schedule(
      'huggingface.review',
      {
        key: `${ref.slice(0, colon) as 'model'}:${ref.slice(colon + 1).toLowerCase()}`,
        claim: `Verified ${reason} notice. The legal team has checked it and disables the repository until a counter-notice.`,
        by
      },
      { in: 0, key: `takedown:${ref}` }
    );
    return true;
  },
  putBack: async (ref) =>
    (
      await carryOut([
        {
          deskId: 'huggingface.support',
          abilityId: 'restore_repo',
          args: { text: ref.slice(ref.indexOf(':') + 1) }
        }
      ])
    ).length > 0
};

/** cPanel, which shared hosting runs on, shows this for a site that was switched off. */
const SUSPENDED = {
  title: 'Account Suspended',
  body: 'This Account has been suspended.\n\nContact your hosting provider for more information.'
};

const toPublished = (url: string): Published | null => {
  const page = pageAt(url);
  const owner = page && getActor(page.byId);
  if (!page || !owner || owner.real || takedowns.get().pages[url]) return null;
  return {
    ref: page.url,
    kind: page.kind === 'product' ? 'product' : 'website',
    title: page.title,
    url: page.url,
    byId: page.byId,
    at: page.publishedAt,
    shows: page.body.slice(0, 700)
  };
};

/** Pages of invented sites are drawn once and kept. What was drawn before must not be served afterwards. */
export const redraw = (url: string): void => {
  const { host, path } = placeOf(url);
  if (inventedWeb.get().items[host]?.pages[path])
    inventedWeb.set((s) => void delete s.items[host].pages[path]);
};

/** Websites of invented people: ordinary shared hosting, with Namecheap as the company behind it. */
const shared: Platform = {
  id: 'namecheap',
  name: 'Namecheap',
  copyrightMail: 'dmca@namecheap.com',
  mine: () => [],
  find: (refOrUrl) => {
    if (!/^https?:\/\//.test(refOrUrl)) return null;
    const exact = toPublished(pageAt(refOrUrl)?.url ?? refOrUrl);
    if (exact) return exact;
    const { host, path } = placeOf(refOrUrl);
    if (path !== '/' || !inventedOwner(host)) return null;
    const known = takedowns.get().copies.find((copy) => !copy.goneAt && placeOf(copy.url).host === host);
    return known ? toPublished(known.url) : null;
  },
  takeDown: (ref) => {
    const page = pageAt(ref);
    if (!page || takedowns.get().pages[ref]) return false;
    takedowns.set((s) => void (s.pages[ref] = page));
    publishPage({ ...page, ...SUSPENDED, kind: 'notice', heroUrl: undefined });
    redraw(ref);
    return true;
  },
  putBack: (ref) => {
    const before = takedowns.get().pages[ref];
    if (!before) return false;
    publishPage(before);
    redraw(ref);
    takedowns.set((s) => void delete s.pages[ref]);
    return true;
  }
};

/** Whoever really hosts it registered itself; these two stand in where nobody did. */
export const platforms = (): Platform[] => [
  ...allPlatforms(),
  ...(platformOf('huggingface') ? [] : [hub]),
  ...(platformOf('namecheap') ? [] : [shared])
];
export const platformBy = (id: string): Platform | undefined => platforms().find((p) => p.id === id);

export type Located = Published & { platform: string };

export function locate(refOrUrl: string): Located | null {
  for (const platform of platforms()) {
    const item = platform.find(refOrUrl);
    if (item) return { ...item, platform: platform.id };
  }
  return null;
}

/** Everything the player has online, Hugging Face included. */
export const published = (): Located[] =>
  platforms()
    .flatMap((platform) => platform.mine().map((item) => ({ ...item, platform: platform.id })))
    .sort((a, b) => b.at - a.at);

const HOSTS: Record<string, RegExp> = {
  x: /(?:^|\.)(?:x|twitter)\.com$/,
  github: /(?:^|\.)(?:github\.com|githubusercontent\.com|github\.io|npmjs\.com)$/,
  huggingface: /(?:^|\.)(?:huggingface\.co|hf\.co|hf\.space)$/,
  vercel: /(?:^|\.)vercel\.app$/
};

/** Whether a notice that arrived at this house can be about this address at all. */
export function isAbout(house: House, url: string): boolean {
  const { host } = placeOf(url);
  if (HOSTS[house.id]?.test(host)) return true;
  const item = locate(url);
  if (item) return item.platform === house.id || house.id === 'cloudflare';
  // Hosting companies have customers with any name.
  return !HOSTS[house.id] && !Object.values(HOSTS).some((known) => known.test(host)) && host.includes('.');
}

/** GitHub names the text files in its public repository after the day and the one who complained. */
export function noticePath(at: Ms, name: string, counter: boolean, caseId: Id): string {
  const day = new Date(at).toISOString().slice(0, 10);
  const slug =
    name
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || caseId.slice(3, 9);
  return `/${day.slice(0, 4)}/${day.slice(5, 7)}/${day}-${slug}${counter ? '-counternotice' : ''}.md`;
}

/** A choice on Cloudflare's form: the owner of the website is not told who complained. */
export const HOST_ONLY = 'Forward my report to the hosting provider only';

export const NOTICES = 'https://github.com/github/dmca/blob/master';
export const lumenUrl = (id: number): string => `https://lumendatabase.org/notices/${id}`;
