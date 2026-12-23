import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft } from 'lucide-react';
import { openSheet } from '@/os/api';
import { PayWith } from '@/ui/pay-with';
import { usd } from '@/world/money';
import type { ComponentProps, ReactNode } from 'react';
import type { PaySource } from '@/contracts/money';

/* Google Home: a grey ground, white tiles with large corners, the tile of something that is on is tinted. */

export const TILE = 'rounded-[24px] bg-white dark:bg-[#1e1f20]';
export const SUB = 'text-[14px] leading-5 text-[#5f6368] dark:text-[#c4c7c5]';
export const TAP = 'transition-colors hover:brightness-[.97] active:brightness-95 dark:hover:brightness-110';

export function Page({
  title,
  back,
  end,
  children
}: {
  title: string;
  back?: () => void;
  end?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <>
      <header className='flex h-16 shrink-0 items-center gap-1 px-2'>
        {back ? (
          <button
            type='button'
            aria-label='Back'
            onClick={back}
            className={cn('grid size-12 place-items-center rounded-full', TAP)}
          >
            <ArrowLeft size={24} />
          </button>
        ) : (
          <span className='w-3' />
        )}
        <h1 className='min-w-0 flex-1 truncate text-[22px]'>{title}</h1>
        {end}
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-4 pb-6'>
        <div className='mx-auto grid max-w-[44rem] grid-cols-[minmax(0,1fr)] gap-3'>{children}</div>
      </div>
    </>
  );
}

export const Heading = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <h2 className='mt-3 px-1 text-[15px] font-medium'>{children}</h2>
);

export function Button({
  tone = 'filled',
  className,
  ...props
}: ComponentProps<'button'> & { tone?: 'filled' | 'tonal' | 'text' }): React.JSX.Element {
  return (
    <button
      type='button'
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-6 text-[15px] font-medium disabled:opacity-40',
        TAP,
        tone === 'filled'
          ? 'bg-[#0b57d0] text-white dark:bg-[#a8c7fa] dark:text-[#062e6f]'
          : tone === 'tonal'
            ? 'bg-[#c2e7ff] text-[#001d35] dark:bg-[#004a77] dark:text-[#c2e7ff]'
            : 'px-3 text-[#0b57d0] dark:text-[#a8c7fa]',
        className
      )}
      {...props}
    />
  );
}

export function Row({
  icon,
  title,
  text,
  end,
  onClick
}: {
  icon: ReactNode;
  title: ReactNode;
  text?: ReactNode;
  end?: ReactNode;
  onClick?: () => void;
}): React.JSX.Element {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      {...(onClick && { type: 'button', onClick })}
      className={cn(
        'flex min-h-16 w-full items-center gap-4 rounded-[20px] px-4 py-2.5 text-left',
        onClick && TAP
      )}
    >
      <span aria-hidden className='grid size-6 shrink-0 place-items-center'>
        {icon}
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block text-[16px] leading-6'>{title}</span>
        {text && <span className={cn('block', SUB)}>{text}</span>}
      </span>
      {end && <span className='shrink-0'>{end}</span>}
    </Tag>
  );
}

function Pay({
  title,
  text,
  cents,
  monthly,
  pay,
  done
}: {
  title: string;
  text: string;
  cents: number;
  monthly?: boolean;
  pay: (source: PaySource) => { ok: boolean; message?: string };
  done: (ok?: boolean) => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  return (
    <div className='grid gap-4 px-5 pb-7 text-[#1f1f1f] dark:text-[#e3e3e3]'>
      <div>
        <h2 className='text-[22px] leading-7'>{title}</h2>
        <p className={cn('mt-1', SUB)}>{text}</p>
      </div>
      <PayWith value={source} onChange={setSource} allowAccounts autoSelect showBalance />
      {error && (
        <p role='alert' className='text-[14px] text-[#b3261e] dark:text-[#f2b8b5]'>
          {error}
        </p>
      )}
      <Button
        disabled={!source}
        onClick={() => {
          if (!source) return;
          const result = pay(source);
          if (result.ok) done(true);
          else setError(result.message ?? 'The payment did not go through.');
        }}
      >
        Pay {usd(cents)}
        {monthly && ' a month'}
      </Button>
    </div>
  );
}
/** Everything that costs money asks with what. Resolves to true when it was paid. */
export const askPay = (input: Omit<Parameters<typeof Pay>[0], 'done'>): Promise<boolean | undefined> =>
  openSheet<boolean>((close) => <Pay {...input} done={close} />);
