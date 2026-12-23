import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { SendHorizontal } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { SimMark } from '@/ui/sim-mark';
import { chats, say } from '../../engine/desk';
import { clockTime, day } from '../../engine/notices';
import { lineOutage, outage } from '../../engine/power';
import { local } from '../../engine/state';
import { Button, Card, Notice } from './look';
import type { Provider } from '../../engine/providers';
import type { PageProps } from './account';

export function SupportPage({ provider }: { provider: Provider }): React.JSX.Element {
  const thread = chats.use((s) => ({ thread: s.threads[provider.id] })).thread;
  const now = useNow(SECOND);
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const count = thread?.messages.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [count]);
  const waiting = thread?.messages.at(-1)?.from === 'player';
  const send = (event: React.FormEvent): void => {
    event.preventDefault();
    say(provider.id, text);
    setText('');
  };
  return (
    <div className='mx-auto grid max-w-[720px] grid-cols-[minmax(0,1fr)] gap-4'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>Chat with us</h1>
      <div className='flex h-[min(560px,70cqh)] min-h-[420px] flex-col rounded-(--card-r) border border-(--line) bg-white'>
        <div className='flex items-center gap-2 border-b border-(--line) px-4 py-3 font-semibold'>
          {provider.short} customer service <SimMark provenance='simulated' />
        </div>
        <div className='flex-1 space-y-3 overflow-y-auto p-4' aria-live='polite'>
          {!count && (
            <p className='text-(--soft)'>
              Ask about a bill, a payment, your meter or an outage. We can see your account. You can also call{' '}
              {provider.phone} or write to {provider.mail}.
            </p>
          )}
          {thread?.messages
            .filter(({ at }) => at <= now)
            .map(({ id, from, text: body, at }) => (
              <div key={id} className={cn('flex flex-col', from === 'player' ? 'items-end' : 'items-start')}>
                <p
                  className={cn(
                    'max-w-[82%] rounded-2xl px-4 py-2 text-[15px] leading-[22px] break-words whitespace-pre-wrap',
                    from === 'player' ? 'rounded-br-sm bg-(--main) text-white' : 'rounded-bl-sm bg-[#eef0f3]'
                  )}
                >
                  {body}
                </p>
                <span className='mt-0.5 text-[12px] leading-4 text-(--soft)'>{clockTime(at)}</span>
              </div>
            ))}
          {waiting && (
            <p className='text-[14px] text-(--soft)'>
              {thread?.waiting
                ? 'All agents are busy. Your message is in the queue.'
                : 'An agent is looking at your account'}
            </p>
          )}
          <div ref={end} />
        </div>
        <form onSubmit={send} className='flex gap-2 border-t border-(--line) p-3'>
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder='Type your message'
            aria-label='Message'
            className='min-w-0 flex-1 rounded-(--btn-r) border border-(--line) px-4 text-[16px] outline-none focus:border-(--main)'
          />
          <Button type='submit' aria-label='Send' disabled={!text.trim()} className='px-4'>
            <SendHorizontal size={18} />
          </Button>
        </form>
      </div>
    </div>
  );
}

export function OutagePage({ account, go }: PageProps): React.JSX.Element {
  const { outages, dwelling } = local.use((s) => s);
  const now = useNow(30 * SECOND);
  const [checked, setChecked] = useState(false);
  const internet = account.kind === 'internet';
  const down = internet ? lineOutage() : outage();
  const past = outages
    .filter(({ endedAt, line }) => endedAt && Boolean(line) === internet)
    .slice(-6)
    .reverse();
  return (
    <div className='mx-auto grid max-w-[640px] grid-cols-[minmax(0,1fr)] gap-5'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>Outages</h1>
      <Card title={dwelling?.address ?? 'Your address'}>
        {down ? (
          <dl className='grid grid-cols-[auto_1fr] gap-x-6 gap-y-1'>
            <dt className='text-(--soft)'>Status</dt>
            <dd className='font-semibold text-[#b00d26]'>
              {down.expectedAt < now ? 'Crew on site, taking longer than expected' : 'Crew assigned'}
            </dd>
            <dt className='text-(--soft)'>Out since</dt>
            <dd>
              {day(down.startedAt)}, {clockTime(down.startedAt)}
            </dd>
            <dt className='text-(--soft)'>Cause</dt>
            <dd>{down.cause}</dd>
            <dt className='text-(--soft)'>Estimated restoration</dt>
            <dd>
              {down.expectedAt < now
                ? 'Being reassessed'
                : `${day(down.expectedAt)}, ${clockTime(down.expectedAt)}`}
            </dd>
          </dl>
        ) : account.status !== 'active' ? (
          <p>Your service is disconnected because of an unpaid balance. There is no outage in your street.</p>
        ) : (
          <>
            <p>No outage is known at this address.</p>
            {checked ? (
              <div className='mt-4'>
                <Notice>
                  We pinged your meter at {clockTime(now)}: it answers and has voltage. If your home is dark,
                  check your breakers, or{' '}
                  <Button tone='link' onClick={() => go('/account/support')}>
                    chat with us
                  </Button>
                  .
                </Notice>
              </div>
            ) : (
              <Button className='mt-5' onClick={() => setChecked(true)}>
                Report an outage
              </Button>
            )}
          </>
        )}
      </Card>
      {past.length > 0 && (
        <Card title='Past outages'>
          <ul className='grid gap-2'>
            {past.map(({ id, startedAt, endedAt, cause }) => (
              <li key={id} className='flex justify-between gap-4 border-b border-(--line) pb-2 last:border-0'>
                <span>
                  {day(startedAt)}, {clockTime(startedAt)}
                  <span className='block text-[14px] text-(--soft)'>{cause}</span>
                </span>
                <span className='font-semibold whitespace-nowrap'>
                  {(((endedAt ?? now) - startedAt) / 3_600_000).toFixed(1)} h
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
