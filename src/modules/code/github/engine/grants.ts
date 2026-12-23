import { clock, DAY } from '@/kernel/clock';
import { openDesk } from '@/world/desks';
import { hostContent } from '@/world/published';
import { contributeBrief } from '@/world/brief';
import { orgOf } from '@/world/orgs';
import { grantPowers } from '@/world/powers';
import { compact, plural } from '@/ui/format';
import { isPro } from '../../vscode/engine/copilot';
import { code } from '../../vscode/engine/state';
import { me, SERVICE } from './account';
import { gained, stop, totalAt } from './growth';
import { personOf } from './people';
import { proposeChange } from './pulls';
import { myRepos, receiveFork, receiveStar } from './repos';
import { findRepo, fullNameOf, patchRepo, tell } from './state';
import { openThread } from './threads';
import type { Ability, Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';
import type { Published } from '@/world/published';
import type { RepoRecord } from './types';

const visible = (): RepoRecord[] =>
  myRepos().filter((repo) => !repo.private && !repo.removal && !!repo.publicSince);

/** What everybody who knows their way around code can do with what the player published. */
function powers(actor: Actor): Power[] {
  const org = orgOf(actor);
  if (!me() || org?.domain === 'github.com') return [];
  if (
    actor.kind === 'org'
      ? org && !/^(ai|chips|cloud|platform|software)$/.test(org.sector)
      : actor.traits.techSavvy < 0.6
  )
    return [];
  const repo = visible().find(({ archived }) => !archived);
  if (!repo) return [];
  const person = personOf(actor);
  const fullName = fullNameOf(repo);
  const where = `the player's repository ${fullName} on GitHub (${compact(totalAt(repo.growth, 'stars', clock.now()))} stars; ${repo.description || 'no description'})`;
  const out: Power[] = [];
  if (repo.hasIssues)
    out.push({
      id: 'github_issue',
      what: `open a public issue on ${where}: a bug, a question, a complaint, credit that is missing. text: first line is the title, the rest the description`,
      public: true,
      allow: ({ text }) => (text ? true : 'needs a text'),
      run: ({ text = '' }, moment) => {
        const [title, ...rest] = text.trim().split('\n');
        const thread = openThread({
          repo: repo.key,
          title,
          text: rest.join('\n').trim(),
          author: person,
          at: moment?.at
        });
        return `${actor.name} opened the issue "${thread.title}" on ${fullName} on GitHub.`;
      }
    });
  if (!repo.stargazers.some((star) => star.person.actorId === actor.id))
    out.push({
      id: 'github_star',
      what: `star ${where}, publicly, under their own name`,
      run: (_, moment) => {
        receiveStar(repo.key, person, moment?.at);
        return `${actor.name} starred ${fullName} on GitHub.`;
      }
    });
  out.push(
    {
      id: 'github_fork',
      what: `fork ${where} to build on it or to keep a copy`,
      run: (_, moment) => {
        receiveFork(repo.key, person, moment?.at);
        return `${actor.name} forked ${fullName} on GitHub.`;
      }
    },
    {
      id: 'github_readme_pr',
      when: 'talk',
      what: `open a pull request that adds one paragraph to the end of the README of ${fullName}: a correction, a missing credit, a warning. text: the paragraph in Markdown`,
      allow: ({ text }) => (text ? true : 'needs the paragraph'),
      run: async ({ text = '' }, moment) => {
        const { vfs } = await import('@/kernel/vfs');
        const before = await vfs.readText(repo.volume, '/README.md').catch(() => '');
        await proposeChange(repo.key, person, {
          title: 'Update README.md',
          text: '',
          files: [{ path: 'README.md', data: `${before.trimEnd()}\n\n${text}\n` }],
          branch: 'patch-1',
          at: moment?.at
        });
        return `${actor.name} opened a pull request on ${fullName}.`;
      }
    }
  );
  return out;
}

/* ------------------------------------------------- takedowns and support ------------------------------------------- */

const toPublished = (repo: RepoRecord): Published => ({
  ref: `code:${repo.key}`,
  kind: 'code',
  title: fullNameOf(repo),
  url: `https://github.com/${fullNameOf(repo)}`,
  at: repo.publicSince ?? repo.createdAt,
  shows: [
    repo.description,
    repo.parent && `Fork of ${repo.parent}.`,
    repo.topics.length > 0 && `Topics: ${repo.topics.join(', ')}.`,
    `${totalAt(repo.growth, 'stars', clock.now())} stars.`,
    repo.releases.length > 0 && `Releases: ${repo.releases.map(({ tag }) => tag).join(', ')}.`
  ]
    .filter(Boolean)
    .join(' '),
  volume: repo.volume
});

function byRefOrUrl(refOrUrl: string): RepoRecord | undefined {
  const path = refOrUrl.startsWith('code:')
    ? refOrUrl.slice(5)
    : /^https?:\/\/(?:www\.)?github\.com\/([^/?#]+\/[^/?#]+)/.exec(refOrUrl)?.[1];
  const repo = path ? findRepo(path.replace(/\.git$/, '')) : undefined;
  return repo?.accountId && !repo.private ? repo : undefined;
}

const host = (): Unsubscribe =>
  hostContent({
    id: 'github',
    name: 'GitHub',
    copyrightMail: 'copyright@github.com',
    copyrightUrl: 'https://github.com/contact/dmca',
    mine: () => visible().map(toPublished),
    find: (refOrUrl) => {
      const repo = byRefOrUrl(refOrUrl);
      return repo && !repo.removal ? toPublished(repo) : null;
    },
    takeDown: (ref, removal) => {
      const repo = byRefOrUrl(ref);
      if (!repo || repo.removal) return false;
      patchRepo(repo.key, (r) => {
        r.removal = removal;
        r.growth = stop(r.growth, clock.now());
      });
      tell({
        title: `${fullNameOf(repo)} was disabled: ${removal.by}`,
        repo: fullNameOf(repo),
        path: `/${fullNameOf(repo)}`,
        kind: 'alert',
        reason: 'takedown'
      });
      return true;
    },
    putBack: (ref) => {
      const repo = byRefOrUrl(ref);
      if (!repo?.removal) return false;
      patchRepo(repo.key, (r) => void delete r.removal);
      return true;
    }
  });

function facts(): string {
  const account = me();
  if (!account) return 'The player has no account.';
  const now = clock.now();
  const list = myRepos();
  return [
    `Account @${account.username}, since ${new Date(account.createdAt).toDateString()}, GitHub Free, ${isPro(code.get().copilot) ? 'Copilot Pro' : 'Copilot Free'}.`,
    `${plural(list.length, 'repository', 'repositories')}: ${
      list
        .slice(0, 12)
        .map(
          (r) =>
            `${fullNameOf(r)} (${r.private ? 'private' : 'public'}${r.archived ? ', archived' : ''}, ${totalAt(r.growth, 'stars', now)} stars${r.removal ? `, disabled after a ${r.removal.reason} claim by ${r.removal.by}` : ''})`
        )
        .join('; ') || 'none'
    }.`
  ].join('\n');
}

const support = (): Unsubscribe =>
  openDesk({
    id: 'github.support',
    org: 'GitHub',
    addresses: ['support@github.com', 'github.com', 'support.github.com'],
    service: SERVICE,
    role: 'GitHub Support. Free accounts get answers within some days; most questions are answered with a link to docs.github.com. Copyright claims are handled by copyright@github.com by the letter of the DMCA. They do not write code for people and do not decide disputes between users.',
    facts,
    abilities: () => {
      const gone = myRepos().filter(({ removal }) => removal?.reason === 'rules');
      const copilot: Ability[] = isPro(code.get().copilot)
        ? []
        : [
            {
              id: 'copilot_for_free',
              what: 'give Copilot Pro for nothing: to verified students and teachers, to the maintainer of an open source project many people use, or after an outage. amount: months, 1 to 12.',
              allow: ({ amount = 0 }) => (amount >= 1 && amount <= 12 ? true : 'between 1 and 12 months'),
              run: ({ amount = 1 }) => {
                const until = clock.now() + Math.round(amount) * 30 * DAY;
                code.set(({ copilot: own }) => void Object.assign(own, { on: true, proUntil: until }));
                return `Copilot Pro is free on this account until ${new Date(until).toDateString()}.`;
              }
            }
          ];
      const restore: Ability[] = gone.length
        ? [
            {
              id: 'restore_repository',
              what: `bring back a repository that was disabled for breaking GitHub's own rules, once the reason is gone. text: its exact name (${gone.map(fullNameOf).join(', ')})`,
              allow: ({ text = '' }) =>
                gone.some((r) => text.includes(fullNameOf(r))) ? true : 'no such repository',
              run: ({ text = '' }) => {
                const repo = gone.find((r) => text.includes(fullNameOf(r))) ?? gone[0];
                patchRepo(repo.key, (r) => void delete r.removal);
                return `${fullNameOf(repo)} is back online.`;
              }
            }
          ]
        : [];
      return [...restore, ...copilot];
    }
  });

/** What everybody can see on the player's GitHub profile. */
function brief(): string | null {
  const account = me();
  const now = clock.now();
  const list = visible()
    .sort((a, b) => totalAt(b.growth, 'stars', now) - totalAt(a.growth, 'stars', now))
    .slice(0, 3);
  if (!account || !list.length) return null;
  return `The player on GitHub (@${account.username}): ${list.map((r) => `${fullNameOf(r)}, ${plural(totalAt(r.growth, 'stars', now), 'star')}, ${gained(r.growth, 'stars', now - 7 * DAY, now)} this week${r.description ? ` ("${r.description.slice(0, 90)}")` : ''}`).join('; ')}.`;
}

export function startGrants(): Unsubscribe[] {
  contributeBrief('github', brief);
  return [grantPowers('github', powers), host(), support()];
}
