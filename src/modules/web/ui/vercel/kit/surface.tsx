import { useState } from 'react';
import cn from 'clsx';
import { AlertTriangle, Check, CircleAlert, Copy, Info } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { copyText } from '@/ui/code-block';
import { Button, ring } from './controls';
import { useTheme } from './theme';
import type { ReactNode } from 'react';

export const Card = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <section className={cn('min-w-0 rounded-xl bg-(--card) shadow-[0_0_0_1px_var(--edge)]', className)}>
    {children}
  </section>
);

/** A settings card: title, text, controls, and a footer with a note and the button that saves. */
export function Setting({
  title,
  text,
  children,
  note,
  action,
  danger
}: {
  title: string;
  text?: ReactNode;
  children?: ReactNode;
  note?: ReactNode;
  action?: ReactNode;
  danger?: boolean;
}): React.JSX.Element {
  return (
    <Card className={cn('overflow-hidden', danger && 'shadow-[0_0_0_1px_var(--red-line)]!')}>
      <div className='p-5 @2xl:p-6'>
        <h2 className='text-xl leading-7 font-semibold tracking-[-0.02em]'>{title}</h2>
        {text && <div className='mt-2 text-sm leading-6 text-(--ink)'>{text}</div>}
        {children && <div className='mt-4'>{children}</div>}
      </div>
      {(note || action) && (
        <footer
          className={cn(
            'flex min-h-14 flex-wrap items-center gap-3 border-t px-5 py-3 text-sm text-(--muted) @2xl:px-6',
            danger ? 'border-(--red-line) bg-(--red-soft)' : 'border-(--edge) bg-(--page)'
          )}
        >
          <div className='min-w-0 flex-1'>{note}</div>
          {action}
        </footer>
      )}
    </Card>
  );
}

const TONE = {
  grey: 'bg-(--fill) text-(--soft)',
  blue: 'bg-(--blue-soft) text-(--blue-ink)',
  red: 'bg-(--red-soft) text-(--red-ink)',
  amber: 'bg-(--amber-soft) text-(--amber-ink)',
  ink: 'bg-(--ink) text-(--page)'
};
export type Tone = keyof typeof TONE;

export const Pill = ({
  tone = 'grey',
  icon,
  children
}: {
  tone?: Tone;
  icon?: ReactNode;
  children: ReactNode;
}): React.JSX.Element => (
  <span
    className={cn(
      'inline-flex h-5.5 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap',
      TONE[tone]
    )}
  >
    {icon}
    {children}
  </span>
);

const NOTE = {
  info: ['border-(--edge) text-(--soft)', Info],
  warning: ['border-(--amber-line) bg-(--amber-soft) text-(--amber-ink)', AlertTriangle],
  error: ['border-(--red-line) bg-(--red-soft) text-(--red-ink)', CircleAlert]
} as const;

export function Note({
  kind = 'info',
  children,
  action,
  className
}: {
  kind?: keyof typeof NOTE;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}): React.JSX.Element {
  const [look, Icon] = NOTE[kind];
  return (
    <div
      role={kind === 'error' ? 'alert' : undefined}
      className={cn(
        'flex flex-wrap items-start gap-3 rounded-lg border px-3.5 py-2.5 text-sm leading-6',
        look,
        className
      )}
    >
      <Icon size={16} className='mt-1 shrink-0' />
      <div className='min-w-0 flex-1 basis-48'>{children}</div>
      {action}
    </div>
  );
}

export function Empty({
  icon,
  title,
  children,
  action
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}): React.JSX.Element {
  return (
    <Card className='grid justify-items-center px-6 py-14 text-center'>
      <span className='grid size-14 place-items-center rounded-xl text-(--soft) shadow-[0_0_0_1px_var(--edge)]'>
        {icon}
      </span>
      <h2 className='mt-6 font-medium'>{title}</h2>
      {children && <div className='mt-1.5 max-w-md text-sm leading-6 text-(--muted)'>{children}</div>}
      {action && <div className='mt-6'>{action}</div>}
    </Card>
  );
}

