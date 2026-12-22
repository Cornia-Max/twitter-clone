import { useState } from 'react';
import cn from 'clsx';
import { hash } from '@/kernel/rng';
import { useMediaUrl } from './media-url';

const COLOURS = [
  '#7c4dff',
  '#0091ea',
  '#00897b',
  '#ef6c00',
  '#d81b60',
  '#5d4037',
  '#546e7a',
  '#c0392b',
  '#2e7d32',
  '#3949ab'
];

interface AvatarProps {
  src?: string;
  name: string;
  size?: number;
  /** Organisations are square on X and LinkedIn. */
  square?: boolean;
  className?: string;
}

/** Profile picture with the Google-style coloured initial as fallback (missing, blocked or broken images). */
export function Avatar({ src, name, size = 40, square, className }: AvatarProps): React.JSX.Element {
  const [failed, setFailed] = useState<string>();
  const shape = square ? 'rounded-[16%]' : 'rounded-full';
  const style = { width: size, height: size };

  // Logos and pictures the player chose are files of this world.
  const url = useMediaUrl(src);

  if (url && failed !== src)
    return (
      <img
        src={url}
        alt=''
        loading='lazy'
        draggable={false}
        referrerPolicy='no-referrer'
        className={cn('shrink-0 bg-neutral-500/20 object-cover', shape, className)}
        style={style}
        onError={() => setFailed(src)}
      />
    );
  return (
    <span
      aria-hidden
      className={cn(
        'inline-grid shrink-0 place-items-center font-medium text-white select-none',
        shape,
        className
      )}
      style={{ ...style, fontSize: size * 0.45, background: COLOURS[hash(name) % COLOURS.length] }}
    >
      {(name.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase()}
    </span>
  );
}
