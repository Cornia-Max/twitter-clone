import cn from 'clsx';
import { toast } from '@/os/api';
import { turn, usePilot } from '@/world/autopilot';
import { FOCUS } from './tone';

export function Toggle({
  on,
  label,
  onChange,
  className
}: {
  on: boolean;
  label: string;
  onChange: (on: boolean) => void;
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn('grid h-12 w-16 shrink-0 place-items-center rounded-full', FOCUS, className)}
    >
      <span
        className={cn(
          'flex h-8 w-[54px] items-center rounded-full border-2 transition-colors',
          on ? 'border-(--ap) bg-(--ap)' : 'border-[#747a85] bg-transparent dark:border-[#8f96a3]'
        )}
      >
        <span
          className={cn(
            'rounded-full transition-[transform,width,height] motion-reduce:transition-none',
            on
              ? 'size-6 translate-x-[24px] bg-(--ap-on)'
              : 'size-4 translate-x-[6px] bg-[#747a85] dark:bg-[#8f96a3]'
          )}
        />
      </span>
    </button>
  );
}

/** On and it works at once, off and it has stopped. */
export function AutopilotSwitch({
  companyId,
  name,
  className
}: {
  companyId: string;
  name: string;
  className?: string;
}): React.JSX.Element {
  const on = !!usePilot(companyId)?.on;
  return (
    <Toggle
      on={on}
      label={`Autopilot for ${name}`}
      onChange={(next) => toast(turn(companyId, name, next))}
      className={className}
    />
  );
}
