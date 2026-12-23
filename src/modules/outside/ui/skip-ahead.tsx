import { FastForward } from 'lucide-react';
import { SECOND } from '@/kernel/clock';
import { skipTo } from '@/kernel/skip';
import { heldBy } from '@/kernel/time';
import { toast } from '@/os/api';
import { Pill } from './kit';
import type { Ms } from '@/contracts/common';

/** Nobody has to sit through a drive or a night in a cell: the same as in Settings, where it is needed. */
export const SkipAhead = ({
  to,
  label,
  className
}: {
  to: Ms;
  label: string;
  className?: string;
}): React.JSX.Element => (
  <Pill
    tone='tonal'
    className={className}
    icon={<FastForward size={18} />}
    onClick={() => {
      const hold = heldBy();
      // Something else goes on in real time: a call, somebody at the door.
      if (hold && (hold.until === undefined || Math.abs(hold.until - to) > 5 * SECOND))
        return toast(`${hold.why}. You can skip ahead when that is over.`);
      void skipTo(hold?.until ?? to, { evenIfHeld: true }).then((went) => {
        const still = went ? null : heldBy(hold?.why);
        if (still) toast(`${still.why}. You can skip ahead when that is over.`);
      });
    }}
  >
    {label}
  </Pill>
);
