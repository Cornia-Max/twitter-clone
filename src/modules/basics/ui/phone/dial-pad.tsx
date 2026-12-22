import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { openApp } from '@/os/api';
import { useLongPress } from '@/ui/gestures';
import { placeCall } from '../../engine/calls/calls';
import { calls } from '../../engine/calls/state';
import { findContacts, useContacts } from '../../engine/contacts';
import { partyAt, shownAt } from '../../engine/directory';
import { kindOfNumber, numberKey, prettyNumber, typedNumber } from '../../engine/numbers';
import { dtmf } from '../../engine/sound';
import { Alert, Btn, Face, Icon, IconBtn, More, TAP } from '../kit';

const LETTERS: Record<string, string> = {
  1: '',
  2: 'ABC',
  3: 'DEF',
  4: 'GHI',
  5: 'JKL',
  6: 'MNO',
  7: 'PQRS',
  8: 'TUV',
  9: 'WXYZ',
  '*': '',
  0: '+',
  '#': ''
};

export function Keys({
  onKey,
  onHold,
  dark
}: {
  onKey: (key: string) => void;
  onHold?: (key: string) => void;
  dark?: boolean;
}): React.JSX.Element {
  return (
    <div className='mx-auto grid max-w-88 grid-cols-3 gap-2'>
      {Object.keys({ ...LETTERS })
        .sort((a, b) => '123456789*0#'.indexOf(a) - '123456789*0#'.indexOf(b))
        .map((key) => (
          <Key key={key} name={key} onKey={onKey} onHold={onHold} dark={dark} />
        ))}
    </div>
  );
}

function Key({
  name,
  onKey,
  onHold,
  dark
}: {
  name: string;
  onKey: (key: string) => void;
  onHold?: (key: string) => void;
  dark?: boolean;
}): React.JSX.Element {
  const press = useLongPress(() => onHold?.(name), { disabled: !onHold || !'01'.includes(name) });
  return (
    <button
      type='button'
      {...press}
      aria-label={`${name} ${LETTERS[name]}`.trim()}
      onClick={() => onKey(name)}
      className={cn(
        'flex h-15 flex-col items-center justify-center rounded-full transition-[border-radius] duration-100 active:rounded-2xl',
        dark ? 'bg-white/8' : 'bg-(--surface) dark:bg-(--high)',
        TAP
      )}
    >
      <span className='text-[28px] leading-8 tabular-nums'>{name}</span>
      {name === '1' ? (
        <Icon name='voicemail' size={14} className='opacity-70' />
      ) : (
        <span className='h-3.5 text-[11px] leading-3.5 tracking-wider opacity-70'>{LETTERS[name]}</span>
      )}
    </button>
  );
}

const T9: Record<string, string> = Object.fromEntries(
  Object.entries(LETTERS).flatMap(([key, letters]) =>
    letters.length > 1 ? [...letters].map((l) => [l.toLowerCase(), key]) : []
  )
);
const onKeys = (name: string): string[] =>
  name
    .toLowerCase()
    .normalize('NFD')
    .split(/\s+/)
    .map((word) => [...word].map((l) => T9[l] ?? '').join(''));

export interface Refused {
  title: string;
  text: string;
}
/** Calls, or says why this phone does not. */
export function useCall(): { call: (number: string) => void; refused: React.JSX.Element } {
  const [note, setNote] = useState<Refused | null>(null);
  return {
    call: (number) => {
      const problem = placeCall(number);
      if (!problem) return;
      const kind = kindOfNumber(number);
      setNote({
        title:
          kind === 'emergency'
            ? 'This number does not work here'
            : kind === 'real'
              ? 'Can’t call this number'
              : 'Call not sent',
        text: problem
      });
    },
    refused: (
      <Alert
        open={!!note}
        title={note?.title ?? ''}
        icon={note?.title.startsWith('This number') ? 'warning' : undefined}
        onClose={() => setNote(null)}
        actions={<Btn onClick={() => setNote(null)}>OK</Btn>}
      >
        {note?.text}
      </Alert>
    )
  };
}

