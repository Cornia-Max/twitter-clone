import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { answeredAt, cameOut } from '@/world/buzz';
import { getActor, noteAbout } from '@/world/actors';
import { playerName } from '@/world/player';
import { BOX_PATH, BOX_SCRIPT, SMILEYS } from './script';
import { editThread, siteTalk, threadAt, threadKey, visible } from './state';
import type { HostingProject, SimRequest, SimResponse } from '@/contracts/web';
import type { Id } from '@/contracts/common';
import type { SiteThread } from './state';

/* What the comment box of a site asks for. Whoever opens the page in the phone's own browser is the owner. */

export const isCommentsPath = (path: string): boolean => path.startsWith(BOX_PATH);

const answer = (status: number, body: unknown, type = 'application/json'): SimResponse => ({
  status,
  headers: {
    'content-type': `${type}; charset=utf-8`,
    'cache-control': 'no-store',
    'access-control-allow-origin': '*'
  },
  body: typeof body === 'string' ? body : JSON.stringify(body)
});

const OWNER = 'owner';
const LONGEST = 2000;
const str = (value: unknown, most: number): string =>
  typeof value === 'string' ? value.trim().slice(0, most) : '';

function shown(key: string, projectId: Id, owner: boolean): object {
  const thread = threadAt(key);
  const off = !!siteTalk.get().off[projectId];
  return {
    now: clock.now(),
    rev: thread?.rev ?? 0,
    owner,
    off,
    smileys: SMILEYS,
    smiles: thread?.smiles ?? {},
    comments: !thread || (off && !owner) ? [] : owner ? thread.comments : visible(thread)
  };
}

/** Lines that were not there before. */
export function added(before: string, now: string): string {
  const old = new Set(before.split('\n').map((line) => line.trim()));
  return now
    .split('\n')
    .filter((line) => line.trim() && !old.has(line.trim()))
    .join('\n');
}

/** How many updates of one page people get to at once: they read from the top. */
const AT_ONCE = 2;
const HOUR_AGO = 60 * 60_000;

/** The box says where it stands and what is around it. That is how anybody knows that there is something to comment on. */
function register(
  project: HostingProject,
  input: Pick<SiteThread, 'path' | 'name' | 'title' | 'about'>
): string {
  const key = threadKey(project.id, input.path, input.name);
  const known = threadAt(key);
  const now = clock.now();
  if (!known) {
    siteTalk.set(
      (s) =>
        void (s.threads[key] = {
          ...input,
          key,
          projectId: project.id,
          at: now,
          comments: [],
          smiles: {},
          rev: 1
        })
    );
    const young = Object.values(siteTalk.get().threads).filter(
      (one) => one.projectId === project.id && one.path === input.path && now - one.at < HOUR_AGO
    );
    if (input.about.length > 20 && young.length <= AT_ONCE) cameOut('site', key);
    return key;
  }
  if (known.about === input.about && known.title === input.title) return key;
  const news = added(known.about, input.about);
  editThread(key, (thread) => {
    thread.title = input.title;
    thread.about = input.about;
    if (news.length > 20) thread.news = news;
  });
  // A corrected comma brings nobody back.
  if (news.length > 20) cameOut('site', key);
  return key;
}

function moderate(project: HostingProject, key: string, change: string, on: Id): void {
  if (change === 'on' || change === 'off')
    return siteTalk.set((s) => {
      if (change === 'off') s.off[project.id] = true;
      else delete s.off[project.id];
    });
  const comment = threadAt(key)?.comments.find(({ id }) => id === on);
  if (!comment) return;
  const host = project.domains.find(({ verified }) => verified)?.name ?? project.defaultHost;
  const tell = (what: string, feeling: number): void => {
    if (comment.actorId && getActor(comment.actorId))
      noteAbout(
        comment.actorId,
        `${playerName()} ${what} their comment on ${host}: "${comment.text.slice(0, 140)}"`,
        feeling,
        1
      );
  };
  editThread(key, (thread) => {
    const mine = thread.comments.find(({ id }) => id === on);
    if (!mine) return;
    if (change === 'pin') for (const one of thread.comments) one.pinned = one.id === on;
    if (change === 'unpin') delete mine.pinned;
    if (change === 'hide') mine.hidden = true;
    if (change === 'show') delete mine.hidden;
    if (change === 'delete') thread.comments = thread.comments.filter(({ id, to }) => id !== on && to !== on);
    if (change === 'ban') mine.hidden = true;
  });
  if (change === 'ban' && comment.actorId) {
    const { actorId, name } = comment;
    siteTalk.set((s) => {
      const list = (s.banned[project.id] ??= []);
      if (!list.some(({ id }) => id === actorId)) list.push({ id: actorId, name, at: clock.now() });
    });
    tell('banned them and hid', -25);
  }
  if (change === 'pin') tell('pinned', 10);
  if (change === 'hide') tell('hid', -8);
  if (change === 'delete') tell('deleted', -12);
}

export async function serveComments(project: HostingProject, request: SimRequest): Promise<SimResponse> {
  const what = new URL(request.url).pathname.slice(BOX_PATH.length);
  if (what === 'box.js') return answer(200, BOX_SCRIPT, 'text/javascript');
  if (request.method !== 'POST') return answer(405, { error: 'Not allowed' });
  let input: Record<string, unknown>;
  try {
    input = JSON.parse(request.body || '{}') as Record<string, unknown>;
  } catch {
    return answer(400, { error: 'Not readable' });
  }
  const owner = request.origin === 'site';
  const key = register(project, {
    path: str(input.path, 200) || '/',
    name: str(input.name, 80) || 'page',
    title: str(input.title, 160),
    about: str(input.about, 3000)
  });
  // Visitors come through their own door (./visitors): what a page sends in their name is only a look.
  if (owner) {
    const on = str(input.on, 60);
    if (what === 'say') {
      const text = str(input.text, LONGEST);
      if (!text) return answer(400, { error: 'Write something first.' });
      const to = str(input.to, 60);
      const id = newId('say');
      editThread(
        key,
        (thread) =>
          void thread.comments.push({
            id,
            name: playerName(),
            text,
            at: clock.now(),
            owner: true,
            smiles: {},
            ...(thread.comments.some((one) => one.id === to) && { to })
          })
      );
      answeredAt('site', key, id);
    }
    if (what === 'smile') {
      const smiley = SMILEYS.find((one) => one === input.smiley);
      if (smiley)
        editThread(key, (thread) => {
          const all = on ? thread.comments.find(({ id }) => id === on)?.smiles : thread.smiles;
          if (!all) return;
          const who = all[smiley] ?? [];
          const next = who.some(({ id }) => id === OWNER)
            ? who.filter(({ id }) => id !== OWNER)
            : [...who, { id: OWNER, name: playerName() }];
          if (next.length) all[smiley] = next;
          else delete all[smiley];
        });
    }
    if (what === 'moderate') moderate(project, key, str(input.change, 10), on);
  }
  return answer(200, shown(key, project.id, owner));
}
