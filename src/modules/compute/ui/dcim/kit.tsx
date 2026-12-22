import cn from 'clsx';
import { X } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { Spinner } from '@/ui/spinner';
import { isBusy } from '../shared/labels';
import type { ComponentProps, ReactNode } from 'react';
import type { CardFormAppearance } from '@/ui/card-form';
import type { PayWithAppearance } from '@/ui/pay-with';
import type { Hazard, MachineStatus } from '@/contracts/compute';

/* A wall display look: always dark, whatever the phone is set to, so nothing in here uses `dark:`. */

const TONES = {
  primary: 'border-[#3d71d9] bg-[#3d71d9] text-white hover:bg-[#5085ec]',
  secondary: 'border-[#34363d] bg-[#22252b] text-[#ccccdc] hover:bg-[#2c3037]',
  danger: 'border-[#a5263b] bg-[#a5263b] text-white hover:bg-[#c4314a]',
  ghost: 'border-transparent text-[#ccccdc] hover:bg-white/8'
};
export const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-[#5a8dee]';

export function Button({
  tone = 'secondary',
  busy,
  small,
  className,
  children,
  disabled,
  ...props
}: ComponentProps<'button'> & {
  tone?: keyof typeof TONES;
  busy?: boolean;
  small?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      disabled={disabled || busy}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[2px] border font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        small ? 'h-7 px-2 text-xs' : 'h-8 px-3 text-[13px]',
        FOCUS,
        TONES[tone],
        className
      )}
      {...props}
    >
      {busy && <Spinner size={13} />}
      {children}
    </button>
  );
}

const FIELD =
  'w-full rounded-[2px] border border-[#34363d] bg-[#111217] text-[13px] text-[#e6e6f0] outline-none placeholder:text-[#6e7079] focus:border-[#5a8dee]';
export const Input = ({ className, ...props }: ComponentProps<'input'>): React.JSX.Element => (
  <input className={cn(FIELD, 'h-8 px-2.5', className)} autoComplete='off' {...props} />
);
export const Select = ({ className, ...props }: ComponentProps<'select'>): React.JSX.Element => (
  <select className={cn(FIELD, 'h-8 cursor-pointer px-2', className)} {...props} />
);
export const Field = ({
  label,
  hint,
  children
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}): React.JSX.Element => (
  <label className='block'>
    <span className='mb-1 block text-xs font-medium text-[#ccccdc]'>{label}</span>
    {children}
    {hint && <span className='mt-1 block text-xs leading-4 text-[#8e8f9a]'>{hint}</span>}
  </label>
);

/** The panel everything sits in: a title bar, then the content. */
export function Panel({
  title,
  actions,
  flush,
  className,
  children
}: {
  title?: ReactNode;
  actions?: ReactNode;
  /** No padding, for tables. */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <section
      className={cn('flex min-w-0 flex-col rounded-[2px] border border-[#25272d] bg-[#181b1f]', className)}
    >
      {title && (
        <header className='flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1'>
          <h2 className='text-[13px] font-medium text-[#d8d9e4]'>{title}</h2>
          {actions && <div className='flex flex-wrap items-center gap-1.5'>{actions}</div>}
        </header>
      )}
      <div className={cn('min-w-0 flex-1', !flush && (title ? 'px-3 pb-3' : 'p-3'))}>{children}</div>
    </section>
  );
}

const LEVELS = {
  plain: 'text-[#e6e6f0]',
  good: 'text-[#73bf69]',
  warning: 'text-[#ff9830]',
  bad: 'text-[#f2495c]'
};
export type Level = keyof typeof LEVELS;

/** One number with its name, as on a dashboard. */
export const Stat = ({
  label,
  value,
  unit,
  detail,
  level = 'plain'
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  detail?: ReactNode;
  level?: Level;
}): React.JSX.Element => (
  <div className='min-w-0 rounded-[2px] border border-[#25272d] bg-[#181b1f] px-3 py-2'>
    <p className='truncate text-xs text-[#9fa0ab]'>{label}</p>
    <p className={cn('truncate text-2xl leading-8 font-medium tabular-nums', LEVELS[level])}>
      {value}
      {unit && <span className='ml-1 text-sm font-normal text-[#8e8f9a]'>{unit}</span>}
    </p>
    {detail && <p className='truncate text-xs text-[#8e8f9a]'>{detail}</p>}
  </div>
);
export const Stats = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <div className='grid grid-cols-2 gap-2 @2xl:grid-cols-3 @5xl:grid-cols-6'>{children}</div>
);

