import cn from 'clsx';
import { Check } from 'lucide-react';
import { phoneTalks, TAKES } from '@/world/autopilot/calls';
import { FIELD, FOCUS, QUIET } from '../tone';

/** Which calls it takes, and what it calls itself. The same in Autopilot and in the Phone app. */
export function CallSettings(): React.JSX.Element {
  const { takes, name } = phoneTalks.use((s) => ({ takes: s.takes, name: s.name }));
  return (
    <div data-call-settings>
      <div role='radiogroup' aria-label='Calls it takes'>
        {TAKES.map(({ id, label, what }) => (
          <button
            key={id}
            type='button'
            role='radio'
            aria-checked={takes === id}
            onClick={() => phoneTalks.set((s) => void (s.takes = id))}
            className={cn(
              'flex min-h-14 w-full items-center gap-3 px-5 py-2 text-left',
              FOCUS,
              'focus-visible:ring-inset'
            )}
          >
            <span className='min-w-0 flex-1'>
              <span className='block text-[16px] leading-[21px] font-medium'>{label}</span>
              <span className={cn('block text-[14px] leading-[19px]', QUIET)}>{what}</span>
            </span>
            <span
              aria-hidden
              className={cn(
                'grid size-6 shrink-0 place-items-center rounded-full',
                takes === id ? 'bg-(--ap) text-(--ap-on)' : 'border-2 border-[#8b929e]'
              )}
            >
              {takes === id && <Check size={15} strokeWidth={3} />}
            </span>
          </button>
        ))}
      </div>
      <label className='block px-5 pt-2 pb-4'>
        <span className={cn('block pb-1.5 text-[14px] leading-5', QUIET)}>
          What it calls itself on the phone
        </span>
        <input
          value={name}
          maxLength={24}
          autoComplete='off'
          placeholder='Autopilot'
          onChange={(event) => phoneTalks.set((s) => void (s.name = event.target.value))}
          className={FIELD}
        />
      </label>
    </div>
  );
}
