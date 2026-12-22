import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Check, Clock, X } from 'lucide-react';
import { suggestContacts } from '../engine/contacts';
import { gmail } from '../engine/state';
import { HOVER, IconButton, INK, Pill, QUIET, SenderAvatar } from './shared';
import type { ReactNode } from 'react';

export const rememberSearch = (query: string): void =>
  gmail.set(
    (s) => void (s.recentSearches = [query, ...s.recentSearches.filter((q) => q !== query)].slice(0, 12))
  );

/** Recent searches and people, under the search field of both layouts. */
export function Suggestions({
  text,
  pick
}: {
  text: string;
  pick: (query: string) => void;
}): React.JSX.Element | null {
  const recent = gmail.use((s) => s.recentSearches);
  const typed = text.trim().toLowerCase();
  const past = recent.filter((query) => query.toLowerCase().includes(typed)).slice(0, typed ? 3 : 8);
  const people = typed && !typed.includes(':') ? suggestContacts(typed, [], 5) : [];
  if (!past.length && !people.length) return null;
  const row = cn('flex w-full items-center gap-4 px-5 text-left text-[14px]', HOVER);
  // The field keeps the focus, so its blur does not take the list away before the click lands.
  const hold = (event: React.PointerEvent | React.MouseEvent): void => event.preventDefault();
  return (
    <>
      {past.map((query) => (
        <button
          key={query}
          type='button'
          className={cn(row, 'h-12')}
          onMouseDown={hold}
          onClick={() => pick(query)}
        >
          <Clock size={18} className={cn('mx-[7px] shrink-0', QUIET)} aria-hidden />
          <span className='truncate'>{query}</span>
        </button>
      ))}
      {people.map((person) => (
        <button
          key={person.email}
          type='button'
          className={cn(row, 'h-14')}
          onMouseDown={hold}
          onClick={() => pick(`from:${person.email}`)}
        >
          <SenderAvatar address={person} size={32} />
          <span className='min-w-0'>
            <span className='block truncate'>{person.name || person.email}</span>
            {person.name && <span className={cn('block truncate text-[12px]', QUIET)}>{person.email}</span>}
          </span>
        </button>
      ))}
    </>
  );
}

