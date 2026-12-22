import { useMemo, useState } from 'react';
import cn from 'clsx';
import { clock, DAY } from '@/kernel/clock';
import { contributions } from '../engine/commits';
import { github, threads } from '../engine/state';
import { myRepos } from '../engine/repos';
import { A } from './context';
import { Icon } from './icon';
import { useAsync } from './use';

export interface Contribution {
  at: number;
  repo: string;
  kind: 'commit' | 'issue' | 'pull';
}

/** Commits to default branches, and issues and pull requests that were opened: what GitHub counts. */
export function useContributions(): Contribution[] | undefined {
  const { repos } = github.use((s) => ({ repos: s.repos }));
  const { byId } = threads.use((s) => ({ byId: s.byId }));
  const commits = useAsync(() => contributions(myRepos(), clock.now() - 5 * 366 * DAY), [repos], 'mine').data;
  return useMemo(() => {
    if (!commits) return undefined;
    const opened = Object.values(byId)
      .filter(({ author }) => author.provenance === 'player')
      .map(({ at, repo, kind }): Contribution => ({ at, repo, kind }));
    return [...commits.map(({ at, repo }): Contribution => ({ at, repo, kind: 'commit' })), ...opened].sort(
      (a, b) => b.at - a.at
    );
  }, [commits, byId]);
}

const dayOf = (at: number): string => {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const NAME = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' });
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'short' });
const LEVELS = ['bg-(--c-cell0)', 'bg-(--c-cell1)', 'bg-(--c-cell2)', 'bg-(--c-cell3)', 'bg-(--c-cell4)'];

interface Day {
  key: string;
  date: Date;
  count: number;
}

/** 53 weeks ending today, or one calendar year. */
function weeksOf(list: Contribution[], year: number | null, now: number): Day[][] {
  const counts = new Map<string, number>();
  for (const { at } of list) counts.set(dayOf(at), (counts.get(dayOf(at)) ?? 0) + 1);
  const today = new Date(now);
  const end = year === null || year === today.getFullYear() ? today : new Date(year, 11, 31);
  const start =
    year === null
      ? new Date(today.getFullYear(), today.getMonth(), today.getDate() - 52 * 7 - today.getDay())
      : new Date(year, 0, 1);
  const weeks: Day[][] = [];
  for (const date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
    if (!weeks.length || date.getDay() === 0) weeks.push([]);
    const key = dayOf(date.getTime());
    weeks[weeks.length - 1].push({ key, date: new Date(date), count: counts.get(key) ?? 0 });
  }
  return weeks;
}

