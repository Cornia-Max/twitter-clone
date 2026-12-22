import { useId, useState } from 'react';
import { CircleAlert, Eye, EyeOff, ExternalLink } from 'lucide-react';
import { BrainError } from '@/brain';
import { connectAndTest, explain, keyMistake, KEYS_URL } from '../engine/connect';
import { TextField } from './controls';
import type { Trouble } from '../engine/connect';
import type { BrainModel } from '@/world/settings';

/** A link that leaves the simulation: opens in the player's real browser. */
export function RealLink({
  href,
  children,
  className
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <a
      href={href}
      target='_blank'
      rel='noreferrer'
      className={
        className ??
        'inline-flex items-center gap-1.5 rounded-sm font-medium text-(--m-accent) underline-offset-4 outline-(--m-accent) hover:underline focus-visible:outline-2 focus-visible:outline-offset-4'
      }
    >
      {children}
      <ExternalLink size={14} aria-label='(opens your real browser)' />
    </a>
  );
}

/** What went wrong and the way out of it. */
export function TroubleNote({ trouble }: { trouble: Trouble }): React.JSX.Element {
  return (
    <div role='alert' className='flex gap-3 rounded-[20px] bg-(--m-error-box) p-4 text-(--m-on-error-box)'>
      <CircleAlert size={20} className='mt-0.5 shrink-0' />
      <div className='min-w-0 text-[14px] leading-5'>
        <p className='font-medium'>{trouble.title}</p>
        <p className='mt-0.5 break-words opacity-90'>{trouble.text}</p>
        {trouble.link && (
          <p className='mt-2'>
            <RealLink
              href={trouble.link.url}
              className='inline-flex items-center gap-1.5 font-medium underline underline-offset-4'
            >
              {trouble.link.label}
            </RealLink>
          </p>
        )}
      </div>
    </div>
  );
}

export interface Connect {
  key: string;
  setKey: (key: string) => void;
  busy: boolean;
  mistake: string | null;
  trouble: Trouble | null;
  /** True when Claude answered. */
  submit: () => Promise<BrainModel | null>;
}

export function useConnect(): Connect {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [mistake, setMistake] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  return {
    key,
    setKey: (value) => {
      setKey(value);
      setMistake(null);
      setTrouble(null);
    },
    busy,
    mistake,
    trouble,
    submit: async () => {
      const wrong = keyMistake(key);
      setMistake(wrong);
      setTrouble(null);
      if (wrong) return null;
      setBusy(true);
      try {
        const model = await connectAndTest(key);
        setKey('');
        return model;
      } catch (error) {
        setTrouble(
          error instanceof BrainError
            ? explain(error.problem, error.message)
            : { title: 'That did not work', text: String(error) }
        );
        return null;
      } finally {
        setBusy(false);
      }
    }
  };
}

export function KeyField({
  connect,
  autoFocus
}: {
  connect: Connect;
  autoFocus?: boolean;
}): React.JSX.Element {
  const [shown, setShown] = useState(false);
  const name = useId();
  return (
    <div className='flex flex-col gap-4'>
      <TextField
        label='Claude API key'
        // Not a login: a password manager must neither fill nor save it.
        name={name}
        type={shown ? 'text' : 'password'}
        autoComplete='off'
        data-1p-ignore
        data-lpignore='true'
        autoCapitalize='none'
        autoCorrect='off'
        spellCheck={false}
        autoFocus={autoFocus}
        value={connect.key}
        disabled={connect.busy}
        error={connect.mistake}
        hint='Starts with sk-ant-. It stays in this browser and goes only to Anthropic.'
        onChange={(event) => connect.setKey(event.target.value)}
        trailing={
          <button
            type='button'
            aria-label={shown ? 'Hide key' : 'Show key'}
            className='grid h-10 w-10 place-items-center rounded-full text-(--m-sub) outline-(--m-accent) hover:bg-(--m-text)/8 focus-visible:outline-2'
            onClick={() => setShown(!shown)}
          >
            {shown ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        }
      />
      {connect.trouble && <TroubleNote trouble={connect.trouble} />}
      <p className='px-1 text-[14px]'>
        <RealLink href={KEYS_URL}>Create a key in the Claude Console</RealLink>
      </p>
    </div>
  );
}
