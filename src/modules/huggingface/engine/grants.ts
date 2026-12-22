import { clock, DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { openDesk } from '@/world/desks';
import { cancelSubscription, money, refund, usd } from '@/world/money';
import { orgOf } from '@/world/orgs';
import { grantPowers } from '@/world/powers';
import { bytes, plural } from '@/ui/format';
import { personOf, proposeChange } from './community';
import { totalAt } from './growth';
import { isPro, me, owns, SERVICE } from './me';
import { hasWork, likesOf, privateLimit, privateUsed, receiveLike, restoreRepo } from './repos';
import { report } from './review';
import { hub, liveRepos, pathOf, repos } from './state';
import { openThread } from './threads';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';
import type { RepoRecord } from './types';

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
            `${r.type} ${r.id} (${r.private ? 'private' : 'public'}, ${totalAt(r.growth, 'downloads', now)} downloads, ${likesOf(r)} likes, ${bytes(r.files.reduce((n, f) => n + f.size, 0))})`
        )
        .join('; ') || 'none'
    }.`,
    `Private storage: ${bytes(privateUsed())} of ${bytes(privateLimit())}.`,
    gone.length &&
      `Gone: ${gone.map((r) => `${r.id} (${r.disabled ? `disabled by the content team: ${r.disabled.reason}` : 'deleted by its owner'})`).join('; ')}.`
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
      const spaces = mine().filter((r) => r.type === 'space' && !r.private);
      const now = clock.now();
      const lost = Object.values(repos.get().byKey).filter(
        (r) => r.by === 'player' && (r.disabled || (r.deletedAt && now - r.deletedAt < LIFETIME))
      );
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
                  repos.set((s) => void (s.byKey[space.key].hardware = GRANTED));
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

export const startGrants = (): Unsubscribe[] => [grantPowers('huggingface', powers), openTheDesk()];
