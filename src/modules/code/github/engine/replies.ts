import { brainAvailable, BrainError } from '@/brain';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { converse, getActor } from '@/world/actors';
import { airKeys, hasHands, warnOfKeys } from '@/world/hands';
import { orgActor } from '@/world/orgs';
import { getApi } from '../data/client';
import { commitTree, withChanges } from '../../git/write';
import { gitStore } from '../../git/store';
import { noreply } from './account';
import { dossier } from './dossier';
import { orgBehind, personOf } from './people';
import { compare } from './pulls';
import { receiveStar } from './repos';
import { branchTip } from './commits';
import { fullNameOf, github, patchThread, threads } from './state';
import { addEvent, setState } from './threads';
import { hunkHeader } from '../../git/diff';
import type { Ability, Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { ApiRepo } from '../data/api';
import type { Person, RepoRecord, Thread } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody reads what the player wrote or did in a thread. */
    'github.reply': { threadId: string };
    'github.comment': {
      threadId: string;
      actorId: Id;
      messages: string[];
      actions: { id: string; text?: string }[];
    };
  }
}

/** The player wrote, pushed, reviewed or closed: whoever it concerns sees it in their own time. */
export function awaitAnswer(threadId: string): string {
  const thread = threads.get().byId[threadId];
  const last = thread?.events.findLast(({ text, author }) => text && author.provenance === 'player');
  if (last?.text) {
    warnOfKeys(last.text);
    // Anybody can read it there, also those who look for keys.
    if (!github.get().repos[thread.repo]?.private)
      airKeys(last.text, `a comment in ${thread.repo} on GitHub`);
  }
  return schedule(
    'github.reply',
    { threadId },
    { in: chaos.int(25, 90) * SECOND, key: `gh.reply:${threadId}` }
  );
}

/** Who answers: the last other person in the thread, or the organisation a real repository belongs to. */
function counterpart(thread: Thread, repo?: RepoRecord): Actor | null {
  const last = thread.events.findLast(({ author }) => author.actorId)?.author.actorId;
  const known = last ? getActor(last) : undefined;
  if (known) return known;
  const org = repo ? undefined : orgBehind(thread.repo.split('/')[0]);
  const actor = org && orgActor(org);
  return actor?.simulatable ? actor : null;
}

const done = (text: string) => (): string => text;
function abilities(thread: Thread, actor: Actor, repo?: RepoRecord): Ability[] {
  const isAuthor = thread.author.actorId === actor.id;
  const owner = !repo;
  const out: Ability[] = [];
  if (thread.state === 'open' && (isAuthor || owner))
    out.push({
      id: 'close',
      what: 'close this: it is solved, a mistake, off topic, or they are done with it',
      run: done('It was closed.')
    });
  if (thread.state === 'closed' && (isAuthor || owner))
    out.push({ id: 'reopen', what: 'open it again because it is not solved', run: done('It was reopened.') });
  // Whoever has a computer pushes from there what they have tried out.
  if (thread.pull && isAuthor && thread.state === 'open' && !hasHands(actor))
    out.push({
      id: 'push_commit',
      what: 'push another commit to your pull request, when changes were asked for and you agree. text: the commit message on the first line, the path of one file on the second, then the complete new content of that file',
      allow: ({ text = '' }) => (text.split('\n').length > 2 ? true : 'needs message, path and content'),
      run: done('A commit was pushed.')
    });
  if (repo && !repo.stargazers.some(({ person }) => person.actorId === actor.id))
    out.push({
      id: 'star',
      what: 'star the repository, if they came to like it',
      run: done('They starred it.')
    });
  return out;
}

async function situation(thread: Thread, actor: Actor, repo?: RepoRecord): Promise<string> {
  const what = `${thread.pull ? 'Pull request' : 'Issue'} #${thread.num} "${thread.title}" (${thread.state})`;
  if (!repo) {
    const { data } = await getApi<ApiRepo>(`/repos/${thread.repo}`);
    return `${what} in ${data?.full_name ?? thread.repo}, which is yours${data ? ` (${data.stargazers_count} stars, ${data.open_issues_count} open issues; ${data.description ?? ''})` : ''}. The player is one of very many users who write here. Maintainers of popular repositories leave most issues unanswered.`;
  }
  const lines = [
    `${what} in the player's repository ${fullNameOf(repo)}. The player maintains it. ${thread.author.actorId === actor.id ? 'You opened this.' : 'You took part in this.'}`
  ];
  const base = thread.pull && (thread.pull.baseSha ?? (await branchTip(repo, thread.pull.base)));
  if (thread.pull && base) {
    const { files } = await compare(repo.volume, base, thread.pull.sha);
    const diff = files
      .map(
        ({ path, hunks }) =>
          `${path}\n${hunks.map((h) => [hunkHeader(h), ...h.lines.map((l) => l.op + l.text)].join('\n')).join('\n')}`
      )
      .join('\n');
    lines.push(`<diff>\n${diff.slice(0, 5000)}\n</diff>`);
  }
  lines.push(await dossier(repo, 7000));
  return lines.join('\n');
}

