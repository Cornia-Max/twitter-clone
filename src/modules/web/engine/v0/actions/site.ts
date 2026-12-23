import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { SourceTree } from '../../builder/source';
import { runtimeLogs, web } from '../../state';
import { deployNow, headOf } from '../../../ui/vercel/engine/git';
import { vercel } from '../../../ui/vercel/engine/state';
import { siteUrl } from '../../probe';
import { openPage } from '../look';
import { keyMeant } from '../keys';
import { fileAt, followRepo, placeOf } from '../project';
import { chatOf, patchChat, workingCopyOf } from '../state';
import { orStop, rest, stopped } from './types';
import type { Deployment, HostingProject } from '@/contracts/web';
import type { Id } from '@/contracts/common';
import type { Action, Context, Done } from './types';

const nameOf = (project: HostingProject): string => new URL(siteUrl(project)).host;

/** What the compiler said last, without the lines every build prints. */
export function whyFailed({ log, error }: Deployment, lines = 30): string {
  const from = Math.max(0, log.length - lines);
  return `${error ?? 'The build failed.'}\n${log
    .slice(from)
    .map(({ line }) => line)
    .join('\n')
    .slice(-2600)}`;
}

/** A build that somebody else started, a push for example. */
async function finished(projectId: Id, id: Id, signal: AbortSignal): Promise<Deployment | undefined> {
  for (;;) {
    const found = web.get().projects[projectId]?.deployments.find((d) => d.id === id);
    if (!found || !['queued', 'building'].includes(found.status)) return found;
    await rest(400, signal);
  }
}

/** The changes go to GitHub as a commit, and Vercel builds that commit. */
async function push(
  { chatId, project, tell, signal }: Context & { project: HostingProject },
  message: string
): Promise<Deployment | { error: string }> {
  const link = vercel.get().repos[project.id];
  const github = tryService('github');
  if (!github?.commit) return { error: 'GitHub does not answer.' };
  const begun = clock.now();
  const touched = chatOf(chatId)?.touched ?? [];
  const tree = await SourceTree.load(placeOf(chatId).volume);
  const base = project.root === '/' ? '' : project.root;
  if (touched.length) {
    tell(`Pushing to ${link.fullName}`);
    const made = await github.commit({
      fullName: link.fullName,
      branch: link.branch,
      message,
      files: touched.map((path) => ({
        path: `${base}${path}`.slice(1),
        data: tree.files.get(path) ?? null
      }))
    });
    if (!made.ok && !/no changes/i.test(made.error)) return { error: made.error };
    patchChat(chatId, (chat) => void (chat.touched = []));
  }
  stopped(signal);
  tell('Building the new version');
  const head = await headOf(link.volume, link.branch);
  // The push itself may have started the build already.
  const own = web
    .get()
    .projects[project.id]?.deployments.find((d) => head && d.commit === head.sha && d.createdAt >= begun);
  if (own) return (await finished(project.id, own.id, signal)) ?? own;
  return orStop(deployNow(project.id, message), signal);
}

const publish: Action = {
  name: 'publish',
  args: 'message="Shorter headline, FAQ added"',
  about:
    'puts the project as it is now online: Vercel builds it, then the page is opened. In a project with a GitHub repository your changes are committed and pushed first. message: what is new, a few words.',
  kind: 'do',
  icon: 'publish',
  begin: (_args, { project }) =>
    project && vercel.get().repos[project.id] ? 'Pushing and publishing' : 'Publishing your site',
  button: () => 'Publish',
  async run({ message }, context) {
    const { chatId, project, tell, signal } = context;
    if (!project) return { ok: false, say: 'There is no code yet.' };
    const chat = chatOf(chatId)!;
    if (chat.broken?.length)
      return {
        ok: false,
        say: `Not published, the code does not compile:\n${chat.broken.join('\n').slice(0, 1500)}`
      };
    const before = project.productionId;
    const words = message?.slice(0, 100) || chat.versions.at(-1)?.title || 'Published from v0';
    const watch = setInterval(() => {
      const newest = web.get().projects[project.id]?.deployments[0];
      if (newest?.status === 'building' && newest.log.length > 2) tell('Building the new version');
    }, 700);
    let result: Deployment | { error: string };
    try {
      result = vercel.get().repos[project.id]
        ? await push({ ...context, project }, words)
        : await orStop(tryService('web')!.deploy(project.id, words), signal);
    } finally {
      clearInterval(watch);
    }
    if (!('id' in result)) return { ok: false, say: `Not published: ${result.error}`, label: result.error };
    if (result.status !== 'ready' && result.status !== 'superseded')
      return {
        ok: false,
        say: `Not published, the build on Vercel failed. What was online before still is. The log:\n${whyFailed(result)}`,
        label: `The build failed: ${result.error ?? 'see the log'}`
      };
    // After a rollback Vercel builds new versions without showing them. Whoever says "publish" wants to see this one.
    if (result.status === 'ready' && web.get().projects[project.id]?.productionId !== result.id)
      tryService('web')!.promote(project.id, result.id);
    patchChat(chatId, (c) => void (c.published = c.current));
    tell('Opening the site');
    const now = web.get().projects[project.id];
    const seen = await openPage(now, siteUrl(now));
    return {
      ok: seen.ok,
      say: `Published at ${siteUrl(now)}. ${seen.ok ? 'It opens' : 'But it does not open as it should'}. ${seen.text}`,
      label: seen.ok ? `Published at ${nameOf(now)}` : `Published, but the page has a problem`,
      changed: true,
      ...(before && { undo: { do: 'promote', projectId: project.id, deploymentId: before } })
    };
  }
};

