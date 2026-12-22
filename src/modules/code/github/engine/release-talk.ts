import { clock, DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { isAbout, openPlace, tellTalk } from '@/world/buzz';
import { rememberActor } from '@/world/actors';
import { reputation } from './community';
import { gained } from './growth';
import { personOf } from './people';
import { fullNameOf, github, patchRepo, threads } from './state';
import { addEvent, openThread, pathOf } from './threads';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Release, RepoKey, RepoRecord, Thread } from './types';

/* What people do about a release: they tap one of the eight reactions, and whoever it breaks something for opens an issue. */

export const RELEASE_REACTIONS = ['👍', '👎', '😄', '🎉', '😕', '❤️', '🚀', '👀'] as const;

export const releaseRef = (key: RepoKey, id: Id): string => `${key}@${id}`;
function releaseAt(ref: string): { repo: RepoRecord; release: Release } | null {
  const at = ref.lastIndexOf('@');
  const repo = github.get().repos[ref.slice(0, at)];
  const release = repo?.releases.find(({ id }) => id === ref.slice(at + 1));
  return repo && release && !release.draft && !repo.private && !repo.removal && !repo.archived
    ? { repo, release }
    : null;
}

/** Issues since then are what people had to say about it. */
const issuesSince = (repo: RepoRecord, at: number): Thread[] =>
  Object.values(threads.get().byId)
    .filter(
      (thread) => thread.repo === repo.key && thread.kind === 'issue' && thread.at >= at && !thread.locked
    )
    .sort((a, b) => a.at - b.at)
    .slice(-5);

export function reactToRelease(ref: string, emoji: string, login: string, toggle = false): void {
  const found = releaseAt(ref);
  if (!found) return;
  patchRepo(found.repo.key, (r) => {
    const release = r.releases.find(({ id }) => id === found.release.id);
    if (!release) return;
    const all = (release.reactions ??= {});
    const who = all[emoji] ?? [];
    if (!who.includes(login)) all[emoji] = [...who, login];
    else if (toggle) {
      const rest = who.filter((name) => name !== login);
      if (rest.length) all[emoji] = rest;
      else delete all[emoji];
    }
  });
}

export const startReleaseTalk = (): Unsubscribe[] => [
  openPlace({
    app: 'github.release',
    manners:
      'Developers who use the code or follow the repository. On the release itself one can only tap one of eight reactions, and most who care do just that. Who has something to say opens an issue: text is then the issue, its first line a title of 3 to 12 words, below it what breaks after updating with versions and the exact message, a question about a changed default, a missing migration note, a request. It names what stands in the notes. A remark under "to" is an issue: the text is then a comment in it, "same here on 3.12" or a workaround. Terse and technical, no thanks, no praise. No spam here',
    smileys: RELEASE_REACTIONS,
    look(ref) {
      const found = releaseAt(ref);
      if (!found) return null;
      const { repo, release } = found;
      const now = clock.now();
      const name = fullNameOf(repo);
      return {
        where: `The page of release ${release.tag} of ${name} on GitHub`,
        title: `${name} ${release.tag}: ${release.title}`,
        by: name.split('/')[0],
        text: `${repo.description}\n\nRelease notes:\n${release.notes || 'none'}\n\nFiles: ${release.assets.map((one) => one.name).join(', ') || 'source code only'}${release.prerelease ? '\nMarked as pre-release.' : ''}\nReleases before: ${
          repo.releases
            .filter((one) => !one.draft && one.id !== release.id)
            .slice(0, 4)
            .map(({ tag }) => tag)
            .join(', ') || 'none'
        }`,
        url: `https://github.com/${name}/releases/tag/${encodeURIComponent(release.tag)}`,
        ours: !!repo.accountId,
        readers: clamp(
          6 + gained(repo.growth, 'views', now - 7 * DAY, now) / 5 + reputation() * 1.5,
          6,
          50_000
        ),
        remarks: issuesSince(repo, release.at).map(({ id, title, author, events }) => ({
          id,
          by: author.login,
          actorId: author.actorId,
          text: `${title}. ${events
            .filter(({ kind }) => kind === 'comment')
            .slice(-3)
            .map(({ author: by, text }) => `${by.login}: ${text ?? ''}`)
            .join(' / ')}`,
          owner: author.login === name.split('/')[0]
        }))
      };
    },
    say(ref, { actor, text, to, at }) {
      const found = releaseAt(ref);
      if (!found) return false;
      const author = personOf(rememberActor(actor));
      if (to && threads.get().byId[to]) return void addEvent(to, { kind: 'comment', author, text, at });
      if (!found.repo.hasIssues) return false;
      const [title, ...body] = text.split('\n');
      openThread({
        repo: found.repo.key,
        title: title.replace(/^#+\s*|^title:\s*/i, '').slice(0, 120),
        text: body.join('\n').trim(),
        author,
        at
      });
    },
    smile: (ref, { actor, smiley }) => reactToRelease(ref, smiley, personOf(actor).login)
  }),
  tellTalk('github', (subject) =>
    Object.values(threads.get().byId).flatMap((thread) => {
      const [first] = thread.events;
      const page = `github.com/${thread.repo}`.toLowerCase();
      const here = `${subject.host}${subject.path}`.toLowerCase().startsWith(page);
      if (!first || (!here && !isAbout(`${thread.title} ${first.text ?? ''}`, thread.at, subject))) return [];
      return [
        {
          id: thread.id,
          brand: 'github',
          where: `GitHub, ${thread.repo} #${thread.num}`,
          who: thread.author.login,
          actorId: thread.author.actorId,
          text: thread.title,
          at: thread.updatedAt,
          open: { app: 'github', path: pathOf(thread) }
        }
      ];
    })
  )
];
