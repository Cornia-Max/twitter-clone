import { currentAccount } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { connectorOf, connectors, needsOf, wiring, wiringOf } from '@/world/connect';
import { domainConfig } from '../resolve';
import { runtimeLogs, web } from '../state';
import { ownRepos } from '../../ui/vercel/engine/sources';
import { vercel } from '../../ui/vercel/engine/state';
import { parts } from './kit';
import { domainWords, mainDomains, ownDomains, projectOfDomain, zoneWords } from './look';
import { keyWords } from './keys';
import { filesOf, projectOf, siteOfChat } from './project';
import { chatOf, codeOf } from './state';
import { minutesAgo, whyFailed } from './actions/site';
import type { HostingProject } from '@/contracts/web';
import type { Id } from '@/contracts/common';
import type { Chat } from './state';

/* What v0 knows before it does anything: whose site it is, where it stands, what the person already has. */

/** The switch "Do everything for me". Before there is a project the conversation keeps it. */
export function autoOf(chatId: Id): boolean {
  const chat = chatOf(chatId);
  const project = projectOf(chatId);
  return project ? wiringOf(project.id).auto : (chat?.auto ?? wiring.get().auto);
}

/** Vercel or its owner took the site off the net. */
const offlineOf = (id: Id): string | undefined => vercel.get().offline[id]?.cause;

const line = (project: HostingProject): string => {
  const { name, defaultHost, domains, deployments, productionId } = project;
  const [newest] = deployments;
  const state = productionId ? 'online' : 'nothing online';
  const failed = newest?.status === 'error' ? `, the newest build FAILED: ${newest.error}` : '';
  const hosts = domains.map((d) => `${d.name} ${domainWords(domainConfig(project, d.name))}`);
  return `- ${name}: ${defaultHost}, ${state}${failed}${hosts.length ? `. Domains: ${hosts.join(' | ')}` : ''}`;
};

function owner(): string {
  const company = currentCompany();
  const mine = playerEmail();
  return [
    company
      ? [
          `The person's company: ${company.name} (${company.legalName}).`,
          company.sector && `Field: ${company.sector}.`,
          company.description && `What it does: ${company.description}`,
          company.logoUrl?.startsWith('data:') &&
            'Its logo is in every new project as public/logo.png, shown with <img src="/logo.png" alt="" />.',
          'Use the company when the request is about it or names no other subject.'
        ]
          .filter(Boolean)
          .join(' ')
      : 'The person has no company yet.',
    mine && `Their email: ${mine.email}.`
  ]
    .filter(Boolean)
    .join('\n');
}

function domainsOwned(chatId: Id, about: string): string {
  const project = projectOf(chatId);
  const own = ownDomains();
  if (!own.length) return 'They own no domain.';
  const asked = about.toLowerCase();
  return [
    'Domains they own:',
    ...own.slice(0, 15).map((domain) => {
      const on = projectOfDomain(domain.name);
      const closer = asked.includes(domain.name) || (on && on.id === project?.id);
      return `- ${closer ? zoneWords(domain) : `${domain.name} (bought at ${domain.registrar})`}, ${
        on ? `on ${on.id === project?.id ? 'this project' : `the project ${on.name}`}` : 'on no project'
      }`;
    })
  ].join('\n');
}

async function services(chatId: Id): Promise<string> {
  const site = await siteOfChat(chatId);
  const { attached } = wiringOf(site?.projectId ?? '');
  const needs = site ? needsOf(site) : [];
  const words = connectors().map(({ id, name, open }) => {
    const there = attached[id];
    if (there?.trouble) return `${name} (${id}): connected, but broken: ${there.trouble}`;
    if (there) return `${name} (${id}): connected, ${there.detail}. ${there.limit ?? ''}`.trim();
    const need = needs.find(({ service }) => service === id);
    if (need)
      return `${name} (${id}): the code needs it, ${need.met ? 'values are set' : 'not connected yet, publish connects it by itself'}`;
    const account = site && connectorOf(id)?.account(site);
    return `${name} (${id}): not used here${account ? `, account ${account.name}` : open.make ? ', no account yet, you can open one' : ''}`;
  });
  const own = needs.find(({ service }) => service === 'own');
  if (own && !own.met)
    words.push(
      `Values the code reads that nobody but the person knows: ${own.keys
        .map(({ name }) => name)
        .filter((name) => !site?.env[name])
        .join(', ')}`
    );
  return `Services:\n${words.map((one) => `- ${one}`).join('\n')}`;
}

