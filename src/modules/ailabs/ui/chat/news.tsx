import { X } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { terms } from '../../engine/chat/plans';
import { race } from '../../engine/race/state';
import { useApp } from './app';
import { IconButton } from './kit';

const seen = createSlice('ailabs_seen', () => ({ news: [] as string[] }));

/** What the maker has to say inside its app: a new model, other limits. Until it is closed, a week at most. */
export function News(): React.JSX.Element | null {
  const { product } = useApp();
  const closed = seen.use((s) => s.news);
  // What was said about a model to come is out of date on the day it comes.
  const newest = race.use((s) =>
    Math.max(0, ...s.sims.filter(({ labId }) => labId === product.labId).map(({ releasedAt }) => releasedAt))
  );
  const { item } = terms.use((s) => ({
    item: s.news.find(
      (entry) =>
        entry.product === product.id &&
        !closed.includes(entry.id) &&
        entry.at > clock.now() - 7 * DAY &&
        entry.at >= newest
    )
  }));
  if (!item) return null;
  return (
    <div className='mx-auto mb-5 flex w-full max-w-xl items-start gap-3 rounded-2xl border border-(--line) bg-(--card) py-3 pr-2 pl-4 text-left'>
      <div className='min-w-0 flex-1'>
        <p className='font-medium'>{item.title}</p>
        <p className='mt-0.5 leading-5 text-(--soft)'>{item.text}</p>
      </div>
      <IconButton
        label='Close'
        className='size-7!'
        onClick={() => seen.set((s) => void (s.news = [item.id, ...s.news].slice(0, 100)))}
      >
        <X size={15} />
      </IconButton>
    </div>
  );
}