const back: Action = {
  name: 'roll-back',
  args: '',
  about: 'puts the version that was online before the current one back online, at once.',
  kind: 'do',
  icon: 'publish',
  begin: () => 'Bringing the last version back',
  button: () => 'Bring the last version back',
  async run(_args, { project }) {
    const earlier = project?.deployments.find(
      ({ id, readyAt, status, target }) =>
        id !== project.productionId && readyAt && status !== 'error' && target !== 'preview'
    );
    if (!project || !earlier) return { ok: false, say: 'There is no earlier version that worked.' };
    const before = project.productionId;
    tryService('web')?.promote(project.id, earlier.id);
    const now = web.get().projects[project.id];
    const seen = await openPage(now, siteUrl(now));
    return {
      ok: seen.ok,
      say: `"${earlier.message}" is online again. ${seen.text}`,
      label: `Back to “${earlier.message.slice(0, 40)}”`,
      changed: true,
      ...(before && { undo: { do: 'promote', projectId: project.id, deploymentId: before } })
    };
  }
};

const log: Action = {
  name: 'read-log',
  args: 'of="build" (or of="functions")',
  about: 'the log of the newest build, or what the server functions and the browser reported lately.',
  kind: 'look',
  icon: 'log',
  begin: ({ of }) => (of === 'functions' ? 'Reading the function log' : 'Reading the build log'),
  run({ of }, { project }) {
    if (!project) return Promise.resolve({ ok: false, say: 'There is no project yet.' });
    if (of === 'functions') {
      const lines = (runtimeLogs.get().byProject[project.id] ?? []).slice(0, 40).reverse();
      return Promise.resolve({
        ok: true,
        say:
          lines
            .map((l) => `${l.level} ${l.method ?? ''} ${l.path} ${l.status ?? ''} ${l.message}`.slice(0, 300))
            .join('\n')
            .slice(-4000) || 'No function was called yet.',
        label: 'Read the function log'
      });
    }
    const [newest] = project.deployments;
    return Promise.resolve({
      ok: true,
      say: newest
        ? `Newest build "${newest.message}": ${newest.status}.\n${whyFailed({ ...newest, error: newest.error ?? '' }, 40)}`
        : 'Nothing was ever built.',
      label: 'Read the build log'
    });
  }
};

const test: Action = {
  name: 'test-site',
  args: '',
  about:
    'tries the published site with real requests: the page, the domain and its certificate, sign-up, payments, database and mail. For "does everything work?", and before you say that it does.',
  kind: 'look',
  icon: 'look',
  begin: () => 'Testing the site',
  run: (_args, { project }) =>
    Promise.resolve(
      project?.productionId
        ? { ok: true, say: 'the results follow.', changed: true, quiet: true }
        : { ok: false, say: 'Nothing is online yet.' }
    )
};

const open: Action = {
  name: 'open-page',
  args: 'path="/pricing"',
  about: 'opens a page of the published site like a visitor and tells what is on it and what goes wrong.',
  kind: 'look',
  icon: 'look',
  begin: ({ path = '/' }) => `Opening ${path === '/' ? 'the site' : path}`,
  async run({ path = '/' }, { project }) {
    if (!project) return { ok: false, say: 'There is no project yet.' };
    const seen = await openPage(project, new URL(path, siteUrl(project)).href);
    return { ok: seen.ok, say: seen.text, label: `Looked at ${path === '/' ? 'the site' : path}` };
  }
};

const read: Action = {
  name: 'read-file',
  args: 'path="lib/plans.json"',
  about: 'a file of the project that is not shown to you.',
  kind: 'look',
  icon: 'code',
  begin: ({ path = '' }) => `Reading ${path}`,
  async run({ path = '' }, { chatId }) {
    const file = fileAt(chatId, `/${path.replace(/^\.?\//, '')}`);
    if (!(await vfs.exists(file.volume, file.path))) return { ok: false, say: `${path} does not exist.` };
    return {
      ok: true,
      say: `<file path="${path}">\n${(await vfs.readText(file.volume, file.path)).slice(0, 16_000)}</file>`,
      label: `Read ${path}`
    };
  }
};

