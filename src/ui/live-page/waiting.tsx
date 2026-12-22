import { useEffect, useState } from 'react';
import { BrainError } from '@/brain';

/** What a browser says in its corner while a slow server thinks. */
export function Waiting({ host }: { host: string }): React.JSX.Element {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), 400);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className='relative h-full bg-white dark:bg-[#1f1f1f]' role='status'>
      {shown && (
        <span className='absolute bottom-0 left-0 rounded-tr-md border-t border-r border-black/10 bg-[#f1f3f4] px-2 py-1 text-xs text-[#474747] dark:border-white/10 dark:bg-[#2d2e31] dark:text-[#c7c7c7]'>
          Waiting for {host}…
        </span>
      )}
    </div>
  );
}

/** The site exists, but nobody can write its pages right now. */
export function Unreachable({
  host,
  error,
  onRetry
}: {
  host: string;
  error: unknown;
  onRetry: () => void;
}): React.JSX.Element {
  const known = error instanceof BrainError;
  return (
    <div className='h-full overflow-y-auto bg-white px-6 pt-[14cqh] text-[15px] leading-6 text-[#474747] dark:bg-[#1f1f1f] dark:text-[#c7c7c7]'>
      <div className='mx-auto max-w-[600px]'>
        <h1 className='mb-4 text-2xl font-medium text-[#1f1f1f] dark:text-[#e3e3e3]'>
          This site can’t be reached
        </h1>
        <p>
          <strong className='font-semibold'>{host}</strong> did not send any data.
        </p>
        {known && <p className='mt-3'>{error.message}</p>}
        <p className='mt-4 text-xs'>
          {known && error.problem === 'network' ? 'ERR_INTERNET_DISCONNECTED' : 'ERR_EMPTY_RESPONSE'}
        </p>
        <button
          type='button'
          onClick={onRetry}
          className='mt-8 h-9 rounded-full bg-[#0b57d0] px-6 text-sm font-medium text-white hover:bg-[#0842a0] dark:bg-[#a8c7fa] dark:text-[#062e6f]'
        >
          Reload
        </button>
      </div>
    </div>
  );
}
