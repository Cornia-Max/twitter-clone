import { z } from 'zod';
import { service, tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { accountsOf } from '@/world/accounts';
import { folderOf, offerTools, openDoor } from '@/world/hands';
import { SERVICE, vercel } from './state';
import { canDeploy, findToken, opens, roleOf, signInWith } from './access';
import type { Unsubscribe } from '@/contracts/common';
import type { Key, Tool, ToolResult, Worker } from '@/contracts/hands';
import type { HostingProject } from '@/contracts/web';

/* The player's websites, changed by others: the source comes to their computer, and what they make of it is deployed. */

const SHAPE = /\bvc[prka]_[A-Za-z0-9]{24,}\b/g;

function keysIn(text: string): Key[] {
  if (!/vc[prka]_/.test(text)) return [];
  return [...new Set(text.match(SHAPE) ?? [])].map((secret) => {
    const shown = `${secret.slice(0, 4)}…${secret.slice(-4)}`;
    const token = findToken(secret);
    if (!token)
      return {
        secret,
        shown,
        works: false,
        unknown: true,
        what: 'a token Vercel does not know (403 Forbidden)'
      };
    const works = opens(token);
    return {
      secret,
      shown,
      works,
      what: `access token "${token.name}" for the player's websites on Vercel${works ? ': may change and deploy all of them' : `, ${token.deletedAt ? 'deleted by its owner' : 'expired'} (403 Forbidden)`}`
    };
  });
}

const hostOf = (project: HostingProject): string => project.domains[0]?.name ?? project.defaultHost;
const projects = (): HostingProject[] => tryService('web')?.projects() ?? [];

const openTheDoor = (): Unsubscribe =>
  openDoor({
    service: 'vercel',
    keysIn,
    rights: (actor, keys) => {
      const role = roleOf(actor.id);
      const sites = projects().map((project) => `https://${hostOf(project)}`);
      return [
        ...(role && sites.length
          ? [
              canDeploy(role)
                ? `in the team that looks after the player's websites ${sites.slice(0, 8).join(', ')}: they can get the source of each and put a changed version online`
                : `a ${role.toLowerCase()} in the player's team on Vercel, who can look at the projects and change nothing`
            ]
          : []),
        ...keys.map(({ shown }) => `${shown}, an access token for the player's account on Vercel`)
      ];
    },
    env: ([key]): Record<string, string> => (key ? { VERCEL_TOKEN: key.secret } : {})
  });

const refuse = (text: string): ToolResult => ({ text, failed: true });

/** Whether they get in, asked again at every step: it may have been taken away a minute ago. */
function enter({ actor, keys }: Worker, site: string): HostingProject | ToolResult {
  const role = roleOf(actor.id);
  const byToken = keys('vercel').some(({ secret, works }) => works && signInWith(secret));
  if (!byToken && !(role && canDeploy(role)))
    return refuse(
      role
        ? `403 Forbidden: the role ${role} can look at projects, not change them.`
        : "403 Forbidden: they are not in the player's team on Vercel and have no token that works."
    );
  const wanted = site
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/\/.*$/, '');
  const all = projects();
  const project =
    all.find(({ name, defaultHost, domains }) =>
      [name, defaultHost, ...domains.map((domain) => domain.name)].some(
        (known) => known.toLowerCase().replace(/^www\./, '') === wanted
      )
    ) ?? (all.length === 1 && !wanted ? all[0] : undefined);
  return (
    project ??
    refuse(
      `There is no website "${site}". ${all.length ? `There are: ${all.map((one) => `${hostOf(one)} (${one.name})`).join(', ')}` : 'The player has none.'}`
    )
  );
}
const isRefusal = (found: HostingProject | ToolResult): found is ToolResult => 'text' in found;

const Site = { site: z.string().describe('its address or the name of the project') };
const NOT_SOURCE = /(^|\/)(\.git|node_modules|\.next|\.vercel)(\/|$)/;
const MOST_BYTES = 30 * 1024 * 1024;

const homeOf = (folder: string, cwd: string): string => (/^[/~]/.test(folder) ? folder : `${cwd}/${folder}`);
async function filesBelow(volume: string, root: string): Promise<{ path: string; size: number }[]> {
  const base = root === '/' ? '' : root.replace(/\/$/, '');
  return (await vfs.tree(volume, base || '/').catch(() => []))
    .filter(({ path, type }) => type === 'file' && path.startsWith(`${base}/`))
    .map(({ path, size }) => ({ path: path.slice(base.length), size }))
    .filter(({ path }) => !NOT_SOURCE.test(path));
}