/** What has to be kept secret comes from the service that hands it out, or it is a key the person gave themselves. */
const SECRET_NAME = /SECRET|TOKEN|PASS|PRIVATE|CREDENTIAL|(^|_)KEY$/;
const SECRET_VALUE = /^(sk|rk|re|gh[pousr]|github_pat|whsec|eyJ|xox|AKIA|hf)[_-]|^[\w-]{40,}$/;

const value: Action = {
  name: 'set-value',
  args: 'name="NEXT_PUBLIC_SUPPORT_EMAIL" value="hello@tidewell.com"',
  about:
    'sets an environment variable: a value that is no secret, or a key the person gave in this conversation, written exactly in its short form (name="HF_TOKEN" value="hf_…Qx9d"). Other keys, passwords and tokens come from connect. It counts from the next publish on.',
  kind: 'do',
  icon: 'setting',
  begin: ({ name }) => `Setting ${name}`,
  button: ({ name }) => `Set ${name}`,
  run({ name = '', value: given = '' }, { project, chatId }): Promise<Done> {
    if (!project || !/^[A-Za-z_]\w*$/.test(name))
      return Promise.resolve({ ok: false, say: 'That is no name for a variable.' });
    const key = keyMeant(chatId, given);
    const text = key?.secret ?? given;
    if (key && /^NEXT_PUBLIC_/.test(name))
      return Promise.resolve({
        ok: false,
        say: 'Every visitor could read a key with that name. Leave NEXT_PUBLIC_ out and read it in server code.'
      });
    if (key && !key.works)
      return Promise.resolve({ ok: false, say: `${key.shown} does not work: ${key.what}. Tell the person.` });
    if (!key && /…/.test(text))
      return Promise.resolve({ ok: false, say: `They gave no key ${text} in this conversation.` });
    if (!key && ((SECRET_NAME.test(name) && !/^NEXT_PUBLIC_/.test(name)) || SECRET_VALUE.test(text)))
      return Promise.resolve({
        ok: false,
        say: `${name} is a secret. Use connect for the service, or let the person type it under Settings, Environment Variables.`
      });
    const earlier = project.env[name];
    tryService('web')?.updateProject(project.id, { env: { ...project.env, [name]: text } });
    return Promise.resolve({
      ok: true,
      say: `${name} is set. Publish, so that the site gets it.`,
      label: `${name} is set`,
      undo: { do: 'env', projectId: project.id, name, value: earlier }
    });
  }
};

const setting: Action = {
  name: 'set-project',
  args: 'framework="nextjs" root="/apps/web"',
  about:
    'changes how Vercel builds the project. framework: auto, nextjs, vite, astro, sveltekit, nuxtjs, remix, gatsby, angular, create-react-app, other. root: the folder with the package.json. Give only what changes. Redirects and rewrites go into the file vercel.json instead.',
  kind: 'do',
  icon: 'setting',
  begin: ({ framework, root }) =>
    framework ? `Setting the framework to ${framework}` : `Setting the root folder to ${root}`,
  button: () => 'Change the project settings',
  async run({ framework, root }, { project, chatId }) {
    if (!project || (!framework && !root)) return { ok: false, say: 'Nothing to change.' };
    const folder = root && `/${root.replace(/^[./]+|\/+$/g, '')}`;
    if (folder && !(await vfs.exists(project.volume, folder)))
      return { ok: false, say: `There is no folder ${folder} in the project.` };
    const patch = { ...(framework && { framework }), ...(folder && { root: folder }) };
    tryService('web')?.updateProject(project.id, patch);
    if (folder && placeOf(chatId).volume === workingCopyOf(chatId)) {
      // The copy begins at the root folder: with another one it is a copy of something else.
      patchChat(chatId, (chat) => void (chat.touched = []));
      await vfs.removeVolume(workingCopyOf(chatId));
      await followRepo(chatId);
    }
    const { volume, root: at } = placeOf(chatId);
    const there = (await SourceTree.load(volume, at)).paths();
    return {
      ok: true,
      say: `Changed. It counts from the next publish on.${folder ? ` Files in ${folder}: ${there.slice(0, 80).join(', ')}` : ''}`,
      label: [framework && `Framework: ${framework}`, folder && `Root folder: ${folder}`]
        .filter(Boolean)
        .join(', '),
      undo: {
        do: 'project',
        projectId: project.id,
        patch: {
          ...(framework && { framework: project.framework }),
          ...(folder && { root: project.root })
        }
      }
    };
  }
};

export const siteActions = [publish, back, log, test, open, read, value, setting];
export const published = (project: HostingProject | undefined): boolean => !!project?.productionId;
export const minutesAgo = (at: number): string => {
  const minutes = Math.round((clock.now() - at) / 60_000);
  return minutes < 1
    ? 'just now'
    : minutes < 90
      ? `${minutes} minutes ago`
      : `${Math.round(minutes / 60)} hours ago`;
};
