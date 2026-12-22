import { DAY, HOUR, useNow } from '@/kernel/clock';
import { LineChart } from '@/ui/charts';
import { daily, gained } from '../../engine/growth';
import { NotFound } from '../not-found';
import { useRepo } from './context';
import type { Counter } from '../../engine/growth';

const DAYS = 14;
export function InsightsPage(): React.JSX.Element {
  const { repo, mine } = useRepo();
  const now = useNow(HOUR);
  if (!repo.own || !mine) return <NotFound />;
  const { growth } = repo.own;
  const chart = (counter: Counter, title: string, note: string): React.JSX.Element => {
    const points = daily(growth, counter, DAYS, now);
    return (
      <section className='rounded-md border border-(--c-line)'>
        <header className='border-b border-(--c-line-soft) bg-(--c-muted) px-4 py-3'>
          <h2 className='text-sm font-semibold'>{title}</h2>
          <p className='text-xs text-(--c-fg2)'>{note}</p>
        </header>
        <div className='p-4'>
          <p className='mb-2 text-2xl font-semibold'>
            {gained(growth, counter, now - DAYS * DAY, now).toLocaleString('en-US')}
          </p>
          <LineChart
            label={title}
            height={180}
            series={[
              { name: title, color: '#1f883d', points: points.map(({ at, count }) => ({ x: at, y: count })) }
            ]}
            yZero
            formatX={(x: number) =>
              new Date(x).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' })
            }
          />
        </div>
      </section>
    );
  };
  return (
    <div className='mx-auto w-full max-w-[1012px] px-4 py-6'>
      <h1 className='text-2xl font-semibold'>Traffic</h1>
      <p className='mt-1 mb-5 text-sm text-(--c-fg2)'>
        {repo.private
          ? 'A private repository is seen by nobody else, so there is nothing to count.'
          : 'The last fourteen days.'}
      </p>
      <div className='grid gap-5'>
        {chart('clones', 'Git clones', 'Full copies somebody made')}
        {chart('views', 'Visitors', 'Times the page was opened')}
        {chart('stars', 'Stars', 'People who kept it')}
      </div>
    </div>
  );
}
