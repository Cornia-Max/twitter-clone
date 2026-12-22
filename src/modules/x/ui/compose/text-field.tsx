import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import TextareaAutosize from 'react-textarea-autosize';
import cn from 'clsx';
import { Popover } from '@/ui/popover';
import { useSuggestions } from '../../engine';
import { parseText } from '../core/entities';
import { useXClass } from '../core/theme';
import { AvatarImage, NameBadges } from '../parts/avatar';
import type { StoredAccount } from '../../engine';
import type { Ref } from 'react';

export interface TextFieldHandle {
  focus: () => void;
  /** Puts text where the caret is. */
  insert: (text: string) => void;
}

/** The part of the text the caret is in, when it is a mention being typed. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const match = /(?:^|[\s("'“.,:])@(\w{1,15})$/.exec(text.slice(0, caret));
  return match && !/^\w/.test(text.slice(caret))
    ? { start: caret - match[1].length - 1, query: match[1] }
    : null;
}

/**
 * The composer's text box. The words are drawn twice, once coloured underneath and once transparent in a real textarea
 * on top, so links light up while the browser keeps handling caret, undo, spelling and phone keyboards.
 */
export function TextField({
  ref,
  value,
  onChange,
  placeholder,
  limit,
  minRows = 1,
  className,
  onFocus,
  onFiles,
  onSubmit,
  label = 'Post text',
  autoFocus
}: {
  ref?: Ref<TextFieldHandle>;
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
  /** Characters after this index are over the limit and marked. */
  limit?: number;
  minRows?: number;
  className?: string;
  onFocus?: () => void;
  onFiles?: (files: File[]) => void;
  onSubmit?: () => void;
  label?: string;
  autoFocus?: boolean;
}): React.JSX.Element {
  const theme = useXClass();
  const area = useRef<HTMLTextAreaElement>(null);
  const caretAfter = useRef<number>(undefined);
  const [caret, setCaret] = useState(-1);
  const [closed, setClosed] = useState(false);
  const [picked, setPicked] = useState(0);
  const mention = caret >= 0 && !closed ? mentionAt(value, caret) : null;
  const { accounts, handles } = useSuggestions(mention ? mention.query : '');
  const begins = (handle: string): number =>
    Number(handle.toLowerCase().startsWith(mention?.query.toLowerCase() ?? ''));
  const options: { handle: string; account?: StoredAccount }[] = mention
    ? [
        ...accounts.map((account) => ({ handle: account.handle, account })),
        ...handles.map((handle) => ({ handle }))
      ]
        .sort((a, b) => begins(b.handle) - begins(a.handle))
        .slice(0, 6)
    : [];
  const chosen = options[Math.min(picked, options.length - 1)];

  const splice = (start: number, end: number, text: string): void => {
    caretAfter.current = start + text.length;
    onChange(value.slice(0, start) + text + value.slice(end));
  };
  useLayoutEffect(() => {
    const at = caretAfter.current;
    if (at === undefined) return;
    caretAfter.current = undefined;
    area.current?.focus();
    area.current?.setSelectionRange(at, at);
    setCaret(at);
  }, [value]);
  useImperativeHandle(ref, () => ({
    focus: () => area.current?.focus(),
    insert: (text) => {
      const { selectionStart = value.length, selectionEnd = value.length } = area.current ?? {};
      splice(selectionStart, selectionEnd, text);
    }
  }));
  const complete = (handle: string): void => {
    if (mention) splice(mention.start, caret, `@${handle} `);
    setPicked(0);
  };

  const [fits, over] = limit === undefined ? [value, ''] : [value.slice(0, limit), value.slice(limit)];
  const parts = useMemo(() => parseText(fits), [fits]);
  const box = 'w-full resize-none px-0 whitespace-pre-wrap break-words';
  return (
    <div className={cn('relative', className)}>
      <div aria-hidden className={cn(box, 'pointer-events-none absolute inset-0')}>
        {parts.map((part, i) => (
          <span key={i} className={part.kind === 'text' ? undefined : 'text-(--x-accent)'}>
            {part.kind === 'link' ? part.raw : part.text}
          </span>
        ))}
        {over && <span className='bg-(--x-danger)/35'>{over}</span>}
        {'\u200b'}
      </div>
      <TextareaAutosize
        ref={area}
        value={value}
        minRows={minRows}
        aria-label={label}
        placeholder={placeholder}
        autoFocus={autoFocus}
        spellCheck
        className={cn(
          box,
          'relative block overflow-hidden bg-transparent text-transparent caret-(--x-text) outline-none placeholder:text-(--x-dim)'
        )}
        onChange={(event) => {
          setClosed(false);
          setPicked(0);
          setCaret(event.target.selectionStart);
          onChange(event.target.value);
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onFocus={onFocus}
        onBlur={() => setCaret(-1)}
        onPaste={(event) => {
          const files = [...event.clipboardData.files];
          if (!files.length || !onFiles) return;
          event.preventDefault();
          onFiles(files);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            return onSubmit?.();
          }
          if (!chosen) return;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setPicked((Math.min(picked, options.length - 1) + step + options.length) % options.length);
          } else if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault();
            complete(chosen.handle);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setClosed(true);
          }
        }}
      />
      <Popover
        open={!!chosen}
        // eslint-disable-next-line react-hooks/refs -- only read once the popover is open
        anchor={area.current}
        onClose={() => setClosed(true)}
        takeFocus={false}
        align='start'
        role='listbox'
        label='People'
        className={cn(theme, 'w-72 rounded-xl py-1 shadow-(--x-shadow)')}
      >
        {options.map(({ handle, account }) => (
          <button
            key={handle}
            type='button'
            role='option'
            aria-selected={handle === chosen?.handle}
            className={cn(
              'flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-(--x-hover)',
              handle === chosen?.handle && 'bg-(--x-press)'
            )}
            // Keeps the caret in the text.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => complete(handle)}
          >
            <AvatarImage account={account ?? { avatarUrl: '', verified: 'none' }} />
            <span className='min-w-0'>
              {account && (
                <span className='flex items-center gap-0.5 font-bold'>
                  <span className='truncate'>{account.name}</span>
                  <NameBadges account={account} size={16} />
                </span>
              )}
              <span className='block truncate text-(--x-dim)'>@{handle}</span>
            </span>
          </button>
        ))}
      </Popover>
    </div>
  );
}
