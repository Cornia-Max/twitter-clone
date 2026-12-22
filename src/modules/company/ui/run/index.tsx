import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft } from 'lucide-react';
import { tryService } from '@/kernel/services';
import { CompanyAbout } from '@/ui/run-company/about';
import { CompanyPicker } from '@/ui/run-company/picker';
import { useActor } from '@/world/actors';
import { hostOf } from '@/world/employers';
import { holdings } from '@/world/holdings';
import { getSeat, useSeats } from '@/world/seats';
import { useCompanyColour } from './colour';
import { FOCUS, LookContext, QUIET, SURFACE, useLook } from '../look';
import { Primary, Quiet } from '../parts';
import { openConsole } from './seat-home';
import { Ways } from './ways';
import type { Id } from '@/contracts/common';

type Go = (to: string, options?: { replace?: boolean }) => void;
export const seatPath = (id: Id): string => `/seat/${encodeURIComponent(id)}`;

const PAGE =
  '@container/company flex h-full flex-col bg-(--desk) font-google text-[#15181d] dark:text-[#eceef2]';

function Back({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label='Back'
      onClick={onClick}
      className={cn('grid size-12 shrink-0 place-items-center rounded-full', FOCUS)}
    >
      <ArrowLeft size={22} aria-hidden />
    </button>
  );
}

/** Which one: the wall and the search. */
export function Run({ go, back }: { go: Go; back?: () => void }): React.JSX.Element {
  const look = useLook('');
  useSeats();
  return (
    <LookContext value={look}>
      <div style={look} className={PAGE}>
        <div className='flex h-14 shrink-0 items-center gap-1 px-2'>
          {back ? <Back onClick={back} /> : <span className='w-2' />}
          <Ways at='/run' go={(to) => go(to, { replace: true })} className='mr-2 max-w-[420px] flex-1' />
        </div>
        <div className={cn('no-scrollbar min-h-0 flex-1 overflow-y-auto rounded-t-[32px]', SURFACE)}>
          <div className='mx-auto max-w-[760px] px-5 pt-7 pb-10'>
            <h1 className='text-[28px] leading-8 font-semibold tracking-[-0.025em]'>
              Which one do you want to run?
            </h1>
            <p className={cn('mt-2 mb-5 text-[15px] leading-[21px]', QUIET)}>
              Its board puts you at the top. Your own money and your own company stay as they are.
            </p>
            <CompanyPicker
              onPick={(id) =>
                go(getSeat(id)?.status === 'active' ? seatPath(id) : `/run/${encodeURIComponent(id)}`)
              }
            />
          </div>
        </div>
      </div>
    </LookContext>
  );
}

/** One of them, from public facts, and the button that changes this world. */
export function Offer({ id, go, back }: { id: Id; go: Go; back: () => void }): React.JSX.Element {
  const actor = useActor(id);
  const look = useLook(actor?.name ?? '', useCompanyColour(id));
  const [trouble, setTrouble] = useState('');
  const { held } = holdings.use((s) => ({ held: s.items[id] }));
  const name = actor?.name ?? 'This company';
  return (
    <LookContext value={look}>
      <div style={look} className={cn(PAGE, 'bg-white! dark:bg-[#1a1d23]!')}>
        <div className='flex h-14 shrink-0 items-center px-2'>
          <Back onClick={back} />
        </div>
        <div className='no-scrollbar min-h-0 flex-1 overflow-y-auto'>
          <div className='mx-auto max-w-[620px] px-6 pt-1 pb-6'>
            {actor ? (
              <CompanyAbout key={id} id={id} />
            ) : (
              <p className={QUIET}>Nothing is known about that one.</p>
            )}
          </div>
        </div>
        {actor && (
          <div className='shrink-0 px-5 pt-3 pb-5'>
            <div className='mx-auto max-w-[572px]'>
              {trouble && (
                <p role='alert' className='pb-3 text-[14px] leading-5 text-[#b3261e] dark:text-[#ffb4ab]'>
                  {trouble}
                </p>
              )}
              {held?.control ? (
                <Quiet
                  className='w-full'
                  onClick={() =>
                    held.seat ? go(seatPath(id), { replace: true }) : go('/', { replace: true })
                  }
                >
                  You already run {name}
                </Quiet>
              ) : (
                <Primary
                  className='w-full truncate'
                  onClick={() => {
                    const done = tryService('hq')?.seats.take(id) ?? {
                      ok: false as const,
                      message: 'The console is still loading. Try again in a moment.'
                    };
                    if (done.ok) {
                      go(seatPath(id), { replace: true });
                      // To the desk at once; the badge and the contract stay here for later.
                      openConsole({
                        companyId: id,
                        domain: actor.website ? hostOf(actor.website) : undefined
                      });
                    } else setTrouble(done.message);
                  }}
                >
                  Run {name}
                </Primary>
              )}
            </div>
          </div>
        )}
      </div>
    </LookContext>
  );
}
