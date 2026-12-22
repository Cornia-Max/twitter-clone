import { useId, useRef, useState } from 'react';
import cn from 'clsx';
import { X } from 'lucide-react';
import { Popover } from '@/ui/popover';
import { isAddress, nameOf, parseAddresses, showAddress } from '../engine/addresses';
import { suggestContacts } from '../engine/contacts';
import { INK, MENU, QUIET, SenderAvatar } from './shared';
import type { EmailAddress } from '@/contracts/comms';

/** To, Cc or Bcc: addresses as chips, with suggestions while typing. Pasting a whole list works too. */
export function Recipients({
  label,
  value,
  onChange,
  autoFocus,
  end
}: {
  label: string;
  value: EmailAddress[];
  onChange: (value: EmailAddress[]) => void;
  autoFocus?: boolean;
  end?: React.ReactNode;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const offers = suggestContacts(
    text,
    value.map(({ email }) => email)
  );
  const open = !!anchor && offers.length > 0;

  const add = (entries: EmailAddress[]): void => {
    const known = new Set(value.map(({ email }) => email.toLowerCase()));
    onChange([
      ...value,
      ...entries.filter(({ email }) => !known.has(email.toLowerCase()) && known.add(email.toLowerCase()))
    ]);
    setText('');
    setAt(0);
  };
  /** Whatever was typed becomes a chip; what is not an address turns red, as in Gmail. */
  const commit = (raw = text): void => {
    if (!raw.trim()) return setText('');
    const { valid, invalid } = parseAddresses(raw);
    add([...valid, ...invalid.map((email) => ({ name: '', email }))]);
  };

  return (
    <div className='flex min-h-12 items-start gap-2 py-2'>
      <label htmlFor={id} className={cn('w-10 shrink-0 pt-1.5 text-[14px]', QUIET)}>
        {label}
      </label>
      <div
        className='flex min-w-0 flex-1 flex-wrap items-center gap-1.5'
        onClick={() => input.current?.focus()}
      >
        {value.map((address) => (
          <span
            key={address.email}
            title={showAddress(address)}
            className={cn(
              'flex h-8 max-w-full items-center gap-1.5 rounded-lg border pr-1 pl-1 text-[14px]',
              isAddress(address.email)
                ? 'border-[#c4c7c5] dark:border-[#747775]'
                : 'border-[#b3261e] text-[#b3261e] dark:border-[#f2b8b5] dark:text-[#f2b8b5]'
            )}
          >
            {isAddress(address.email) && <SenderAvatar address={address} size={22} />}
            <span className='truncate pl-0.5'>
              {isAddress(address.email) ? nameOf(address) : address.email}
            </span>
            <button
              type='button'
              aria-label={`Remove ${address.email}`}
              className='grid h-6 w-6 shrink-0 place-items-center rounded-full hover:bg-black/8 dark:hover:bg-white/10'
              onClick={() => onChange(value.filter((other) => other !== address))}
            >
              <X size={14} />
            </button>
          </span>
        ))}
        <input
          ref={input}
          id={id}
          type='text'
          inputMode='email'
          autoCapitalize='none'
          autoComplete='off'
          spellCheck={false}
          autoFocus={autoFocus}
          name={label.toLowerCase()}
          role='combobox'
          aria-expanded={open}
          aria-controls={`${id}-list`}
          value={text}
          onFocus={(event) => setAnchor(event.currentTarget)}
          onBlur={() => {
            setAnchor(null);
            commit();
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData('text');
            if (!/[,;\n]/.test(pasted)) return;
            event.preventDefault();
            commit(`${text}${pasted}`);
          }}
          onChange={(event) => {
            const typed = event.target.value;
            setAt(0);
            if (/[,;]$/.test(typed) || (/\s$/.test(typed) && isAddress(typed.trim())))
              commit(typed.replace(/[,;\s]+$/, ''));
            else setText(typed);
          }}
          onKeyDown={(event) => {
            if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault();
              setAt((at + (event.key === 'ArrowDown' ? 1 : offers.length - 1)) % offers.length);
            } else if ((event.key === 'Enter' || event.key === 'Tab') && text) {
              if (event.key === 'Enter' || open) event.preventDefault();
              if (open && !isAddress(text.trim())) add([offers[at]]);
              else commit();
            } else if (event.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
          }}
          className={cn('h-8 min-w-12 flex-1 bg-transparent text-[14px] outline-none', INK)}
        />
        <Popover
          open={open}
          anchor={anchor}
          onClose={() => setAnchor(null)}
          takeFocus={false}
          role='listbox'
          label='Suggestions'
          className={cn(MENU, 'w-72 max-w-full')}
        >
          <div id={`${id}-list`}>
            {offers.map((offer, i) => (
              <button
                key={offer.email}
                type='button'
                role='option'
                aria-selected={i === at}
                // The field must keep the focus, or its blur would add the half-typed text first.
                onPointerDown={(event) => event.preventDefault()}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => add([offer])}
                className={cn(
                  'flex w-full items-center gap-3 px-4 py-2 text-left',
                  i === at && 'bg-black/8 dark:bg-white/10'
                )}
              >
                <SenderAvatar address={offer} size={32} />
                <span className='min-w-0'>
                  <span className='block truncate text-[14px]'>{offer.name || offer.email}</span>
                  {offer.name && (
                    <span className={cn('block truncate text-[12px]', QUIET)}>{offer.email}</span>
                  )}
                </span>
              </button>
            ))}
          </div>
        </Popover>
      </div>
      {end}
    </div>
  );
}
