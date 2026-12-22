import cn from 'clsx';
import { Plug } from 'lucide-react';

/** Auto-connect in one tap, in the row below the text. */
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
    aria-label='Auto-connect'
    title='v0 connects the accounts your site needs by itself'
    className={cn(
      'flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium',
      on ? 'bg-(--blue-soft) text-(--blue-ink)' : 'text-(--muted) hover:bg-(--hover)'
    )}
    onClick={() => onChange(!on)}
  >
    <Plug size={15} />
    Auto-connect {on ? 'on' : 'off'}
  </button>
);
