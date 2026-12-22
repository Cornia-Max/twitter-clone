import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, X } from 'lucide-react';
import { Modal, SCROLL, useShell } from './kit';

export interface SettingsPage {
  id: string;
  label: string;
  /** Heading above this entry. */
  group?: string;
  danger?: boolean;
  /** Runs instead of opening a page. */
  run?: () => void;
  content?: () => React.ReactNode;
}

/** Settings as a window: pages at the left, on a phone first the list and then the page. */
export function SettingsLayout({
  title,
  pages,
  tab,
  onClose
}: {
  title: string;
  pages: (SettingsPage | false | undefined)[];
  tab?: string;
  onClose: () => void;
}): React.JSX.Element {
  const { narrow } = useShell();
  const list = pages.filter((page) => !!page);
  const [openId, setOpen] = useState<string | null>(tab ?? null);
  const page =
    list.find(({ id }) => id === openId) ?? (narrow ? undefined : list.find(({ content }) => content));
  const leave = (): void => (narrow && page ? setOpen(null) : onClose());
  const nav = (
    <nav
      aria-label={title}
      className={cn(
        'px-2 pb-4',
        SCROLL,
        narrow ? 'flex-1' : 'w-[232px] shrink-0 border-r border-(--d-line-muted) bg-(--d-low) pt-4'
      )}
    >
      {!narrow && (
        <div className='truncate px-2 pb-2 text-[14px] font-semibold text-(--d-muted)'>{title}</div>
      )}
      {list.map((entry) => (
        <div key={entry.id}>
          {entry.group !== undefined && (
            <div className='mt-3 truncate border-t border-(--d-line) px-2 pt-3 pb-1.5 text-[12px] font-semibold text-(--d-muted) first:border-0'>
              {entry.group}
            </div>
          )}
          <button
            type='button'
            aria-current={page?.id === entry.id ? 'page' : undefined}
            className={cn(
              'flex w-full items-center rounded-lg px-2 text-left text-[16px] font-medium',
              narrow ? 'h-12' : 'h-8',
              entry.danger
                ? 'text-(--d-critical) hover:bg-[#d22d39]/12'
                : page?.id === entry.id
                  ? 'bg-(--d-selected) text-(--d-strong)'
                  : 'text-(--d-subtle) hover:bg-(--d-hover) hover:text-(--d-strong)'
            )}
            onClick={() => (entry.run ? entry.run() : setOpen(entry.id))}
          >
            <span className='flex-1 truncate'>{entry.label}</span>
            {narrow && !entry.run && <span aria-hidden>›</span>}
          </button>
        </div>
      ))}
    </nav>
  );
  return (
    <Modal
      open
      onClose={leave}
      label={title}
      className='h-[min(760px,92cqh)] w-[min(1040px,94cqw)] overflow-hidden'
      panelClassName='h-full'
      fullScreenOnNarrow
    >
      {narrow ? (
        <>
          <header className='flex h-14 shrink-0 items-center gap-2 border-b border-(--d-line-muted) px-2'>
            <button
              type='button'
              aria-label='Back'
              className='grid size-10 place-items-center'
              onClick={leave}
            >
              <ArrowLeft />
            </button>
            <h2 className='truncate text-[18px] font-bold text-(--d-strong)'>{page?.label ?? title}</h2>
          </header>
          {page ? <div className={cn('flex-1 px-4 py-4', SCROLL)}>{page.content?.()}</div> : nav}
        </>
      ) : (
        <div className='flex min-h-0 flex-1'>
          {nav}
          <div className={cn('min-w-0 flex-1 bg-(--d-lower) px-8 py-6', SCROLL)}>
            <div className='mb-5 flex items-center'>
              <h2 className='flex-1 text-[20px] leading-6 font-bold text-(--d-strong)'>{page?.label}</h2>
              <button
                type='button'
                aria-label='Close'
                className='grid size-8 place-items-center rounded-lg text-(--d-subtle) hover:bg-(--d-hover) hover:text-(--d-strong)'
                onClick={onClose}
              >
                <X size={22} />
              </button>
            </div>
            {page?.content?.()}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** 'Careful — you have unsaved changes!' */
export function SaveBar({
  dirty,
  onReset,
  onSave
}: {
  dirty: boolean;
  onReset: () => void;
  onSave: () => void;
}): React.JSX.Element | null {
  if (!dirty) return null;
  return (
    <div
      role='status'
      className='sticky bottom-0 z-10 mt-6 flex items-center gap-2 rounded-lg border border-(--d-line) bg-(--d-highest) py-2 pr-2 pl-4 shadow-[0_8px_16px_rgb(0_0_0/.24)]'
    >
      <span className='min-w-0 flex-1 text-[15px] font-medium'>Careful — you have unsaved changes!</span>
      <button type='button' className='h-8 px-3 text-[14px] hover:underline' onClick={onReset}>
        Reset
      </button>
      <button
        type='button'
        className='h-8 rounded-lg bg-[#00863a] px-3 text-[14px] font-medium text-white hover:bg-[#047e37]'
        onClick={onSave}
      >
        Save Changes
      </button>
    </div>
  );
}
