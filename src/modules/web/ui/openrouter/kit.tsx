import { useId, useState } from 'react';
import cn from 'clsx';
import { ArrowRight, AudioLines, Check, Copy, FileText, Image, Type, Video, X } from 'lucide-react';
import { os } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { Dialog } from '@/ui/dialog';
import { Spinner } from '@/ui/spinner';
import css from '../theme.module.css';
import { homeOf } from './engine/models';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import type { LucideIcon } from 'lucide-react';

export type Go = (to: string, options?: { replace?: boolean }) => void;
export const focus = 'outline-none focus-visible:ring-2 focus-visible:ring-(--violet)';

export function useTheme(): string {
  const dark = os.use((s) => s.theme) === 'dark';
  return cn(css.openrouter, dark ? cn(css.openrouterDark, 'dark') : 'light');
}

const LOOK = {
  primary: 'bg-(--primary) text-(--primary-ink) hover:opacity-90',
  secondary: 'border border-(--line) bg-(--card) hover:bg-(--hover)',
  ghost: 'text-(--soft) hover:bg-(--hover) hover:text-(--ink)',
  danger: 'bg-[#d4262d] text-white hover:opacity-90'
};

export function Button({
  look = 'secondary',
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
        focus,
        'inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-md px-3 text-sm font-medium whitespace-nowrap disabled:opacity-50',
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

const FIELD =
  'h-9 w-full min-w-0 rounded-md border bg-(--card) px-3 text-base text-(--ink) outline-none placeholder:text-(--muted) focus:border-(--violet) disabled:opacity-60 @md:text-sm';

export const Input = ({
  invalid,
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }): React.JSX.Element => (
  <input
    aria-invalid={invalid || undefined}
    className={cn(FIELD, invalid ? 'border-(--red)' : 'border-(--line)', className)}
    {...rest}
  />
);
export const Select = ({
  className,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>): React.JSX.Element => (
  <select className={cn(FIELD, 'border-(--line) px-2', className)} {...rest} />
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
      <label htmlFor={id} className='text-sm font-medium'>
        {label}
      </label>
      {children(id)}
      {(error || hint) && (
        <p
          role={error ? 'alert' : undefined}
          className={cn('text-xs leading-5', error ? 'text-(--red)' : 'text-(--muted)')}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export const Card = ({
  className,
  children
}: {
  className?: string;
  children: ReactNode;
}): React.JSX.Element => (
  <section className={cn('rounded-lg border border-(--line) bg-(--card)', className)}>{children}</section>
);

export const ErrorNote = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <p role='alert' className='rounded-md bg-(--red-soft) px-3 py-2.5 text-sm leading-6 text-(--red)'>
    {children}
  </p>
);

/** The mark of the site: a pill with a hole that ends in a corner. */
export const Mark = ({ size = 30 }: { size?: number }): React.JSX.Element => (
  <svg viewBox='0 0 30 20' width={size} height={(size * 2) / 3} aria-hidden>
    <path
      fill='var(--violet)'
      fillRule='evenodd'
      d='M10 0h13a6.5 6.5 0 0 1 3.2 12.1L30 16.500V20h-6.500L18 14.600 A10 10 0 1 1 10 0Zm0 5.200a4.800 4.800 0 1 0 0 9.600 4.800 4.800 0 0 0 0-9.600Z'
    />
  </svg>
);

export function MakerLogo({
  author,
  name,
  size = 26
}: {
  author: string;
  name: string;
  size?: number;
}): React.JSX.Element {
  const home = homeOf(author);
  const [broken, setBroken] = useState(false);
  return (
    <span
      aria-hidden
      className='grid shrink-0 place-items-center overflow-hidden rounded bg-white font-bold text-[#03080a] ring-1 ring-(--line)'
      style={{ width: size, height: size, fontSize: size * 0.5 }}
    >
      {home && !broken ? (
        <img
          src={`/api/mirror/favicon?domain=${encodeURIComponent(home)}&size=64`}
          width={size}
          height={size}
          alt=''
          draggable={false}
          onError={() => setBroken(true)}
          className='size-full object-contain p-0.5'
        />
      ) : (
        name[0]?.toUpperCase()
      )}
    </span>
  );
}

const KINDS: Record<string, { icon: LucideIcon; name: string; look: string }> = {
  text: { icon: Type, name: 'Text', look: 'bg-[#0284ff]/12 text-[#0284ff]' },
  image: { icon: Image, name: 'Image', look: 'bg-[#16a34a]/12 text-[#16a34a]' },
  file: { icon: FileText, name: 'File', look: 'bg-[#e8a200]/14 text-[#d08f00]' },
  audio: { icon: AudioLines, name: 'Audio', look: 'bg-[#8b5cf6]/14 text-[#8b5cf6]' },
  video: { icon: Video, name: 'Video', look: 'bg-[#ef4444]/12 text-[#ef4444]' }
};
export const KIND_NAMES = Object.entries(KINDS).map(([id, { name }]) => [id, name] as const);

export function Modalities({ inputs, outputs }: { inputs: string[]; outputs?: string[] }): React.JSX.Element {
  const tile = (kind: string): React.JSX.Element | null => {
    const known = KINDS[kind];
    if (!known) return null;
    const Icon = known.icon;
    return (
      <span
        key={kind}
        title={known.name}
        className={cn('grid size-5 place-items-center rounded', known.look)}
      >
        <Icon size={12} strokeWidth={2.4} />
      </span>
    );
  };
  return (
    <span className='inline-flex shrink-0 items-center gap-1'>
      {inputs.map(tile)}
      {outputs && outputs.length > 0 && (
        <>
          <ArrowRight size={12} className='mx-0.5 text-(--muted)' />
          {outputs.map(tile)}
        </>
      )}
    </span>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }): React.JSX.Element {
  const [done, setDone] = useState(false);
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      onClick={() => {
        void copyText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className={cn(
        focus,
        'grid size-7 shrink-0 place-items-center rounded-md border border-(--line) text-(--soft) hover:bg-(--hover)'
      )}
    >
      {done ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}

export function Modal({
  title,
  onClose,
  children,
  action,
  danger,
  busy,
  disabled,
  onAction,
  closeLabel
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  action?: string;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onAction?: () => void;
  closeLabel?: string;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <Dialog
      open
      onClose={onClose}
      label={title}
      className={cn(
        theme,
        '@container flex max-h-full w-full max-w-md flex-col rounded-xl border border-(--line) bg-(--page) shadow-2xl'
      )}
    >
      <form
        className='flex min-h-0 flex-col'
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !disabled) onAction?.();
        }}
      >
        <header className='flex items-center justify-between gap-4 px-5 pt-5'>
          <h2 className='text-lg font-semibold'>{title}</h2>
          <button
            type='button'
            aria-label='Close'
            onClick={onClose}
            className={cn(focus, 'rounded p-1 text-(--muted)')}
          >
            <X size={18} />
          </button>
        </header>
        <div className='grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto p-5 text-sm leading-6'>
          {children}
        </div>
        <footer className='flex justify-end gap-2 px-5 pb-5'>
          <Button className='h-9' onClick={onClose}>
            {closeLabel ?? (action ? 'Cancel' : 'Close')}
          </Button>
          {action && (
            <Button
              type='submit'
              className='h-9'
              look={danger ? 'danger' : 'primary'}
              busy={busy}
              disabled={disabled}
            >
              {action}
            </Button>
          )}
        </footer>
      </form>
    </Dialog>
  );
}

export const payLook = {
  list: 'divide-y divide-(--line) overflow-hidden rounded-md border border-(--line)',
  row: 'px-3 py-2.5 hover:bg-(--hover)',
  rowSelected: 'bg-(--chosen)',
  radio: 'size-4 shrink-0 accent-(--violet)',
  title: 'text-sm font-medium',
  detail: 'text-xs text-(--muted)',
  add: 'flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm font-medium hover:bg-(--hover)'
};

/** Prices per million tokens: '$3', '$0.15', 'Free'. */
export const price = (usd: number): string =>
  usd === 0
    ? '$0'
    : `$${usd >= 1 ? String(Math.round(usd * 100) / 100) : String(Number(usd.toPrecision(3)))}`;

/** What somebody has spent: small sums need more digits. */
export const spent = (usd: number): string =>
  usd === 0 ? '$0' : usd < 0.01 ? `$${usd.toPrecision(2)}` : `$${usd.toFixed(usd < 1 ? 3 : 2)}`;

export const size = (tokens: number): string =>
  tokens >= 1e6
    ? `${(tokens / 1e6).toFixed(tokens % 1e6 && tokens < 1e7 ? 2 : 0).replace(/\.?0+$/, '')}M`
    : `${Math.round(tokens / 1000)}K`;

export const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });
