import { createContext, useContext } from 'react';
import cn from 'clsx';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { os } from '@/os/api';
import look from './look.module.css';
import type { ReactNode } from 'react';
import type { SimAccount } from '@/contracts/identity';
import type { MenuEntry } from '@/ui/menu';
import type { DevOrg, Vendor, VendorInfo } from '../../engine/dev/orgs';
import type { Page } from './vendor';

export interface ConsoleContext {
  vendor: Vendor;
  info: VendorInfo;
  org: DevOrg;
  account: SimAccount;
  go: (page: Page) => void;
}
export const Context = createContext<ConsoleContext | null>(null);
export function useConsole(): ConsoleContext {
  const value = useContext(Context);
  if (!value) throw new Error('Outside of a console');
  return value;
}

export function useTheme(vendor: Vendor): string {
  const dark = os.use((s) => s.theme === 'dark');
  return cn(
    look[vendor],
    dark && look[`${vendor}Dark`],
    dark ? 'dark' : 'light',
    'font-(family-name:--sans) text-(--ink)'
  );
}

export function Modal({
  title,
  children,
  onClose,
  wide,
  fixed
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  /** Only its own buttons close it. */
  fixed?: boolean;
}): React.JSX.Element {
  const { vendor } = useConsole();
  const theme = useTheme(vendor);
  return (
    <Dialog
      open
      onClose={onClose}
      label={title}
      dismissable={!fixed}
      className={cn(
        theme,
        'thin-scrollbar max-h-full w-full overflow-y-auto rounded-2xl bg-(--menu)! p-6 text-[14px] leading-5 shadow-2xl',
        wide ? 'max-w-2xl!' : 'max-w-[460px]!'
      )}
    >
      <h2 className='mb-3 text-[17px] leading-6 font-semibold'>{title}</h2>
      {children}
    </Dialog>
  );
}

export function ConsoleMenu({
  trigger,
  items,
  label,
  side,
  align = 'start'
}: {
  trigger: ReactNode;
  items: MenuEntry[];
  label: string;
  side?: 'top' | 'bottom';
  align?: 'start' | 'end';
}): React.JSX.Element {
  const { vendor } = useConsole();
  const theme = useTheme(vendor);
  return (
    <Menu
      trigger={trigger}
      items={items}
      label={label}
      side={side}
      align={align}
      className={cn(
        theme,
        'thin-scrollbar max-h-96 min-w-52 overflow-y-auto rounded-xl border border-(--line) bg-(--menu)! p-1.5 text-[14px] shadow-[0_8px_30px_rgb(0_0_0/0.14)]'
      )}
      itemClassName='cursor-pointer rounded-md px-2.5 py-2 focus:bg-(--hover) data-[danger=true]:text-(--danger) [&_.opacity-65]:text-(--soft) [&_.opacity-65]:opacity-100'
      dividerClassName='my-1 border-t border-(--line)'
    />
  );
}

/** Title line of a page. OpenAI draws a line under it across the page. */
export function PageBody({
  title,
  chip,
  actions,
  children,
  text
}: {
  title: string;
  chip?: ReactNode;
  actions?: ReactNode;
  text?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const { vendor } = useConsole();
  const lined = vendor === 'openai';
  return (
    <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto'>
      <header
        className={cn(
          'flex flex-wrap items-center gap-x-3 gap-y-2 px-4 @3xl/app:px-8',
          lined ? 'min-h-15 border-b border-(--line) py-3' : 'mx-auto max-w-[1080px] pt-4 pb-2 @3xl/app:pt-9'
        )}
      >
        <h1 className='text-[length:var(--head)] leading-8 font-medium'>{title}</h1>
        {chip}
        <span className='flex-1' />
        {actions}
      </header>
      <div className={cn('px-4 pb-14 @3xl/app:px-8', lined ? 'pt-6' : 'mx-auto max-w-[1080px] pt-2')}>
        {text && <p className='mb-5 max-w-3xl leading-6 text-(--soft)'>{text}</p>}
        {children}
      </div>
    </div>
  );
}

export const Card = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <section className={cn('min-w-0 rounded-xl border border-(--line) bg-(--box) p-5', className)}>
    {children}
  </section>
);
export const Chip = ({ children, quiet }: { children: ReactNode; quiet?: boolean }): React.JSX.Element => (
  <span
    className={cn(
      'inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[13px] font-medium',
      quiet ? 'bg-(--hover) text-(--soft)' : 'bg-(--good-bg) text-(--good)'
    )}
  >
    {children}
  </span>
);
export const Bar = ({ share }: { share: number }): React.JSX.Element => (
  <div
    className='h-1.5 overflow-hidden rounded-full bg-(--hover)'
    role='progressbar'
    aria-valuenow={Math.round(share * 100)}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-label='Spent'
  >
    <div className='h-full rounded-full bg-(--bar)' style={{ width: `${Math.min(100, share * 100)}%` }} />
  </div>
);
export const Empty = ({
  title,
  text,
  children
}: {
  title: string;
  text: string;
  children?: ReactNode;
}): React.JSX.Element => (
  <div className='grid justify-items-center gap-1.5 rounded-xl border border-dashed border-(--box-line) px-6 py-12 text-center'>
    <p className='text-[15px] font-medium'>{title}</p>
    <p className='max-w-md text-(--soft)'>{text}</p>
    {children && <div className='mt-3'>{children}</div>}
  </div>
);
export const Problem = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <p role='alert' className='rounded-lg bg-(--danger-bg) px-3 py-2 text-[13px] leading-5 text-(--danger)'>
    {children}
  </p>
);
export const TH = 'h-10 text-left text-[13px] font-medium text-(--soft)';

export const Select = ({
  label,
  value,
  options,
  onChange,
  className
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
  className?: string;
}): React.JSX.Element => (
  <select
    aria-label={label}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    className={cn(
      'h-9 min-w-0 cursor-pointer rounded-lg border border-(--box-line) bg-(--box) px-2.5 text-[14px] text-(--ink) outline-none focus-visible:ring-2 focus-visible:ring-(--link)/60',
      className
    )}
  >
    {options.map(([id, name]) => (
      <option key={id} value={id}>
        {name}
      </option>
    ))}
  </select>
);
