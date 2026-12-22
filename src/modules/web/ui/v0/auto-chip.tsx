import cn from 'clsx';
import { Sparkles } from 'lucide-react';

/** The switch "Do everything for me", in the row below the text: v0 publishes, connects and repairs by itself, or it asks. */
export const AutoChip = ({
  on,
  onChange
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}): React.JSX.Element => (
  <button
    type='button'
    role='switch'
    aria-checked={on}
    aria-label='Do everything for me'
    title={
      on
        ? 'v0 publishes, connects services and domains and repairs by itself'
        : 'v0 asks before it publishes or connects anything'
    }
    className={cn(
      'flex h-10 min-w-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium',
      on ? 'bg-(--blue-soft) text-(--blue-ink)' : 'text-(--muted) hover:bg-(--hover)'
    )}
    onClick={() => onChange(!on)}
  >
    <Sparkles size={15} className='shrink-0' />
    <span className='truncate'>{on ? 'Do everything for me' : 'Ask me first'}</span>
    <span
      aria-hidden
      className={cn(
        'ml-0.5 flex h-4 w-7 shrink-0 rounded-full p-0.5',
        on ? 'justify-end bg-(--blue)' : 'bg-(--edge)'
      )}
    >
      <span className='size-3 rounded-full bg-white' />
    </span>
  </button>
);
