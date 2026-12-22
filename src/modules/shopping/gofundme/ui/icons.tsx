import { LARGE, SMALL } from './icon-paths';

export type SmallIcon = keyof typeof SMALL;
export type LargeIcon = keyof typeof LARGE;

export function Icon({
  name,
  size = 20,
  className
}: {
  name: SmallIcon;
  size?: number;
  className?: string;
}): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox='0 0 16 16' fill='currentColor' aria-hidden className={className}>
      <path d={SMALL[name]} fillRule='evenodd' />
    </svg>
  );
}

/** Thin line drawings for categories and feature lists. */
export function Drawing({
  name,
  size = 52,
  className
}: {
  name: LargeIcon;
  size?: number;
  className?: string;
}): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox='0 0 48 48' fill='currentColor' aria-hidden className={className}>
      <path d={LARGE[name]} fillRule='evenodd' />
    </svg>
  );
}
