import { useState } from 'react';
import cn from 'clsx';
import { AREAS, limitsFor, pilotOf, startPilot, usePilot } from '@/world/autopilot';
import { brainAvailable } from '@/brain';
import { openApp } from '@/os/api';
import { Button, money } from './kit';
import { LimitsForm } from './limits';
import { CARD, QUIET } from './tone';
import type { Limits } from '@/world/autopilot';

/** Before it works: one button, and what it will do. Everything is filled in, and the limits are folded away. */
export function Start({ companyId, name }: { companyId: string; name: string }): React.JSX.Element {
  const [limits, setLimits] = useState<Limits>(() => limitsFor(companyId));
  const [open, setOpen] = useState(false);
  const change = (patch: Partial<Limits>): void => setLimits((l) => ({ ...l, ...patch }));
  const alone = AREAS.filter(({ id }) => limits.areas[id] === 'alone').length;
  const claude = brainAvailable('react');
  const accept = !!usePilot(companyId)?.accept;
  return (
    <section className={cn('mx-3 px-5 pt-5 pb-6', CARD)}>
      <Button
        tone='strong'
        className='min-h-14 w-full text-[17px]'
        onClick={() => startPilot(companyId, name, { ...limits, accept: pilotOf(companyId)?.accept })}
      >
        Turn on
      </Button>
      <p className='pt-4 text-[16px] leading-[23px]'>
        It answers and decides {alone === AREAS.length ? 'everything' : `${alone} of ${AREAS.length} things`}{' '}
        by itself
        {limits.free ? (
          ', with no limit for money'
        ) : (
          <>
            , spends up to <b className='font-semibold'>{money(limits.perDecisionCents)}</b> on one thing and{' '}
            <b className='font-semibold'>{money(limits.perDayCents)}</b> a day
          </>
        )}
        .{!accept && ' What would sell, borrow, dismiss or go to court stays with you.'}
      </p>
      <Button className='mt-4 w-full' aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Done' : 'Limits'}
      </Button>
      {!claude && (
        <p className={cn('pt-4 text-[14px] leading-5', QUIET)}>
          It thinks with Claude, and Claude is not available right now.{' '}
          <button
            type='button'
            className='font-semibold text-(--ap)'
            onClick={() => openApp('settings', '/claude')}
          >
            Look at the key and the budget
          </button>
        </p>
      )}
      {open && (
        <div className='pt-6'>
          <LimitsForm limits={limits} onChange={change} />
        </div>
      )}
    </section>
  );
}
