import { useState } from 'react';
import cn from 'clsx';
import { compact } from '@/ui/format';
import { motion } from '../core/theme';

/** A live number that rolls to its new value, up when it grew and down when it shrank. */
export function RollingCount({
  value,
  format = compact,
  className
}: {
  value: number;
  format?: (n: number) => string;
  className?: string;
}): React.JSX.Element {
  const text = format(value);
  const [shown, setShown] = useState({ value, text, fell: false, turns: 0 });
  if (shown.text !== text) setShown({ value, text, fell: value < shown.value, turns: shown.turns + 1 });
  return (
    <span
      className={cn('inline-block overflow-hidden whitespace-nowrap align-bottom tabular-nums', className)}
    >
      <span
        key={shown.turns}
        className={shown.turns ? (shown.fell ? motion.rollDown : motion.roll) : undefined}
      >
        {text}
      </span>
    </span>
  );
}
