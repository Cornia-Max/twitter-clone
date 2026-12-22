import cn from 'clsx';
import { openAdvice, useHelper, useHelperOn, Mark } from '@/ui/helper';
import { LINE, QUIET } from './kit';
import { useThread } from '../engine/state';
import type { Id } from '@/contracts/common';

/** Under everything that waits for a decision: what the assistant would do, or the way to ask it. */
export function Counsel({
  threadId,
  className
}: {
  threadId: Id;
  className?: string;
}): React.JSX.Element | null {
  const on = useHelperOn();
  const thread = useThread(threadId);
  const { advice } = useHelper('console', threadId, `${thread?.messages.length}${thread?.order?.stage}`);
  if (!on || !thread) return null;
  const ask = (): void => openAdvice({ app: 'console', talk: threadId });
  const best = advice?.courses[advice.best];
  return (
    <div className={className}>
      <button
        type='button'
        onClick={ask}
        className={cn(
          'flex min-h-10 w-full items-start gap-2 rounded-[6px] border px-3 py-2 text-left text-[13px] leading-[18px]',
          LINE
        )}
      >
        <span className='pt-px text-[#2563eb] dark:text-[#7aa2ff]'>
          <Mark size={16} />
        </span>
        {best && !advice.done ? (
          <span className='min-w-0 flex-1'>
            <b className='block font-semibold'>I would: {best.title}</b>
            <span className={cn('line-clamp-3', QUIET)}>{advice.why}</span>
          </span>
        ) : (
          <span className='flex-1 self-center font-medium'>
            {advice?.done ? `Done: ${advice.done}` : 'What should I do?'}
          </span>
        )}
      </button>
    </div>
  );
}