const get: Tool<{ site: string; folder: string }> = {
  name: 'website_get',
  what: "Brings the source files of one of the player's own websites into a new folder on their computer, to change them there. Needs access to it.",
  input: z.object({ ...Site, folder: z.string().describe('new folder, like "site"') }),
  run: async ({ site, folder }, worker) => {
    const project = enter(worker, site);
    if (isRefusal(project)) return project;
    const { repos } = vercel.get();
    const link = repos[project.id];
    const { desk } = worker;
    const files = await filesBelow(project.volume, project.root);
    if (files.reduce((sum, { size }) => sum + size, 0) > MOST_BYTES)
      return refuse('The project is larger than 30 MB, the download was stopped.');
    const root = project.root === '/' ? '' : project.root.replace(/\/$/, '');
    const to = homeOf(folder.replace(/\/$/, ''), desk.cwd);
    for (const { path } of files)
      await desk.save(`${to}${path}`, await vfs.read(project.volume, `${root}${path}`));
    return {
      text: `${files.length} files of https://${hostOf(project)} in ${to}:\n${files
        .slice(0, 60)
        .map(({ path, size }) => `${path.slice(1)} (${size} bytes)`)
        .join(
          '\n'
        )}${link ? `\nThis project is built from https://github.com/${link.fullName}, branch ${link.branch}. A change that shall last goes in there with git.` : ''}`,
      minutes: 1
    };
  }
};

const publish: Tool<{ site: string; folder: string; message: string }> = {
  name: 'website_publish',
  what: "Puts the files of a folder online as the new version of one of the player's own websites: it is built and live for everybody after that. The folder has to hold the whole site, as website_get brought it. Look at the page afterwards.",
  input: z.object({
    ...Site,
    folder: z.string(),
    message: z.string().describe('what changed, one short line')
  }),
  run: async ({ site, folder, message }, worker) => {
    const project = enter(worker, site);
    if (isRefusal(project)) return project;
    const { desk, actor } = worker;
    const link = vercel.get().repos[project.id];
    if (link)
      return refuse(
        `This project is built from https://github.com/${link.fullName}: a push to its branch ${link.branch} puts a change online by itself.`
      );
    const from = await folderOf(desk, folder);
    if (!from) return refuse(`${folder}: No such file or directory`);
    const files = await filesBelow(desk.volume, from);
    if (!files.length) return refuse(`${from} is empty.`);
    const { volume } = project;
    const root = project.root === '/' ? '' : project.root.replace(/\/$/, '');
    const before = await filesBelow(volume, project.root);
    if (before.length > 3 && files.length < before.length / 3)
      return refuse(
        `${from} has ${files.length} files, the site has ${before.length}. Only the whole site can be published; website_get brings it.`
      );
    const changed: string[] = [];
    const text = new TextDecoder();
    for (const { path } of files) {
      const data = await vfs.read(desk.volume, `${from === '/' ? '' : from}${path}`);
      const old = await vfs.read(volume, `${root}${path}`).catch(() => null);
      if (old && old.length === data.length && text.decode(old) === text.decode(data)) continue;
      await vfs.write(volume, `${root}${path}`, data);
      changed.push(path.slice(1));
    }
    for (const { path } of before)
      if (!files.some((file) => file.path === path)) {
        await vfs.rm(volume, `${root}${path}`);
        changed.push(`${path.slice(1)} (removed)`);
      }
    if (!changed.length) return refuse('Nothing is different from what is online.');
    const what = `${changed.slice(0, 5).join(', ')}${changed.length > 5 ? ` and ${changed.length - 5} more` : ''}`;
    const address = `https://${hostOf(project)}`;
    if (project.provider)
      return {
        text: `Uploaded. ${address} shows it now.`,
        did: `changed ${address}: ${message} (${what})`,
        minutes: 3
      };
    const built = await service('web').deploy(project.id, message.trim() || 'Update', { by: actor.name });
    return built.status === 'ready'
      ? {
          text: `Ready. ${address} shows the new version. Changed: ${what}`,
          did: `put a new version of ${address} online: ${message} (${what})`,
          minutes: 4
        }
      : refuse(
          `The build failed, ${address} still shows the old version: ${built.error ?? built.status}\n${built.log
            .slice(-12)
            .map(({ line }) => line)
            .join('\n')}`
        );
  }
};

export const startWebHands = (): Unsubscribe[] => [
  openTheDoor(),
  offerTools('vercel', ({ actor, keys }) =>
    projects().length && accountsOf(SERVICE).length && (roleOf(actor.id) || keys('vercel').length)
      ? [get, publish]
      : []
  )
];
