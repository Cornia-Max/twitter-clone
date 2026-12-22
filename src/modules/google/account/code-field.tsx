import { useState } from 'react';
import { MessageSquareText } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { checkCode, sendCode } from '@/world/accounts';
import { sms } from '@/world/comms';
import { Field, InlineLink } from './parts';
import type { Ms } from '@/contracts/common';

export const SENDER = '22000';

/** Android offers the code from Messages above the keyboard as soon as it arrives. */
function useArrivedCode(since: Ms): string | undefined {
  const body = sms.use(
    (s) => s.messages.findLast((m) => m.thread === SENDER && m.direction === 'in' && m.at >= since)?.body
  );
  return body && /G-(\d{6})/.exec(body)?.[1];
}

export interface CodeState {
  value: string;
  error: string | null;
  sentAt: Ms;
}

export function useCode(now: () => Ms): {
  code: CodeState;
  setValue: (value: string) => void;
  request: () => void;
  check: () => boolean;
} {
  const [code, setCode] = useState<CodeState>({ value: '', error: null, sentAt: 0 });
  return {
    code,
    setValue: (value) =>
      setCode((c) => ({ ...c, value: value.replace(/[^\d]/g, '').slice(0, 6), error: null })),
    request: () => {
      sendCode('google', { label: 'Google' });
      setCode({ value: '', error: null, sentAt: now() });
    },
    check: () => {
      if (!code.value) return (setCode((c) => ({ ...c, error: 'Enter a code' })), false);
      if (code.value.length !== 6)
        return (setCode((c) => ({ ...c, error: 'Wrong number of digits. Try again.' })), false);
      const result = checkCode('google', code.value);
      if (result === 'ok') return true;
      setCode((c) => ({
        ...c,
        error:
          result === 'wrong'
            ? 'Wrong code. Try again.'
            : 'This code has expired. Get a new code and try again.'
      }));
      return false;
    }
  };
}

export function CodeField({
  code,
  setValue,
  request
}: {
  code: CodeState;
  setValue: (value: string) => void;
  request: () => void;
}): React.JSX.Element {
  const arrived = useArrivedCode(code.sentAt);
  const now = useNow();
  const wait = Math.ceil((code.sentAt + 30_000 - now) / 1000);
  return (
    <div>
      <Field
        label='Enter code'
        inputMode='numeric'
        autoComplete='one-time-code'
        prefix='G-'
        value={code.value}
        onChange={setValue}
        error={code.error}
      />
      {arrived && code.value !== arrived && (
        <button
          type='button'
          onClick={() => setValue(arrived)}
          className='mt-3 flex items-center gap-2.5 rounded-full bg-[#e9eef6] px-4 py-2 text-[14px] text-[#1f1f1f] hover:bg-[#dfe5ee] dark:bg-[#282a2c] dark:text-[#e3e3e3] dark:hover:bg-[#333537]'
        >
          <MessageSquareText size={16} aria-hidden />
          <span className='font-medium tabular-nums'>{arrived}</span>
          <span className='opacity-70'>From Messages</span>
        </button>
      )}
      <p className='mt-4 text-[14px]'>
        {wait > 0 ? (
          <span className='text-[#444746] dark:text-[#c4c7c5]'>
            Get new code (0:{String(wait).padStart(2, '0')})
          </span>
        ) : (
          <InlineLink onClick={request}>Get new code</InlineLink>
        )}
      </p>
    </div>
  );
}
