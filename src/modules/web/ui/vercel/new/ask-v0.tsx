import { useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { newChat } from '../../../engine/v0/work';
import { panel } from '../../../engine/v0/state';
import { sendTo } from '../../v0/talk';
import { openAgent } from '../agent';
import { IconButton } from '../kit/controls';
import { V0Mark } from '../kit/marks';
import { Card } from '../kit/surface';

/** From a sentence to a site that is online: v0 takes over with what was typed here. */
export function AskV0({ className }: { className?: string }): React.JSX.Element {
  const [wish, setWish] = useState('');
  const send = (): void => {
    const text = wish.trim();
    const chatId = text ? newChat()?.id : undefined;
    if (chatId) {
      panel.set((s) => void (s.chatId = chatId));
      void sendTo(chatId, { text, pictures: [] }, 'New Project');
      setWish('');
    }
    openAgent();
  };
  return (
    <Card className={className ?? 'p-5 @3xl:p-6'}>
      <h2 className='flex items-center gap-2 font-medium'>
        <V0Mark size={22} /> Build it with v0
      </h2>
      <p className='mt-1 leading-6 text-(--muted)'>
        Say what you need. The AI writes the site, publishes it and connects your domain, sign-up and
        payments.
      </p>
      <form
        className='mt-3 flex items-end gap-2 rounded-lg p-1.5 pl-3 shadow-[0_0_0_1px_var(--edge)] focus-within:shadow-[0_0_0_1px_var(--faint)]'
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <textarea
          value={wish}
          rows={2}
          aria-label='What should v0 build?'
          placeholder='A site for my company with sign-up and a Pro plan for $19 a month…'
          className='min-w-0 flex-1 resize-none bg-transparent py-1 text-base leading-6 outline-none placeholder:text-(--faint) @md:text-sm'
          onChange={(event) => setWish(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            event.preventDefault();
            send();
          }}
        />
        <IconButton label='Ask v0' type='submit' className='bg-(--primary)! text-(--primary-ink)!'>
          <ArrowUp size={16} />
        </IconButton>
      </form>
    </Card>
  );
}
