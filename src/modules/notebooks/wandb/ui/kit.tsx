import cn from 'clsx';
import { Check, LoaderCircle, TriangleAlert } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import type { LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import type { TrackedRun } from '@/contracts/hub';

export const FOCUS =
  'outline-none focus-visible:ring-2 focus-visible:ring-(--w-primary) focus-visible:ring-offset-1 ring-offset-(--w-card)';

/** CoreWeave's mark, which W&B carries since it became "Forge". */
export const Mark = ({ className }: { className?: string }): React.JSX.Element => (
  <svg viewBox='0 0 28 16.3' className={className} aria-hidden>
    <path
      d='M4.6 0.1 11.6 0.1 9.8 3.9 6.7 3.9 4.5 8.1 6.7 12.3 11.5 12.3 13.4 16.1 4.5 16.1 0.0 8.1z'
      fill='#2741e7'
    />
    <path
      d='M13.3 0.0 16.0 4.5 13.7 8.6 11.0 4.1zM20.1 0.0 22.2 3.8 15.1 16.3 13.1 12.5zM25.9 0.0 28.0 3.8 21.0 16.3 18.9 12.5z'
      fill='var(--w-strong)'
    />
  </svg>
);

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'primary' | 'grey' | 'plain' | 'danger';
  icon?: LucideIcon;
  children?: ReactNode;
}
export function Button({
  tone = 'grey',
  icon: Icon,
  className,
  children,
  ...rest
}: ButtonProps): React.JSX.Element {
  return (
    <button
      type='button'
      {...rest}
      className={cn(
        'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded text-base font-medium whitespace-nowrap disabled:opacity-45',
        children ? 'px-2.5' : 'w-8',
        tone === 'primary' && 'bg-(--w-primary) font-semibold text-(--w-on-primary) hover:brightness-110',
        tone === 'grey' && 'bg-(--w-grey) text-(--w-text) hover:bg-(--w-grey-hover)',
        tone === 'plain' && 'text-(--w-text) hover:bg-(--w-grey)',
        tone === 'danger' && 'bg-(--w-bad-bg) text-(--w-bad) hover:brightness-95',
        FOCUS,
        className
      )}
    >
      {Icon && <Icon size={20} strokeWidth={1.6} className='shrink-0' aria-hidden />}
      {children}
    </button>
  );
}

export const FIELD =
  'h-8 w-full min-w-0 rounded border border-(--w-line) bg-(--w-card) px-2.5 text-base text-(--w-text) outline-none placeholder:text-(--w-faint) focus:border-(--w-primary) focus:shadow-[0_0_0_1px_var(--w-primary)]';
export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>): React.JSX.Element => (
  <input {...rest} className={cn(FIELD, className)} />
);

export const Count = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <span className='rounded-[3px] bg-(--w-count) px-1.5 text-xs leading-5 font-semibold tabular-nums'>
    {children}
  </span>
);

const STATES = {
  finished: { label: 'Finished', icon: Check, look: 'bg-(--w-ok-bg) text-(--w-ok)' },
  running: { label: 'Running', icon: LoaderCircle, look: 'bg-(--w-busy-bg) text-(--w-busy)' },
  failed: { label: 'Failed', icon: TriangleAlert, look: 'bg-(--w-bad-bg) text-(--w-bad)' },
  crashed: { label: 'Crashed', icon: TriangleAlert, look: 'bg-(--w-bad-bg) text-(--w-bad)' }
};
export function State({ state }: { state: TrackedRun['state'] }): React.JSX.Element {
  const { label, icon: Icon, look } = STATES[state];
  return (
    <span className={cn('inline-flex h-6 items-center gap-1 rounded px-1.5 text-sm font-semibold', look)}>
      <Icon size={14} strokeWidth={2.4} aria-hidden /> {label}
    </span>
  );
}

const TAGS = ['#d8edff #1035c2', '#e3d9f9 #5b2aa8', '#d8f3e3 #00733b', '#ffe9c7 #845815', '#fddbe6 #9f1f52'];
export function Tag({ children, onRemove }: { children: string; onRemove?: () => void }): React.JSX.Element {
  const [background, color] =
    TAGS[[...children].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % TAGS.length].split(' ');
  return (
    <span
      className='inline-flex h-6 max-w-40 items-center gap-1 rounded px-1.5 text-sm font-semibold'
      style={{ background, color }}
    >
      <span className='truncate'>{children}</span>
      {onRemove && (
        <button
          type='button'
          aria-label={`Remove tag ${children}`}
          className='rounded px-0.5 hover:bg-black/10'
          onClick={onRemove}
        >
          ×
        </button>
      )}
    </span>
  );
}

export const POPOVER =
  'rounded-md border border-(--w-line) bg-(--w-card) p-4 text-base text-(--w-text) shadow-xl';
export const MENU =
  'min-w-52 rounded-md border border-(--w-line) bg-(--w-card) py-1.5 text-base text-(--w-text) shadow-xl dark:border-(--w-line) dark:bg-(--w-card) dark:text-(--w-text)';
export const MENU_ITEM = 'min-h-9 px-3 hover:bg-(--w-grey) focus:bg-(--w-grey)';
export const MENU_LINE = 'my-1.5 h-px bg-(--w-line)';

export function Modal({
  title,
  children,
  buttons,
  onClose,
  className
}: {
  title: string;
  children: ReactNode;
  buttons?: ReactNode;
  onClose: () => void;
  className?: string;
}): React.JSX.Element {
  return (
    <Dialog
      open
      label={title}
      onClose={onClose}
      className={cn(
        'flex max-h-[92cqh] w-[520px] max-w-full flex-col rounded-lg bg-(--w-card) text-(--w-text) shadow-2xl',
        className
      )}
    >
      <h2 className='shrink-0 px-6 pt-5 pb-3 text-xl font-semibold text-(--w-strong)'>{title}</h2>
      <div className='min-h-0 flex-1 overflow-y-auto px-6 pb-4'>{children}</div>
      {buttons && (
        <div className='flex shrink-0 justify-end gap-2 border-t border-(--w-line) px-6 py-4'>{buttons}</div>
      )}
    </Dialog>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }): React.JSX.Element {
  return (
    <div className='mx-auto max-w-lg px-6 py-14 text-center'>
      <h2 className='text-xl font-semibold text-(--w-strong)'>{title}</h2>
      <div className='mt-2 text-base leading-6 text-(--w-quiet)'>{children}</div>
    </div>
  );
}
