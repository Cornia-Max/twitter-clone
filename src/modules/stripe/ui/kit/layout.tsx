import { useState } from 'react';
import cn from 'clsx';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Copy,
  Info,
  MoreHorizontal,
  TriangleAlert,
  X
} from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { copyText } from '@/ui/code-block';
import { Menu } from '@/ui/menu';
import { A, useNav } from './nav';
import { Button, RING } from './controls';
import type { ReactNode } from 'react';
import type { MenuEntry } from '@/ui/menu';

/** Title row, breadcrumb above, actions at the right. */
export function PageHead({
  title,
  badge,
  crumb,
  actions,
  meta
}: {
  title: ReactNode;
  badge?: ReactNode;
  crumb?: { label: string; to: string };
  actions?: ReactNode;
  meta?: ReactNode;
}): React.JSX.Element {
  return (
    <header className='mb-4'>
      {crumb && (
        <A
          to={crumb.to}
          className='mb-0.5 inline-flex items-center text-[13px] leading-5 font-semibold text-[#533afd] hover:text-[#353a44]'
        >
          {crumb.label}
          <ChevronRight size={13} className='ml-0.5 text-[#818da0]' />
        </A>
      )}
      <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-3'>
        <div className='flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1'>
          <h1 className='flex min-w-0 items-center text-[24px] leading-8 font-bold tracking-[-0.01em] break-words text-[#1a1b25] @3xl/page:text-[26px]'>
            {title}
          </h1>
          {badge}
        </div>
        {actions && <div className='flex flex-wrap items-center gap-2'>{actions}</div>}
      </div>
      {meta}
    </header>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className
}: {
  tabs: readonly (T | { id: T; label: ReactNode })[];
  value: T;
  onChange: (tab: T) => void;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      role='tablist'
      className={cn('no-scrollbar mb-4 flex gap-6 overflow-x-auto border-b border-[#d8dee4]', className)}
    >
      {tabs.map((tab) => {
        const { id, label } = typeof tab === 'string' ? { id: tab, label: tab } : tab;
        return (
          <button
            key={id}
            type='button'
            role='tab'
            aria-selected={id === value}
            onClick={() => onChange(id)}
            className={cn(
              'relative shrink-0 pt-1 pb-3 text-[14px] font-semibold whitespace-nowrap outline-none focus-visible:text-[#533afd]',
              id === value
                ? 'text-[#533afd] after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-[#533afd]'
                : 'text-[#6a7383] hover:text-[#353a44]'
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** Summary boxes over a list that filter it. */
export function StatusBoxes<T extends string>({
  boxes,
  value,
  onChange
}: {
  boxes: { id: T; label: string; count: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
}): React.JSX.Element {
  return (
    <div className='no-scrollbar -m-0.5 mb-3.5 flex gap-2 overflow-x-auto p-0.5'>
      {boxes.map(({ id, label, count }) => (
        <button
          key={id}
          type='button'
          aria-pressed={id === value}
          onClick={() => onChange(id)}
          className={cn(
            'min-w-[104px] flex-1 rounded-lg px-3 py-2 text-left text-[13px] font-medium',
            RING,
            id === value
              ? 'text-[#533afd] shadow-[0_0_0_2px_#675dff]'
              : 'text-[#596171] shadow-[0_0_0_1px_#d8dee4] hover:bg-[#f5f6f8]'
          )}
        >
          <span className='block truncate'>{label}</span>
          <span className='block text-[14px] font-semibold tabular-nums'>{count}</span>
        </button>
      ))}
    </div>
  );
}

/** "Date range | Last 7 days v" */
export function FilterChip({
  label,
  value,
  onClear,
  children,
  width = 'w-60'
}: {
  /** Leave it out when the value says it all, as in "Daily". */
  label?: string;
  value?: string;
  onClear?: () => void;
  children: (close: () => void) => ReactNode;
  width?: string;
}): React.JSX.Element {
  return (
    <Menu
      trigger={
        <button
          type='button'
          className={cn(
            'inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[12px] leading-none font-semibold whitespace-nowrap text-[#596171] hover:bg-[#f5f6f8]',
            value ? 'shadow-[0_0_0_1px_#d8dee4]' : 'border border-dashed border-[#c0c8d2]',
            RING
          )}
        >
          {onClear && value ? (
            <span
              role='button'
              aria-label={`Clear ${label ?? 'filter'}`}
              onClick={(event) => {
                event.stopPropagation();
                onClear();
              }}
            >
              <X size={12} className='rounded-full bg-[#818da0] p-px text-white' />
            </span>
          ) : (
            !value && (
              <span className='grid size-3 place-items-center rounded-full bg-[#818da0] text-[10px] text-white'>
                +
              </span>
            )
          )}
          {label}
          {value && (
            <>
              {label && <span className='h-3 w-px bg-[#d8dee4]' />}
              <span className='text-[#533afd]'>{value}</span>
              <ChevronDown size={12} />
            </>
          )}
        </button>
      }
      className={cn(
        'rounded-lg bg-white p-3 text-[14px] text-[#353a44] shadow-[0_0_0_1px_#0000000f,0_12px_32px_#30313d2e]',
        width
      )}
    >
      {children}
    </Menu>
  );
}

export function Panel({
  title,
  actions,
  children,
  className
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <section className={cn('mb-8', className)}>
      {title && (
        <div className='mb-1 flex min-h-9 items-center justify-between gap-3 border-b border-[#ebeef1] pb-2'>
          <h2 className='text-[16px] leading-6 font-bold text-[#353a44]'>{title}</h2>
          {actions && <div className='flex shrink-0 items-center gap-2'>{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Label and value pairs. */
export function Details({
  rows,
  stacked
}: {
  rows: ([ReactNode, ReactNode] | false | null | undefined | '' | 0)[];
  stacked?: boolean;
}): React.JSX.Element {
  return (
    <dl className={cn('py-2 text-[14px] leading-5', stacked && 'space-y-3')}>
      {rows
        .filter((row): row is [ReactNode, ReactNode] => !!row)
        .map(([label, value], i) => (
          <div key={i} className={stacked ? undefined : 'flex gap-3 py-1'}>
            <dt
              className={cn(
                'shrink-0 text-[#6a7383]',
                stacked ? 'mb-0.5 text-[13px]' : 'w-[40%] max-w-[180px]'
              )}
            >
              {label}
            </dt>
            <dd className='min-w-0 flex-1 break-words text-[#353a44]'>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export interface Column<T> {
  head: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  align?: 'right';
  /** Hidden while the page is narrower than about 640 px. */
  wide?: boolean;
}

/** Rows link to their page; the last column holds the menu. */
export function Table<T extends { id: string }>({
  rows,
  columns,
  to,
  menu,
  empty,
  pageSize = 20,
  onOpen
}: {
  rows: T[];
  columns: Column<T>[];
  to?: (row: T) => string;
  onOpen?: (row: T) => void;
  menu?: (row: T) => MenuEntry[];
  empty?: ReactNode;
  pageSize?: number;
}): React.JSX.Element {
  const { go } = useNav();
  const [page, setPage] = useState(0);
  const last = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const at = Math.min(page, last);
  const shown = rows.slice(at * pageSize, (at + 1) * pageSize);
  if (!rows.length) return <>{empty ?? <Empty title='No results' />}</>;
  const act = to ? (row: T) => go(to(row)) : onOpen;
  const hide = (column: Column<T>): string | false => !!column.wide && 'hidden @2xl/page:table-cell';
  return (
    <>
      <div className='no-scrollbar overflow-x-auto'>
        <table className='w-full border-collapse text-[14px] leading-5 text-[#596171]'>
          <thead>
            <tr className='border-b border-[#d8dee4] text-left text-[12px] text-[#353a44]'>
              {columns.map((column, i) => (
                <th
                  key={i}
                  className={cn(
                    'px-2 py-2 font-semibold whitespace-nowrap first:pl-0',
                    column.align === 'right' && 'text-right',
                    hide(column),
                    column.className
                  )}
                >
                  {column.head}
                </th>
              ))}
              {menu && <th className='w-9' aria-label='Actions' />}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr
                key={row.id}
                tabIndex={act ? 0 : undefined}
                onClick={act && (() => act(row))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && event.target === event.currentTarget) act?.(row);
                }}
                className={cn(
                  'group border-b border-[#ebeef1] outline-none',
                  act && 'cursor-pointer hover:bg-[#f7f8fa] focus-visible:bg-[#f5f6f8]'
                )}
              >
                {columns.map((column, i) => (
                  <td
                    key={i}
                    className={cn(
                      'max-w-[280px] truncate px-2 py-[7px] first:pl-0',
                      column.align === 'right' && 'text-right tabular-nums',
                      hide(column),
                      column.className
                    )}
                  >
                    {column.cell(row)}
                  </td>
                ))}
                {menu && (
                  <td className='py-1 text-right' onClick={(event) => event.stopPropagation()}>
                    <MoreMenu items={menu(row)} small />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className='flex items-center justify-between py-3 text-[13px] text-[#6a7383]'>
        <span>
          {rows.length > pageSize
            ? `Viewing ${at * pageSize + 1}–${Math.min(rows.length, (at + 1) * pageSize)} of ${rows.length.toLocaleString('en-US')} results`
            : `${rows.length} ${rows.length === 1 ? 'result' : 'results'}`}
        </span>
        {last > 0 && (
          <span className='flex gap-2'>
            <Button disabled={at === 0} onClick={() => setPage(at - 1)}>
              Previous
            </Button>
            <Button disabled={at === last} onClick={() => setPage(at + 1)}>
              Next
            </Button>
          </span>
        )}
      </div>
    </>
  );
}

export const MENU =
  'min-w-48 rounded-lg bg-white py-2 text-[14px] shadow-[0_0_0_1px_#0000000f,0_12px_32px_#30313d2e] outline-none';
export const MENU_ITEM =
  'px-4 py-1.5 font-medium text-[#533afd] focus:bg-[#f5f6f8] hover:bg-[#f5f6f8] data-[danger=true]:text-[#c0123c] aria-disabled:text-[#818da0]';

export function MoreMenu({ items, small }: { items: MenuEntry[]; small?: boolean }): React.JSX.Element {
  return (
    <Menu
      align='end'
      trigger={
        <button
          type='button'
          aria-label='More actions'
          className={cn(
            'inline-grid h-7 w-7 place-items-center rounded-md text-[#474e5a]',
            RING,
            small
              ? 'hover:bg-white hover:shadow-[0_0_0_1px_#d8dee4,0_1px_2px_#00000014]'
              : 'bg-white shadow-[0_0_0_1px_#d8dee4,0_1px_2px_#00000014] hover:bg-[#f5f6f8]'
          )}
        >
          <MoreHorizontal size={16} />
        </button>
      }
      className={MENU}
      itemClassName={MENU_ITEM}
      dividerClassName='my-2 h-px bg-[#ebeef1]'
      items={items}
    />
  );
}

export function Empty({
  title,
  children,
  action,
  icon
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}): React.JSX.Element {
  return (
    <div className='flex flex-col items-start rounded-lg bg-[#f5f6f8] px-6 py-8 text-[14px] leading-5 text-[#596171]'>
      {icon && <div className='mb-3 text-[#818da0]'>{icon}</div>}
      <p className='text-[16px] leading-6 font-bold text-[#353a44]'>{title}</p>
      {children && <div className='mt-1 max-w-[460px]'>{children}</div>}
      {action && <div className='mt-4 flex flex-wrap gap-2'>{action}</div>}
    </div>
  );
}

export function Banner({
  tone = 'blue',
  title,
  children,
  action
}: {
  tone?: 'blue' | 'amber' | 'red' | 'violet';
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}): React.JSX.Element {
  const Icon = tone === 'red' ? CircleAlert : tone === 'amber' ? TriangleAlert : Info;
  return (
    <div
      role={tone === 'red' ? 'alert' : 'status'}
      className={cn(
        'mb-5 flex gap-2.5 rounded-lg p-3.5 text-[14px] leading-5 text-[#353a44]',
        {
          blue: 'bg-[#f5f6f8]',
          amber: 'bg-[#fdf8e4] shadow-[0_0_0_1px_#f5e3a4]',
          red: 'bg-[#fef4f6] shadow-[0_0_0_1px_#fbd3dc]',
          violet: 'bg-[#f7f5fd] shadow-[0_0_0_1px_#e2d9fc]'
        }[tone]
      )}
    >
      <Icon
        size={16}
        className={cn(
          'mt-0.5 shrink-0',
          {
            blue: 'text-[#6a7383]',
            amber: 'text-[#c84801]',
            red: 'text-[#df1b41]',
            violet: 'text-[#675dff]'
          }[tone]
        )}
      />
      <div className='min-w-0 flex-1'>
        {title && <p className='font-semibold'>{title}</p>}
        {children && <div className='text-[#596171]'>{children}</div>}
        {action && <div className='mt-2.5 flex flex-wrap gap-2'>{action}</div>}
      </div>
    </div>
  );
}

/** A monospaced id that copies itself. */
export function CopyId({ id, className }: { id: string; className?: string }): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type='button'
      title='Copy'
      onClick={(event) => {
        event.stopPropagation();
        void copyText(id).then(setCopied);
        setTimeout(() => setCopied(false), 1500);
      }}
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded text-left font-mono text-[12px] text-[#596171] hover:text-[#353a44]',
        RING,
        className
      )}
    >
      <span className='truncate'>{copied ? 'Copied to clipboard' : id}</span>
      <Copy size={12} className='shrink-0' />
    </button>
  );
}

/** Centred form. */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  width = 500
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}): React.JSX.Element | null {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      backdropClassName='bg-[#6b7c93]/50'
      className='light flex max-h-[calc(100%-32px)] w-[calc(100%-24px)] flex-col overflow-hidden rounded-xl bg-white font-sans text-[#353a44] shadow-[0_15px_35px_#30313d40]'
      style={{ maxWidth: width }}
    >
      <header className='flex shrink-0 items-center justify-between px-5 pt-4 pb-2'>
        <h2 className='text-[20px] leading-7 font-bold text-[#353a44]'>{title}</h2>
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className={cn(
            '-mr-1 grid size-7 place-items-center rounded-md text-[#6a7383] hover:bg-[#f5f6f8]',
            RING
          )}
        >
          <X size={18} />
        </button>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-5'>{children}</div>
      {footer && (
        <footer className='flex shrink-0 justify-end gap-2 border-t border-[#ebeef1] px-5 py-3'>
          {footer}
        </footer>
      )}
    </Dialog>
  );
}

/** Full-window editors: title left, close, primary action right. */
export function EditorFrame({
  title,
  onClose,
  actions,
  children
}: {
  title: ReactNode;
  onClose: () => void;
  actions?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className='@container/page flex h-full flex-col bg-white font-sans text-[#353a44]'>
      <header className='flex h-14 shrink-0 items-center gap-3 border-b border-[#ebeef1] px-4'>
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className={cn('grid size-7 place-items-center rounded-md text-[#6a7383] hover:bg-[#f5f6f8]', RING)}
        >
          <X size={18} />
        </button>
        <span className='h-6 w-px bg-[#ebeef1]' />
        <h1 className='min-w-0 flex-1 truncate text-[16px] font-semibold'>{title}</h1>
        {actions}
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>{children}</div>
    </div>
  );
}

export function BackLink({ to, children }: { to: string; children: ReactNode }): React.JSX.Element {
  return (
    <A to={to} className='mb-3 inline-flex items-center gap-1 text-[14px] font-semibold text-[#533afd]'>
      <ChevronLeft size={15} />
      {children}
    </A>
  );
}
