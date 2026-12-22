import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Delete, Fingerprint } from 'lucide-react';
import { openSheet } from '@/os/api';
import { getPlayer } from '@/world/player';
import styles from '../bank.module.css';

/** The phone's own PIN or fingerprint: there is no second password to remember. */
export function PinPad({ onDone, dark }: { onDone: () => void; dark?: boolean }): React.JSX.Element {
  const pin = getPlayer()?.pin;
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState(0);
  const holder = useRef<HTMLDivElement>(null);
  const press = (digit: string): void => {
    if (!pin) return;
    const next = (typed + digit).slice(0, pin.length);
    setTyped(next);
    if (next.length < pin.length) return;
    if (next === pin) return onDone();
    setWrong((n) => n + 1);
    setTimeout(() => setTyped(''), 350);
  };
  useEffect(() => {
    holder.current?.focus();
  }, []);
  const key = cn(
    'flex h-14 items-center justify-center rounded-full text-[26px] font-light transition-colors',
    dark
      ? 'text-white hover:bg-white/10 active:bg-white/20'
      : 'text-[#101820] hover:bg-black/5 active:bg-black/10'
  );
  return (
    <div
      ref={holder}
      tabIndex={-1}
      className='mx-auto w-full max-w-72 outline-none'
      onKeyDown={(event) => {
        if (/^\d$/.test(event.key)) press(event.key);
        if (event.key === 'Backspace') setTyped((t) => t.slice(0, -1));
      }}
    >
      {pin && (
        <>
          <div
            key={wrong}
            className={cn(
              'mb-1 flex h-8 items-center justify-center gap-4',
              wrong > 0 && typed.length === pin.length && styles.shake
            )}
            aria-label={`${typed.length} of ${pin.length} digits`}
          >
            {[...pin].map((_, i) => (
              <span
                key={i}
                className={cn(
                  'size-3 rounded-full border',
                  dark ? 'border-white' : 'border-current',
                  i < typed.length && (dark ? 'bg-white' : 'bg-current')
                )}
              />
            ))}
          </div>
          <p
            role='status'
            className={cn('mb-2 h-5 text-center text-[13px]', dark ? 'text-white' : 'text-[#bf2155]')}
          >
            {wrong > 0 ? 'That PIN is not right. Try again.' : ''}
          </p>
        </>
      )}
      <div className='grid grid-cols-3 gap-x-5 gap-y-1'>
        {pin &&
          ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button key={digit} type='button' className={key} onClick={() => press(digit)}>
              {digit}
            </button>
          ))}
        <button
          type='button'
          className={cn(key, !pin && 'col-span-3 h-24')}
          aria-label='Use fingerprint'
          onClick={onDone}
        >
          <Fingerprint className={pin ? 'size-8' : 'size-16'} strokeWidth={1.3} />
        </button>
        {pin && (
          <>
            <button type='button' className={key} onClick={() => press('0')}>
              0
            </button>
            <button
              type='button'
              className={key}
              aria-label='Delete'
              onClick={() => setTyped((t) => t.slice(0, -1))}
            >
              <Delete className='size-6' strokeWidth={1.4} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Asks for the PIN over the current screen. True once it was right. */
export const confirmPin = async (title: string, detail?: string): Promise<boolean> =>
  !!(await openSheet<boolean>((close) => (
    <div className={cn(styles.chase, 'rounded-t-3xl px-6 pt-6 pb-8 text-center')}>
      <h2 className='text-lg font-semibold'>{title}</h2>
      <p className='mt-1 mb-4 text-sm text-[#414042]'>
        {detail ??
          (getPlayer()?.pin
            ? 'Enter the PIN of your phone or use your fingerprint.'
            : 'Touch the fingerprint sensor.')}
      </p>
      <PinPad onDone={() => close(true)} />
      <button
        type='button'
        className='mt-3 h-10 px-6 text-sm font-semibold text-[#0060f0]'
        onClick={() => close(false)}
      >
        Cancel
      </button>
    </div>
  )));
