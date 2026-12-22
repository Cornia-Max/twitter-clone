import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Check, CircleDashed, Clock, Smartphone } from 'lucide-react';
import { completeInstall, isInstalled, openApp } from '@/os/api';
import { useMetrics } from '@/os/shell/metrics';
import { Spinner } from '@/ui/spinner';
import { getActor } from '@/world/actors';
import { hostOf } from '@/world/employers';
import { Frame } from '../frame';
import { completeSetup, jobs } from '../provision';
import { setup } from '../state';

type State = 'waiting' | 'running' | 'done' | 'later';

/** Sets the phone up for real, one job after another, and shows exactly that. */
export function Ready({ onDone }: { onDone: () => void }): React.JSX.Element {
  const [list] = useState(jobs);
  // Setup forgets its answers when it is over.
  const [seat] = useState(() => (setup.get().role === 'head' ? setup.get().companyId : null));
  const [domain] = useState(() => (seat ? hostOf(getActor(seat)?.website ?? '') || undefined : undefined));
  const { handheld } = useMetrics();
  const [states, setStates] = useState<Record<string, State>>({});
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const mark = (id: string, state: State): void => setStates((s) => ({ ...s, [id]: state }));
    void (async () => {
      for (const job of list) {
        mark(job.id, 'running');
        // A frame to paint in, so quick jobs are seen too.
        await new Promise((resolve) => setTimeout(resolve, 60));
        let fine = false;
        try {
          fine = await job.run();
        } catch (error) {
          console.error(`[setup] ${job.id} failed`, error);
        }
        mark(job.id, fine ? 'done' : 'later');
      }
    })();
  }, [list]);

  const finished = list.filter((job) => ['done', 'later'].includes(states[job.id])).length;
  const over = finished === list.length;
  const later = over && list.some((job) => states[job.id] === 'later');
  return (
    <Frame
      icon={<Smartphone size={36} strokeWidth={1.75} />}
      title={over ? 'Your phone is ready' : 'Getting your phone ready'}
      lead={
        over
          ? `${seat ? 'It opens at your desk.' : 'It opens on X.'} ${handheld ? 'Tap the line at the bottom, or swipe it up,' : 'Swipe up from the bottom edge, or press Home beside the phone,'} to reach everything else.`
          : 'This takes a few seconds.'
      }
      primary={{ label: 'Start', disabled: !over }}
      onSubmit={() =>
        void completeSetup().then(() => {
          onDone();
          // Straight to the desk: the Company app has the badge and the contract for later.
          if (seat) {
            if (!isInstalled('admin')) completeInstall('admin');
            openApp('admin', `/${encodeURIComponent(domain ?? seat)}`);
          }
        })
      }
    >
      <div
        role='progressbar'
        aria-label='Getting your phone ready'
        aria-valuemin={0}
        aria-valuemax={list.length}
        aria-valuenow={finished}
        className='h-2 overflow-hidden rounded-full bg-(--m-tonal)'
      >
        <div
          className='h-full rounded-full bg-(--m-accent) transition-[width] duration-500 ease-out'
          style={{ width: `${Math.max(3, (finished / list.length) * 100)}%` }}
        />
      </div>
      <ul className='mt-6 flex flex-col gap-0.5'>
        {list.map(({ id, label }) => {
          const state = states[id] ?? 'waiting';
          return (
            <li
              key={id}
              className={cn(
                'flex min-h-14 items-center gap-4 rounded-[4px] bg-(--m-card) px-4 text-[15px] transition-opacity first:rounded-t-[20px] last:rounded-b-[20px]',
                state === 'waiting' && 'opacity-55'
              )}
            >
              <span className='grid h-6 w-6 shrink-0 place-items-center text-(--m-accent)'>
                {state === 'done' ? (
                  <Check size={22} strokeWidth={2.5} aria-label='Done' />
                ) : state === 'later' ? (
                  <Clock size={20} aria-label='Later' />
                ) : state === 'running' ? (
                  <Spinner size={20} variant='android' label='In progress' />
                ) : (
                  <CircleDashed size={20} aria-label='Waiting' />
                )}
              </span>
              <span className='flex-1'>{label}</span>
              {state === 'later' && <span className='text-[13px] text-(--m-sub)'>Later</span>}
            </li>
          );
        })}
      </ul>
      {later && (
        <p className='mt-4 px-1 text-[14px] leading-5 text-(--m-sub)'>
          Some of the outside world could not be reached. The phone keeps trying by itself.
        </p>
      )}
    </Frame>
  );
}