/** A share of a limit, coloured by how close it is. */
export function Meter({
  share,
  label,
  warnAt = 0.8,
  badAt = 0.95
}: {
  share: number;
  label: string;
  warnAt?: number;
  badAt?: number;
}): React.JSX.Element {
  const value = Math.max(0, share);
  return (
    <span
      role='meter'
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(100, Math.round(value * 100))}
      className='block h-1.5 w-full overflow-hidden rounded-[1px] bg-[#2c2f36]'
    >
      <span
        className={cn(
          'block h-full',
          value >= badAt ? 'bg-[#f2495c]' : value >= warnAt ? 'bg-[#ff9830]' : 'bg-[#73bf69]'
        )}
        style={{ width: `${Math.min(100, value * 100)}%` }}
      />
    </span>
  );
}

export const Table = ({
  head,
  children,
  right = []
}: {
  head: string[];
  children: ReactNode;
  /** Columns with numbers. */
  right?: number[];
}): React.JSX.Element => (
  <div className='thin-scrollbar overflow-x-auto'>
    <table className='w-full text-left text-[13px] whitespace-nowrap'>
      <thead>
        <tr className='border-y border-[#25272d] bg-[#1d2025] text-xs text-[#9fa0ab]'>
          {head.map((h, i) => (
            <th key={h || i} className={cn('h-8 px-3 font-medium', right.includes(i) && 'text-right')}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className='divide-y divide-[#25272d] tabular-nums'>{children}</tbody>
    </table>
  </div>
);
export const Cell = ({
  className,
  right,
  ...props
}: ComponentProps<'td'> & { right?: boolean }): React.JSX.Element => (
  <td className={cn('h-9 px-3 py-1 text-[#ccccdc]', right && 'text-right', className)} {...props} />
);

export const LinkButton = ({ className, ...props }: ComponentProps<'button'>): React.JSX.Element => (
  <button
    type='button'
    className={cn('text-left text-[#6e9fff] hover:underline', FOCUS, className)}
    {...props}
  />
);

export const Empty = ({
  children,
  action
}: {
  children: ReactNode;
  action?: ReactNode;
}): React.JSX.Element => (
  <div className='flex flex-col items-center gap-3 px-4 py-10 text-center text-[13px] text-[#9fa0ab]'>
    {children}
    {action}
  </div>
);

const NOTES = {
  info: 'border-l-[#5a8dee] bg-[#1c2538]',
  warning: 'border-l-[#ff9830] bg-[#2c2314]',
  error: 'border-l-[#f2495c] bg-[#2f1a20]'
};
export const Note = ({
  tone = 'info',
  children,
  action
}: {
  tone?: keyof typeof NOTES;
  children: ReactNode;
  action?: ReactNode;
}): React.JSX.Element => (
  <div
    role={tone === 'error' ? 'alert' : undefined}
    className={cn(
      'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[2px] border-l-[3px] px-3 py-2 text-[13px] leading-5 text-[#e0e0ea]',
      NOTES[tone]
    )}
  >
    <div className='min-w-0 flex-1 basis-52'>{children}</div>
    {action}
  </div>
);

const STATUS_WORD: Record<MachineStatus, string> = {
  provisioning: 'Installing',
  starting: 'Booting',
  running: 'Online',
  degraded: 'Degraded',
  stopped: 'Powered off',
  maintenance: 'Maintenance',
  offline: 'Down',
  terminated: 'Removed'
};
export const statusColour = (status: MachineStatus): string =>
  status === 'running'
    ? '#73bf69'
    : status === 'degraded' || status === 'maintenance'
      ? '#ff9830'
      : isBusy(status)
        ? '#5794f2'
        : status === 'stopped' || status === 'terminated'
          ? '#6e7079'
          : '#f2495c';
export const NodeStatus = ({ status }: { status: MachineStatus }): React.JSX.Element => (
  <span className='inline-flex items-center gap-1.5'>
    <span
      className={cn('size-2 rounded-full', isBusy(status) && 'animate-pulse')}
      style={{ background: statusColour(status) }}
      aria-hidden
    />
    {STATUS_WORD[status]}
  </span>
);

export const SEVERITY: Record<Hazard['severity'], { colour: string; label: string }> = {
  minor: { colour: '#fade2a', label: 'Minor' },
  moderate: { colour: '#ff9830', label: 'Moderate' },
  severe: { colour: '#f2495c', label: 'Severe' },
  extreme: { colour: '#d44bd8', label: 'Extreme' }
};
export const Badge = ({ colour, children }: { colour: string; children: ReactNode }): React.JSX.Element => (
  <span
    className='inline-flex h-5 items-center rounded-[2px] px-1.5 text-[11px] font-medium'
    style={{ color: colour, background: `color-mix(in srgb, ${colour} 16%, transparent)` }}
  >
    {children}
  </span>
);

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label
}: {
  tabs: readonly { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}): React.JSX.Element {
  return (
    <div
      role='tablist'
      aria-label={label}
      className='flex overflow-x-auto border-b border-[#25272d] [scrollbar-width:none]'
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          type='button'
          role='tab'
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            '-mb-px h-10 shrink-0 border-b-2 px-3 text-[13px] whitespace-nowrap',
            FOCUS,
            value === t.id
              ? 'border-[#ff780a] text-white'
              : 'border-transparent text-[#9fa0ab] hover:text-[#e6e6f0]'
          )}
        >
          {t.label}
          {!!t.count && <span className='ml-1.5 rounded-[2px] bg-[#2c3037] px-1 text-[11px]'>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      className={cn(
        'flex w-full flex-col overflow-hidden! rounded-[2px] border border-[#34363d] bg-[#181b1f] font-sans text-[#ccccdc] shadow-2xl',
        wide ? 'max-w-3xl' : 'max-w-lg'
      )}
    >
      <header className='flex shrink-0 items-center justify-between border-b border-[#25272d] bg-[#22252b] py-2 pr-2 pl-4'>
        <h2 className='text-[15px] font-medium text-[#e6e6f0]'>{title}</h2>
        <Button tone='ghost' className='px-1.5!' aria-label='Close' onClick={onClose}>
          <X size={16} />
        </Button>
      </header>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto p-4'>{children}</div>
      {footer && (
        <footer className='flex shrink-0 flex-wrap justify-end gap-2 border-t border-[#25272d] px-4 py-3'>
          {footer}
        </footer>
      )}
    </Dialog>
  );
}

/** Series colours that stay apart on the dark panels, also for colour-blind eyes. */
export const CHART =
  '[--chart-surface:#181b1f] [--chart-1:#73bf69] [--chart-2:#5794f2] [--chart-3:#ff9830] [--chart-4:#b877d9]';

export const PAY: PayWithAppearance = {
  list: 'divide-y divide-[#2c2f36] overflow-hidden rounded-[2px] border border-[#34363d]',
  row: 'px-3 py-2 has-focus-visible:bg-white/5',
  radio: 'size-4 shrink-0 accent-[#5a8dee]',
  title: 'text-[13px] font-medium text-[#e6e6f0]',
  detail: 'text-xs text-[#8e8f9a]',
  add: 'flex w-full items-center gap-3 px-3 py-2.5 text-left text-[13px] font-medium text-[#6e9fff] hover:bg-white/5'
};
export const CARD: CardFormAppearance = {
  label: 'mb-1 block text-xs text-[#ccccdc]',
  input:
    'h-8 w-full rounded-[2px] border border-[#34363d] bg-[#111217] px-2.5 text-[13px] text-[#e6e6f0] outline-none placeholder:text-[#6e7079] focus:border-[#5a8dee]',
  inputError: 'border-[#f2495c]!',
  error: 'mt-1 text-xs text-[#ff7383]',
  button: 'mt-1 h-8 w-full rounded-[2px] bg-[#3d71d9] text-[13px] font-medium text-white hover:bg-[#5085ec]',
  note: 'text-xs text-[#8e8f9a]'
};
