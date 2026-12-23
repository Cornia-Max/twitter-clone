import cn from 'clsx';
import { ChevronRight } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { chairOf } from '../../engine/inside/lab';
import { modelById } from '../../engine/race/state';
import { handIn } from '../../engine/tests';
import { tests } from '../../engine/tests/state';
import { inWords, linesFor } from '../../engine/tests/status';
import { RING, TextLink } from '../chat/kit';

/** Where a model of this world stands on the sites that test models. A tap opens the page. */
export function TestSites({ modelId }: { modelId: string }): React.JSX.Element | null {
  const lists = tests.use((s) => ({ due: s.due, found: s.found }));
  const now = useNow(60_000);
  const lines = linesFor(modelId, lists);
  if (!lines.length) return null;
  const labId = modelById(modelId)?.labId;
  const isOurs = !!labId && !!chairOf(labId);
  return (
    <section aria-label='On the test sites' className='mt-3 text-[13px] leading-5'>
      <h3 className='text-(--soft)'>On the test sites</h3>
      <ul className='mt-0.5 grid @lg/app:grid-cols-2 @lg/app:gap-x-6'>
        {lines.map((line) => (
          <li key={line.site} className='flex items-center gap-2'>
            <button
              type='button'
              onClick={() => openUrl(line.url)}
              className={cn(
                '-ml-1.5 flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-left hover:bg-(--hover)',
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
            {isOurs && line.site === 'swe' && line.state === 'left_out' && (
              <TextLink className='min-h-10 shrink-0 pl-1' onClick={() => handIn(modelId)}>
                Hand in
              </TextLink>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
