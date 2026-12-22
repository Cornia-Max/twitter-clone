import { Spinner } from '@/ui/spinner';

/** What Android shows to somebody who unlocks a phone before it has finished starting. */
export const Starting = (): React.JSX.Element => (
  <div
    role='status'
    className='absolute inset-0 grid place-content-center justify-items-center gap-5 bg-black/45 font-google text-white'
  >
    <p className='text-[20px]'>Phone is starting…</p>
    <Spinner size={30} variant='android' label='Starting' />
  </div>
);
