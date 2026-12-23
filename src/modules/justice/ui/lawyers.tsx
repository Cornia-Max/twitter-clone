import { useState } from 'react';
import cn from 'clsx';
import { Phone, Scale } from 'lucide-react';
import { MINUTE, SECOND, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { Dialog } from '@/ui/dialog';
import { PayWith } from '@/ui/pay-with';
import { getActor } from '@/world/actors';
import { usd } from '@/world/money';
import { bring, counselOf, sitAndWait } from '../engine/custody';
import { justice } from '../engine/state';
import type { Defender } from '@/contracts/law';
import type { PaySource } from '@/contracts/money';
import type { Visit } from '@/contracts/outside';

const SOFT = 'text-[#5e6166] dark:text-[#a6adb6]';
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-[#007b8b]';
const PRIMARY = cn(
  'flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#007b8b] px-5 text-[14.5px] font-medium text-white disabled:opacity-45',
  FOCUS
);

function Choice({
  lawyer,
  open,
  onOpen,
  onHired,
  visit
}: {
  lawyer: Defender;
  open: boolean;
  onOpen: () => void;
  onHired: () => void;
  visit: Visit;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [problem, setProblem] = useState('');
  const free = !lawyer.hourlyCents;
  const call = (): void => {
    const hired = tryService('law')?.retain?.(lawyer.id, {
      source,
      about: `Arrest: ${justice.get().custody?.reason ?? 'questions by the police'}`,
      ...(justice.get().custody?.caseId && { caseId: justice.get().custody?.caseId })
    });
    if (!hired?.ok) return setProblem(hired?.message ?? 'Nobody answers.');
    bring(lawyer.id, visit.place, lawyer.comesIn);
    onHired();
  };
  return (
    <li className='border-t border-[#e3e5e8] first:border-t-0 dark:border-[#333b44]'>
      <button
        type='button'
        aria-expanded={open}
        onClick={onOpen}
        className={cn('flex w-full items-start gap-4 py-3.5 text-left', FOCUS)}
      >
        <span className='min-w-0 flex-1'>
          <span className='block text-[16px] font-medium'>{lawyer.name}</span>
          <span className={cn('block text-[13.5px]', SOFT)}>
            {lawyer.title}, {lawyer.firm}
          </span>
        </span>
        <span className='shrink-0 text-right'>
          <span className='block text-[16px] font-medium tabular-nums'>
            {free ? 'Free' : `${usd(lawyer.hourlyCents)}/h`}
          </span>
          <span className={cn('block text-[13px]', SOFT)}>
            here in {Math.max(1, Math.round(lawyer.comesIn / MINUTE))} min
          </span>
        </span>
      </button>
      {open && (
        <div className='pb-4'>
          <p className='text-[14.5px] leading-snug'>{lawyer.known}</p>
          <p className={cn('mt-1.5 text-[13.5px]', SOFT)}>
            {lawyer.years} years in practice. Of ten cases like this, {lawyer.good} ended better than they
            looked.
          </p>
          {!free && (
            <PayWith
              variant='select'
              autoSelect
              value={source}
              className='mt-3'
              label={`Retainer ${usd(lawyer.retainerCents)}, paid now`}
              onChange={(next) => {
                setSource(next);
                setProblem('');
              }}
            />
          )}
          {problem && (
            <p role='alert' className='mt-2 text-[13.5px] text-[#c5221f] dark:text-[#f28b82]'>
              {problem}
            </p>
          )}
          <button
            type='button'
            className={cn(PRIMARY, 'mt-3 w-full')}
            disabled={!free && !source}
            onClick={call}
          >
            <Phone size={17} /> {free ? 'Call' : `Pay ${usd(lawyer.retainerCents)} and call`}
          </button>
        </div>
      )}
    </li>
  );
}

/** The list on the wall of the station, and what one may do from there: ring one of them. */
export default function StationPanel({ visit }: { visit: Visit }): React.JSX.Element | null {
  useNow(5 * SECOND);
  const custody = justice.use((s) => s.custody);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState('');
  if (!custody || custody.where === 'prison' || (custody.outcome && custody.where !== 'cell')) return null;
  const mine = counselOf(custody);
  const coming = custody.coming && getActor(custody.coming.lawyerId)?.name;
  return (
    <div className='mb-2.5 px-4'>
      <button
        type='button'
        onClick={() => (coming ? sitAndWait() : setOpen(true))}
        className={cn(
          'flex min-h-11 w-full items-center gap-2.5 rounded-full bg-[#d2f7ff] px-4 text-left text-[14px] font-medium text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]',
          FOCUS
        )}
      >
        <Scale size={17} className='shrink-0' />
        <span className='min-w-0 flex-1 truncate'>
          {coming
            ? `${coming} is on the way. Sit down and wait`
            : mine
              ? `${mine.name} speaks for you`
              : 'Call a lawyer'}
        </span>
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        label='Lawyers'
        placement='sheet'
        className='max-h-[80%] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white p-6 pb-8 font-google text-[#1f1f1f] dark:bg-[#1b2127] dark:text-[#e3e6ea]'
      >
        <h2 className='text-[21px] font-medium'>Lawyers you can ring from here</h2>
        <ul className='mt-3'>
          {(open ? (tryService('law')?.defenders?.() ?? []) : []).map((lawyer) => (
            <Choice
              key={lawyer.id}
              lawyer={lawyer}
              visit={visit}
              open={chosen === lawyer.id}
              onOpen={() => setChosen((was) => (was === lawyer.id ? '' : lawyer.id))}
              onHired={() => setOpen(false)}
            />
          ))}
        </ul>
      </Dialog>
    </div>
  );
}
