import { useState } from 'react';
import cn from 'clsx';
import { AREAS, goodLimits, pilotOf, startPilot } from '@/world/autopilot';
import { brainAvailable } from '@/brain';
import { openApp } from '@/os/api';
import { Button, money } from './kit';
import { LimitsForm } from './limits';
import { CARD, FIELD, QUIET } from './tone';
import type { Limits } from '@/world/autopilot';

/** Before it works: one sentence, two sums, Start. Everything else is filled in and folded away. */
export function Start({
  companyId,
  name,
  cashCents
}: {
  companyId: string;
  name: string;
  cashCents: number;
}): React.JSX.Element {
  const known = pilotOf(companyId);
  const [limits, setLimits] = useState<Limits>(() => {
    if (!known) return goodLimits(cashCents);
    const { aim, perDecisionCents, perDayCents, perDealCents, areas, share } = known;
    return { aim, perDecisionCents, perDayCents, perDealCents, areas, share };
  });
  const [open, setOpen] = useState(false);
  const change = (patch: Partial<Limits>): void => setLimits((l) => ({ ...l, ...patch }));
  const alone = AREAS.filter(({ id }) => limits.areas[id] === 'alone').length;
  const claude = brainAvailable('react');
  return (
    <section className={cn('mx-3 px-5 pt-5 pb-6', CARD)}>
      <label className='block'>
        <span className='block pb-2 text-[17px] font-semibold'>What matters to you</span>
        <textarea
          rows={2}
          maxLength={400}
          value={limits.aim}
          placeholder='Win more customers, stay out of debt'
          onChange={(event) => change({ aim: event.target.value })}
          className={cn(FIELD, 'field-sizing-content max-h-40 resize-none')}
        />
      </label>
      <p className='pt-4 text-[16px] leading-[23px]'>
        It may spend up to <b className='font-semibold'>{money(limits.perDecisionCents)}</b> on one thing and{' '}
        <b className='font-semibold'>{money(limits.perDayCents)}</b> a day, and decides{' '}
        {alone === AREAS.length ? 'everything daily' : `${alone} of ${AREAS.length} things`} alone. Bigger
        things come to you as a question.
      </p>
      <Button tone='strong' className='mt-5 w-full' onClick={() => startPilot(companyId, name, limits)}>
        Start
      </Button>
      <Button className='mt-2.5 w-full' aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Done' : 'Change the limits'}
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
          <LimitsForm limits={limits} onChange={change} aim={false} />
        </div>
      )}
    </section>
  );
}
