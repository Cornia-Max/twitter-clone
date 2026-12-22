import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { peek } from '../probe';
import { domainConfig, productionOf } from '../resolve';
import { refreshDomains } from '../start';
import { registrableDomain } from '../tlds';
import { web } from '../state';
import { rest } from './actions/types';
import type { Id } from '@/contracts/common';
import type { DomainConfig, DomainRecord, HostingProject } from '@/contracts/web';

/* What a visitor gets to see right now. Everything v0 says about a site comes from here. */

export interface Seen {
  ok: boolean;
  /** In words Claude can use. */
  text: string;
  title?: string;
}

/** Opens one address of the site like a stranger's browser would. */
export async function openPage(project: HostingProject, url: string): Promise<Seen> {
  const deployment = productionOf(web.get().projects[project.id] ?? project);
  if (!deployment) return { ok: false, text: 'Nothing is published yet, visitors get a 404 page of Vercel.' };
  const { page, errors } = await peek(deployment, url);
  const wrong = [...new Set(errors)].slice(0, 4);
  if (!page) return { ok: false, text: wrong.join(' ; ') || 'The page did not finish loading.' };
  const words = page.text.replace(/\s+/g, ' ').trim();
  if (!words && !page.images) return { ok: false, text: 'The page is empty.' };
  const failed = wrong.some((one) => /^GET .* (4|5)\d\d$/.test(one));
  return {
    ok: !failed,
    title: page.title,
    text: [
      `Title: ${page.title || 'none'}.`,
      wrong.length && `Errors: ${wrong.join(' ; ')}.`,
      page.overflow && 'The content is wider than the screen.',
      `It says: ${words.slice(0, 500)}`
    ]
      .filter(Boolean)
      .join(' ')
  };
}

const records = (list: { type: string; value: string }[]): string =>
  list.map(({ type, value }) => `${type} ${value}`).join(', ') || 'nothing';

/** 'does not lead here: found A 192.64.119.2, needed A 76.76.21.21' */
export function domainWords({ status, found, expected, liveAt, redirect }: DomainConfig): string {
  if (status === 'valid') return redirect ? `works, leads on to ${redirect}` : 'works, certificate is valid';
  const wait = liveAt
    ? ` In ${Math.max(1, Math.ceil((liveAt - clock.now()) / 1000))} seconds it is ready.`
    : '';
  if (status === 'issuing_certificate') return `leads here, the certificate is being issued.${wait}`;
  return `does NOT work: the internet finds ${records(found)}, it needs ${expected
    .map(({ type, name, value }) => `${type} ${name} ${value}`)
    .join(', ')}.${wait && ` The right record is written already.${wait}`}`;
}

/** The records of a domain as its owner sees them. */
export const zoneWords = (domain: DomainRecord): string =>
  `${domain.name} (bought at ${domain.registrar}, nameservers ${domain.nameservers.join(' and ')}, records ${
    domain.dns
      .slice(0, 14)
      .map(({ type, name, value }) => `${type} ${name} ${value.slice(0, 60)}`)
      .join('; ') || 'none'
  })`;

/** Waits until the certificate is there. Resolves with what a visitor gets under this name. */
export async function waitForHost(
  projectId: Id,
  host: string,
  tell: (label: string) => void,
  signal: AbortSignal,
  patience = 100_000
): Promise<Seen> {
  const until = performance.now() + patience;
  for (;;) {
    const project = web.get().projects[projectId];
    if (!project?.domains.some(({ name }) => name === host))
      return { ok: false, text: `${host} is not on this project.` };
    const config = domainConfig(project, host);
    if (config.status === 'valid') {
      refreshDomains();
      if (config.redirect) return { ok: true, text: domainWords(config) };
      tell(`Opening ${host}`);
      return openPage(project, `https://${host}/`);
    }
    if (performance.now() > until || (config.status === 'invalid' && !config.liveAt))
      return { ok: false, text: `${host} ${domainWords(config)}` };
    tell(
      config.status === 'issuing_certificate'
        ? `Waiting for the certificate of ${host}`
        : `Waiting until the internet knows ${host}`
    );
    await rest(Math.min(1500, Math.max(200, (config.liveAt ?? 0) - clock.now())), signal);
  }
}

/** The names of a site that visitors type in: no redirects. */
export const mainDomains = (project: HostingProject): string[] =>
  project.domains.filter(({ redirect }) => !redirect).map(({ name }) => name);

export const ownDomains = (): DomainRecord[] => {
  const service = tryService('web');
  return (service?.domains() ?? []).filter((domain) => service?.domainStage(domain) !== 'released');
};
export const projectOfDomain = (name: string): HostingProject | undefined => {
  const apex = registrableDomain(name);
  return Object.values(web.get().projects).find(({ domains }) =>
    domains.some((d) => d.name === name || registrableDomain(d.name) === apex)
  );
};
