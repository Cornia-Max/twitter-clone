import { bus } from '@/kernel/bus';
import { clock, DAY, SECOND } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { cameOut, openPlace, tellTalk } from '@/world/buzz';
import { notify } from '@/world/comms';
import { playerName } from '@/world/player';
import { hostedProject } from '../hosted/hook';
import { isText, mimeOf } from '../files';
import { logRuntime } from '../logs';
import { peek, siteUrl, writeComment } from '../probe';
import { productionOf } from '../resolve';
import { web } from '../state';
import { siteTotals } from '../visitors';
import { BOX_PATH, SMILEYS } from './script';
import { added } from './serve';
import { editThread, siteTalk, threadAt } from './state';
import type { Room, Said } from '@/world/buzz';
import type { PageMeasure } from '../shim';
import type { HostingProject } from '@/contracts/web';
import type { Id, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody opens the pages of a site to see whether there is something new they can say something about. */
    'web.talk.look': { projectId: Id };
  }
}

const projectBy = (id: Id): HostingProject | undefined => web.get().projects[id] ?? hostedProject(id);
const hostOf = (project: HostingProject): string => new URL(siteUrl(project)).host;

/** People who see it within a day: the visitors of the site, and those who follow its owner. */
function readersOf(project: HostingProject): number {
  const now = clock.now();
  const week = siteTotals(project.id, { from: now - 7 * DAY, to: now }).visitors;
  const social = tryService('social');
  const followers = Math.max(0, ...(social?.mine() ?? []).map(({ followers: count }) => count));
  return Math.round(12 + week / 3 + followers * 0.01);
}

const MANNERS = `People write without an account, under any name; most are visitors who came for the product or follow the owner, some know the owner. Short, direct, first person. They ask the owner things and expect an answer. Spam comes here too, now and then`;

function room(ref: string): Room | null {
  const thread = threadAt(ref);
  const project = thread && projectBy(thread.projectId);
  if (!thread || !project || !productionOf(project) || siteTalk.get().off[project.id]) return null;
  const host = hostOf(project);
  return {
    where: `The comments under an update on ${host}`,
    title: thread.title,
    by: playerName(),
    text: thread.about,
    news: thread.news,
    url: `https://${host}${thread.path === '/' ? '' : thread.path}`,
    ours: true,
    readers: readersOf(project),
    remarks: thread.comments
      .filter(({ hidden }) => !hidden)
      .map(({ id, name, actorId, text, owner }) => ({ id, by: name, actorId, text, owner })),
    banned: (siteTalk.get().banned[project.id] ?? []).map(({ id }) => id)
  };
}

function say(ref: string, { id, actor, text, to, at, spam }: Said): void {
  const thread = threadAt(ref);
  const project = thread && projectBy(thread.projectId);
  if (!thread || !project) return;
  editThread(ref, (one) => {
    one.comments.push({
      id,
      actorId: actor.id,
      name: actor.name,
      text,
      at,
      smiles: {},
      ...(to && one.comments.some((c) => c.id === to) && { to })
    });
    one.comments.sort((a, b) => a.at - b.at);
  });
  if (spam) return;
  const host = hostOf(project);
  notify({
    appId: 'chrome',
    title: `${actor.name} on ${host}`,
    body: text,
    url: `https://${host}${thread.path}#comment-${id}`,
    group: `comments:${ref}`,
    at
  });
}

/* --------------------------------------------- comments the site's own code keeps --------------------------------- */

const TALKING =
  /comment|repl(y|ies)|guestbook|discussion|leave a (note|message|reply)|what do you think|join the conversation/i;

/** A form one can say something with, as opposed to one that asks for an offer or a call back. */
export function commentForm({ forms, buttons, headings, text }: PageMeasure): boolean {
  const withRoom = forms.filter(({ fields }) => fields.some(({ type }) => type === 'textarea'));
  if (!withRoom.length) return false;
  const named = withRoom.some(({ action, fields }) =>
    TALKING.test(`${action} ${fields.map(({ name }) => name).join(' ')}`)
  );
  const contact = /contact|enquir|inquir|support request|get in touch|quote/i.test(
    [...headings, ...buttons].join(' ')
  );
  return named || (!contact && TALKING.test([...buttons, ...headings, text.slice(-1500)].join(' ')));
}

const OWN = 'form:';
const formRef = (projectId: Id, path: string): string => `${OWN}${projectId}|${path}`;
const formAt = (ref: string): { project: HostingProject; path: string } | null => {
  const [id, path] = ref.slice(OWN.length).split('|');
  const project = projectBy(id);
  return project && path ? { project, path } : null;
};

async function ownRoom(ref: string): Promise<Room | null> {
  const found = formAt(ref);
  const deployment = found && productionOf(found.project);
  const form = found && siteTalk.get().forms[found.project.id]?.find(({ path }) => path === found.path);
  if (!found || !deployment || !form || form.broken) return null;
  const url = new URL(found.path, siteUrl(found.project)).href;
  const { page } = await peek(deployment, url);
  if (!page || !commentForm(page)) return null;
  return {
    where: `The page ${url} with a comment form of its own; comments that are there already stand in its text`,
    title: page.title,
    by: playerName(),
    text: page.text,
    news: form.text,
    url,
    ours: true,
    readers: readersOf(found.project),
    remarks: []
  };
}

