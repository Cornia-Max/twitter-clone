import { useState } from 'react';
import { useNow, MINUTE } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { createSlice } from '@/kernel/slice';
import { secrets } from '@/world/settings';
import { updateXSettings, useMe, usePostingBlock, useXSettings } from '../../engine';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { IconButton, XButton } from '../parts/button';
import { sendTime } from '../compose/send-time';

const seen = createSlice('x.notices', () => ({ noKey: false, phone: false }));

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
        {block.until ? ` Posting, liking and following come back on ${sendTime(block.until)}.` : ''}
      </p>
      <button
        type='button'
        className='mt-1 text-(--x-accent) hover:underline'
        onClick={() => navigate('/account/access')}
      >
        See the decision and appeal
      </button>
    </div>
  );
}

/** Whoever has switched everything off is asked once more, where they see what the phone has kept to itself. */
export function PhoneNotice(): React.JSX.Element | null {
  const { push } = useXSettings();
  const closed = seen.use((s) => s.phone);
  const [answered, setAnswered] = useState(false);
  if (closed || answered || Object.values(push).some(Boolean)) return null;
  return (
    <div className='flex items-start gap-3 border-b border-(--x-line) py-3 pr-1.5 pl-4'>
      <div className='min-w-0 flex-1'>
        <h2 className='font-bold'>Turn on notifications</h2>
        <p className='mt-0.5 text-(--x-dim)'>
          Your phone then tells you when somebody replies, follows you or sends you a message.
        </p>
        <XButton
          size='sm'
          className='mt-3'
          onClick={() => {
            setAnswered(true);
            updateXSettings({
              push: { likes: true, reposts: true, replies: true, follows: true, messages: true }
            });
          }}
        >
          Allow notifications
        </XButton>
      </div>
      <IconButton label='Dismiss' className='size-8!' onClick={() => seen.set((s) => void (s.phone = true))}>
        <Icon name='close' size={18} />
      </IconButton>
    </div>
  );
}
