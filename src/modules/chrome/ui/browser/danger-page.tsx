import { useState } from 'react';
import { createSlice } from '@/kernel/slice';
import { isMine } from '@/world/levers/reach';
import { appeal } from '@/world/levers/rules';
import { SimMark } from '@/ui/sim-mark';
import type { Hold } from '@/world/levers';

/** Whoever went on once is let through until the browser is closed. */
const gone = createSlice('chrome_danger', () => ({ past: [] as string[] }), { persist: false });
export const passed = (holdId: string): boolean => gone.get().past.includes(holdId);

/** For whoever runs the site: what is wrong, and another look at it once that is gone. */
function Owner({ hold }: { hold: Hold }): React.JSX.Element {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const last = hold.appeals?.at(-1);
  return (
    <div className='rounded-lg bg-white/12 p-4 text-white'>
      <p className='font-medium'>This is your site</p>
      <p className='mt-1'>
        {hold.rule!.name}: {hold.rule!.what}
      </p>
      {last?.decided && <p className='mt-2'>Last review: {last.decided.text}</p>}
      {last && !last.decided ? (
        <p role='status' className='mt-2'>
          Your request is being reviewed. This takes one to three days.
        </p>
      ) : (
        <>
          <textarea
            aria-label='What you have changed'
            placeholder='What you have changed'
            rows={3}
            value={text}
            onChange={(event) => setText(event.target.value)}
            className='mt-3 block w-full rounded-md bg-white p-3 text-[16px] leading-5 text-[#202124] outline-none placeholder:text-[#5f6368]'
          />
          {problem && (
            <p role='alert' className='mt-2'>
              {problem}
            </p>
          )}
          <button
            onClick={() => {
              const done = appeal(hold.id, text);
              setProblem(done.ok ? null : done.message);
              if (done.ok) setText('');
            }}
            className='mt-3 h-10 rounded-full bg-white px-5 text-sm font-medium text-[#b3261e]'
          >
            Request a review
          </button>
        </>
      )}
    </div>
  );
}

/** Chrome's red page in front of a site Google has put on its list of dangerous ones. */
export function DangerPage({
  hold,
  host,
  onGoOn,
  onBack
}: {
  hold: Hold;
  host: string;
  onGoOn: () => void;
  onBack: () => void;
}): React.JSX.Element {
  const [more, setMore] = useState(false);
  return (
    <div
      data-page-title='Security error'
      className='flex h-full flex-col overflow-y-auto bg-[#d93025] font-sans text-white/85'
    >
      <div className='mx-auto flex w-full max-w-[600px] flex-1 flex-col px-6 pt-16 pb-6 @2xl:flex-none @2xl:px-0 @2xl:pt-[100px]'>
        <svg width='72' height='72' viewBox='0 0 72 72' aria-hidden>
          <path d='M22 4h28l18 18v28L50 68H22L4 50V22z' fill='#fff' />
          <path d='M36 18v24M36 48v6' stroke='#d93025' strokeWidth='6' />
        </svg>
        <h1 className='mt-9 text-[22.5px] leading-7 font-medium text-white @2xl:text-2xl'>Dangerous site</h1>
        <p className='mt-4 text-[14.25px] leading-6 @2xl:text-[15px]'>
          Attackers on the site you tried visiting might trick you into installing software or revealing
          things like your passwords, phone, or credit card numbers. Chrome strongly recommends going back to
          safety.
        </p>
        {more && (
          <div className='mt-4 space-y-4 text-[14.25px] leading-6 @2xl:text-[15px]'>
            <p>
              Google Safe Browsing recently found a problem on{' '}
              <strong className='[overflow-wrap:anywhere]'>{host}</strong>. {hold.said}{' '}
              <SimMark provenance='simulated' />
            </p>
            <p>
              If you understand the risks to your security, you may{' '}
              <button
                className='min-h-11 text-left text-white underline'
                onClick={() => {
                  gone.set((s) => void s.past.push(hold.id));
                  onGoOn();
                }}
              >
                visit this unsafe site
              </button>
              .
            </p>
            {hold.rule && isMine(hold.on) && <Owner hold={hold} />}
          </div>
        )}
        <div className='mt-auto flex flex-col-reverse gap-2 pt-8 @2xl:mt-10 @2xl:flex-row @2xl:justify-between @2xl:pt-0'>
          <button
            aria-expanded={more}
            onClick={() => setMore(!more)}
            className='h-12 rounded-full border border-white/50 px-4 text-sm font-medium text-white @2xl:h-8 @2xl:text-[13px]'
          >
            {more ? 'Hide details' : 'Details'}
          </button>
          <button
            onClick={onBack}
            className='h-12 rounded-full bg-white px-4 text-sm font-medium text-[#b3261e] @2xl:h-8 @2xl:text-[13px]'
          >
            Back to safety
          </button>
        </div>
      </div>
    </div>
  );
}
