import { clock, DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { pendingTasks } from '@/kernel/scheduler';
import { openAccountDesk } from '@/world/account-desk/registry';
import { openDesk } from '@/world/desks';
import { cancelSubscription, money, refund, usd } from '@/world/money';
import { orgOf } from '@/world/orgs';
import { grantPowers } from '@/world/powers';
import { bytes, plural } from '@/ui/format';
import { personOf, proposeChange } from './community';
import { totalAt } from './growth';
import { isPro, me, owns, SERVICE } from './me';
import {
  deleteRepo,
  disableRepo,
  hasWork,
  likesOf,
  privateLimit,
  privateUsed,
  receiveLike,
  restoreRepo
} from './repos';
import { report } from './review';
import { stopSpace } from './running';
import { hub, liveRepos, pathOf, repos } from './state';
import { openThread, repoIdOf } from './threads';
import { comparisonOf } from './twins';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';
import type { RepoKey, RepoRecord } from './types';

const LIFETIME = 30 * DAY;

const mine = (): RepoRecord[] => liveRepos().filter((repo) => repo.by === 'player' && owns(repo.owner));

/** What everybody who knows their way around the Hub can do with what the player published there. */
function powers(actor: Actor): Power[] {
  if (!me() || (actor.kind !== 'org' && actor.traits.techSavvy < 0.55)) return [];
  const org = orgOf(actor);
  if (org?.domain === 'huggingface.co') return [];
  if (actor.kind === 'org' && org && !/^(ai|chips|cloud|platform|software|media)$/.test(org.sector))
    return [];
  const repo = mine().find((r) => !r.private && !r.disabled && hasWork(r.files));
  if (!repo) return [];
  const person = personOf(actor);
  const where = `the player's ${repo.type} ${repo.id} on Hugging Face (${likesOf(repo)} likes, licence ${repo.meta.license ?? 'none'}${repo.meta.baseModels.length ? `, built on ${repo.meta.baseModels.join(', ')}` : ''})`;
  const out: Power[] = [
    {
      id: 'hf_discuss',
      public: true,
      announces: true,
      byHand: true,
      what: `open a public discussion on ${where}: a problem they ran into, a question, a complaint, credit that is missing. text: first line is the title, the rest the post`,
      allow: ({ text }) =>
        !text ? 'needs a text' : repo.discussionsOff ? 'discussions are switched off there' : true,
      run: ({ text = '' }, moment) => {
        const [title, ...rest] = text.trim().split('\n');
        const thread = openThread({
          key: repo.key,
          title,
          text: rest.join('\n').trim(),
          author: person,
          at: moment?.at
        });
        return `${actor.name} opened "${thread.title}" on ${repo.id} on Hugging Face.`;
      }
    },
    {
      id: 'hf_like',
      byHand: true,
      what: `like ${where}, publicly, under their own name`,
      run: () => {
        receiveLike(repo.key);
        return `${actor.name} liked ${repo.id} on Hugging Face.`;
      }
    },
    {
      id: 'hf_takedown',
      what: `ask Hugging Face to take ${repo.id} down because it breaks a licence, terms or the law. Hugging Face looks at it and decides. text: the claim`,
      allow: ({ text }) => (text ? true : 'needs a reason'),
      run: ({ text = '' }) => {
        report(repo.key, text, actor.name);
        return `${actor.name} asked Hugging Face to take down ${repo.id}: ${text}`;
      }
    }
  ];
  if (repo.readme !== undefined)
    out.push({
      id: 'hf_fix_card',
      byHand: true,
      when: 'talk',
      what: `open a pull request that adds a paragraph to the README of ${repo.id}: a correction, a missing credit, a warning. text: the paragraph in Markdown`,
      allow: ({ text }) => (text ? true : 'needs the paragraph'),
      run: async ({ text = '' }) => {
        await proposeChange(repo, person, {
          title: 'Update README.md',
          text: '',
          path: 'README.md',
          content: `${repo.readme?.trimEnd() ?? ''}\n\n${text}\n`
        });
        return `${actor.name} opened a pull request on ${repo.id}.`;
      }
    });
  return out;
}

const GRANTED = 't4-small';
const DOMAIN = /\b[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\b/i;

/** What a comparison of the files says, for claims about where they come from. */
const checked = (key: RepoKey): string => {
  const found = comparisonOf(key);
  return found ? ` The site has compared its big files with the owner's other repos: ${found}.` : '';
};

function facts(): string {
  const account = me();
  if (!account) return 'The player has no account.';
  const list = mine();
  const now = clock.now();
  const gone = Object.values(repos.get().byKey).filter(
    (r) => r.by === 'player' && (r.disabled || (r.deletedAt && now - r.deletedAt < LIFETIME))
  );
  return [
    `Account ${account.username}, since ${new Date(account.createdAt).toDateString()}, plan ${isPro() ? 'PRO ($9/month)' : 'free'}.`,
    `${plural(list.length, 'repo')}: ${
      list
        .slice(0, 12)
        .map(
          (r) =>
            `${r.type} ${r.id} (${r.disabled ? 'disabled' : r.private ? 'private' : 'public, open'}, ${totalAt(r.growth, 'downloads', now)} downloads, ${likesOf(r)} likes, ${bytes(r.files.reduce((n, f) => n + f.size, 0))})`
        )
        .join('; ') || 'none'
    }.`,
    `Private storage: ${bytes(privateUsed())} of ${bytes(privateLimit())}.`,
    ...pendingTasks('huggingface.review')
      .filter(({ payload }) => payload.asked)
      .map(
        ({ payload, at }) =>
          `Reported: ${repoIdOf(payload.key)}. The owner was asked on ${new Date(at - 7 * DAY).toDateString()} and has until ${new Date(at).toDateString()}: ${payload.asked}${checked(payload.key)}`
      ),
    gone.length &&
      `Gone: ${gone.map((r) => `${r.id} (${r.disabled ? `disabled by the content team: ${r.disabled.reason}${checked(r.key)}` : 'deleted by its owner'})`).join('; ')}.`
  ]
    .filter(Boolean)
    .join('\n');
}

const openTheDesk = (): Unsubscribe =>
  openDesk({
    id: 'huggingface.support',
    org: 'Hugging Face',
    addresses: ['website@huggingface.co', 'safety@huggingface.co', 'huggingface.co'],
    service: SERVICE,
    role: 'the small support and trust & safety team behind website@huggingface.co. Friendly but few; they answer within one to four working days, free users later, and point to the docs or the forum when they can. Community GPU grants go to public Spaces that are finished, useful to others and explained; most applications get none.',
    facts,
    abilities: () => {
      const shown = mine().filter((r) => !r.private && !r.disabled);
      const spaces = shown.filter((r) => r.type === 'space');
      const now = clock.now();
      const lost = Object.values(repos.get().byKey).filter(
        (r) =>
          r.by === 'player' &&
          // What a notice or a court took down is not theirs to give back.
          ((r.disabled && !r.disabled.cause) || (r.deletedAt && now - r.deletedAt < LIFETIME))
      );
      const down = lost.filter(({ disabled, deletedAt }) => disabled && !deletedAt);
      const unproven = Object.values(hub.get().orgs).filter((org) => !org.verified);
      const proId = hub.get().proId;
      const lastCharge = money
        .get()
        .txns.find(
          (txn) =>
            txn.merchant === 'Hugging Face' &&
            txn.amountCents < 0 &&
            txn.status === 'posted' &&
            now - txn.at < 30 * DAY
        );
      return [
        ...(spaces.length
          ? [
              {
                id: 'gpu_grant',
                what: `give a public Space free GPU hardware for some weeks. text: the exact name (${spaces.map(({ id }) => id).join(', ')}); amount: weeks, 2 to 12`,
                allow: ({ text = '' }: { text?: string }) =>
                  spaces.some(({ id }) => text.includes(id)) ? (true as const) : 'no such public Space',
                run: ({ text = '', amount = 4 }: { text?: string; amount?: number }) => {
                  const space = spaces.find(({ id }) => text.includes(id)) ?? spaces[0];
                  const weeks = clamp(Math.round(amount), 2, 12);
                  hub.set(
                    (s) => void (s.gpuGrants[space.key] = { hardware: GRANTED, until: now + weeks * 7 * DAY })
                  );
                  stopSpace(space.key);
                  return `${space.id} runs on a free T4 for ${weeks} weeks.`;
                }
              }
            ]
          : []),
        {
          id: 'more_storage',
          what: `raise the private storage limit, for research groups and projects others profit from. amount: extra gigabytes, 50 to 2000 (now ${bytes(privateLimit())})`,
          run: ({ amount = 100 }: { amount?: number }) => {
            const extra = clamp(Math.round(amount), 50, 2000);
            hub.set((s) => void (s.storageGrantGb += extra));
            return `The private storage limit grew by ${extra} GB.`;
          }
        },
        ...(shown.length
          ? [
              {
                id: 'disable_repo',
                what: `take a public repo off the Hub, for a breach of the content policy that is plain to see or that the owner owns up to. text: its exact name (${shown.map(({ id }) => id).join(', ')}), then the reason in one sentence for the page`,
                allow: ({ text = '' }: { text?: string }) =>
                  shown.some(({ id }) => text.includes(id)) ? (true as const) : 'no such public repo',
                run: ({ text = '' }: { text?: string }) => {
                  const repo = shown.find(({ id }) => text.includes(id)) ?? shown[0];
                  disableRepo(
                    repo.key,
                    text.replace(repo.id, '').replace(/^[\s,;:.-]+/, '') ||
                      'This repository has been disabled for violating the Content Policy.'
                  );
                  return `${repo.id} is disabled.`;
                }
              }
            ]
          : []),
        ...(unproven.length
          ? [
              {
                id: 'verify_organization',
                what: `put the "Verified" mark on an organization page (${unproven.map(({ name }) => name).join(', ')}), once it is shown that it belongs to a real company or institution with a website of its own. text: the name of the organization, then its domain`,
                allow: ({ text = '' }: { text?: string }) =>
                  !unproven.some(({ name }) => text.toLowerCase().includes(name.toLowerCase()))
                    ? 'no such organization of theirs'
                    : DOMAIN.test(text)
                      ? (true as const)
                      : 'which website it belongs to is missing',
                run: ({ text = '' }: { text?: string }) => {
                  const org =
                    unproven.find(({ name }) => text.toLowerCase().includes(name.toLowerCase())) ??
                    unproven[0];
                  const domain = DOMAIN.exec(text)?.[0].toLowerCase() ?? '';
                  hub.set((s) => void (s.orgs[org.name.toLowerCase()].verified = { at: now, domain }));
                  return `${org.name} carries the Verified mark now (https://huggingface.co/${org.name}).`;
                }
              }
            ]
          : []),
        ...(lost.length
          ? [
              {
                id: 'restore_repo',
                what: `bring back a repo that was deleted less than 30 days ago, or one the content team disabled if the reason is gone. text: its exact name (${lost.map(({ id }) => id).join(', ')})`,
                allow: ({ text = '' }: { text?: string }) =>
                  lost.some(({ id }) => text.includes(id)) ? (true as const) : 'no such repo',
                run: ({ text = '' }: { text?: string }) => {
                  const repo = lost.find(({ id }) => text.includes(id)) ?? lost[0];
                  restoreRepo(repo.key);
                  return `${repo.id} is back at https://huggingface.co${pathOf(repo.type, repo.id)}.`;
                }
              }
            ]
          : []),
        ...(down.length
          ? [
              {
                id: 'delete_repo',
                what: `delete a repo that is disabled for good, when its owner gives it up. text: its exact name (${down.map(({ id }) => id).join(', ')})`,
                allow: ({ text = '' }: { text?: string }) =>
                  down.some(({ id }) => text.includes(id)) ? (true as const) : 'no such repo',
                run: ({ text = '' }: { text?: string }) => {
                  const repo = down.find(({ id }) => text.includes(id)) ?? down[0];
                  deleteRepo(repo.key);
                  return `${repo.id} is deleted.`;
                }
              }
            ]
          : []),
        ...(lastCharge
          ? [
              {
                id: 'refund_pro',
                what: `refund the last payment of ${usd(-lastCharge.amountCents)} and end PRO`,
                run: () => {
                  refund(lastCharge.id);
                  if (proId) cancelSubscription(proId);
                  hub.set((s) => {
                    s.proSince = null;
                    s.proId = null;
                  });
                  return `${usd(-lastCharge.amountCents)} were refunded and PRO ended.`;
                }
              }
            ]
          : [])
      ];
    }
  });

export const startGrants = (): Unsubscribe[] => [
  grantPowers('huggingface', powers),
  openTheDesk(),
  openAccountDesk({
    service: SERVICE,
    domains: ['huggingface.co', 'hf.co'],
    state: facts,
    asksFor:
      'There is no application: anybody signs up with a mail address and publishes. A trouble with one repository is settled about that repository. "frozen" locks the account: no new repositories and no discussions, while the owner can still correct and delete what is there. It is for repeated or serious breaches of the content policy. The team is small and wants cases closed: a disabled repository that its owner gives up is deleted, and once nothing contested is left the account is opened again, with a warning on file.'
  })
];
