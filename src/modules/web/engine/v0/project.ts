import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { service, tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { needsOf, setAuto, siteOf } from '@/world/connect';
import { runBuild } from '../builder/build';
import { BuildLog } from '../builder/output';
import { BuildError, SourceTree } from '../builder/source';
import { isText, mimeOf } from '../files';
import { peek } from '../probe';
import { forgetManifest } from '../routes';
import { web } from '../state';
import { PREVIEW_HOSTS } from './hook';
import { chatOf, codeOf, historyOf, patchChat, v0 } from './state';
import type { Need, Site } from '@/contracts/connect';
import type { Deployment, HostingProject } from '@/contracts/web';
import type { Id } from '@/contracts/common';

/* The project of a chat: its files, its versions, the preview and the project on Vercel. */

/** Every text file by absolute path. */
export async function textsOf(volume: string, root = '/'): Promise<Map<string, string>> {
  const tree = await SourceTree.load(volume, root);
  return new Map(
    tree.paths().flatMap((path): [string, string][] => {
      const code =
        /\.(tsx?|jsx?|mjs|cjs|css|json|md|html|sql|txt|prisma|ya?ml|env\.example)$|\/\.env\.example$|\/\.gitignore$/;
      return code.test(path) || isText(mimeOf(path)) ? [[path, tree.text(path)!]] : [];
    })
  );
}

export const projectOf = (chatId: Id): HostingProject | undefined => {
  const id = chatOf(chatId)?.projectId;
  return id ? web.get().projects[id] : undefined;
};

/** The project on Vercel is there from the first file on: accounts are connected to it and it has its address. */
export function ensureProject(chatId: Id): HostingProject {
  const known = projectOf(chatId);
  if (known) return known;
  const chat = chatOf(chatId)!;
  const project = service('web').createProject({
    name: chat.site?.name || chat.title,
    volume: codeOf(chatId),
    framework: 'auto'
  });
  patchChat(chatId, (c) => void (c.projectId = project.id));
  if (chat.auto !== undefined) setAuto(project.id, chat.auto);
  return project;
}

export async function siteOfChat(chatId: Id): Promise<Site | null> {
  const chat = chatOf(chatId);
  const project = projectOf(chatId);
  if (!chat || !project) return null;
  return siteOf(project.id, chat.site?.name || chat.title, await textsOf(project.volume, project.root));
}
export async function needsOfChat(chatId: Id): Promise<Need[]> {
  const site = await siteOfChat(chatId);
  return site ? needsOf(site) : [];
}

/* ------------------------------------------------------- versions ------------------------------------------------- */

export async function saveVersion(chatId: Id, title: string): Promise<number> {
  const project = projectOf(chatId);
  const tree = await SourceTree.load(project?.volume ?? codeOf(chatId), project?.root);
  const n = (chatOf(chatId)?.versions.at(-1)?.n ?? 0) + 1;
  await tree.save(`${historyOf(chatId)}_${n}`);
  patchChat(chatId, (chat) => {
    chat.versions.push({ n, at: clock.now(), title, files: tree.files.size });
    chat.current = n;
  });
  return n;
}

export async function restoreVersion(chatId: Id, n: number): Promise<void> {
  const project = projectOf(chatId);
  if (!project) return;
  const wanted = await SourceTree.load(`${historyOf(chatId)}_${n}`);
  const now = await SourceTree.load(project.volume, project.root);
  const at = (path: string): string => (project.root === '/' ? path : project.root + path);
  for (const path of now.paths()) if (!wanted.has(path)) await vfs.rm(project.volume, at(path));
  for (const [path, data] of wanted.files) await vfs.write(project.volume, at(path), data);
  patchChat(chatId, (chat) => void (chat.current = n));
  await buildPreview(chatId);
}

/* -------------------------------------------------------- preview ------------------------------------------------- */

const deploymentOf = (chatId: Id): Deployment | undefined => {
  const preview = chatOf(chatId)?.preview;
  return (
    preview && {
      id: preview.id,
      createdAt: preview.at,
      readyAt: preview.at,
      status: 'ready',
      message: '',
      log: [],
      volume: preview.volume,
      target: 'preview',
      host: preview.host
    }
  );
};

export function findPreview(host: string): { project: HostingProject; deployment?: Deployment } | null {
  const chat = Object.values(v0.get().chats).find(({ preview }) => preview?.host === host);
  const project = chat?.projectId ? web.get().projects[chat.projectId] : undefined;
  return chat && project ? { project, deployment: deploymentOf(chat.id) } : null;
}

const running = new Map<Id, Promise<string[] | null>>();

/** Compiles the code as it is now. Resolves with what the compiler says, or null when it worked. One build per chat at a time. */
export function buildPreview(chatId: Id): Promise<string[] | null> {
  const next = (running.get(chatId) ?? Promise.resolve(null)).catch(() => null).then(() => compile(chatId));
  running.set(chatId, next);
  return next;
}

async function compile(chatId: Id): Promise<string[] | null> {
  const project = projectOf(chatId);
  if (!project) return null;
  const id = newId('pre');
  const volume = `dep_${id}`;
  try {
    const tree = await SourceTree.load(project.volume, project.root);
    const { files } = await runBuild(
      { tree, framework: project.framework, env: project.env, seed: id },
      new BuildLog()
    );
    for (const [path, data] of files) await vfs.write(volume, path, data);
  } catch (error) {
    await vfs.removeVolume(volume);
    const lines =
      error instanceof BuildError
        ? [error.message, ...error.lines]
        : [error instanceof Error ? error.message : String(error)];
    patchChat(chatId, (chat) => void (chat.broken = lines));
    return lines;
  }
  const old = chatOf(chatId)?.preview;
  web.set((s) => {
    s.deployedEnv[id] = { ...s.projects[project.id]?.env };
    if (old) delete s.deployedEnv[old.id];
  });
  patchChat(chatId, (chat) => {
    chat.broken = undefined;
    chat.preview = {
      id,
      volume,
      at: clock.now(),
      host: old?.host ?? `vm-${chatId.replace(/\W|_/g, '').slice(-14).toLowerCase()}${PREVIEW_HOSTS}`
    };
  });
  if (old) {
    forgetManifest(old.volume);
    await vfs.removeVolume(old.volume);
  }
  return null;
}

/** Opens the pages out of sight. What is wrong with them, in words Claude can use; nothing when they are fine. */
export async function lookAt(chatId: Id, paths: string[]): Promise<string[]> {
  const deployment = deploymentOf(chatId);
  if (!deployment) return [];
  const wrong: string[] = [];
  for (const path of paths) {
    const { page, errors } = await peek(deployment, `https://${deployment.host}${path}`);
    for (const error of new Set(errors)) wrong.push(`${path}: ${error}`);
    if (!page) wrong.push(`${path}: the page did not finish loading`);
    else {
      if (page.text.trim().length < 40) wrong.push(`${path}: the page is almost empty`);
      if (page.overflow) wrong.push(`${path}: the content is wider than the screen`);
      if (page.brokenImages) wrong.push(`${path}: ${page.brokenImages} pictures do not load`);
    }
  }
  return wrong.slice(0, 8);
}

/* -------------------------------------------------------- publish ------------------------------------------------- */

export function publish(chatId: Id): Promise<Deployment> | null {
  const project = projectOf(chatId);
  const chat = chatOf(chatId);
  if (!project || !chat) return null;
  return service('web').deploy(project.id, chat.versions.at(-1)?.title ?? 'Published from v0');
}

export async function removeChat(chatId: Id): Promise<void> {
  const chat = chatOf(chatId);
  if (!chat) return;
  if (chat.preview) {
    forgetManifest(chat.preview.volume);
    await vfs.removeVolume(chat.preview.volume);
  }
  for (const { n } of chat.versions) await vfs.removeVolume(`${historyOf(chatId)}_${n}`);
  // A site that visitors use stays on Vercel; it is deleted there.
  if (chat.projectId && !projectOf(chatId)?.productionId)
    await tryService('web')?.removeProject(chat.projectId);
  v0.set((s) => void delete s.chats[chatId]);
  if (!Object.values(web.get().projects).some(({ volume }) => volume === codeOf(chatId)))
    await vfs.removeVolume(codeOf(chatId));
}
