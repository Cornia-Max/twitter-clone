import { Dialog } from '@/ui/dialog';

const PILL =
  'h-14 w-full rounded-full bg-[#d5e3ff] font-roboto text-[14px] font-medium text-[#0b1d36] first:rounded-b-[4px] first:rounded-t-[20px] last:rounded-b-[20px] last:rounded-t-[4px] active:brightness-95 dark:bg-[#284777] dark:text-[#d6e3ff]';

/** Android's own question before an app may see the shared files. */
export function StoragePermission({ onAnswer }: { onAnswer: (granted: boolean) => void }): React.JSX.Element {
  return (
    <Dialog
      open
      onClose={() => onAnswer(false)}
      label='Permission request'
      backdropClassName='bg-black/50'
      className='w-full max-w-[320px] rounded-[28px] bg-[#f3f3fa] px-6 pt-6 pb-6 text-center font-roboto text-[#1a1b20] dark:bg-[#1e1f25] dark:text-[#e2e2e9]'
    >
      <svg viewBox='0 0 24 24' className='mx-auto size-6 fill-[#415f91] dark:fill-[#aac7ff]' aria-hidden>
        <path d='M4 4h6l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 4v10h16V8H4Z' />
      </svg>
      <p className='mt-4 mb-6 text-[18px] leading-6'>
        Allow <b className='font-medium'>Termux</b> to access photos, videos, music, and audio on this device?
      </p>
      <div className='flex flex-col gap-0.5'>
        <button type='button' className={PILL} onClick={() => onAnswer(true)}>
          Allow
        </button>
        <button type='button' className={PILL} onClick={() => onAnswer(false)}>
          Don’t allow
        </button>
      </div>
    </Dialog>
  );
}
