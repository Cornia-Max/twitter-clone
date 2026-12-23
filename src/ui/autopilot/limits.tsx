import cn from 'clsx';
import { settings } from '@/world/settings';
import { AREAS } from '@/world/autopilot';
import { Amount, AREA_ICON } from './kit';
import { Toggle } from './switch';
import { FIELD, FILL, FOCUS, QUIET } from './tone';
import type { Leave, Limits } from '@/world/autopilot';

const LEAVES: { id: Leave; label: string }[] = [
  { id: 'alone', label: 'Alone' },
  { id: 'ask', label: 'Ask me' },
  { id: 'off', label: 'Mine' }
];
const SHARES = [0.1, 0.2, 1 / 3, 0.5];

/** Everything the player sets. Good values are filled in, so nobody has to touch any of it. */
export function LimitsForm({
  limits,
  onChange,
  aim = true
}: {
  limits: Limits;
  onChange: (change: Partial<Limits>) => void;
  aim?: boolean;
}): React.JSX.Element {
  const { dailyBudgetUsd } = settings.use((s) => ({ dailyBudgetUsd: s.dailyBudgetUsd }));
  return (
    <div className='space-y-5'>
      {aim && (
        <label className='block'>
          <span className='block pb-1.5 text-[16px] font-semibold'>What matters to you</span>
          <textarea
            rows={2}
            maxLength={400}
            value={limits.aim}
            placeholder='Win more customers, stay out of debt'
            onChange={(event) => onChange({ aim: event.target.value })}
            className={cn(FIELD, 'field-sizing-content max-h-40 resize-none')}
          />
        </label>
      )}
      <div>
        <div className='flex items-center gap-3'>
          <h3 className='min-w-0 flex-1 text-[16px] font-semibold'>How much it may spend</h3>
          <span className={cn('text-[14px]', QUIET)}>No limit</span>
          <Toggle on={!!limits.free} label='No limit' onChange={(free) => onChange({ free })} />
        </div>
        {limits.free ? (
          <p className={cn('text-[14px] leading-5', QUIET)}>It may spend everything the accounts hold.</p>
        ) : (
          <>
            <Amount
              label='One decision'
              cents={limits.perDecisionCents}
              onChange={(perDecisionCents) =>
                onChange({
                  perDecisionCents,
                  ...(perDecisionCents > limits.perDayCents && { perDayCents: perDecisionCents })
                })
              }
            />
            <Amount
              label='One day'
              cents={limits.perDayCents}
              onChange={(perDayCents) =>
                onChange({
                  perDayCents,
                  ...(perDayCents < limits.perDecisionCents && { perDecisionCents: perDayCents })
                })
              }
            />
            <Amount
              label='A deal that brings money'
              detail='It says yes up to there'
              cents={limits.perDealCents}
              onChange={(perDealCents) => onChange({ perDealCents })}
            />
          </>
        )}
      </div>
      <div>
        <h3 className='pb-1 text-[16px] font-semibold'>What it decides</h3>
        {AREAS.map(({ id, label, what }) => {
          const Icon = AREA_ICON[id];
          return (
            <div key={id} className='flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5'>
              <Icon size={21} strokeWidth={1.9} className='shrink-0 text-(--ap)' aria-hidden />
              <span className='min-w-[150px] flex-1'>
                <span className='block text-[16px] leading-5 font-medium'>{label}</span>
                <span className={cn('block text-[13.5px] leading-[18px]', QUIET)}>{what}</span>
              </span>
              <span
                role='radiogroup'
                aria-label={label}
                className={cn('ml-[33px] flex rounded-full p-0.5 @md/autopilot:ml-0', FILL)}
              >
                {LEAVES.map((leave) => (
                  <button
                    key={leave.id}
                    type='button'
                    role='radio'
                    aria-checked={limits.areas[id] === leave.id}
                    onClick={() => onChange({ areas: { ...limits.areas, [id]: leave.id } })}
                    className={cn(
                      'h-10 rounded-full px-3.5 text-[14px] font-medium',
                      FOCUS,
                      limits.areas[id] === leave.id && 'bg-(--ap) text-(--ap-on)'
                    )}
                  >
                    {leave.label}
                  </button>
                ))}
              </span>
            </div>
          );
        })}
      </div>
      <div>
        <h3 className='text-[16px] font-semibold'>Its part of the Claude budget</h3>
        <p className={cn('pb-2 text-[13.5px] leading-[18px]', QUIET)}>
          The whole world may use ${dailyBudgetUsd.toFixed(2)} a day. When its part is gone it waits until
          tomorrow.
        </p>
        <div
          role='radiogroup'
          aria-label='Part of the Claude budget'
          className={cn('flex rounded-full p-0.5', FILL)}
        >
          {SHARES.map((share) => (
            <button
              key={share}
              type='button'
              role='radio'
              aria-checked={Math.abs(limits.share - share) < 0.01}
              onClick={() => onChange({ share })}
              className={cn(
                'h-10 flex-1 rounded-full text-[14px] font-medium tabular-nums',
                FOCUS,
                Math.abs(limits.share - share) < 0.01 && 'bg-(--ap) text-(--ap-on)'
              )}
            >
              ${(share * dailyBudgetUsd).toFixed(2)}
            </button>
          ))}
        </div>
      </div>
      <p className={cn('text-[13.5px] leading-[19px]', QUIET)}>
        Unless you let it accept by itself, it always asks you before it sells the company or shares, borrows,
        gives up rights, admits guilt, dismisses somebody, closes an account, deletes for good or deals with
        police and courts.
      </p>
    </div>
  );
}
