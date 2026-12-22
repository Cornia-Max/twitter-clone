import cn from 'clsx';
import type { Merchant } from '../../engine/types';

/** The business's icon, or its initials. */
export function AccountMark({
  merchant,
  size = 22,
  round
}: {
  merchant: Pick<Merchant, 'name' | 'branding'>;
  size?: number;
  round?: boolean;
}): React.JSX.Element {
  const { iconUrl, accent } = merchant.branding;
  const radius = round ? size / 2 : Math.max(4, size / 7);
  if (iconUrl)
    return (
      <img
        src={iconUrl}
        alt=''
        width={size}
        height={size}
        className='shrink-0 object-cover'
        style={{ width: size, height: size, borderRadius: radius }}
      />
    );
  const initials = merchant.name
    .split(/\s+/)
    .map((word) => word[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      aria-hidden
      className={cn('grid shrink-0 place-items-center font-semibold text-white')}
      style={{ width: size, height: size, borderRadius: radius, background: accent, fontSize: size * 0.42 }}
    >
      {initials}
    </span>
  );
}
