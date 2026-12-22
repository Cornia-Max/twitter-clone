import { useId } from 'react';
import cn from 'clsx';
import { AlertTriangle, CheckCircle2, ChevronRight, Info, XCircle } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { Spinner } from '@/ui/spinner';
import type { LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import type { HostingAccount } from '../../../../engine/hosted/state';

/** cPanel's Jupiter theme: navy side bar, white cards on light grey, line icons with one orange detail. */

export interface PageProps {
  account: HostingAccount;
  query: URLSearchParams;
  /** Goes to a page of cPanel, 'filemanager/index.html?dir=/public_html', or to a full address. */
  open: (to: string) => void;
}

export const NAVY = '#202654';
export const ring =
  'outline-none focus-visible:ring-2 focus-visible:ring-[#2f5aae] focus-visible:ring-offset-1';
export const card = 'rounded-[3px] bg-white shadow-[0_1px_4px_rgba(32,38,84,0.14)]';
export const link = cn(ring, 'text-[#2c56a3] hover:underline');

const LOOK = {
  primary: 'bg-[#2c56a3] text-white hover:bg-[#234789]',
  plain: 'border border-[#2c56a3] bg-[#e7eefb] text-[#2c56a3] hover:bg-[#d8e4f9]',
  quiet: 'border border-[#c8ccd8] bg-white text-[#293a4a] hover:bg-[#f3f5fa]',
  danger: 'bg-[#c4342c] text-white hover:bg-[#a72a23]'
};

export function Button({
  look = 'primary',
  busy,
  disabled,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  look?: keyof typeof LOOK;
  busy?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      disabled={disabled || busy}
      className={cn(
        ring,
        'inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-[4px] px-4 text-sm disabled:opacity-50',
        LOOK[look],
        className
      )}
      {...rest}
    >
      {busy && <Spinner size={14} />}
      {children}
    </button>
  );
}

export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>): React.JSX.Element => (
  <input
    className={cn(
      ring,
      'h-10 w-full min-w-0 rounded-[4px] border border-[#b7bdcc] bg-white px-3 text-base text-[#293a4a] placeholder:text-[#8d95a7] disabled:bg-[#f3f5fa] @md:text-sm',
      className
    )}
    {...rest}
  />
);

