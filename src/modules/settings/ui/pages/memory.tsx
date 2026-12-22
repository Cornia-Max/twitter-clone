import { useDeferredValue, useState } from 'react';
import { BookOpen, Search, X } from 'lucide-react';
import { DAY, useNow } from '@/kernel/clock';
import { useJournal } from '@/world/journal';
import { Button, FOCUS } from '../../shared/controls';
import { Cell, Empty, Group, Page } from '../kit';
import type { Ms } from '@/contracts/common';

const STEP = 60;

const dayName = (at: Ms, now: Ms): string => {
  const day = new Date(at).toDateString();
  if (day === new Date(now).toDateString()) return 'Today';
  if (day === new Date(now - DAY).toDateString()) return 'Yesterday';
  return new Date(at).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(new Date(at).getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' })
  });
};
const period = (from: Ms, to: Ms): string => {
  const [a, b] = [from, to].map((at) =>
    new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  );
  return a === b ? a : `${a} – ${b}`;
};

/** The memory of the world, as far as the player can know it: what the characters go by when they meet again. */
export function MemoryPage(): React.JSX.Element {
  const now = useNow(60_000);
  const [query, setQuery] = useState('');
  const about = useDeferredValue(query);
  const [limit, setLimit] = useState(STEP);
  const { entries, chapters } = useJournal({ about, limit: limit + 1 });
  const days = new Map<string, typeof entries>();
  for (const entry of entries.slice(0, limit)) {
    const day = dayName(entry.at, now);
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  const more = entries.length > limit;
  return (
    <Page title='Memory of the world'>
      <label className='flex h-14 items-center gap-3 rounded-full bg-(--m-card) px-5 focus-within:outline-2 focus-within:outline-(--m-accent)'>
        <Search size={22} className='shrink-0 text-(--m-sub)' />
        <input
          type='search'
          aria-label='Search the memory'
          placeholder='A name, a company, a day at court'
          enterKeyHint='search'
          value={query}
          className='min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-(--m-sub) [&::-webkit-search-cancel-button]:hidden'
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(STEP);
          }}
        />
        {query && (
          <button
            aria-label='Clear'
            className={`-mr-2 grid h-10 w-10 place-items-center rounded-full ${FOCUS}`}
            onClick={() => setQuery('')}
          >
            <X size={20} />
          </button>
        )}
      </label>

      {[...days].map(([day, list]) => (
        <Group key={day} title={day}>
          {list.map((entry) => (
            <Cell key={entry.id} className='flex gap-4 text-[15px] leading-[21px]'>
              <time
                dateTime={new Date(entry.at).toISOString()}
                className='w-16 shrink-0 text-[13px] leading-[21px] text-(--m-sub) tabular-nums'
              >
                {new Date(entry.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </time>
              <span className='min-w-0 flex-1 [overflow-wrap:anywhere]'>{entry.text}</span>
            </Cell>
          ))}
        </Group>
      ))}
      {more && (
        <div className='flex justify-center'>
          <Button look='text' size='s' onClick={() => setLimit(limit + STEP)}>
            Show older
          </Button>
        </div>
      )}
      {!more && chapters.length > 0 && (
        <Group title='Longer ago'>
          {chapters.map((chapter) => (
            <Cell key={chapter.from}>
              <h3 className='text-[15px]'>{period(chapter.from, chapter.to)}</h3>
              <p className='mt-1.5 text-[14px] leading-[21px] whitespace-pre-line text-(--m-sub)'>
                {chapter.text}
              </p>
            </Cell>
          ))}
        </Group>
      )}
      {!entries.length &&
        !chapters.length &&
        (about ? (
          <Empty icon={<Search />} title={`Nothing about “${about}”`}>
            Not in what you were part of, or could have heard.
          </Empty>
        ) : (
          <Empty icon={<BookOpen />} title='Nothing yet'>
            What you do, sign, buy, win and lose is written down here. People in the world go by it.
          </Empty>
        ))}
      <p className='px-3 text-[13px] leading-[19px] text-(--m-sub)'>
        Only what you did or could know. What others do behind your back is not in here.
      </p>
    </Page>
  );
}
