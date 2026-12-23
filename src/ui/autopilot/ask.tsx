import { useState } from 'react';
import cn from 'clsx';
import { answerAsk, answerFreely, letDecide } from '@/world/autopilot';
import { inHomeTime } from '@/world/brief';
import { Button, money, openPlace, TextButton } from './kit';
import { FIELD, FILL, QUIET } from './tone';
import type { Ask } from '@/world/autopilot';

/** A question to the player: what happened, what it would do and why, and until when it matters. */
export function AskCard({ ask }: { ask: Ask }): React.JSX.Element {
  const [own, setOwn] = useState<string | null>(null);
  return (
    <article data-ask={ask.id} className='px-5 py-3.5'>
      <div className='flex items-start justify-between gap-3'>
        <h3 className='min-w-0 text-[17px] leading-[22px] font-semibold [overflow-wrap:anywhere]'>
          {ask.title}
        </h3>
        <TextButton onClick={() => openPlace(ask)}>Open</TextButton>
      </div>
      {ask.what && (
        <blockquote
          className={cn(
            'mt-2 rounded-[16px] px-3.5 py-2.5 text-[14.5px] leading-5 [overflow-wrap:anywhere]',
            FILL
          )}
        >
          <p className='line-clamp-6'>{ask.what}</p>
        </blockquote>
      )}
      <p className='pt-2.5 text-[15.5px] leading-[22px]'>
        <b className='font-semibold'>
          I would: {ask.choices[0].label}
          {ask.cents > 0 && !ask.choices[0].label.includes('$') && ` (${money(ask.cents)})`}.
        </b>{' '}
        {ask.why}
      </p>
      <p className={cn('pt-1 text-[14px] leading-5', QUIET)}>
        {ask.because} Decide by{' '}
        {inHomeTime(ask.dueAt, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}. After that{' '}
        {ask.careful
          ? `it does this: ${ask.choices.find(({ id }) => id === ask.careful)?.label}.`
          : 'nothing is done.'}
      </p>
      <div className='flex flex-wrap gap-2 pt-3'>
        {ask.choices.map(({ id, label }, i) => (
          <Button
            key={id}
            tone={i ? 'soft' : 'strong'}
            className='grow'
            onClick={() => void answerAsk(ask.id, id)}
          >
            {label}
          </Button>
        ))}
        <Button className='grow' onClick={() => letDecide(ask.id)}>
          Let Autopilot decide
        </Button>
        {own === null && (
          <Button className='grow' onClick={() => setOwn('')}>
            Something else
          </Button>
        )}
      </div>
      {own !== null && (
        <form
          className='grid gap-2 pt-2.5'
          onSubmit={(event) => {
            event.preventDefault();
            answerFreely(ask.id, own);
          }}
        >
          <textarea
            autoFocus
            rows={2}
            maxLength={400}
            value={own}
            aria-label='What it should do'
            placeholder='Offer them $200 instead'
            onChange={(event) => setOwn(event.target.value)}
            className={cn(FIELD, 'field-sizing-content max-h-40 resize-none')}
          />
          <Button type='submit' tone='strong' disabled={!own.trim()}>
            Do it like that
          </Button>
        </form>
      )}
    </article>
  );
}