export const Select = ({
  className,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>): React.JSX.Element => (
  <select
    className={cn(
      ring,
      'h-10 min-w-0 rounded-[4px] border border-[#b7bdcc] bg-white px-2 text-sm text-[#293a4a]',
      className
    )}
    {...rest}
  />
);

export function Field({
  label,
  hint,
  error,
  children
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: (id: string) => ReactNode;
}): React.JSX.Element {
  const id = useId();
  return (
    <div className='grid gap-1.5'>
      <label htmlFor={id} className='text-sm font-semibold text-[#293a4a]'>
        {label}
      </label>
      {children(id)}
      {(error || hint) && (
        <p
          role={error ? 'alert' : undefined}
          className={cn('text-[13px] leading-5', error ? 'text-[#c4342c]' : 'text-[#667085]')}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

const TONE = {
  info: { icon: Info, box: 'border-[#7ea6e0] bg-[#eaf2fd]', mark: 'text-[#2c56a3]' },
  good: { icon: CheckCircle2, box: 'border-[#7cc7a2] bg-[#e9f7ef]', mark: 'text-[#138a50]' },
  warning: { icon: AlertTriangle, box: 'border-[#e6c069] bg-[#fdf6e3]', mark: 'text-[#a56a00]' },
  error: { icon: XCircle, box: 'border-[#e59a95] bg-[#fdeceb]', mark: 'text-[#c4342c]' }
};

export function Alert({
  kind = 'info',
  children
}: {
  kind?: keyof typeof TONE;
  children: ReactNode;
}): React.JSX.Element {
  const { icon: Icon, box, mark } = TONE[kind];
  return (
    <div
      role={kind === 'error' ? 'alert' : undefined}
      className={cn('flex gap-3 rounded-[4px] border px-4 py-3 text-sm leading-6', box)}
    >
      <Icon size={20} className={cn('mt-0.5 shrink-0', mark)} />
      <div className='min-w-0 flex-1'>{children}</div>
    </div>
  );
}

export const Page = ({
  title,
  text,
  open,
  children
}: {
  title: string;
  text?: ReactNode;
  open: PageProps['open'];
  children: ReactNode;
}): React.JSX.Element => (
  <div className='mx-auto max-w-6xl'>
    <nav aria-label='Breadcrumb' className='mb-2 flex items-center gap-1 text-[13px]'>
      <button type='button' className={link} onClick={() => open('index.html')}>
        Tools
      </button>
      <ChevronRight size={14} className='text-[#8d95a7]' /> {title}
    </nav>
    <h1 className='text-[28px] leading-9 font-light text-[#293a4a]'>{title}</h1>
    {text && <p className='mt-2 max-w-3xl text-sm leading-6 text-[#4a5568]'>{text}</p>}
    <div className='mt-6 grid gap-5'>{children}</div>
  </div>
);

export const Card = ({
  title,
  action,
  children,
  flush
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  flush?: boolean;
}): React.JSX.Element => (
  <section className={cn(card, 'min-w-0')}>
    {(title || action) && (
      <header className='flex flex-wrap items-center gap-3 border-b border-[#e3e7ef] px-4 py-3 @3xl:px-6'>
        <h2 className='min-w-0 flex-1 text-base text-[#293a4a]'>{title}</h2>
        {action}
      </header>
    )}
    <div className={flush ? '' : 'p-4 @3xl:p-6'}>{children}</div>
  </section>
);

export function Modal({
  title,
  onClose,
  action,
  onAction,
  busy,
  disabled,
  danger,
  children
}: {
  title: string;
  onClose: () => void;
  action?: string;
  onAction?: () => void;
  busy?: boolean;
  disabled?: boolean;
  danger?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Dialog
      open
      onClose={onClose}
      label={title}
      backdropClassName='bg-black/50'
      className='@container flex max-h-full w-full max-w-lg flex-col rounded-[4px] bg-white font-[Open_Sans,system-ui,sans-serif] text-[#293a4a] shadow-2xl'
    >
      <form
        className='flex min-h-0 flex-col'
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !disabled) onAction?.();
        }}
      >
        <h2 className='border-b border-[#e3e7ef] px-5 py-4 text-lg'>{title}</h2>
        <div className='min-h-0 flex-1 overflow-y-auto p-5 text-sm leading-6'>{children}</div>
        <div className='flex justify-end gap-3 border-t border-[#e3e7ef] px-5 py-4'>
          <Button look='quiet' onClick={onClose}>
            {action ? 'Cancel' : 'Close'}
          </Button>
          {action && (
            <Button type='submit' look={danger ? 'danger' : 'primary'} busy={busy} disabled={disabled}>
              {action}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

export const bytes = (n: number): string => {
  if (n < 1024) return `${n} bytes`;
  const units = ['KB', 'MB', 'GB'];
  let value = n / 1024;
  let i = 0;
  for (; value >= 1024 && i < units.length - 1; i++) value /= 1024;
  return `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${units[i]}`;
};

export const stamp = (at: number): string =>
  new Date(at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

/** A black line icon with a small orange one at its corner, as Jupiter draws its tools. */
export const ToolIcon = ({
  icon: Icon,
  badge: Badge
}: {
  icon: LucideIcon;
  badge?: LucideIcon;
}): React.JSX.Element => (
  <span className='relative grid size-10 shrink-0 place-items-center text-black'>
    <Icon size={34} strokeWidth={1.1} />
    {Badge && (
      <span className='absolute right-0 bottom-0 bg-white text-[#ff6c2c]'>
        <Badge size={15} strokeWidth={1.7} />
      </span>
    )}
  </span>
);