export function ContributionGraph({
  list,
  since
}: {
  list: Contribution[];
  since: number;
}): React.JSX.Element {
  const now = clock.now();
  const thisYear = new Date(now).getFullYear();
  const first = Math.min(new Date(since).getFullYear(), ...list.map(({ at }) => new Date(at).getFullYear()));
  const years = Array.from({ length: thisYear - first + 1 }, (_, i) => thisYear - i);
  const [year, setYear] = useState<number | null>(null);
  const weeks = useMemo(() => weeksOf(list, year, now), [list, year, now]);
  const days = weeks.flat();
  const total = days.reduce((sum, { count }) => sum + count, 0);
  const most = Math.max(1, ...days.map(({ count }) => count));
  const level = (count: number): string =>
    LEVELS[count ? Math.min(4, Math.ceil((count / Math.max(4, most)) * 4)) : 0];
  const months = weeks.map((week, i) => {
    const month = week[0].date.getMonth();
    return i === 0 || weeks[i - 1][0].date.getMonth() !== month ? MONTH.format(week[0].date) : '';
  });
  const from = days[0].date.getTime();
  const to = days[days.length - 1].date.getTime() + DAY;
  const byMonth = useMemo(() => {
    const out = new Map<string, Contribution[]>();
    for (const one of list) {
      if (one.at < from || one.at > to) continue;
      const key = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(one.at);
      out.set(key, [...(out.get(key) ?? []), one]);
    }
    return [...out];
  }, [list, from, to]);
  return (
    <div className='flex gap-8'>
      <div className='min-w-0 flex-1'>
        <h2 className='mb-2 text-base'>
          {total.toLocaleString('en-US')} {total === 1 ? 'contribution' : 'contributions'}{' '}
          {year === null ? 'in the last year' : `in ${year}`}
        </h2>
        <div className='rounded-md border border-(--c-line) p-3'>
          <div className='flex flex-row-reverse overflow-x-auto pb-1'>
            <div className='mx-auto w-max'>
              <div className='ml-8 flex h-4 text-xs'>
                {months.map((month, i) => (
                  <span key={i} className='w-[13px] shrink-0 overflow-visible whitespace-nowrap'>
                    {months[i + 1] === '' && month}
                  </span>
                ))}
              </div>
              <div className='flex gap-[3px]'>
                <div className='grid w-[29px] grid-rows-7 gap-[3px] text-xs leading-[10px]'>
                  {['', 'Mon', '', 'Wed', '', 'Fri', ''].map((label, i) => (
                    <span key={i} className='h-[10px]'>
                      {label}
                    </span>
                  ))}
                </div>
                {weeks.map((week) => (
                  <div key={week[0].key} className='grid grid-rows-7 gap-[3px]'>
                    {week.map(({ key, date, count }) => (
                      <span
                        key={key}
                        title={`${count || 'No'} ${count === 1 ? 'contribution' : 'contributions'} on ${NAME.format(date)}`}
                        style={{ gridRow: date.getDay() + 1 }}
                        className={cn(
                          'size-[10px] rounded-[2px] outline-1 -outline-offset-1 outline-black/5',
                          level(count)
                        )}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <p className='mt-2 flex items-center justify-end gap-1 px-2 text-xs text-(--c-fg2)'>
            Less{' '}
            {LEVELS.map((color) => (
              <span key={color} className={cn('size-[10px] rounded-[2px]', color)} />
            ))}{' '}
            More
          </p>
        </div>
        <h2 className='mt-6 mb-3 text-base'>Contribution activity</h2>
        {byMonth.map(([month, items]) => (
          <Month key={month} name={month} items={items} />
        ))}
        {!byMonth.length && <p className='text-sm text-(--c-fg2)'>No activity in this period yet.</p>}
      </div>
      <ul className='hidden w-28 shrink-0 @5xl:block'>
        {years.map((one) => (
          <li key={one}>
            <button
              type='button'
              onClick={() => setYear(one === year ? null : one)}
              className={cn(
                'h-9 w-full cursor-pointer rounded-md px-4 text-left text-xs',
                one === (year ?? thisYear) ? 'bg-[#0969da] text-white' : 'text-(--c-fg2) hover:bg-(--c-hover)'
              )}
            >
              {one}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Month({ name, items }: { name: string; items: Contribution[] }): React.JSX.Element {
  const group = (kind: Contribution['kind']): [string, number][] => {
    const out = new Map<string, number>();
    for (const item of items) if (item.kind === kind) out.set(item.repo, (out.get(item.repo) ?? 0) + 1);
    return [...out].sort((a, b) => b[1] - a[1]);
  };
  const line = (
    kind: Contribution['kind'],
    icon: 'repo-push' | 'issue-opened' | 'git-pull-request',
    text: (n: number, repos: number) => string
  ): React.JSX.Element | null => {
    const found = group(kind);
    if (!found.length) return null;
    const total = found.reduce((sum, [, n]) => sum + n, 0);
    return (
      <div className='relative flex gap-3 pb-5 before:absolute before:top-8 before:bottom-0 before:left-4 before:w-0.5 before:bg-(--c-line-soft)'>
        <span className='grid size-8 shrink-0 place-items-center rounded-full bg-(--c-pill) text-(--c-fg2)'>
          <Icon name={icon} />
        </span>
        <div className='min-w-0 flex-1 pt-1.5'>
          <p className='text-base'>{text(total, found.length)}</p>
          <ul className='mt-2 grid gap-1 text-sm'>
            {found.slice(0, 8).map(([repo, count]) => (
              <li key={repo} className='flex items-center gap-2'>
                <A to={`/${repo}`} className='truncate text-(--c-link) hover:underline'>
                  {repo}
                </A>
                <span className='shrink-0 text-xs text-(--c-fg2)'>
                  {count} {kind === 'commit' ? (count === 1 ? 'commit' : 'commits') : 'opened'}
                </span>
                <span className='ml-auto hidden h-2 w-40 overflow-hidden rounded-full @2xl:block'>
                  <span
                    className='block h-full rounded-full bg-(--c-open-bg)'
                    style={{ width: `${(count / found[0][1]) * 100}%` }}
                  />
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  };
  const some = (n: number, one: string): string =>
    `${n} ${one}${n === 1 ? '' : one.endsWith('y') ? 'ies' : 's'}`.replace('yies', 'ies');
  return (
    <section>
      <h3 className='mb-4 flex items-center gap-2 text-xs font-semibold after:h-px after:flex-1 after:bg-(--c-line-soft)'>
        {name}
      </h3>
      {line(
        'commit',
        'repo-push',
        (n, repos) => `Created ${some(n, 'commit')} in ${some(repos, 'repository')}`
      )}
      {line('pull', 'git-pull-request', (n) => `Opened ${some(n, 'pull request')}`)}
      {line('issue', 'issue-opened', (n) => `Opened ${some(n, 'issue')}`)}
    </section>
  );
}