export function DialPad({
  first = '',
  onClose,
  onVoicemail
}: {
  first?: string;
  onClose: () => void;
  onVoicemail: () => void;
}): React.JSX.Element {
  const [number, setNumber] = useState(first.replace(/[^\d*#+]/g, ''));
  const { call, refused } = useCall();
  const { log } = calls.use();
  const contacts = useContacts();
  const root = useRef<HTMLDivElement>(null);
  const tone = calls.use((s) => s.keypadTones);
  useEffect(() => void root.current?.focus(), []);

  const digits = number.replace(/\D/g, '');
  const matches = digits
    ? contacts
        .filter((c) => c.phones.length)
        .filter(
          (c) => onKeys(c.name).some((word) => word.startsWith(digits)) || findContacts([c], digits).length
        )
        .slice(0, 2)
    : [];
  const exact = digits.length > 6 && kindOfNumber(number) === 'line' ? shownAt(number) : undefined;
  const add = (key: string): void => {
    if (tone) dtmf(key);
    setNumber((n) => (n + key).slice(0, 24));
  };
  const dial = (): void => {
    if (number) return call(number);
    // An empty pad offers the last number again.
    const last = log.find(({ direction }) => direction === 'out');
    if (last) setNumber(last.number.replace(/[^\d*#+]/g, ''));
  };

  return (
    <div
      ref={root}
      role='dialog'
      aria-label='Dial pad'
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey) return;
        if (/^[\d*#+]$/.test(event.key)) add(event.key);
        else if (event.key === 'Backspace') setNumber((n) => n.slice(0, -1));
        else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) dial();
        else if (event.key === 'Escape') onClose();
        else return;
        event.preventDefault();
      }}
      onPaste={(event) =>
        setNumber(
          event.clipboardData
            .getData('text')
            .replace(/[^\d*#+]/g, '')
            .slice(0, 24)
        )
      }
      className='flex h-full flex-col bg-(--page) outline-none'
    >
      <div className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Close dial pad' onClick={onClose} />
        <span className='flex-1' />
        <More
          items={[
            {
              label: 'Keypad tones',
              checked: tone,
              onSelect: () => calls.set((s) => void (s.keypadTones = !s.keypadTones))
            },
            {
              label: 'Send a message',
              disabled: !number,
              onSelect: () => openApp('messages', `/new?to=${encodeURIComponent(number)}`)
            }
          ]}
        />
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto px-3'>
        {matches.map((c) => (
          <button
            key={c.id}
            type='button'
            onClick={() => call(c.phones[0].value)}
            className={cn('flex h-16 w-full items-center gap-4 rounded-2xl px-3 text-left', TAP)}
          >
            <Face name={c.name} src={c.photo} business={c.business} />
            <span className='min-w-0'>
              <span className='block truncate'>{c.name}</span>
              <span className='block text-sm text-(--sub)'>
                {c.phones[0].label} • {prettyNumber(c.phones[0].value)}
              </span>
            </span>
          </button>
        ))}
        {digits.length > 6 && !matches.length && !exact?.known && (
          <>
            <button
              type='button'
              onClick={() => openApp('contacts', `/new?phone=${encodeURIComponent(number)}`)}
              className={cn('flex h-14 w-full items-center gap-4 rounded-2xl px-4', TAP)}
            >
              <Icon name='person_add' className='text-(--sub)' /> Create new contact
            </button>
            <button
              type='button'
              onClick={() => openApp('messages', `/new?to=${encodeURIComponent(number)}`)}
              className={cn('flex h-14 w-full items-center gap-4 rounded-2xl px-4', TAP)}
            >
              <Icon name='chat' className='text-(--sub)' /> Send a message
            </button>
          </>
        )}
        {exact?.known && !matches.length && partyAt(number).kind === 'business' && (
          <p className='flex h-16 items-center gap-4 px-3'>
            <Face name={exact.name} business src={exact.avatarUrl} /> {exact.name}
          </p>
        )}
      </div>
      <div className='shrink-0 rounded-t-[28px] bg-(--highest) px-4 pt-3 pb-8 dark:bg-(--surface)'>
        <div className='mx-auto flex h-16 max-w-88 items-center'>
          <span className='size-12' />
          <output
            aria-label='Number'
            className={cn(
              'min-w-0 flex-1 truncate text-center tabular-nums',
              ['text-[34px]', 'text-[28px]', 'text-[22px]', 'text-[17px]'][
                [12, 15, 18].filter((most) => typedNumber(number).length > most).length
              ]
            )}
          >
            {typedNumber(number)}
          </output>
          <Erase
            shown={!!number}
            onErase={() => setNumber((n) => n.slice(0, -1))}
            onClear={() => setNumber('')}
          />
        </div>
        <Keys
          onKey={add}
          onHold={(key) => {
            if (key === '0') setNumber((n) => `${n}+`);
            else onVoicemail();
          }}
        />
        <button
          type='button'
          aria-label='Call'
          onClick={dial}
          className={cn(
            'mx-auto mt-4 flex h-16 w-32 items-center justify-center gap-2 rounded-full bg-[#188038] text-base font-medium text-white',
            TAP
          )}
        >
          <Icon name='call_fill' /> Call
        </button>
      </div>
      {refused}
    </div>
  );
}

function Erase({
  shown,
  onErase,
  onClear
}: {
  shown: boolean;
  onErase: () => void;
  onClear: () => void;
}): React.JSX.Element {
  const hold = useLongPress(onClear);
  return (
    <span className='size-12' {...hold}>
      {shown && <IconBtn icon='backspace' label='Delete' onClick={onErase} className='text-(--sub)' />}
    </span>
  );
}

export const sameNumber = (a: string, b: string): boolean => numberKey(a) === numberKey(b);