async function sayThere(ref: string, { actor, text }: Said): Promise<boolean> {
  const found = formAt(ref);
  const deployment = found && productionOf(found.project);
  if (!found || !deployment) return false;
  const url = new URL(found.path, siteUrl(found.project)).href;
  const problem = await writeComment(found.project, url, {
    name: actor.name,
    email: actor.handles.email ?? 'visitor@example.com',
    message: text
  });
  if (!problem) return true;
  logRuntime(found.project.id, {
    level: 'error',
    source: 'browser',
    path: found.path,
    message: `A visitor could not comment: ${problem}`,
    deploymentId: deployment.id
  });
  // Nobody tries a form for long that swallows what they write.
  siteTalk.set((s) => {
    const form = s.forms[found.project.id]?.find(({ path }) => path === found.path);
    if (form) form.broken = problem;
  });
  return false;
}

/* ------------------------------------------------------ finding it ------------------------------------------------- */

const LIKELY = /update|news|blog|change|log|post|release|journal|story|stories|note/i;
const MOST_PAGES = 7;

async function hasBox(project: HostingProject): Promise<boolean> {
  const deployment = productionOf(project);
  if (!deployment) return false;
  for (const { type, path, size } of await vfs.tree(deployment.volume, project.provider ? project.root : '/'))
    if (type === 'file' && size < 3_000_000 && isText(mimeOf(path)))
      if ((await vfs.readText(deployment.volume, path)).includes(`${BOX_PATH}box.js`)) return true;
  return false;
}

/** Opens the pages where somebody could say something. The box tells about itself the moment a page with it is open. */
async function look(project: HostingProject): Promise<void> {
  const deployment = productionOf(project);
  if (!deployment) return;
  const home = siteUrl(project);
  const boxed = await hasBox(project);
  const seen = new Set<string>();
  const queue = ['/'];
  const forms: { path: string; at: number; text: string }[] = [];
  const before = siteTalk.get().forms[project.id] ?? [];
  const page = async (path: string): Promise<string[]> => {
    seen.add(path);
    const { page: found } = await peek(deployment, new URL(path, home).href);
    if (!found) return [];
    if (commentForm(found)) forms.push({ path, at: clock.now(), text: found.text.slice(0, 3000) });
    return found.links
      .filter((link) => URL.canParse(link) && new URL(link).host === new URL(home).host)
      .map((link) => new URL(link).pathname)
      .filter((next) => !/\.\w{2,5}$/.test(next.replace(/\.html$/, '')));
  };
  while (queue.length && seen.size < MOST_PAGES) {
    const path = queue.shift()!;
    if (seen.has(path)) continue;
    const links = await page(path);
    queue.push(...links.filter((next) => !seen.has(next)));
    queue.sort((a, b) => Number(LIKELY.test(b)) - Number(LIKELY.test(a)));
    // Without a box only pages that speak of news can have comments worth looking for.
    if (!boxed && !queue.some((next) => LIKELY.test(next))) break;
  }
  siteTalk.set(
    (s) =>
      void (s.forms[project.id] = forms.map((form) => {
        const known = before.find(({ path }) => path === form.path);
        return { ...form, text: known ? added(known.text, form.text) : '' };
      }))
  );
  for (const form of forms) {
    const known = before.find(({ path }) => path === form.path);
    if (!known || added(known.text, form.text).length > 40) cameOut('form', formRef(project.id, form.path));
  }
}

export const startSiteTalk = (): Unsubscribe[] => [
  openPlace({
    app: 'site',
    manners: MANNERS,
    smileys: SMILEYS,
    look: room,
    say,
    smile: (ref, { actor, smiley, on }) =>
      editThread(ref, (thread) => {
        const all = on ? thread.comments.find(({ id }) => id === on)?.smiles : thread.smiles;
        if (all && !all[smiley]?.some(({ id }) => id === actor.id))
          all[smiley] = [...(all[smiley] ?? []), { id: actor.id, name: actor.name }];
      })
  }),
  openPlace({
    app: 'form',
    manners: MANNERS,
    smileys: [],
    look: ownRoom,
    say: sayThere,
    smile: () => undefined
  }),
  bus.on('site.deployed', ({ project, deployment }) => {
    if (deployment.target !== 'preview')
      schedule(
        'web.talk.look',
        { projectId: project.id },
        { in: 12 * SECOND, key: `web.talk:${project.id}` }
      );
  }),
  onTask('web.talk.look', async ({ projectId }) => {
    const project = projectBy(projectId);
    if (project) await look(project);
  }),
  tellTalk('site', (subject) =>
    Object.values(siteTalk.get().threads).flatMap((thread) => {
      const project = projectBy(thread.projectId);
      if (!project) return [];
      const hosts = [project.defaultHost, ...project.domains.map(({ name }) => name)];
      if (!hosts.includes(subject.host) || (subject.path !== '/' && subject.path !== thread.path)) return [];
      return thread.comments
        .filter(({ owner, hidden }) => !owner && !hidden)
        .map(({ id, name, actorId, text, at }) => ({
          id,
          brand: 'chrome',
          where: `Comments on ${subject.host}`,
          who: name,
          actorId,
          text,
          at,
          open: { url: `https://${subject.host}${thread.path}#comment-${id}` }
        }));
    })
  )
];