const says = (event: Thread['events'][number]): string | null => {
  switch (event.kind) {
    case 'comment':
    case 'reviewed':
      return event.line
        ? `[on ${event.line.path} line ${event.line.number}] ${event.text}`
        : (event.text ?? '');
    case 'approved':
      return `[approved the changes] ${event.text ?? ''}`;
    case 'changes_requested':
      return `[requested changes] ${event.text ?? ''}`;
    case 'closed':
      return `[closed this${event.reason === 'not_planned' ? ' as not planned' : event.reason === 'duplicate' ? ' as a duplicate' : ''}]`;
    case 'reopened':
      return '[reopened this]';
    case 'merged':
      return '[merged the pull request]';
    case 'pushed':
      return `[pushed a commit: ${event.text?.split('\n')[0] ?? ''}]`;
    default:
      return null;
  }
};

onTask('github.reply', async ({ threadId }, task) => {
  const thread = threads.get().byId[threadId];
  if (!thread || thread.locked) return;
  const old = clock.now() - task.at > 3 * DAY;
  if (!brainAvailable('react')) return old ? undefined : { retryIn: 30 * MINUTE };
  const repo = github.get().repos[thread.repo];
  const actor = counterpart(thread, repo);
  if (!actor) return;
  try {
    const result = await converse({
      actorId: actor.id,
      channel: 'github_issue',
      place: { app: 'github', ref: threadId },
      transcript: thread.events.flatMap((event) => {
        const text = says(event);
        if (text === null) return [];
        const { author, at } = event;
        const from =
          author.provenance === 'player' ? 'player' : author.actorId === actor.id ? 'actor' : 'other';
        return [{ from, name: author.login, text, at } as const];
      }),
      situation: await situation(thread, actor, repo),
      abilities: abilities(thread, actor, repo)
    });
    const actions = (result.actions ?? []).map(({ abilityId, args }) => ({ id: abilityId, text: args.text }));
    if (result.messages.length || actions.length)
      schedule(
        'github.comment',
        { threadId, actorId: actor.id, messages: result.messages, actions },
        { in: result.delayMs }
      );
  } catch (error) {
    if (error instanceof BrainError && error.problem !== 'refused' && !old) return { retryIn: 30 * MINUTE };
    throw error;
  }
});

/** Another commit on top of a contributor's branch. */
async function pushTo(thread: Thread, person: Person, text: string, at: number): Promise<void> {
  const repo = github.get().repos[thread.repo];
  const [message, path, ...rest] = text.split('\n');
  if (!repo || !thread.pull || !path?.trim()) return;
  const store = gitStore(repo.volume);
  const content = rest.join('\n').replace(/^```\w*\n([\s\S]*?)\n?```\s*$/, '$1');
  const sha = await commitTree(store, {
    files: await withChanges(store, await store.filesOf(thread.pull.sha), [
      { path: path.trim(), data: content.endsWith('\n') ? content : `${content}\n` }
    ]),
    parents: [thread.pull.sha],
    author: {
      name: person.name ?? person.login,
      email: noreply(person.login),
      at: Math.floor(at / 1000),
      zone: '+0000'
    },
    message: message.trim()
  });
  await store.setRef(`refs/pull/${thread.num}/head`, sha);
  patchThread(thread.id, (t) => void (t.pull && (t.pull.sha = sha)));
  addEvent(thread.id, { kind: 'pushed', author: person, sha, text: message.trim(), at });
}

onTask('github.comment', async ({ threadId, actorId, messages, actions }, task) => {
  const actor = getActor(actorId);
  const thread = threads.get().byId[threadId];
  if (!actor || !thread || thread.locked) return;
  const person = personOf(actor);
  const { at } = task;
  for (const { id, text = '' } of actions)
    if (id === 'push_commit' && thread.state === 'open') await pushTo(thread, person, text, at);
  if (messages.length)
    addEvent(threadId, { kind: 'comment', author: person, text: messages.join('\n\n'), at });
  for (const { id } of actions) {
    if (id === 'close') setState(threadId, 'closed', person, { at });
    if (id === 'reopen') setState(threadId, 'open', person, { at });
    if (id === 'star') receiveStar(thread.repo, person, at);
  }
});
