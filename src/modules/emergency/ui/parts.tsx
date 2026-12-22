import cn from 'clsx';
import { Ambulance, Flame, ShieldAlert } from 'lucide-react';
import type { Force } from '@/world/emergency-numbers';

const LOOK: Record<Force, [typeof Flame, string]> = {
  police: [ShieldAlert, 'bg-[#1a56c4] text-white'],
  fire: [Flame, 'bg-[#c5221f] text-white'],
  ambulance: [Ambulance, 'bg-[#0d7d4d] text-white']
};

export function ForceIcon({ force, className }: { force: Force; className?: string }): React.JSX.Element {
  const [Glyph, colours] = LOOK[force];
  return (
    <span
      aria-hidden
      className={cn('grid size-10 shrink-0 place-items-center rounded-full', colours, className)}
    >
      <Glyph size={21} />
    </span>
  );
}

export const TAP =
  'outline-none transition-colors hover:brightness-110 focus-visible:ring-2 focus-visible:ring-current';
