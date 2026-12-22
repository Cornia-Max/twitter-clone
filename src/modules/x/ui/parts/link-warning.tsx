import { openSheet } from '@/os/api';
import { SimMark } from '@/ui/sim-mark';
import type { Hold } from '@/world/levers';

/** X's own page in front of a link it does not want people to follow, with the way on. */
export const warnOfLink = async (url: string, hold: Hold): Promise<boolean> =>
  (await openSheet<boolean>((close) => (
    <div className='px-6 pt-1 pb-6'>
      <h2 className='text-xl leading-6 font-extrabold'>Warning: this link may be unsafe</h2>
      <p className='mt-3 text-[15px] leading-5 break-all'>{url}</p>
      <p className='mt-3 text-[15px] leading-5 opacity-75'>
        The link you are trying to access has been identified by X as being potentially spammy or unsafe.{' '}
        {hold.said} <SimMark provenance='simulated' />
      </p>
      <button
        type='button'
        onClick={() => close(false)}
        className='mt-5 h-11 w-full rounded-full bg-[#0f1419] text-[15px] font-bold text-white dark:bg-[#eff3f4] dark:text-[#0f1419]'
      >
        Back to the previous page
      </button>
      <button
        type='button'
        onClick={() => close(true)}
        className='mt-3 h-11 w-full text-[14px] underline opacity-75'
      >
        Ignore this warning and continue
      </button>
    </div>
  ))) ?? false;
