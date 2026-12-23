import { bus } from '@/kernel/bus';
import { vfs } from '@/kernel/vfs';
import { currentAccount } from '@/world/accounts';
import { isText, mimeOf } from '../../../engine/files';
import { web } from '../../../engine/state';
import { SERVICE } from './state';
import type { HostingProject } from '@/contracts/web';
import type { Id, Unsubscribe } from '@/contracts/common';

/**
 * What Vercel's own people see in the files of a suspended account. Its addresses only answer with the notice that it is
 * suspended, so whoever has to judge an appeal needs the deployment itself.
 */
const found = new Map<Id, Contents>();

interface Contents {
  text: string;
  /** Nothing in it takes anything from a visitor. */
  harmless: boolean;
}

export const contentsOf = (projectId: Id): string | undefined => found.get(projectId)?.text;

/** Every project was read and none of them asks visitors for anything. */
export const nothingFound = (): boolean =>
  found.size > 0 && [...found.values()].every(({ harmless }) => harmless);

const words = (html: string): string =>
  html
    .replace(/<(script|style|svg|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export async function readDeployment(project: HostingProject): Promise<Contents | undefined> {
  const live = project.deployments.find(({ id }) => id === project.productionId);
  if (!live) return undefined;
  const files = (await vfs.tree(live.volume, '/')).filter(({ type }) => type === 'file');
  const pages: string[] = [];
  let [form, secret] = [false, false];
  for (const { path, size } of files) {
    if (!isText(mimeOf(path)) || size > 2_000_000) continue;
    const text = await vfs.readText(live.volume, path);
    form ||= /<form\b|["']form["']\s*,\s*\{/i.test(text);
    secret ||= /type["']?\s*[:=]\s*["']?password|cc-number|current-password/i.test(text);
    if (/\.html?$/.test(path) && pages.length < 4) pages.push(`${path}: "${words(text).slice(0, 400)}"`);
  }
  const text = [
    `${files.length} files, functions: ${live.output?.functions.join(', ') || 'none'}`,
    `forms: ${form ? 'yes' : 'none'}, fields for passwords or card numbers: ${secret ? 'YES' : 'none'}`,
    ...pages
  ].join('; ');
  return { text, harmless: !form && !secret };
}

async function openProjects(): Promise<void> {
  found.clear();
  if (!currentAccount(SERVICE)?.restriction) return;
  for (const project of Object.values(web.get().projects).slice(0, 8)) {
    const contents = await readDeployment(project).catch(() => undefined);
    if (contents) found.set(project.id, contents);
  }
}

export const startReview = (): Unsubscribe[] => {
  const look = (): void => void openProjects();
  look();
  return [
    bus.on('account.restricted', look),
    bus.on('account.restored', look),
    bus.on('site.deployed', look)
  ];
};
