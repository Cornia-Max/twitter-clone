import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowRight, Delete } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { notifications } from '@/world/comms';
import { player } from '@/world/player';
import { openSheet, osUi } from '../api';
import { unlock } from './lock';
import { forgetPin, pinState, tryPin } from './pin';
import { calm } from './stage';
import type {} from '@/contracts/emergency';
import type {} from '@/contracts/system';

function ForgotPin({ close }: { close: (yes?: boolean) => void }): React.JSX.Element {
  return (
    <div className='px-6 pt-1 pb-6'>
      <h2 className='text-[18px] font-medium'>Remove screen lock?</h2>
      <p className='py-4 text-[14px] leading-5 opacity-80'>
        The PIN only protects this simulated phone in this browser. Removing it keeps everything on the phone.
        You can set a new one in Settings.
      </p>
      <div className='flex justify-end gap-2'>
        <button
          className='rounded-full px-5 py-2.5 text-[14px] font-medium hover:bg-neutral-500/10'
          onClick={() => close()}
        >
          Cancel
        </button>
        <button
          data-autofocus
          className='rounded-full bg-[#0b57d0] px-5 py-2.5 text-[14px] font-medium text-white dark:bg-[#a8c7fa] dark:text-[#062e6f]'
          onClick={() => close(true)}
        >
          Remove
        </button>
      </div>
    </div>
  );
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** The bouncer: Android's PIN screen. Also takes digits from a keyboard. */
export function PinPad(): React.JSX.Element {
  const length = player.use((s) => s.me?.pin?.length ?? 4);
  const { wrong, blockedUntil } = pinState.use();
  const calling = notifications.use((s) => s.items.some(({ group }) => group === 'call:now'));
  const [typed, setTyped] = useState('');
  const [message, setMessage] = useState('Enter PIN');
  const dots = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useNow(SECOND / 2);
  const waiting = Math.ceil((blockedUntil - Date.now()) / SECOND);

  const submit = (pin: string): void => {
    if (!pin) return;
    const result = tryPin(pin);
    if (result === 'ok') return unlock();
    setTyped('');
    if (result === 'blocked') return;
    setMessage('Wrong PIN. Try again');
    navigator.vibrate?.(60);
    if (!calm())
      dots.current?.animate(
        [0, -10, 10, -7, 7, 0].map((px) => ({ transform: `translateX(${px}px)` })),
        { duration: 320 }
      );
  };
  const press = (digit: string): void => {
    if (waiting > 0) return;
    const next = (typed + digit).slice(0, 16);
    setTyped(next);
    setMessage('Enter PIN');
    if (next.length === length) setTimeout(() => submit(next), 90);
  };
  useEffect(() => root.current?.focus({ preventScroll: true }), []);

  const key =
    'grid h-[72px] w-[72px] place-items-center rounded-full text-[28px] outline-white transition-[background-color,border-radius] focus-visible:outline-2 active:rounded-[22px]';
  const digit = (d: string): React.JSX.Element => (
    <button
      key={d}
      className={cn(
        key,
        'bg-white/15 hover:bg-white/25 active:bg-[var(--accent)] active:text-[var(--on-accent)]'
      )}
      onClick={() => press(d)}
    >
      {d}
    </button>
  );
  return (
    <div
      ref={root}
      tabIndex={-1}
      role='group'
      aria-label='Enter PIN'
      className='absolute inset-0 flex flex-col items-center justify-end gap-7 pb-[9%] font-google text-white outline-none'
      onKeyDown={(event) => {
        if (/^\d$/.test(event.key)) press(event.key);
        else if (event.key === 'Backspace') setTyped(typed.slice(0, -1));
        else if (event.key === 'Enter' && event.target === event.currentTarget) submit(typed);
        else if (event.key === 'Escape') osUi.set((s) => void (s.unlocking = null));
        else return;
        event.stopPropagation();
      }}
    >
      <p role='status' className='text-[18px] font-medium'>
        {waiting > 0 ? `Try again in ${waiting} seconds` : message}
      </p>
      <div ref={dots} className='flex h-5 items-center gap-3.5' aria-label={`${typed.length} digits entered`}>
        {Array.from({ length: Math.max(length, typed.length) }, (_, i) => (
          <span
            key={i}
            className={cn(
              'h-3 w-3 rounded-full border-2 border-white transition-[background-color,scale] duration-150',
              i < typed.length && 'scale-115 bg-white'
            )}
          />
        ))}
      </div>
      <div className={cn('grid grid-cols-3 gap-x-5 gap-y-3', waiting > 0 && 'opacity-40')}>
        {KEYS.map(digit)}
        <button
          aria-label='Delete'
          className={cn(key, 'bg-white/8 hover:bg-white/20')}
          onClick={() => setTyped(typed.slice(0, -1))}
        >
          <Delete size={24} />
        </button>
        {digit('0')}
        <button
          aria-label='Enter'
          className={cn(key, 'bg-[var(--accent)] text-[var(--on-accent)] hover:brightness-110')}
          onClick={() => submit(typed)}
        >
          <ArrowRight size={26} />
        </button>
      </div>
      {calling ? (
        <button
          className='-my-2 min-h-11 rounded-full bg-[#188038] px-6 text-[14px] font-medium outline-white hover:brightness-110 focus-visible:outline-2'
          onClick={() => tryService('calls')?.show?.()}
        >
          Return to call
        </button>
      ) : (
        tryService('emergency') && (
          <button
            className='-my-2 min-h-11 rounded-full bg-white/15 px-6 text-[14px] font-medium outline-white hover:bg-white/25 focus-visible:outline-2'
            onClick={() => tryService('emergency')?.openDialler()}
          >
            Emergency call
          </button>
        )
      )}
      <button
        className={cn('text-[14px] font-medium underline-offset-4 hover:underline', wrong < 5 && 'hidden')}
        onClick={async () => {
          if (!(await openSheet<boolean>((close) => <ForgotPin close={close} />))) return;
          forgetPin();
          unlock();
        }}
      >
        Forgot PIN?
      </button>
    </div>
  );
}
