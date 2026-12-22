import { compact } from '../count';
import { hasStarred, toggleStar } from '../../engine/repos';
import { github, keyOf } from '../../engine/state';
import { useMe } from '../../engine/account';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import { Button, Dropdown, Face, Pill } from '../kit';
import { useRepo } from './context';

export function StarButton({
  fullName,
  stars,
  size = 'sm'
}: {
  fullName: string;
  stars?: number;
  size?: 'sm' | 'md';
}): React.JSX.Element {
  const account = useMe();
  const { navigate } = usePage();
  const all = github.use((s) => ({ stars: s.stars })).stars;
  const on = !!account && hasStarred(fullName, all);
  return (
    <Button
      size={size}
      aria-pressed={on}
      onClick={() => (account ? toggleStar(fullName) : navigate('/login'))}
      counter={stars === undefined ? undefined : compact(stars)}
    >
      <Icon name={on ? 'star-fill' : 'star'} className={on ? 'text-[#eac54f]' : 'opacity-80'} />
      {on ? 'Starred' : 'Star'}
    </Button>
  );
}

function WatchButton(): React.JSX.Element {
  const { repo } = useRepo();
  const key = keyOf(repo.fullName);
  const on = github.use((s) => ({ on: !!s.watching[key] })).on;
  const set = (watch: boolean): void =>
    github.set((s) => {
      if (watch) s.watching[key] = true;
      else delete s.watching[key];
    });
  return (
    <Dropdown
      label='Notifications'
      className='w-72'
      trigger={
        <Button size='sm' icon='eye' caret counter={compact(repo.watchers + (on && !repo.own ? 1 : 0))}>
          {on ? 'Unwatch' : 'Watch'}
        </Button>
      }
      items={[
        {
          label: <b className='font-semibold'>Participating and @mentions</b>,
          description: 'Only what you take part in reaches your inbox.',
          checked: !on,
          onSelect: () => set(false)
        },
        {
          label: <b className='font-semibold'>All activity</b>,
          description: 'Everything that happens in this repository.',
          checked: on,
          onSelect: () => set(true)
        }
      ]}
    />
  );
}

export function RepoTitle(): React.JSX.Element {
  const { repo, mine } = useRepo();
  const { navigate } = usePage();
  const account = useMe();
  return (
    <div className='flex flex-wrap items-center gap-x-3 gap-y-3 border-b border-(--c-line-soft) pb-4'>
      <div className='flex min-w-0 flex-1 basis-64 items-center gap-2'>
        <Face person={{ login: repo.owner, avatarUrl: repo.ownerAvatar }} size={24} square={!repo.own} />
        <A to={`/${repo.fullName}`} className='truncate text-xl font-semibold hover:text-(--c-link)'>
          {repo.name}
        </A>
        <Pill>
          {repo.private ? 'Private' : 'Public'}
          {repo.archived && ' archive'}
        </Pill>
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        {account && <WatchButton />}
        <Button
          size='sm'
          icon='repo-forked'
          counter={compact(repo.forks)}
          title={mine ? 'You cannot fork your own repository' : undefined}
          onClick={() =>
            navigate(mine ? `/${repo.fullName}/forks` : account ? `/${repo.fullName}/fork` : '/login')
          }
        >
          Fork
        </Button>
        <StarButton fullName={repo.fullName} stars={repo.stars} />
      </div>
      {repo.parent && (
        <p className='-mt-2 w-full text-xs text-(--c-fg2)'>
          forked from{' '}
          <A to={`/${repo.parent}`} className='text-(--c-link) hover:underline'>
            {repo.parent}
          </A>
        </p>
      )}
    </div>
  );
}
