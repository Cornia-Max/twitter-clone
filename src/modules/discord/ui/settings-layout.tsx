import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  Ban,
  Bell,
  Blocks,
  ChevronRight,
  CreditCard,
  Gem,
  Info,
  Link,
  LogOut,
  Mic,
  Palette,
  Pencil,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Smile,
  Sparkles,
  Trash2,
  UserRound,
  Users,
  X
} from 'lucide-react';
import { Field, Modal, SCROLL, useShell } from './kit';
import type { LucideIcon } from 'lucide-react';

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

const ICONS: Record<string, LucideIcon> = {
  account: UserRound,
  profile: Pencil,
  privacy: Shield,
  nitro: Sparkles,
  boosts: Gem,
  boost: Gem,
  subscriptions: CreditCard,
  appearance: Palette,
  voice: Mic,
  notifications: Bell,
  advanced: Settings,
  logout: LogOut,
  overview: Info,
  engagement: Bell,
  emoji: Smile,
  members: Users,
  roles: ShieldCheck,
  permissions: ShieldCheck,
  invites: Link,
  apps: Blocks,
  safety: Shield,
  audit: ScrollText,
  bans: Ban,
  delete: Trash2
};

/** The list on a phone: cards of entries under their headings, and a field that finds one. */
function PhoneList({
  title,
  pages,
  onOpen
}: {
  title: string;
  pages: SettingsPage[];
  onOpen: (page: SettingsPage) => void;
}): React.JSX.Element {
  const [query, setQuery] = useState('');
  const found = pages.filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()));
  const cards: { name: string; entries: SettingsPage[] }[] = [];
  for (const entry of pages) {
    if (entry.group !== undefined || !cards.length) cards.push({ name: entry.group ?? '', entries: [] });
    if (found.includes(entry)) cards.at(-1)!.entries.push(entry);
  }
  return (
    <nav aria-label={title} className={cn('flex-1 px-4 pb-8', SCROLL)}>
      <Field
        className='mt-3'
        aria-label='Search settings'
        placeholder='Search'
        prefix={<Search size={18} />}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {cards.map(({ name, entries }) =>
        entries.length ? (
          <section key={entries[0].id} className='mt-5'>
            {name && <h3 className='mb-2 text-[14px] font-semibold text-(--d-subtle)'>{name}</h3>}
            <ul className='divide-y divide-(--d-line-muted) overflow-hidden rounded-2xl bg-(--d-high)'>
              {entries.map((entry) => {
                const Icon = ICONS[entry.id] ?? Settings;
                return (
                  <li key={entry.id}>
                    <button
                      type='button'
                      className={cn(
                        'flex h-14 w-full items-center gap-3.5 px-4 text-left text-[16px] font-medium active:bg-(--d-active)',
                        entry.danger ? 'text-(--d-critical)' : 'text-(--d-strong)'
                      )}
                      onClick={() => onOpen(entry)}
                    >
                      <Icon
                        size={22}
                        className={entry.danger ? undefined : 'text-(--d-subtle)'}
                        aria-hidden
                      />
                      <span className='min-w-0 flex-1 truncate'>{entry.label}</span>
                      {!entry.danger && <ChevronRight size={18} className='text-(--d-muted)' aria-hidden />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null
      )}
      {!found.length && <p className='py-12 text-center text-(--d-muted)'>No results found</p>}
    </nav>
  );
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
  const open = (entry: SettingsPage): void => (entry.run ? entry.run() : setOpen(entry.id));
  const nav = narrow ? (
    <PhoneList title={title} pages={list} onOpen={open} />
  ) : (
    <nav
      aria-label={title}
      className={cn(
        'w-[232px] shrink-0 border-r border-(--d-line-muted) bg-(--d-low) px-2 pt-4 pb-4',
        SCROLL
      )}
    >
      <div className='truncate px-2 pb-2 text-[14px] font-semibold text-(--d-muted)'>{title}</div>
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
              'flex h-8 w-full items-center rounded-lg px-2 text-left text-[16px] font-medium',
              entry.danger
                ? 'text-(--d-critical) hover:bg-[#d22d39]/12'
                : page?.id === entry.id
                  ? 'bg-(--d-selected) text-(--d-strong)'
                  : 'text-(--d-subtle) hover:bg-(--d-hover) hover:text-(--d-strong)'
            )}
            onClick={() => open(entry)}
          >
            <span className='flex-1 truncate'>{entry.label}</span>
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
      panelClassName={cn('h-full', narrow && 'bg-(--d-lowest)!')}
      fullScreenOnNarrow
    >
      {narrow ? (
        <>
          <header className='flex h-14 shrink-0 items-center px-2'>
            <button
              type='button'
              aria-label='Back'
              className='grid size-10 place-items-center'
              onClick={leave}
            >
              <ArrowLeft />
            </button>
            <h2 className='flex-1 truncate pr-10 text-center text-[17px] font-bold text-(--d-strong)'>
              {page?.label ?? title}
            </h2>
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