const CHIPS: [label: string, term: string][] = [
  ['Has attachment', 'has:attachment'],
  ['Unread', 'is:unread'],
  ['Last 7 days', 'newer_than:7d'],
  ['From me', 'from:me'],
  ['Exclude promotions', '-category:promotions'],
  ['Starred', 'is:starred']
];
export function FilterChips({
  query,
  search
}: {
  query: string;
  search: (query: string) => void;
}): React.JSX.Element {
  return (
    <div className='no-scrollbar flex shrink-0 gap-2 overflow-x-auto px-4 py-2'>
      {CHIPS.map(([label, term]) => {
        const on = query.includes(term);
        return (
          <button
            key={term}
            type='button'
            aria-pressed={on}
            onClick={() =>
              search(on ? query.replace(term, '').replace(/\s+/g, ' ').trim() : `${query} ${term}`.trim())
            }
            className={cn(
              'flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium',
              on
                ? 'border-transparent bg-[#c2e7ff] text-[#001d35] dark:bg-[#004a77] dark:text-[#c2e7ff]'
                : cn('border-[#747775] dark:border-[#8e918f]', HOVER)
            )}
          >
            {on && <Check size={15} aria-hidden />}
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** The phone's search page: a field, suggestions while typing, results below. */
export function SearchPage({
  query,
  search,
  back,
  results
}: {
  query: string;
  search: (query: string) => void;
  back: () => void;
  results: ReactNode;
}): React.JSX.Element {
  const [text, setText] = useState(query);
  const [typing, setTyping] = useState(!query);
  const submit = (value: string): void => {
    if (!value.trim()) return;
    setText(value);
    setTyping(false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    search(value.trim());
  };
  return (
    <div className={cn('flex h-full flex-col bg-[#f0f4f9] dark:bg-[#131314]', INK)}>
      <form
        role='search'
        className='m-2 flex h-14 shrink-0 items-center rounded-full bg-white pr-1 pl-1 dark:bg-[#282a2c]'
        onSubmit={(event) => {
          event.preventDefault();
          submit(text);
        }}
      >
        <IconButton label='Back' size={48} onClick={back} className={INK}>
          <ArrowLeft size={22} />
        </IconButton>
        <input
          type='text'
          enterKeyHint='search'
          autoFocus={!query}
          autoCapitalize='none'
          autoComplete='off'
          value={text}
          onFocus={() => setTyping(true)}
          onChange={(event) => (setText(event.target.value), setTyping(true))}
          aria-label='Search in mail'
          placeholder='Search in mail'
          className='h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#444746] dark:placeholder:text-[#c4c7c5]'
        />
        {text && (
          <IconButton label='Clear search' size={48} onClick={() => (setText(''), setTyping(true))}>
            <X size={20} />
          </IconButton>
        )}
      </form>
      {typing ? (
        <div className='min-h-0 flex-1 overflow-y-auto'>
          <FilterChips query='' search={submit} />
          <Suggestions text={text} pick={submit} />
        </div>
      ) : (
        results
      )}
    </div>
  );
}

const FIELDS: [key: 'from' | 'to' | 'subject' | 'words' | 'without', label: string][] = [
  ['from', 'From'],
  ['to', 'To'],
  ['subject', 'Subject'],
  ['words', 'Has the words'],
  ['without', 'Doesn\u2019t have']
];
const group = (value: string): string => (/\s/.test(value.trim()) ? `(${value.trim()})` : value.trim());

/** "Show search options": builds a query out of a form; "Create filter" hands it to the settings. */
export function AdvancedSearch({
  query,
  search,
  filter,
  close
}: {
  query: string;
  search: (query: string) => void;
  filter: (query: string) => void;
  close: () => void;
}): React.JSX.Element {
  const [form, setForm] = useState({
    from: '',
    to: '',
    subject: '',
    words: query,
    without: '',
    size: '',
    within: '',
    where: '',
    attachment: false
  });
  const built = [
    form.from.trim() && `from:${group(form.from)}`,
    form.to.trim() && `to:${group(form.to)}`,
    form.subject.trim() && `subject:${group(form.subject)}`,
    form.words.trim(),
    form.without.trim() &&
      form.without
        .trim()
        .split(/\s+/)
        .map((word) => `-${word}`)
        .join(' '),
    form.size && Number(form.size) > 0 && `larger:${form.size}M`,
    form.within && `newer_than:${form.within}`,
    form.where,
    form.attachment && 'has:attachment'
  ]
    .filter(Boolean)
    .join(' ');
  const field =
    'h-9 min-w-0 flex-1 border-b border-[#c4c7c5] bg-transparent text-[14px] outline-none focus:border-[#0b57d0] dark:border-[#444746] dark:focus:border-[#a8c7fa] [&>option]:text-black';
  const line = 'flex items-center gap-4';
  const name = cn('w-28 shrink-0 text-[14px]', QUIET);
  return (
    <form
      className='flex flex-col gap-2.5 p-5'
      onSubmit={(event) => {
        event.preventDefault();
        if (!built) return;
        close();
        search(built);
      }}
    >
      {FIELDS.map(([key, label]) => (
        <label key={key} className={line}>
          <span className={name}>{label}</span>
          <input
            value={form[key]}
            onChange={(event) => setForm({ ...form, [key]: event.target.value })}
            className={field}
          />
        </label>
      ))}
      <label className={line}>
        <span className={name}>Size greater than</span>
        <input
          inputMode='numeric'
          value={form.size}
          onChange={(event) => setForm({ ...form, size: event.target.value.replace(/\D/g, '') })}
          className={field}
        />
        <span className='text-[14px]'>MB</span>
      </label>
      <label className={line}>
        <span className={name}>Date within</span>
        <select
          value={form.within}
          onChange={(event) => setForm({ ...form, within: event.target.value })}
          className={field}
        >
          {[
            ['', 'Any time'],
            ['1d', '1 day'],
            ['3d', '3 days'],
            ['7d', '1 week'],
            ['1m', '1 month'],
            ['6m', '6 months'],
            ['1y', '1 year']
          ].map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className={line}>
        <span className={name}>Search</span>
        <select
          value={form.where}
          onChange={(event) => setForm({ ...form, where: event.target.value })}
          className={field}
        >
          {[
            ['', 'All mail'],
            ['in:inbox', 'Inbox'],
            ['is:starred', 'Starred'],
            ['in:sent', 'Sent mail'],
            ['in:drafts', 'Drafts'],
            ['in:spam', 'Spam'],
            ['in:trash', 'Trash'],
            ['in:anywhere', 'Mail & Spam & Trash']
          ].map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className='mt-1 flex items-center gap-3 text-[14px]'>
        <input
          type='checkbox'
          checked={form.attachment}
          onChange={(event) => setForm({ ...form, attachment: event.target.checked })}
          className='h-[18px] w-[18px] accent-[#0b57d0] dark:accent-[#a8c7fa] dark:scheme-dark'
        />
        Has attachment
      </label>
      <div className='mt-2 flex justify-end'>
        <Pill disabled={!built} onClick={() => (close(), filter(built))}>
          Create filter
        </Pill>
        <Pill primary type='submit' disabled={!built} className='ml-1'>
          Search
        </Pill>
      </div>
    </form>
  );
}
