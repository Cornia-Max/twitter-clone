import cn from 'clsx';
import { useMediaUrl } from '@/ui/media-url';
import { groundFor, textOn } from '../engine/colour';
import { initialOf } from '../engine/logo';
import type { Logo } from '../engine/state';

/** The logo as a full square: the picture, or the first letter until there is one. */
export function Mark({
  logo,
  src,
  name,
  size,
  className,
  bare
}: {
  logo?: Logo | null;
  /** For companies whose logo came from elsewhere. */
  src?: string;
  name: string;
  size: number;
  className?: string;
  /** Without the ground it stands on elsewhere, on white paper. */
  bare?: boolean;
}): React.JSX.Element {
  const url = useMediaUrl((bare && logo?.mark) || logo?.url || src);
  if (url)
    return (
      <img
        src={url}
        alt=''
        draggable={false}
        className={cn('shrink-0 object-cover', className)}
        style={{ width: size, height: size }}
      />
    );
  const ground = logo?.colour ?? (name.trim() ? groundFor(name) : '#8b94a3');
  return (
    <span
      aria-hidden
      className={cn('grid shrink-0 place-items-center font-google font-semibold select-none', className)}
      style={{ width: size, height: size, background: ground, color: textOn(ground), fontSize: size * 0.6 }}
    >
      {url === undefined ? '' : initialOf(name)}
    </span>
  );
}