export function CopyIcon({ text, label }: { text: string; label: string }): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type='button'
      aria-label={copied ? 'Copied' : label}
      className={cn(
        ring,
        'grid size-6 shrink-0 place-items-center rounded text-(--faint) hover:text-(--ink)'
      )}
      onClick={async () => {
        if (!(await copyText(text))) return;
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}

/** A dialog of the dashboard with Cancel on the left and the deed on the right. */
export function Modal({
  open,
  onClose,
  title,
  text,
  children,
  action,
  onAction,
  busy,
  disabled,
  look = 'primary',
  wide
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  text?: ReactNode;
  children?: ReactNode;
  action?: string;
  onAction?: () => void;
  busy?: boolean;
  disabled?: boolean;
  look?: 'primary' | 'danger' | 'warning';
  wide?: boolean;
}): React.JSX.Element | null {
  const theme = useTheme();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      backdropClassName='bg-black/40 dark:bg-black/70'
      className={cn(
        theme,
        '@container flex max-h-full w-full flex-col overflow-hidden rounded-xl bg-(--card) shadow-[0_0_0_1px_var(--edge),0_24px_60px_rgb(0_0_0/0.3)]',
        // The dialog's own max-w-full comes later in the style sheet than these.
        wide ? 'max-w-[640px]!' : 'max-w-[480px]!'
      )}
    >
      <form
        className='flex min-h-0 flex-col'
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !disabled) onAction?.();
        }}
      >
        <div className='min-h-0 overflow-y-auto p-6'>
          <h2 className='text-2xl leading-8 font-semibold tracking-[-0.04em]'>{title}</h2>
          {text && <div className='mt-3 text-sm leading-6 text-(--soft)'>{text}</div>}
          {children && <div className='mt-5'>{children}</div>}
        </div>
        <footer className='flex items-center justify-between gap-3 border-t border-(--edge) bg-(--page) px-6 py-4'>
          <Button look='secondary' onClick={onClose}>
            {action ? 'Cancel' : 'Close'}
          </Button>
          {action && (
            <Button type='submit' look={look} busy={busy} disabled={disabled}>
              {action}
            </Button>
          )}
        </footer>
      </form>
    </Dialog>
  );
}

export const Skeleton = ({ className }: { className?: string }): React.JSX.Element => (
  <span className={cn('block animate-pulse rounded-md bg-(--fill)', className)} />
);

export function PageTitle({
  title,
  text,
  children
}: {
  title: ReactNode;
  text?: ReactNode;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <div className='flex flex-wrap items-center gap-x-6 gap-y-4'>
      <div className='min-w-0 flex-1 basis-60'>
        <h1 className='text-2xl leading-8 font-semibold tracking-[-0.04em] @3xl:text-[32px] @3xl:leading-10'>
          {title}
        </h1>
        {text && <p className='mt-1.5 text-sm leading-6 text-(--muted)'>{text}</p>}
      </div>
      {children && <div className='flex flex-wrap items-center gap-2'>{children}</div>}
    </div>
  );
}

/** Pills in a row, as at the top of a deployment. */
export function PillTabs<T extends string>({
  tabs,
  value,
  onChange,
  label
}: {
  tabs: { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}): React.JSX.Element {
  return (
    <div
      role='tablist'
      aria-label={label}
      className='flex [scrollbar-width:none] gap-1 overflow-x-auto p-0.5'
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type='button'
          role='tab'
          aria-selected={tab.id === value}
          onClick={() => onChange(tab.id)}
          className={cn(
            ring,
            'h-8 shrink-0 rounded-md px-3 text-sm whitespace-nowrap',
            tab.id === value ? 'bg-(--chosen) text-(--ink)' : 'text-(--muted) hover:text-(--ink)'
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
