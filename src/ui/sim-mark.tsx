import cn from 'clsx';
import type { Provenance } from '@/contracts/common';

const LABEL: Partial<Record<Provenance, { short: string; long: string }>> = {
  simulated: {
    short: 'SIM',
    long: 'Simulated by Claude. This real person or organisation did not write it.'
  },
  mirrored: { short: 'REAL', long: 'Mirrored unaltered from the real platform.' },
  fictional: { short: 'INVENTED', long: 'Invented person. Exists only in this world.' }
};

/**
 * Marks words attributed to real identities. Required next to every author name whose content is `simulated`; the only
 * thing standing between a game and a fake quote when somebody screenshots it. `verbose` spells it out, on profiles and
 * detail pages, and there it also tells mirrored and invented people apart.
 */
export function SimMark({
  provenance,
  verbose,
  className
}: {
  provenance: Provenance;
  verbose?: boolean;
  className?: string;
}): React.JSX.Element | null {
  const label = LABEL[provenance];
  if (!label || (provenance !== 'simulated' && !verbose)) return null;
  return (
    <span
      title={label.long}
      className={cn(
        'inline-flex shrink-0 items-center rounded-[4px] border border-current px-1 align-middle text-[9px] leading-[13px] font-semibold tracking-wide opacity-60',
        className
      )}
    >
      {verbose ? label.long : label.short}
    </span>
  );
}
