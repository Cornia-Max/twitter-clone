import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { currentAccount } from '@/world/accounts';
import { basename } from '@/kernel/vfs';
import { failureCode, listen, request } from '../host/network';
import { Fatal, options } from '../host/proc';
import { toText } from '../host/streams';
import { toBase64 } from './text';
import { idText, said, stamp, table } from './util';
import type { Fs } from '../host/fs';
import type { Proc, Program } from '../host/proc';
import type { EnvTarget, HostingProject, SimRequest, SimResponse, WebService } from '@/contracts/web';

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  json: 'application/json',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  wasm: 'application/wasm',
  csv: 'text/csv',
  py: 'text/x-python',
  pdf: 'application/pdf'
};
const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

/** What a static file server answers. */
export async function serveDirectory(
  fs: Fs,
  root: string,
  request: SimRequest,
  server: string
): Promise<SimResponse> {
  const headers: Record<string, string> = { server, date: new Date(clock.now()).toUTCString() };
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return { status: 501, headers, body: `Unsupported method ('${request.method}')` };
  const path = decodeURIComponent(new URL(request.url).pathname);
  const full = `${root}${path}`.replace(/\/+$/, '') || '/';
  let stat = path.split('/').includes('..') ? null : await fs.stat(full);
  if (stat?.type === 'dir') {
    if (!path.endsWith('/')) return { status: 301, headers: { ...headers, location: `${path}/` }, body: '' };
    const index = await fs.stat(`${full}/index.html`);
    if (!index) {
      const rows = (await fs.list(full)).map((s) => s.name + (s.type === 'dir' ? '/' : '')).sort();
      return {
        status: 200,
        headers: { ...headers, 'content-type': 'text/html; charset=utf-8' },
        body: `<!DOCTYPE HTML>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Directory listing for ${escape(path)}</title>\n</head>\n<body>\n<h1>Directory listing for ${escape(path)}</h1>\n<hr>\n<ul>\n${rows.map((r) => `<li><a href="${encodeURI(r)}">${escape(r)}</a></li>\n`).join('')}</ul>\n<hr>\n</body>\n</html>\n`
      };
    }
    stat = index;
  }
  if (!stat)
    return {
      status: 404,
      headers: { ...headers, 'content-type': 'text/html;charset=utf-8' },
      body: '<!DOCTYPE HTML>\n<html lang="en">\n    <head>\n        <meta charset="utf-8">\n        <title>Error response</title>\n    </head>\n    <body>\n        <h1>Error response</h1>\n        <p>Error code: 404</p>\n        <p>Message: File not found.</p>\n        <p>Error code explanation: 404 - Nothing matches the given URI.</p>\n    </body>\n</html>\n'
    };
  const type = TYPES[stat.name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
  const data = await fs.read(stat.path);
  const textual = /^text|json|javascript|svg/.test(type);
  return {
    status: 200,
    headers: { ...headers, 'content-type': type, 'content-length': String(data.length) },
    body: request.method === 'HEAD' ? '' : textual ? toText(data) : toBase64(data),
    ...(!textual && { encoding: 'base64' as const })
  };
}

/* --------------------------------------------------------- vercel -------------------------------------------------- */

const CLI = '50.1.2';
interface Link {
  projectId: string;
  orgId: string;
  projectName: string;
}

const paint = (p: Proc, code: string, text: string): string =>
  p.stderr.isTty ? `\x1b[${code}m${text}\x1b[0m` : text;
const authFile = (p: Proc): string => `${p.host.home}/.local/share/com.vercel.cli/auth.json`;

async function signedIn(p: Proc): Promise<{ username: string } | null> {
  const account = currentAccount('vercel');
  if (!account || account.restriction) return null;
  const at = p.args.findIndex((a) => /^(--token|-t)(=|$)/.test(a));
  const token = at < 0 ? p.env.VERCEL_TOKEN : (/=(.*)/.exec(p.args[at])?.[1] ?? p.args[at + 1]);
  if (token) {
    const { signInWith } = await import('@/modules/web/ui/vercel/engine/access');
    if (!signInWith(token)) return null;
  } else if (!(await p.fs.readText(authFile(p)).catch(() => '')).includes(account.id)) return null;
  return { username: account.username ?? account.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-') };
}

/** Device login: the terminal waits while the player signs in on vercel.com. */
async function vercelLogin(p: Proc): Promise<{ username: string }> {
  const code = idText(`${clock.now()}:${p.pid}`, 8)
    .toUpperCase()
    .replace(/^(.{4})/, '$1-');
  p.err(`\n  Visit ${paint(p, '1', `https://vercel.com/oauth/device?user_code=${code}`)}\n`);
  if (p.stdin.isTty) await p.ask(`  Press [ENTER] to open the browser `);
  const frames = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
  const began = clock.now();
  for (let i = 0; ; i++) {
    const account = currentAccount('vercel');
    if (account && !account.restriction && i > 12) {
      await p.fs.save(authFile(p), `${JSON.stringify({ user: account.id }, null, 2)}\n`);
      const username = account.username ?? account.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      p.err(
        `${p.stderr.isTty ? '\r\x1b[K' : ''}\n  ${paint(p, '1', 'Congratulations!')} You are now signed in.\n\n  To deploy something, run \`vercel\`.\n\n`
      );
      return { username };
    }
    if (clock.now() - began > 15 * 60_000)
      throw new Fatal('Error: The device code has expired. Please run `vercel login` again.', 1, false);
    if (p.stderr.isTty) p.err(`\r  ${frames[i % frames.length]} Waiting for authentication...`);
    await p.sleep(120);
  }
}

const service = (): WebService => {
  const web = tryService('web');
  if (!web)
    throw new Fatal(
      'Error: An unexpected error occurred: request to https://api.vercel.com failed, reason: getaddrinfo ENOTFOUND api.vercel.com',
      1,
      false
    );
  // Vercel's command line knows nothing of sites on other hosts.
  return { ...web, projects: () => web.projects().filter(({ provider }) => !provider) };
};

async function linked(p: Proc, root: string): Promise<HostingProject | null> {
  const text = await p.fs.readText(`${root}/.vercel/project.json`).catch(() => null);
  if (!text) return null;
  const project = service().project((JSON.parse(text) as Link).projectId);
  if (!project)
    p.err(
      `${paint(p, '33', 'Your Project was either deleted, transferred to a new Team, or you don’t have access to it anymore.')}\n`
    );
  return project ?? null;
}

async function link(p: Proc, root: string, owner: string, yes: boolean): Promise<HostingProject> {
  const web = service();
  const spot = p.fs.locate(root);
  const known = web.projects().find((o) => o.volume === spot.volume && (o.root || '/') === spot.path);
  const suggested =
    (known?.name ?? basename(root))
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'site';
  const ask = async (question: string, hint: string, fallback: string): Promise<string> => {
    if (yes) return fallback;
    if (!p.stdin.isTty)
      throw new Fatal(
        'Error: Command `vercel deploy` requires confirmation. Use option "--yes" to confirm.',
        1,
        false
      );
    return (
      (
        (await p.ask(`${paint(p, '1;32', '?')} ${paint(p, '1', question)} ${paint(p, '2', hint)} `)) ?? ''
      ).trim() || fallback
    );
  };
  if (!/^y/i.test(await ask(`Set up and deploy “${root.replace(p.host.home, '~')}”?`, '(Y/n)', 'yes')))
    throw new Fatal('Canceled. Project not set up.', 0, false);
  await ask('Which scope should contain your project?', owner, owner);
  let project = known;
  if (project) {
    if (!/^y/i.test(await ask(`Found project “${owner}/${project.name}”. Link to it?`, '(Y/n)', 'yes')))
      project = undefined;
  } else if (/^y/i.test(await ask('Link to existing project?', '(y/N)', 'no'))) {
    const name = await ask('What’s the name of your existing project?', '', '');
    project = web.projects().find((o) => o.name === name);
    if (!project) throw new Fatal(`Error: Project not found: ${name}`, 1, false);
  }
  if (!project) {
    let name = suggested;
    for (;;) {
      name = await ask('What’s your project’s name?', `(${suggested})`, suggested);
      if (!/^[a-z0-9][a-z0-9._-]{0,99}$/.test(name))
        p.err(
          `${paint(p, '31', '>>')} Project names must be lowercase and can include letters, digits, '.', '_' and '-'.\n`
        );
      else if (web.projects().some((o) => o.name === name))
        p.err(`${paint(p, '31', '>>')} Project “${name}” already exists, please use a different name.\n`);
      else break;
      if (yes) throw new Fatal(`Error: Project “${name}” already exists.`, 1, false);
    }
    const inside = await ask('In which directory is your code located?', './', './');
    const code = p.fs.locate(`${root}/${inside}`.replace(/\/\.?\/?$/, ''));
    project = web.createProject({ name, volume: code.volume, root: code.path });
  }
  await p.fs.save(
    `${root}/.vercel/project.json`,
    JSON.stringify({
      projectId: project.id,
      orgId: `team_${owner}`,
      projectName: project.name
    } satisfies Link)
  );
  await p.fs.save(
    `${root}/.vercel/README.md`,
    '> Why do I have a folder named ".vercel" in my project?\nThe ".vercel" folder is created when you link a directory to a Vercel project.\n\n> What does the "project.json" file contain?\nThe "project.json" file contains the ID of the Vercel project and of the user or team your Vercel project is owned by.\n\n> Should I commit the ".vercel" folder?\nNo, you should not share the ".vercel" folder with anyone.\n'
  );
  const ignore = `${root}/.gitignore`;
  const text = await p.fs.readText(ignore).catch(() => '');
  if (!/^\.vercel$/m.test(text))
    await p.fs.append(ignore, `${text && !text.endsWith('\n') ? '\n' : ''}.vercel\n`);
  p.err(
    `${paint(p, '2', `Linked to ${owner}/${project.name} (created .vercel and added it to .gitignore)`)}\n`
  );
  return project;
}

const age = (at: number): string => {
  const s = Math.max(0, Math.round((clock.now() - at) / 1000));
  return s < 60
    ? `${s}s`
    : s < 3600
      ? `${Math.floor(s / 60)}m`
      : s < 86_400
        ? `${Math.floor(s / 3600)}h`
        : `${Math.floor(s / 86_400)}d`;
};

export const vercel: Program = async (p) => {
  const { opts, all, rest } = options(
    p,
    'yfdvhtb:e:m:n:',
    {
      yes: 'y',
      prod: 'prod',
      production: 'prod',
      'token:': 'token',
      'name:': 'n',
      force: 'f',
      debug: 'd',
      version: 'v',
      'cwd:': 'cwd',
      'env:': 'e',
      'build-env:': 'b',
      'target:': 'target',
      'scope:': 'scope',
      logs: 'logs',
      'no-wait': 'nowait',
      'listen:': 'listen',
      confirm: 'y',
      help: 'h',
      'meta:': 'm',
      public: 'public'
    },
    { args: p.args.map((a) => (a === '-p' ? '--prod' : a)) }
  );
  const verbs =
    'deploy login logout whoami link ls list inspect logs domains env projects project rollback promote redeploy dev alias remove rm build pull help'.split(
      ' '
    );
  const verb = verbs.includes(rest[0]) ? (rest.shift() as string) : 'deploy';
  if (opts.v) return p.line(CLI);
  p.err(`${paint(p, '2', `Vercel CLI ${CLI}`)}\n`);
  if (opts.h || verb === 'help')
    return p.line(
      '\n  vercel [options] <command | path>\n\n  For deploy command help, run `vercel deploy --help`\n\n  Commands:\n\n    Basic\n\n      deploy               [path]      Performs a deployment (default)\n      dev                              Start a local development server\n      link                 [path]      Link local directory to a Vercel Project\n      ls | list            [app]       Lists deployments\n      login                            Logs into your account\n      logout                           Logs out of your account\n\n    Advanced\n\n      domains              [name]      Manages your domain names\n      env                              Manages the Environment Variables for your current Project\n      inspect              [id]        Displays information related to a deployment\n      logs                 [url]       Displays runtime logs for a deployment\n      projects                         Manages your Projects\n      promote              [url|id]    Promote an existing deployment to current\n      redeploy             [url|id]    Rebuild and deploy a previous deployment.\n      rollback             [url|id]    Quickly revert back to a previous deployment\n      whoami                           Displays the current username'
    );
  if (verb === 'login') {
    await vercelLogin(p);
    return 0;
  }
  if (verb === 'logout') {
    await p.fs.rm(authFile(p)).catch(() => undefined);
    return p.err('Success! Logged out!\n');
  }
  const root = p.path(
    typeof opts.cwd === 'string'
      ? opts.cwd
      : verb === 'deploy' || verb === 'link' || verb === 'dev'
        ? (rest[0] ?? '.')
        : '.'
  );
  if (verb === 'dev') {
    let port = Number(opts.listen ?? 3000);
    const project = await linked(p, root);
    let close: (() => void) | null = null;
    const base =
      (await p.fs.isDir(`${root}/public`)) && !(await p.fs.exists(`${root}/index.html`))
        ? `${root}/public`
        : root;
    while (!(close = listen(p.host, port, (r) => serveDirectory(p.fs, base, r, 'Vercel'))))
      p.err(`${paint(p, '33', `Port ${port++} is already in use.`)}\n`);
    p.err(`> Ready! Available at http://localhost:${port}${project ? ` (${project.name})` : ''}\n`);
    const { untilStopped } = await import('./python');
    return untilStopped(p, close);
  }

  let user = await signedIn(p);
  if (!user) {
    if (opts.token || p.env.VERCEL_TOKEN)
      throw new Fatal(
        'Error: The token provided via `--token` argument is not valid. Please provide a valid token.',
        1,
        false
      );
    if (!p.stdin.isTty)
      throw new Fatal(
        'Error: No existing credentials found. Please run `vercel login` or pass "--token"\nLearn More: https://err.sh/vercel/no-credentials-found',
        1,
        false
      );
    p.err('No existing credentials found. Please log in:\n');
    user = await vercelLogin(p);
  }
  const web = service();
  if (verb === 'whoami') return p.line(user.username);
  const owner = web.vercelTeam?.() ?? user.username;
  if (verb === 'projects' || verb === 'project') {
    const list = web.projects();
    return p.out(
      list.length
        ? table(
            [
              ['Project Name', 'Latest Production URL', 'Updated'],
              ...list.map((o) => [
                o.name,
                `https://${o.domains[0]?.name ?? o.defaultHost}`,
                age(o.deployments[0]?.createdAt ?? o.createdAt)
              ])
            ],
            [],
            3
          )
        : `> No projects found under ${owner}\n`
    );
  }

  if (verb === 'domains') {
    const [action = 'ls', name, target] = rest;
    if (action === 'ls') {
      const rows = web
        .domains()
        .map((d) => [
          d.name,
          d.registrar,
          d.nameservers.some((n) => n.includes('vercel-dns')) ? 'Vercel' : 'Third Party',
          age(d.registeredAt)
        ]);
      p.err(`> ${rows.length} Domain${rows.length === 1 ? '' : 's'} found under ${owner}\n`);
      return rows.length ? p.out(table([['Domain', 'Registrar', 'Nameservers', 'Age'], ...rows], [], 3)) : 0;
    }
    const project =
      (target ? web.projects().find((o) => o.name === target) : undefined) ?? (await linked(p, root));
    if (!name)
      throw new Fatal(
        `Error: Invalid number of arguments. Usage: \`vercel domains ${action} <domain> <project>\``,
        1,
        false
      );
    if (action === 'add') {
      if (!project)
        throw new Fatal('Error: Project not found. Usage: `vercel domains add <domain> <project>`', 1, false);
      try {
        web.addDomain(project.id, name);
      } catch (error) {
        throw new Fatal(`Error: ${error instanceof Error ? error.message : String(error)}`, 1, false);
      }
      p.err(`${paint(p, '36', '> Success!')} Domain ${name} added to project ${project.name}.\n`);
    } else if (action === 'rm' || action === 'remove') {
      const holder = web.projects().find((o) => o.domains.some((d) => d.name === name));
      if (!holder) throw new Fatal(`Error: Domain not found by "${name}" under ${owner}`, 1, false);
      if (!opts.y && !said(await p.ask(`> Are you sure you want to remove ${name}? [y/N] `), false)) return 0;
      web.removeDomain(holder.id, name);
      return p.err(`${paint(p, '36', '> Success!')} Domain ${name} removed\n`);
    } else if (action !== 'inspect')
      throw new Fatal(`Error: Please specify a valid subcommand: ls | inspect | add | rm`, 2, false);
    const holder = web.projects().find((o) => o.domains.some((d) => d.name === name));
    if (!holder) throw new Fatal(`Error: Domain not found by "${name}" under ${owner}`, 1, false);
    const config = web.domainConfig(holder.id, name);
    if (config.status === 'valid')
      return p.err(`  Domain ${name} is configured properly and serves ${holder.name}.\n`);
    if (config.status === 'issuing_certificate')
      return p.err(`  Generating SSL certificate for ${name}. This can take a few minutes.\n`);
    return p.err(
      `${paint(p, '33', `  WARNING! This Domain is not configured properly. To configure it you should set the following record${config.expected.length === 1 ? '' : 's'} on your DNS provider:`)}\n${config.expected.map((r) => `    ${r.type.padEnd(6)} ${r.name.padEnd(8)} ${r.value}`).join('\n')}\n  We will run a verification for you and you will receive an email upon completion.\n`
    );
  }

  let project = await linked(p, root);
  if (!project && (verb === 'deploy' || verb === 'link')) {
    if (!(await p.fs.isDir(root))) throw new Fatal(`Error: Could not find “${root}”`, 1, false);
    project = await link(p, root, owner, !!opts.y);
  }
  if (verb === 'link') return 0;
  if (!project)
    throw new Fatal(
      'Error: Your codebase isn’t linked to a project on Vercel. Run `vercel link` to begin.',
      1,
      false
    );

  const byUrl = (text?: string): HostingProject['deployments'][number] => {
    const wanted = text?.replace(/^https?:\/\//, '').replace(/\/$/, '');
    const found = wanted
      ? project?.deployments.find((d) => d.host === wanted || d.id === wanted)
      : project?.deployments.find((d) => d.id === project?.productionId);
    if (!found)
      throw new Fatal(
        `Error: Can’t find the deployment "${text ?? 'production'}" under the context "${owner}"`,
        1,
        false
      );
    return found;
  };
  switch (verb) {
    case 'ls':
    case 'list':
      p.err(`> Deployments for ${owner}/${project.name}\n\n`);
      return p.out(
        table(
          [
            ['Age', 'Deployment', 'Status', 'Environment', 'Duration'],
            ...project.deployments.slice(0, 20).map((d) => [
              age(d.createdAt),
              `https://${d.host ?? project?.defaultHost}`,
              {
                ready: '● Ready',
                error: '● Error',
                building: '● Building',
                queued: '● Queued',
                superseded: '● Ready'
              }[d.status],
              d.target === 'preview' ? 'Preview' : 'Production',
              d.readyAt ? `${Math.round((d.readyAt - d.createdAt) / 1000)}s` : '--'
            ])
          ],
          [],
          3
        )
      );
    case 'inspect': {
      const d = byUrl(rest[0]);
      p.err(`> Fetched deployment "${d.host}" in ${owner}\n\n`);
      p.err(
        `  General\n\n    id\t\t${d.id}\n    name\t${project.name}\n    target\t${d.target ?? 'production'}\n    status\t● ${d.status[0].toUpperCase()}${d.status.slice(1)}\n    url\t\thttps://${d.host}\n    created\t${stamp(p.host, '%a %b %d %Y %H:%M:%S GMT%z', d.createdAt)} [${age(d.createdAt)} ago]\n\n`
      );
      if (opts.logs) p.out(d.log.map((l) => `${new Date(l.at).toISOString()}  ${l.line}\n`).join(''));
      return 0;
    }
    case 'logs':
      for (const line of web.runtimeLogs(project.id).slice(-100))
        p.line(
          `${stamp(p.host, '%H:%M:%S', line.at)}  ${line.method} ${line.status}  ${line.path}  ${line.message ?? ''}`.trimEnd()
        );
      return 0;
    case 'env': {
      const [action = 'ls', name, place] = rest;
      const PLACES: EnvTarget[] = ['production', 'preview', 'development'];
      if (place && !PLACES.includes(place as EnvTarget))
        throw new Fatal(`Error: Environment "${place}" was not found.`, 1, false);
      const targets = place ? [place as EnvTarget] : PLACES;
      if (action === 'ls' || action === 'list') {
        const by = PLACES.map((target) => web.envOf(project!.id, target));
        const names = [...new Set(by.flatMap(Object.keys))];
        if (!names.length) return p.err(`> No Environment Variables found for ${owner}/${project.name}\n`);
        p.err(`> Environment Variables found for ${owner}/${project.name}\n\n`);
        return p.out(
          table(
            [
              ['name', 'value', 'environments'],
              ...names.map((n) => [
                n,
                'Encrypted',
                PLACES.filter((_, i) => n in by[i])
                  .map((target) => target[0].toUpperCase() + target.slice(1))
                  .join(', ')
              ])
            ],
            [],
            6
          )
        );
      }
      if (action === 'add') {
        const key = name ?? (await p.ask('? What’s the name of the variable? '))?.trim();
        if (!key || !/^[A-Za-z_]\w*$/.test(key))
          throw new Fatal(
            'Error: The name of your Environment Variable contains invalid characters. Only letters, digits, and underscores are allowed.',
            1,
            false
          );
        const value = p.stdin.isTty
          ? await p.ask(`? What’s the value of ${key}? `, { secret: true })
          : (await p.stdin.text()).trim();
        if (value === null) return 1;
        web.setEnv(project.id, { key, value, targets });
        return p.err(`Added Environment Variable ${key} to Project ${project.name}\n`);
      }
      if (action === 'rm' || action === 'remove') {
        if (!name || !targets.some((target) => name in web.envOf(project!.id, target)))
          throw new Fatal('Error: Environment Variable was not found.', 1, false);
        web.setEnv(project.id, { key: name, targets });
        return p.err(`Removed Environment Variable ${name} from Project ${project.name}\n`);
      }
      if (action === 'pull') {
        const file = name ?? '.env.local';
        await p.fs.write(
          p.path(file),
          `# Created by Vercel CLI\n${Object.entries(web.envOf(project.id, 'development'))
            .map(([k, v]) => `${k}=${JSON.stringify(v)}\n`)
            .join('')}`
        );
        return p.err(`Created ${file} file\n`);
      }
      throw new Fatal('Error: Please specify a valid subcommand: ls | add | rm | pull', 2, false);
    }
    case 'promote':
    case 'rollback': {
      const target =
        verb === 'rollback' && !rest[0]
          ? project.deployments.filter(
              (d) => d.target !== 'preview' && d.status === 'ready' && d.id !== project?.productionId
            )[0]
          : byUrl(rest[0]);
      if (!target)
        throw new Fatal('Error: There is no earlier production deployment to roll back to.', 1, false);
      web.promote(project.id, target.id);
      return p.err(
        `Success! ${project.name} was ${verb === 'rollback' ? 'rolled back' : 'promoted'} to ${target.host} (${target.id})\n`
      );
    }
    case 'remove':
    case 'rm':
      if (
        !opts.y &&
        !said(
          await p.ask(
            `> Are you sure you want to remove project ${project.name} and all its deployments? [y/N] `
          ),
          false
        )
      )
        return 0;
      await web.removeProject(project.id);
      await p.fs.rm(`${root}/.vercel`).catch(() => undefined);
      return p.err(`${paint(p, '36', '> Success!')} Removed ${project.name}\n`);
    case 'alias':
    case 'build':
    case 'pull':
      throw new Fatal(
        verb === 'alias'
          ? 'Error: Use `vercel domains add <domain>` to attach a domain to the project.'
          : 'Error: Builds run on Vercel. Use `vercel deploy`.',
        1,
        false
      );
  }

  if (all.e?.length)
    web.updateProject(project.id, {
      env: {
        ...project.env,
        ...Object.fromEntries(all.e.map((e) => [e.slice(0, e.indexOf('=')), e.slice(e.indexOf('=') + 1)]))
      }
    });
  const target =
    opts.prod || opts.target === 'production' || !project.productionId ? 'production' : 'preview';
  const git = await import('../git/repo').then((m) => m.headOf(p.fs, root)).catch(() => null);
  const began = clock.now();
  const building =
    verb === 'redeploy'
      ? web.deploy(project.id, 'Redeploy', { target, redeployOf: byUrl(rest[0]).id })
      : web.deploy(project.id, git?.message.split('\n')[0] ?? 'vercel deploy', {
          target,
          commit: git?.sha,
          branch: git?.branch
        });
  let finished = false;
  void building.finally(() => (finished = true)).catch(() => undefined);
  const spent = (): string => paint(p, '2', `[${age(began).replace(/^0s$/, '1s')}]`);
  const latest = (): HostingProject['deployments'][number] | undefined =>
    web.project((project as HostingProject).id)?.deployments[0];
  await p.sleep(150);
  const current = latest();
  p.err(`Inspect: https://vercel.com/${owner}/${project.name}/${current?.id ?? ''} ${spent()}\n`);
  const label = target === 'production' ? 'Production' : 'Preview';
  if (opts.nowait) {
    p.err(`${label}: https://${current?.host} ${spent()}\n`);
    return p.stdout.isTty ? 0 : p.out(`https://${current?.host}`);
  }
  let shown = 0;
  while (!finished) {
    const d = latest();
    if (d && opts.logs)
      for (const l of d.log.slice(shown))
        p.err(`${paint(p, '2', new Date(l.at).toISOString())}  ${l.line}\n`);
    else if (d && p.stderr.isTty)
      p.err(
        `\r\x1b[K${{ queued: 'Queued', building: 'Building', ready: 'Completing', error: 'Error', superseded: 'Canceled' }[d.status]}: ${paint(p, '2', (d.log.at(-1)?.line ?? '').slice(0, Math.max(10, p.cols - 14)))}`
      );
    shown = d?.log.length ?? 0;
    await p.sleep(200);
  }
  if (p.stderr.isTty && !opts.logs) p.err('\r\x1b[K');
  const done = await p.race(building);
  if (done.status !== 'ready') {
    p.err(
      done.log
        .slice(-12)
        .map((l) => `${l.line}\n`)
        .join('')
    );
    throw new Fatal(
      `Error: ${done.error ?? `The deployment was ${done.status === 'superseded' ? 'canceled' : 'not successful'}`}\nCheck your logs at https://vercel.com/${owner}/${project.name}/${done.id} or run \`vercel inspect ${done.host} --logs\``,
      1,
      false
    );
  }
  p.err(`${label}: https://${done.host ?? project.defaultHost} ${spent()}\n`);
  const main =
    web.project(project.id)?.domains.find((d) => d.verified && !d.redirect)?.name ?? project.defaultHost;
  if (target === 'production' && main !== done.host) p.err(`Aliased: https://${main} ${spent()}\n`);
  if (!p.stdout.isTty) p.out(`https://${done.host ?? project.defaultHost}`);
  return 0;
};

/* --------------------------------------------------------- stripe -------------------------------------------------- */

interface StripeEvent {
  id: string;
  type: string;
  created: number;
}
const stripeConfig = (p: Proc): string => `${p.host.home}/.config/stripe/config.toml`;
const form = (values: Record<string, string>): string => new URLSearchParams(values).toString();

async function stripeApi<T>(p: Proc, key: string, method: string, path: string, body?: string): Promise<T> {
  let answer: SimResponse;
  try {
    answer = await p.race(
      request(p.host, {
        url: `https://api.stripe.com${path}`,
        method,
        headers: {
          authorization: `Bearer ${key}`,
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': 'Stripe/v1 stripe-cli/1.33.0'
        },
        body: body ?? null
      })
    );
  } catch (error) {
    p.job.check();
    if (!failureCode(error)) throw error;
    throw new Fatal(
      `Request failed: Get "https://api.stripe.com${path}": dial tcp: lookup api.stripe.com: no such host`,
      1,
      false
    );
  }
  const data = JSON.parse(answer.body || '{}') as T & { error?: { message?: string } | string };
  if (answer.status >= 400)
    throw new Fatal(
      typeof data.error === 'string'
        ? data.error
        : `Request failed, status=${answer.status}, body=${JSON.stringify(data, null, 2)}`,
      1,
      false
    );
  return data;
}

export const stripe: Program = async (p) => {
  const { opts, all, rest } = options(p, 'd:f:e:i', {
    'api-key:': 'key',
    interactive: 'i',
    'forward-to:': 'f',
    'events:': 'e',
    live: 'live',
    'data:': 'd',
    version: 'v',
    'add:': 'add',
    'override:': 'override',
    'print-secret': 'secret',
    'project-name:': 'project',
    'limit:': 'limit'
  });
  const [verb, ...args] = rest;
  if (opts.v || verb === 'version') return p.line('stripe version 1.33.0');
  if (!verb)
    return p.line(
      "The official command-line tool to interact with Stripe.\n\nBefore using the CLI, you'll need to login:\n\n  $ stripe login\n\nIf you're working on multiple projects, you can run the login command with the\n--project-name flag:\n\n  $ stripe login --project-name rocket-rides\n\nWebhook commands:\n  listen      Listen for webhook events\n  trigger     Trigger test webhook events\n\nStripe commands:\n  logs        Interact with Stripe API request logs\n  events resend\n\nResource commands:\n  get         Quickly retrieve resources from Stripe\n  post        Create resources in Stripe"
    );
  const saved = /test_mode_api_key = ['"](.+?)['"]/.exec(
    await p.fs.readText(stripeConfig(p)).catch(() => '')
  )?.[1];
  if (verb === 'login') {
    let key: string | undefined = typeof opts.key === 'string' ? opts.key : p.env.STRIPE_API_KEY;
    if (!key) {
      p.line(
        'To authenticate with Stripe, copy a secret or restricted key from\nhttps://dashboard.stripe.com/test/apikeys'
      );
      key = (await p.ask('Enter your API key: ', { secret: true }))?.trim();
    }
    if (!key || !/^(sk|rk)_(test|live)_/.test(key))
      throw new Fatal('you need to provide a valid API key (sk_test_... or rk_test_...)', 1, false);
    const account = await stripeApi<{ id: string; settings?: { dashboard?: { display_name?: string } } }>(
      p,
      key,
      'GET',
      '/v1/account'
    );
    await p.fs.save(
      stripeConfig(p),
      `[default]\ndevice_name = '${p.host.name}'\ndisplay_name = '${account.settings?.dashboard?.display_name ?? ''}'\naccount_id = '${account.id}'\ntest_mode_api_key = '${key}'\n`
    );
    await p.fs.chmod(stripeConfig(p), 0o600);
    return p.line(
      `\nDone! The Stripe CLI is configured for ${account.settings?.dashboard?.display_name ?? 'your account'} with account id ${account.id}\n\nPlease note: this key will expire after 90 days, at which point you'll need to re-authenticate.`
    );
  }
  if (verb === 'logout') {
    await p.fs.rm(stripeConfig(p)).catch(() => undefined);
    return p.line('Credentials have been cleared for the default project.');
  }
  const key = typeof opts.key === 'string' ? opts.key : (p.env.STRIPE_API_KEY ?? saved);
  if (!key)
    throw new Fatal(
      'You have not configured API keys yet. Running `stripe login`...\nyou need to run `stripe login` first',
      1,
      false
    );

  switch (verb) {
    case 'get':
    case 'post':
    case 'delete': {
      const path = args[0]?.startsWith('/') ? args[0] : `/v1/${args[0] ?? ''}`;
      const data = await stripeApi<unknown>(p, key, verb.toUpperCase(), path, all.d?.join('&'));
      return p.line(JSON.stringify(data, null, 2));
    }
    case 'balance':
      return p.line(JSON.stringify(await stripeApi<unknown>(p, key, 'GET', '/v1/balance'), null, 2));
    case 'customers':
    case 'payment_intents':
    case 'products':
    case 'prices':
    case 'subscriptions':
    case 'events': {
      const [action = 'list', id] = args;
      const path = `/v1/${verb}`;
      if (action === 'list')
        return p.line(
          JSON.stringify(
            await stripeApi<unknown>(p, key, 'GET', `${path}?limit=${opts.limit ?? 10}`),
            null,
            2
          )
        );
      if (action === 'retrieve' && id)
        return p.line(JSON.stringify(await stripeApi<unknown>(p, key, 'GET', `${path}/${id}`), null, 2));
      if (action === 'create')
        return p.line(
          JSON.stringify(await stripeApi<unknown>(p, key, 'POST', path, all.d?.join('&')), null, 2)
        );
      throw new Fatal(`unknown command "${action}" for "stripe ${verb}"`, 1, false);
    }
    case 'trigger': {
      const [event] = args;
      const fixtures: Record<string, [path: string, body: Record<string, string>][]> = {
        'payment_intent.succeeded': [
          [
            '/v1/payment_intents',
            {
              amount: '2000',
              currency: 'usd',
              confirm: 'true',
              payment_method: 'pm_card_visa',
              'payment_method_types[0]': 'card'
            }
          ]
        ],
        'payment_intent.payment_failed': [
          [
            '/v1/payment_intents',
            {
              amount: '2000',
              currency: 'usd',
              confirm: 'true',
              payment_method: 'pm_card_chargeDeclined',
              'payment_method_types[0]': 'card'
            }
          ]
        ],
        'payment_intent.created': [
          ['/v1/payment_intents', { amount: '2000', currency: 'usd', 'payment_method_types[0]': 'card' }]
        ],
        'customer.created': [['/v1/customers', { description: '(created by Stripe CLI)' }]],
        'product.created': [['/v1/products', { name: 'myproduct', description: '(created by Stripe CLI)' }]]
      };
      if (!event || !fixtures[event])
        throw new Fatal(
          `${event ? `The event \`${event}\` is not supported by Stripe CLI. ` : ''}To trigger unsupported events, use the Stripe API or Dashboard to perform actions that lead to the event you want to trigger.\n\nSupported events:\n${Object.keys(
            fixtures
          )
            .map((f) => `  ${f}`)
            .join('\n')}`,
          1,
          false
        );
      for (const [path, body] of fixtures[event]) {
        p.line(
          `Setting up fixture for: ${path.split('/').pop()?.replace(/s$/, '')}\nRunning fixture for: ${path.split('/').pop()?.replace(/s$/, '')}`
        );
        await stripeApi<unknown>(p, key, 'POST', path, form(body)).catch((error: unknown) => {
          if (!(error instanceof Fatal) || !event.endsWith('failed')) throw error;
        });
      }
      return p.line('Trigger succeeded! Check dashboard for event details.');
    }
    case 'listen': {
      const secret = `whsec_${idText(`whsec:${key}`, 64)}`;
      if (opts.secret) return p.line(secret);
      let last =
        (await stripeApi<{ data?: StripeEvent[] }>(p, key, 'GET', '/v1/events?limit=1')).data?.[0]?.created ??
        Math.floor(clock.now() / 1000);
      const seen = new Set<string>();
      p.err(
        `> Ready! You are using Stripe API Version [2025-11-17.clover]. Your webhook signing secret is ${paint(p, '1', secret)} (^C to quit)\n`
      );
      const only = typeof opts.e === 'string' ? opts.e.split(',') : null;
      const target =
        typeof opts.f === 'string'
          ? /^https?:/.test(opts.f)
            ? opts.f
            : opts.f.startsWith(':') || /^\d+/.test(opts.f)
              ? `http://localhost:${opts.f.replace(/^:/, '')}`
              : `http://${opts.f}`
          : null;
      for (;;) {
        await p.sleep(2000);
        const { data = [] } = await stripeApi<{ data?: StripeEvent[] }>(
          p,
          key,
          'GET',
          `/v1/events?limit=20&created[gte]=${last}`
        );
        for (const event of [...data].reverse()) {
          if (seen.has(event.id) || (only && !only.includes(event.type) && !only.includes('*'))) continue;
          seen.add(event.id);
          last = Math.max(last, event.created);
          const time = (): string => stamp(p.host, '%Y-%m-%d %H:%M:%S', clock.now());
          p.line(`${time()}   --> ${paint(p, '1', event.type)} [${event.id}]`);
          if (!target) continue;
          const body = JSON.stringify(event);
          const at = Math.floor(clock.now() / 1000);
          const hmac = await crypto.subtle.importKey(
            'raw',
            new TextEncoder().encode(secret),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['sign']
          );
          const signature = Array.from(
            new Uint8Array(await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode(`${at}.${body}`))),
            (b) => b.toString(16).padStart(2, '0')
          ).join('');
          try {
            const answer = await p.race(
              request(p.host, {
                url: target,
                method: 'POST',
                headers: {
                  'content-type': 'application/json; charset=utf-8',
                  'stripe-signature': `t=${at},v1=${signature}`,
                  'user-agent': 'Stripe/1.0 (+https://stripe.com/docs/webhooks)'
                },
                body
              })
            );
            p.line(
              `${time()}  <--  [${paint(p, answer.status < 300 ? '32' : '31', String(answer.status))}] POST ${target} [${event.id}]`
            );
          } catch (error) {
            p.job.check();
            p.err(
              `${time()}            [ERROR] Failed to POST: Post "${target}": ${failureCode(error) === 'ECONNREFUSED' ? 'dial tcp 127.0.0.1: connect: connection refused' : String(error)}\n`
            );
          }
        }
      }
    }
    default:
      throw new Fatal(`unknown command "${verb}" for "stripe"`, 1, false);
  }
};
