import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowUp } from 'lucide-react';
import { SimMark } from '@/ui/sim-mark';
import { writeToSupport } from '../../engine/chat';
import { stripe } from '../../engine/state';
import { TextArea } from '../kit/controls';
import { StripeWordmark } from '../kit/card-mark';
import { dayTime } from '../kit/format';
import { PageHead } from '../kit/layout';
import { useDashboard } from './live';

const TOPICS = [
  'Why is my account under review?',
  'When will I get my payout?',
  'How do I respond to a dispute?',
  'I have a question about my fees'
];

export default function Support(): React.JSX.Element {
  const { merchant } = useDashboard();
  const { support } = stripe.use((s) => ({ support: s.support }));
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => void end.current?.scrollIntoView({ block: 'nearest' }), [support.length]);
  const send = (): void => {
    writeToSupport(text);
    setText('');
  };
  return (
    <>
      <PageHead
        title='Support'
        badge={<SimMark provenance='fictional' verbose />}
        meta={
          <p className='mt-0.5 text-[14px] text-[#596171]'>
            Chat with us about {merchant.name}. We’re here 24/7. You can also write to support@stripe.com.
          </p>
        }
      />
      <div className='flex h-[min(620px,calc(100cqh-190px))] min-h-[380px] max-w-[720px] flex-col overflow-hidden rounded-xl shadow-[0_0_0_1px_#d8dee4]'>
        <div className='flex h-12 shrink-0 items-center border-b border-[#ebeef1] px-4'>
          <StripeWordmark width={46} color='#533afd' />
          <span className='ml-2 text-[14px] font-semibold'>Support chat</span>
        </div>
        <div className='flex-1 space-y-3 overflow-y-auto p-4'>
          {!support.length && (
            <div>
              <p className='mb-3 text-[14px] text-[#596171]'>What can we help you with?</p>
              <div className='flex flex-wrap gap-2'>
                {TOPICS.map((t) => (
                  <button
                    key={t}
                    type='button'
                    onClick={() => writeToSupport(t)}
                    className='rounded-full px-3 py-1.5 text-[13px] font-medium text-[#533afd] shadow-[0_0_0_1px_#d8dee4] hover:bg-[#f7f5fd]'
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}
          {support.map((m, i) => (
            <div key={i} className={cn('max-w-[80%] text-[14px] leading-5', m.from === 'me' && 'ml-auto')}>
              <p
                className={cn(
                  'rounded-xl px-3.5 py-2 whitespace-pre-wrap',
                  m.from === 'me' ? 'bg-[#675dff] text-white' : 'bg-[#f5f6f8]'
                )}
              >
                {m.text}
              </p>
              <p className={cn('mt-1 text-[12px] text-[#6a7383]', m.from === 'me' && 'text-right')}>
                {m.from === 'me' ? 'You' : 'Stripe'} · {dayTime(m.at)}
              </p>
            </div>
          ))}
          {support.at(-1)?.from === 'me' && (
            <p className='text-[13px] text-[#6a7383]'>
              We usually reply within a few minutes. You can leave this page.
            </p>
          )}
          <div ref={end} />
        </div>
        <form
          className='flex items-end gap-2 border-t border-[#ebeef1] p-3'
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <TextArea
            rows={1}
            aria-label='Message'
            placeholder='Write a message…'
            value={text}
            onChange={setText}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey) return;
              e.preventDefault();
              send();
            }}
            className='max-h-32 resize-none! py-2'
          />
          <button
            type='submit'
            aria-label='Send'
            disabled={!text.trim()}
            className='grid size-9 shrink-0 place-items-center rounded-full bg-[#675dff] text-white disabled:opacity-40'
          >
            <ArrowUp size={17} />
          </button>
        </form>
      </div>
    </>
  );
}
