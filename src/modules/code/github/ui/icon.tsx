import cn from 'clsx';
import { LARGE, OCTICONS } from './octicon-paths';

export type IconName = keyof typeof OCTICONS;

export function Icon({
  name,
  size = 16,
  className,
  label
}: {
  name: IconName;
  size?: number;
  className?: string;
  label?: string;
}): React.JSX.Element {
  const large = size > 20 ? LARGE[name] : undefined;
  return (
    <svg
      viewBox={large ? '0 0 24 24' : '0 0 16 16'}
      width={size}
      height={size}
      fill='currentColor'
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('shrink-0', className)}
    >
      <path fillRule='evenodd' d={large ?? OCTICONS[name]} />
    </svg>
  );
}