function projectWords(chat: Chat, project: HostingProject): string {
  const repo = vercel.get().repos[project.id];
  const [newest] = project.deployments;
  const live = project.deployments.find(({ id }) => id === project.productionId);
  const errors = [
    ...new Set(
      (runtimeLogs.get().byProject[project.id] ?? [])
        .filter(({ level }) => level === 'error')
        .slice(0, 12)
        .map(({ path, message }) => `${path}: ${message.slice(0, 200)}`)
    )
  ].slice(0, 4);
  const offline = offlineOf(project.id);
  return [
    `THE PROJECT of this conversation: ${project.name}, https://${project.defaultHost}. Framework ${project.framework}, root folder ${project.root}.`,
    repo
      ? `Its code is the GitHub repository ${repo.fullName}, branch ${repo.branch}. Publishing commits and pushes there.`
      : chat.foreign && 'Its code came from a template or an upload.',
    chat.foreign &&
      'You did not write this project. Keep its framework, folders and style; the ready parts and colour tokens are only for a Next.js App Router project with the "@/" path.',
    live ? `Online: "${live.message}", published ${minutesAgo(live.createdAt)}.` : 'Nothing is online yet.',
    offline && `The project is switched off for visitors: ${offline}.`,
    newest?.status === 'error' &&
      `The newest build "${newest.message}" FAILED. Its log ends:\n${whyFailed(newest)}`,
    chat.current !== undefined &&
      live &&
      chat.published !== chat.current &&
      !chat.foreign &&
      'The code here is newer than what is online.',
    !!chat.touched?.length && `Changed here and not pushed yet: ${chat.touched.join(', ')}.`,
    chat.broken && `The code does not compile right now:\n${chat.broken.join('\n').slice(0, 1200)}`,
    project.domains.length
      ? `Domains of this project:\n${project.domains
          .map(({ name }) => `- ${name} ${domainWords(domainConfig(project, name))}`)
          .join('\n')}`
      : 'No own domain is on this project.',
    !!Object.keys(project.env).length && `Variables that are set: ${Object.keys(project.env).join(', ')}.`,
    errors.length && `Errors visitors ran into lately:\n${errors.join('\n')}`
  ]
    .filter(Boolean)
    .join('\n');
}

/** Everything about the person and the project that changes from day to day. */
export async function situation(chatId: Id, about: string, where?: string): Promise<string> {
  const chat = chatOf(chatId)!;
  const project = projectOf(chatId);
  const others = Object.values(web.get().projects)
    .filter(({ id }) => id !== project?.id)
    .sort((a, b) => b.createdAt - a.createdAt);
  const repos = project ? [] : ownRepos().slice(0, 12);
  return [
    `The switch "Do everything for me" is ${autoOf(chatId) ? 'ON' : 'OFF: what you do besides writing files becomes a button the person can tap'}.`,
    owner(),
    project ? projectWords(chat, project) : 'This conversation has no project yet.',
    others.length &&
      `${project ? 'Their other projects' : 'Their projects'} on Vercel:\n${others.slice(0, 12).map(line).join('\n')}`,
    !!repos.length && `Their GitHub repositories: ${repos.map(({ fullName }) => fullName).join(', ')}.`,
    domainsOwned(chatId, about),
    keyWords(chatId),
    project && (await services(chatId)),
    !currentAccount('vercel') && 'They are signed out of Vercel.',
    where && `Right now they are looking at: ${where}`
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Above 100,000 tokens a question costs five times as much. */
const MOST = 90_000;

/** Files of the ready parts are known to v0 from its rules; they only go along when somebody changed them. */
export async function codeWords(chatId: Id, about: string): Promise<string> {
  const chat = chatOf(chatId)!;
  const files = await filesOf(chatId);
  if (!files.size) {
    const project = projectOf(chatId);
    return project ? `There are no files in the folder ${project.root}.` : '';
  }
  const ready = parts(chat.kits, playerEmail()?.email ?? '');
  const own = [...files].filter(
    ([path, text]) =>
      ready[path] !== text &&
      !/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock)$/.test(path) &&
      (chat.foreign || !/^\/(tsconfig|postcss)/.test(path))
  );
  const named = (path: string): number =>
    about.toLowerCase().includes(path.slice(1).toLowerCase()) ||
    /^\/(package\.json|vercel\.json|next\.config\.\w+)$/.test(path)
      ? 0
      : 1;
  let room = MOST;
  const shown: string[] = [];
  const left: string[] = [];
  for (const [path, text] of own.sort(([a, x], [b, y]) => named(a) - named(b) || x.length - y.length))
    if (text.length <= room) {
      room -= text.length;
      shown.push(`<file path="${path.slice(1)}">\n${text}</file>`);
    } else left.push(path.slice(1));
  const known = [...files.keys()].filter((path) => ready[path] === files.get(path)).map((p) => p.slice(1));
  return [
    `The files now:\n${shown.join('\n')}`,
    known.length && `Files of the ready parts, unchanged: ${known.join(', ')}`,
    left.length && `Not shown, ask with read-file: ${left.slice(0, 200).join(', ')}`,
    chat.projectId === undefined && codeOf(chatId) && 'None of this is on Vercel yet.'
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** The host a visitor should be given: a working domain of their own first. */
export const hostOf = (project: HostingProject): string => {
  const mine = mainDomains(project);
  return (
    mine.find((name) => domainConfig(project, name).status === 'valid') ?? mine[0] ?? project.defaultHost
  );
};
