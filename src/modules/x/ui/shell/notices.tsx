import { useNow, MINUTE } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { createSlice } from '@/kernel/slice';
import { secrets } from '@/world/settings';
import { useMe, usePostingBlock } from '../../engine';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { IconButton } from '../parts/button';
import { sendTime } from '../compose/send-time';

const seen = createSlice('x.notices', () => ({ noKey: false }));

/** Without a key the network is real but quiet: said once, in one line, and never again after closing it. */
export function KeyNotice(): React.JSX.Element | null {
  const missing = !secrets.use((s) => s.anthropicKey);
  const closed = seen.use((s) => s.noKey);
  if (!missing || closed) return null;
  return (
    <div className='flex items-center gap-3 border-b border-(--x-line) bg-(--x-accent-soft) py-1.5 pr-1.5 pl-4 text-[13px] leading-4'>
      <p className='min-w-0 flex-1'>
        These are real posts from X. Nobody can answer you until Claude is connected.{' '}
        <button
          type='button'
          className='font-bold text-(--x-accent) hover:underline'
          onClick={() => openApp('settings', '/claude')}
        >
          Add your key
        </button>
      </p>
      <IconButton label='Dismiss' className='size-7!' onClick={() => seen.set((s) => void (s.noKey = true))}>
        <Icon name='close' size={16} />
      </IconButton>
    </div>
  );
}

/** Suspended or locked: what happened, until when, and where to appeal. */
export function AccountNotice(): React.JSX.Element | null {
  const me = useMe();
  const block = usePostingBlock();
  const { navigate } = useNav();
  useNow(MINUTE);
  if (!me || !block) return null;
  return (
    <div className='border-b border-(--x-line) px-4 py-3' role='status'>
      <h2 className='flex items-center gap-2 font-bold'>
        <Icon name='lock' size={18} />
        {block.permanent ? 'Your account is suspended' : 'Your account has been locked'}
      </h2>
      <p className='mt-1 text-(--x-dim)'>
        {block.message}
        {block.until
          ? ` You can still browse X. Posting, liking and following come back on ${sendTime(block.until)}.`
          : ''}
      </p>
      <button
        type='button'
        className='mt-1 text-(--x-accent) hover:underline'
        onClick={() => navigate(to.notifications)}
      >
        See the decision and appeal
      </button>
    </div>
  );
}
