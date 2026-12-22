import { brainAvailable } from '@/brain';
import { openApp } from '@/os/api';
import { Spinner } from '@/ui/spinner';
import { retry } from '../engine';
import { Button, QUIET, useConsole } from './kit';

/** The first minutes: IT and finance get the owner's files together. */
export function Opening(): React.JSX.Element {
  const { firm } = useConsole();
  const able = brainAvailable('react');
  return (
    <div className='mx-auto max-w-[440px] px-5 pt-16 text-center'>
      {able && <Spinner size={22} className='mx-auto mb-4' />}
      <h1 className='text-[16px] font-semibold'>
        {able ? `${firm.name} is getting your files together` : 'Your files are not ready yet'}
      </h1>
      <p className={`mt-1.5 text-pretty ${QUIET}`}>
        {able
          ? 'Public numbers, books, and who works here. It takes a minute or two. You get a mail from IT when everything is in place.'
          : 'The people of a company are played by Claude. Connect it in Settings and they start by themselves.'}
      </p>
      <div className='mt-4 flex justify-center'>
        {able ? (
          <Button onClick={() => retry(firm.id)}>Ask again</Button>
        ) : (
          <Button onClick={() => openApp('settings', '/claude')}>Open Settings</Button>
        )}
      </div>
    </div>
  );
}
