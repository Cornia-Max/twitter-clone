import { brainAvailable } from '@/brain';
import { openApp } from '@/os/api';
import { MoveCard } from '@/ui/run-company/move';
import { Spinner } from '@/ui/spinner';
import { retry } from '../engine';
import { Button, QUIET, useConsole } from './kit';
import { Ways } from './sections/ways';

/** The first minutes: IT and finance get the owner's files together. What works without them is there already. */
export function Opening(): React.JSX.Element {
  const { firm } = useConsole();
  const able = brainAvailable('react');
  return (
    <div className='mx-auto max-w-[560px] px-4 pt-6 pb-10'>
      <MoveCard companyId={firm.id} className='mb-4' />
      <div className='mb-5 flex items-start gap-3'>
        {able && <Spinner size={20} className='mt-0.5 shrink-0' />}
        <div className='min-w-0'>
          <h1 className='text-[16px] leading-[21px] font-semibold'>
            {able ? 'Your people are on their way' : 'Your files are not ready yet'}
          </h1>
          <p className={`mt-1 text-[14px] leading-5 text-pretty ${QUIET}`}>
            {able
              ? 'Staff, books and numbers are being put together. It takes a minute or two.'
              : 'The people of a company are played by Claude. Connect it in Settings and they start by themselves.'}
          </p>
          <div className='mt-3 flex'>
            {able ? (
              <Button onClick={() => retry(firm.id)}>Ask again</Button>
            ) : (
              <Button onClick={() => openApp('settings', '/claude')}>Open Settings</Button>
            )}
          </div>
        </div>
      </div>
      <Ways />
    </div>
  );
}
