import cn from 'clsx';
import { HOUR } from '@/kernel/clock';
import { apiOf } from '../data/api';
import { useHub } from '../data/client';
import { hub, pathOf, repos, threads, typeOf } from '../engine/state';
import { repoIdOf, threadPath } from '../engine/threads';
import { A, Icon, link, Tag, Time } from './kit';
import type { ReactNode } from 'react';
import type { Ms } from '@/contracts/common';
import type { RepoType } from '@/contracts/hub';
import type { IconName } from '../data/icons';
import type { RepoKey, RepoRecord } from '../engine/types';

interface Deed {
  at: Ms;
  what: string;
  to: string;
  label: ReactNode;
  icon: [IconName, string];
}

const OF_TYPE: Record<string, [IconName, string]> = {
  model: ['models', 'text-indigo-500'],
  dataset: ['datasets', 'text-red-500'],
  space: ['spaces', 'text-blue-500'],
  bucket: ['buckets', 'text-blue-500']
};
const TALK: [IconName, string] = ['community', ''];

/** What huggingface.co tells about somebody real. */
interface RealDeed {
  time: string;
  type: string;
  repoId?: string;
  repoType?: string;
  discussionData?: { num: number; title: string; isPullRequest?: boolean };
  targetType?: string;
  targetUrl?: string;
  target?: { title?: string };
  paper?: { id: string; title: string };
  socialPost?: { url: string; rawContent?: string };
}

const VERBS: Record<string, string> = { update: 'Updated', publish: 'Published', like: 'Liked' };

function asDeed(entry: RealDeed): Deed | undefined {
  const { type, repoId, repoType = 'model', discussionData: talk, paper, socialPost } = entry;
  const at = Date.parse(entry.time);
  if (repoId) {
    const to = repoType === 'bucket' ? `/buckets/${repoId}` : pathOf(repoType as RepoType, repoId);
    if (talk)
      return {
        at,
        what: talk.isPullRequest ? 'Opened a pull request' : 'Started a discussion',
        to: `${to}/discussions/${talk.num}`,
        label: talk.title,
        icon: TALK
      };
    const icon = OF_TYPE[repoType];
    return VERBS[type] && icon
      ? { at, what: `${VERBS[type]} a ${repoType}`, to, label: repoId, icon }
      : undefined;
  }
  if (type === 'upvote' && entry.targetUrl && entry.target?.title)
    return {
      at,
      what: `Upvoted ${/^[aeiou]/.test(entry.targetType ?? '') ? 'an' : 'a'} ${entry.targetType}`,
      to: entry.targetUrl,
      label: entry.target.title,
      icon: ['upvote', 'text-orange-500']
    };
  if (paper)
    return {
      at,
      what: type === 'paper-daily' ? 'Submitted a paper' : 'Authored a paper',
      to: `/papers/${paper.id}`,
      label: paper.title,
      icon: ['papers', 'text-blue-500']
    };
  if (socialPost?.rawContent)
    return {
      at,
      what: 'Posted an update',
      to: socialPost.url,
      label: socialPost.rawContent.slice(0, 120),
      icon: ['posts', 'text-orange-500']
    };
  return undefined;
}

/** Keys are lower case; a real repository tells how its name is written. */
function LikedName({ at }: { at: RepoKey }): React.JSX.Element {
  const known = repos.get().byKey[at];
  const { data } = useHub<{ id: string }>(known ? null : apiOf(typeOf(at), repoIdOf(at)));
  return <>{known?.id ?? data?.id ?? repoIdOf(at)}</>;
}

/** What somebody did lately, newest first. */
export function Activity({
  name,
  own,
  real,
  mine,
  all
}: {
  name: string;
  own: RepoRecord[];
  /** Also known to the real huggingface.co. */
  real?: 'user' | 'org';
  /** The player: only their likes are known by name. */
  mine?: boolean;
  /** The page of its own. */
  all?: boolean;
}): React.JSX.Element | null {
  const { byId } = threads.use();
  const { likes } = hub.use();
  const { data } = useHub<{ recentActivity: RealDeed[] }>(
    real
      ? `/api/recent-activity?limit=20&activityType=all&feedType=${real}&entity=${encodeURIComponent(name)}`
      : null
  );
  const deeds: Deed[] = [
    ...own
      .filter((repo) => !repo.private && !repo.disabled)
      .map((repo) => ({
        at: repo.updatedAt,
        what: `${repo.updatedAt - repo.createdAt < HOUR ? 'Published' : 'Updated'} a ${repo.type}`,
        to: pathOf(repo.type, repo.id),
        label: repo.id,
        icon: OF_TYPE[repo.type]
      })),
    ...Object.values(byId)
      .filter((thread) => thread.author.name.toLowerCase() === name.toLowerCase())
      .map((thread) => ({
        at: thread.createdAt,
        what: thread.pull ? 'Opened a pull request' : 'Started a discussion',
        to: threadPath(thread),
        label: thread.title,
        icon: TALK
      })),
    ...(mine ? (Object.entries(likes) as [RepoKey, Ms][]) : []).map(([key, at]) => ({
      at,
      what: `Liked a ${typeOf(key)}`,
      to: pathOf(typeOf(key), repoIdOf(key)),
      label: <LikedName at={key} />,
      icon: OF_TYPE[typeOf(key)]
    })),
    ...(data?.recentActivity ?? []).flatMap((entry) => asDeed(entry) ?? [])
  ].sort((a, b) => b.at - a.at);
  // Ten commits in a row are one line.
  const list = deeds
    .filter(({ what, to }, i) => !i || deeds[i - 1].what !== what || deeds[i - 1].to !== to)
    .slice(0, all ? 50 : 3);
  if (!list.length) return null;
  return (
    <section className='mb-9'>
      {all && (
        <p className='mb-6'>
          <Tag to={`/${name}`} icon='arrow'>{`Back to ${name}`}</Tag>
        </p>
      )}
      <h3 className='mb-3 flex items-center text-lg font-semibold'>
        <Icon name='activity' className='mr-2 text-gray-500' />
        Recent Activity
      </h3>
      <ul>
        {list.map(({ at, what, to, label, icon: [icon, colour] }, i) => (
          <li key={`${to} ${what} ${at}`} className='flex gap-2.5'>
            <span className='flex w-4 shrink-0 flex-col items-center gap-1 pt-1'>
              <Icon name={icon} className={cn('size-4', colour)} />
              {i < list.length - 1 && <span className='mb-0.5 w-px flex-1 bg-gray-200 dark:bg-gray-800' />}
            </span>
            <span className='min-w-0 flex-1 pb-2.5 text-sm'>
              <span className='flex items-baseline gap-1.5 overflow-hidden whitespace-nowrap'>
                {what}
                <Time at={at} className='truncate text-xs text-gray-400' />
              </span>
              <A
                to={to}
                className={cn(link, 'block w-fit max-w-full truncate font-mono text-xs text-gray-500')}
              >
                {label}
              </A>
            </span>
          </li>
        ))}
      </ul>
      {!all && deeds.length > list.length && (
        <A to={`/${name}/activity`} className={cn(link, 'text-sm text-gray-500')}>
          View all activity
        </A>
      )}
    </section>
  );
}
