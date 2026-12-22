import cn from 'clsx';
import { HOUR, useNow } from '@/kernel/clock';
import { share } from '@/os/api';
import { clocks, elapsed, stopwatch, stopwatchText } from '../../engine/clock/clocks';
import { Icon, TAP } from '../kit';

export function StopwatchPage(): React.JSX.Element {
  const { stopwatch: watch } = clocks.use();
  const running = watch.since !== null;
  const now = useNow(running ? 33 : HOUR);
  const time = elapsed(watch, now);
  const [main, rest] = stopwatchText(time);
  const { laps } = watch;
  // Laps are the running total, the newest first.
  const lengths = laps.map((at, i) => at - (laps[i + 1] ?? 0));
  const [best, worst] = lengths.length > 2 ? [Math.min(...lengths), Math.max(...lengths)] : [];
  const cards = laps.length
    ? [
        { n: laps.length + 1, length: time - laps[0], total: time },
        ...laps.map((total, i) => ({ n: laps.length - i, length: lengths[i], total }))
      ]
    : [];
  const button = 'w-full text-lg font-medium';
  return (
    <div className='flex min-h-full flex-col px-4 pb-4'>
      <p
        role='timer'
        className='flex items-baseline justify-center pt-10 pb-8 text-[clamp(56px,20cqw,92px)] leading-none font-medium tracking-[-0.045em] tabular-nums'
      >
        {main}
        <span>.{rest}</span>
      </p>
      {!!cards.length && (
        <ul className='-mx-4 flex shrink-0 gap-2 overflow-x-auto px-4 pb-6 [scrollbar-width:none]'>
          {cards.map(({ n, length, total }) => (
            <li
              key={n}
              className={cn(
                'w-26 shrink-0 rounded-2xl border border-(--line) py-3 text-center text-sm tabular-nums',
                n <= laps.length && length === best && 'border-(--primary) text-(--primary)',
                n <= laps.length && length === worst && 'text-[#C4322C] dark:text-(--stop)'
              )}
            >
              <span className='block text-(--sub)'>{String(n).padStart(2, '0')}</span>
              <span className='mt-1 block font-medium'>{stopwatchText(length).join('.')}</span>
              <span className='mt-1 block text-(--sub)'>{stopwatchText(total).join('.')}</span>
            </li>
          ))}
        </ul>
      )}
      <div className='mx-auto mt-auto mb-auto w-full max-w-[34rem] space-y-0.5 pt-6'>
        <button
          type='button'
          onClick={stopwatch.toggle}
          className={cn(
            button,
            'h-32 rounded-[22px]',
            running ? 'bg-(--stop) text-[#410002]' : 'bg-(--pink) text-(--pink-ink)',
            TAP
          )}
        >
          {running ? 'Stop' : time ? 'Resume' : 'Start'}
        </button>
        <button
          type='button'
          disabled={!time}
          onClick={stopwatch.reset}
          className={cn(button, 'h-22 rounded-full bg-(--button)', TAP)}
        >
          Reset
        </button>
        {running || !laps.length ? (
          <button
            type='button'
            disabled={!running || laps.length >= 99}
            onClick={stopwatch.lap}
            className={cn(button, 'h-22 rounded-full bg-(--button)', TAP)}
          >
            Lap
          </button>
        ) : (
          <button
            type='button'
            onClick={() =>
              void share({
                title: 'Stopwatch',
                text: [
                  `Time: ${[main, rest].join('.')}`,
                  ...laps
                    .map(
                      (total, i) =>
                        `Lap ${laps.length - i}: ${stopwatchText(lengths[i]).join('.')} (${stopwatchText(total).join('.')})`
                    )
                    .reverse()
                ].join('\n')
              })
            }
            className={cn(
              button,
              'flex h-22 items-center justify-center gap-2 rounded-full bg-(--button)',
              TAP
            )}
          >
            <Icon name='share' size={20} /> Share
          </button>
        )}
      </div>
    </div>
  );
}
