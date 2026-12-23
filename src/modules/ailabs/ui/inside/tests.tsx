import cn from 'clsx';
import { ChevronRight } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { tests } from '../../engine/tests/state';
import { inWords, linesFor } from '../../engine/tests/status';
import { RING } from '../chat/kit';

/** Where a model of this world stands on the sites that test models. A tap opens the page. */
export function TestSites({ modelId }: { modelId: string }): React.JSX.Element | null {
  const lists = tests.use((s) => ({ due: s.due, found: s.found }));
  const now = useNow(60_000);
  const lines = linesFor(modelId, lists);
  if (!lines.length) return null;
  return (
    <section aria-label='On the test sites' className='mt-3 text-[13px] leading-5'>
      <h3 className='text-(--soft)'>On the test sites</h3>
      <ul className='mt-0.5 grid @lg/app:grid-cols-2 @lg/app:gap-x-6'>
        {lines.map((line) => (
          <li key={line.site}>
            <button
              type='button'
              onClick={() => openUrl(line.url)}
              className={cn(
                '-mx-1.5 flex min-h-10 w-[calc(100%+12px)] cursor-pointer items-center gap-2 rounded-lg px-1.5 text-left hover:bg-(--hover)',
                RING
              )}
            >
              <span className='min-w-0 flex-1 truncate'>
                <span className='font-medium'>{line.name}:</span>{' '}
                <span className={line.state === 'listed' ? undefined : 'text-(--soft)'}>
                  {inWords(line, now)}
                </span>
              </span>
              {line.state === 'listed' && line.place && (
                <span className='text-(--soft) tabular-nums'>No. {line.place}</span>
              )}
              <ChevronRight size={15} className='shrink-0 text-(--faint)' />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
