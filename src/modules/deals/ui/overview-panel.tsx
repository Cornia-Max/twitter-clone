import { useEffect, useState } from 'react';
import cn from 'clsx';
import { ArrowUp, Sparkle, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { BrainError } from '@/brain';
import { Markdown } from '@/ui/markdown';
import { Spinner } from '@/ui/spinner';
import { ask, summarize } from '../engine/overview';
import { deals } from '../engine/state';
import { INPUT } from './parts';
import type { Agreement } from '@/contracts/agreements';

function Helpful(): React.JSX.Element {
  const [vote, setVote] = useState<'up' | 'down' | null>(null);
  return (
    <div className='flex items-center justify-between py-3 text-[14px]'>
      {vote ? 'Thank you for your feedback.' : 'Was this helpful?'}
      <span className='flex gap-1'>
        {(['up', 'down'] as const).map((side) => (
          <button
            key={side}
            type='button'
            aria-label={side === 'up' ? 'Yes' : 'No'}
            aria-pressed={vote === side}
            onClick={() => setVote(vote === side ? null : side)}
            className={cn('rounded-[4px] p-2 hover:bg-[#1300320d]', vote === side && 'bg-[#4c00ff1f]')}
          >
            {side === 'up' ? <ThumbsUp size={18} /> : <ThumbsDown size={18} />}
          </button>
        ))}
      </span>
    </div>
  );
}

const BODY = 'text-[14px] leading-[21px] [&_ul]:pl-5';

/** "Agreement overview": a summary and answers about the document that is open. */
export function OverviewPanel({
  agreement,
  onClose
}: {
  agreement: Agreement;
  onClose: () => void;
}): React.JSX.Element {
  const { overview } = deals.use((s) => ({ overview: s.overviews[agreement.id] }));
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const missing = !overview?.summary;

  const explain = (error: unknown): void =>
    setProblem(error instanceof BrainError ? error.message : 'Something went wrong. Try again.');

  useEffect(() => {
    if (missing) summarize(agreement).catch(explain);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per document and retry
  }, [agreement.id, attempt]);

  const send = async (): Promise<void> => {
    const text = question.trim();
    if (!text || asking) return;
    setAsking(text);
    setQuestion('');
    setProblem(null);
    try {
      await ask(agreement, text);
    } catch (error) {
      setQuestion(text);
      explain(error);
    }
    setAsking(null);
  };

  return (
    <aside aria-label='Agreement overview' className='flex h-full min-h-0 flex-col bg-white'>
      <header className='relative border-b border-[#19182326] px-5 pt-5 pb-4'>
        <span className='inline-flex items-center gap-1.5 rounded-full bg-[#f3f0ff] px-3 py-1 text-[12px] font-medium'>
          <Sparkle size={14} className='text-[#a100c2]' />
          AI-Assisted
        </span>
        <h2 className='mt-1.5 text-[20px] leading-7'>Agreement overview</h2>
        <p className='text-[11px] leading-4'>
          Get a summary and ask questions about your document&apos;s contents.
        </p>
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className='absolute top-4 right-3 rounded p-2 hover:bg-[#1300320d]'
        >
          <X size={20} />
        </button>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-5'>
        {missing ? (
          problem && !asking ? (
            <div className='py-6 text-[14px]'>
              <p>{problem}</p>
              <button
                type='button'
                className='mt-2 font-medium text-[#4100ca] hover:underline'
                onClick={() => {
                  setProblem(null);
                  setAttempt(attempt + 1);
                }}
              >
                Try again
              </button>
            </div>
          ) : (
            <p className='flex items-center gap-3 py-6 text-[14px]'>
              <Spinner size={18} color='#4c00ff' /> Reading the document
            </p>
          )
        ) : (
          <div className='border-b border-[#19182326] pt-4'>
            <Markdown text={overview.summary} className={BODY} />
            <Helpful />
          </div>
        )}
        {overview?.answers.map(({ q, a }, i) => (
          <div key={i} className='border-b border-[#19182326] pt-4 last:border-0'>
            <h3 className='mb-1.5 text-[18px] leading-6'>{q}</h3>
            <Markdown text={a} className={BODY} />
            <Helpful />
          </div>
        ))}
        {asking && (
          <div className='py-4'>
            <h3 className='mb-2 text-[18px] leading-6'>{asking}</h3>
            <Spinner size={18} color='#4c00ff' />
          </div>
        )}
        {problem && !missing && <p className='py-3 text-[13px] text-[#c70547]'>{problem}</p>}
      </div>
      <form
        className='px-5 pt-3 pb-4'
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          value={question}
          onChange={({ target }) => setQuestion(target.value)}
          placeholder='Ask a question about this document'
          aria-label='Ask a question about this document'
          className={cn(INPUT, 'h-10 text-[15px]!')}
        />
        <div className='mt-2 flex items-center justify-between gap-3'>
          <span className='text-[11px] leading-4 text-[#130032b3]'>
            Responses are generated with AI and are not legal advice.
          </span>
          <button
            type='submit'
            aria-label='Ask'
            disabled={!question.trim() || !!asking}
            className='grid size-9 shrink-0 place-items-center rounded-[4px] bg-[#260559] text-white disabled:opacity-40'
          >
            <ArrowUp size={20} />
          </button>
        </div>
      </form>
    </aside>
  );
}
