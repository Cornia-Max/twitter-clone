import { useState } from 'react';
import cn from 'clsx';
import { Check, X } from 'lucide-react';
import { toast } from '@/os/api';
import { Note } from '../kit';
import type { ReactNode } from 'react';
import type { Run } from './use';

/** Runs an action and keeps what went wrong next to the button. */
export function useRun(): { run: Run; problem: ReactNode; clear: () => void } {
  const [message, setMessage] = useState<string | null>(null);
  return {
    run: (result, done) => {
      if (!result) setMessage('This service is not available right now.');
      else if (!result.ok) setMessage(result.message);
      else {
        setMessage(null);
        if (done) toast(done);
        return true;
      }
      return false;
    },
    problem: message ? <Note tone='error'>{message}</Note> : null,
    clear: () => setMessage(null)
  };
}

export const Steps = ({
  steps,
  at,
  dead
}: {
  steps: string[];
  at: number;
  dead?: boolean;
}): React.JSX.Element => (
  <ol className='flex items-center gap-1 overflow-x-auto text-xs whitespace-nowrap [scrollbar-width:none]'>
    {steps.map((step, i) => (
      <li
        key={step}
        aria-current={i === at ? 'step' : undefined}
        className='flex flex-1 items-center gap-1.5'
      >
        <span
          className={cn(
            'grid size-4 shrink-0 place-items-center rounded-full border text-[10px]',
            i < at
              ? 'border-[#73bf69] bg-[#73bf69] text-black'
              : i === at
                ? dead
                  ? 'border-[#f2495c] text-[#f2495c]'
                  : 'border-[#ff780a] text-[#ff780a]'
                : 'border-[#4a4d55] text-[#6e7079]'
          )}
        >
          {i < at ? <Check size={10} strokeWidth={3} /> : i === at && dead ? <X size={10} /> : i + 1}
        </span>
        <span className={i <= at ? 'text-[#e6e6f0]' : 'text-[#8e8f9a]'}>{step}</span>
        {i < steps.length - 1 && (
          <span className={cn('h-px min-w-3 flex-1', i < at ? 'bg-[#73bf69]' : 'bg-[#34363d]')} />
        )}
      </li>
    ))}
  </ol>
);

export const Facts = ({ rows }: { rows: [label: ReactNode, value: ReactNode][] }): React.JSX.Element => (
  <dl className='grid grid-cols-1 text-[13px]'>
    {rows.map(([label, value], i) => (
      <div key={i} className='flex justify-between gap-4 border-b border-[#25272d] py-1.5 last:border-0'>
        <dt className='text-[#9fa0ab]'>{label}</dt>
        <dd className='text-right text-[#e6e6f0] tabular-nums'>{value}</dd>
      </div>
    ))}
  </dl>
);
export const numberOf = (text: string): number => Number(text.replace(/[^\d.]/g, '')) || 0;
