import { useId, useImperativeHandle, useRef, useState } from 'react';
import cn from 'clsx';
import { Popover } from '@/ui/popover';
import { library } from '../../engine/browser';
import { inlineCompletion } from '../../engine/suggest';
import { SuggestionList } from './suggestion-list';
import { useSuggestions } from './use-suggestions';
import type { ReactNode, Ref, RefObject } from 'react';
import type { Suggestion } from '../../engine/suggest';

/**
 * The text field behind every address bar and search pill of the browser. `shown` is what stands there while nobody
 * types; `onGo` gets what was typed, `onOpen` a chosen suggestion.
 */
export function useOmnibox(input: {
  value: string;
  incognito?: boolean;
  /** Fills in the rest of a known host while typing. */
  autofill?: boolean;
  onGo: (text: string) => void;
  onOpen: (url: string) => void;
  onLeave?: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const [closed, setClosed] = useState(false);
  const text = typed ?? '';
  const items = useSuggestions(typed === null || closed ? '' : text, { incognito: input.incognito });
  const listId = useId();

  const reset = (): void => {
    setTyped(null);
    setActive(-1);
    setClosed(false);
  };
  const go = (what: string): void => {
    reset();
    field.current?.blur();
    if (what.trim()) input.onGo(what);
  };
  const pick = (item: Suggestion): void => {
    reset();
    field.current?.blur();
    input.onOpen(item.url);
  };
  const change = (next: string, event?: { inputType?: string }): void => {
    setActive(-1);
    setClosed(false);
    setTyped(next);
    const grew = event?.inputType?.startsWith('insert') && next.length > text.length;
    const full =
      input.autofill && grew && !input.incognito ? inlineCompletion(next, library.get().history) : null;
    if (!full) return;
    requestAnimationFrame(() => {
      const node = field.current;
      if (!node || node.value !== next) return;
      node.value = full;
      node.setSelectionRange(next.length, full.length);
    });
  };

  return {
    items,
    active,
    setActive,
    typed,
    listId,
    field,
    pick,
    change,
    reset,
    close: () => setClosed(true),
    props: {
      ref: field as RefObject<HTMLInputElement>,
      value:
        active >= 0
          ? items[active]?.kind === 'search'
            ? items[active].title
            : (items[active]?.url ?? text)
          : (typed ?? input.value),
      onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
        change(event.target.value, event.nativeEvent as InputEvent),
      onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (!items.length) return;
          event.preventDefault();
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setActive((i) => ((i + 1 + step + items.length + 1) % (items.length + 1)) - 1);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          const chosen = items[active];
          if (chosen) pick(chosen);
          else go(event.currentTarget.value);
        } else if (event.key === 'Escape') {
          event.stopPropagation();
          reset();
          input.onLeave?.();
          field.current?.blur();
        }
      },
      role: 'combobox',
      'aria-expanded': items.length > 0,
      'aria-controls': listId,
      'aria-activedescendant': active >= 0 ? `${listId}-${active}` : undefined,
      'aria-autocomplete': 'list' as const,
      autoComplete: 'off',
      autoCapitalize: 'off',
      autoCorrect: 'off',
      spellCheck: false,
      enterKeyHint: 'go' as const,
      inputMode: 'url' as const
    }
  };
}

/** A search pill with a list hanging from it: the desktop address bar and the box of the new tab page. */
export function OmniboxField({
  value,
  placeholder,
  incognito,
  autofill,
  onGo,
  onOpen,
  leading,
  trailing,
  display,
  className,
  listClassName,
  inputClassName,
  inputRef
}: {
  value: string;
  placeholder: string;
  incognito?: boolean;
  autofill?: boolean;
  onGo: (text: string) => void;
  onOpen: (url: string) => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** Shown over the field while it is not in use, e.g. the host in a darker colour. */
  display?: ReactNode;
  className?: string;
  listClassName?: string;
  inputClassName?: string;
  inputRef?: Ref<{ focus: () => void; blur: () => void }>;
}): React.JSX.Element {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [focused, setFocused] = useState(false);
  const omnibox = useOmnibox({ value, incognito, autofill, onGo, onOpen });
  const { field } = omnibox;
  const isOpen = focused && omnibox.items.length > 0;

  useImperativeHandle(
    inputRef,
    () => ({ focus: () => field.current?.focus(), blur: () => field.current?.blur() }),
    [field]
  );

  return (
    <div ref={setBox} data-open={isOpen} className={cn('relative flex items-center', className)}>
      {leading}
      <span className='relative h-full min-w-0 flex-1'>
        <input
          {...omnibox.props}
          placeholder={placeholder}
          aria-label={placeholder}
          onFocus={(event) => {
            setFocused(true);
            const node = event.currentTarget;
            requestAnimationFrame(() => node.select());
          }}
          onBlur={() => {
            setFocused(false);
            omnibox.reset();
          }}
          className={cn(
            'size-full bg-transparent outline-none placeholder:text-[#5f6368] dark:placeholder:text-[#9aa0a6]',
            !focused && display && 'text-transparent! caret-transparent',
            inputClassName
          )}
        />
        {!focused && display && value && (
          <span
            className={cn(
              'pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-nowrap',
              inputClassName
            )}
          >
            {display}
          </span>
        )}
      </span>
      {trailing}
      <Popover
        open={isOpen}
        onClose={omnibox.close}
        anchor={box}
        takeFocus={false}
        gap={0}
        role='listbox'
        matchWidth
        className={cn(
          'rounded-b-[24px] bg-white py-2 text-[#1f1f1f] shadow-[0_6px_12px_rgb(0_0_0/0.18)] dark:bg-[#282a2d] dark:text-[#e3e3e3]',
          listClassName
        )}
      >
        <SuggestionList
          id={omnibox.listId}
          items={omnibox.items}
          typed={omnibox.typed ?? ''}
          active={omnibox.active}
          dense
          onPick={omnibox.pick}
          onActive={omnibox.setActive}
        />
      </Popover>
    </div>
  );
}
