import { useId, useState } from 'react';
import cn from 'clsx';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { useMediaUrl } from '@/ui/media-url';
import { SimMark } from '@/ui/sim-mark';
import { BrandLogo } from '@/ui/brand-logo';
import { colorIn, nameIn, presenceOf, useUser } from '../engine/people';
import { me, myId } from '../engine/state';
import { CheckBadgeIcon } from './icons';
import type { Server, Status, UserId } from '../engine/types';

/** The player's own status, or where that person is in their day. */
export const statusOf = (id: UserId, now = clock.now()): Status => {
  if (id !== myId()) return presenceOf(id, now);
  const { status } = me();
  return status === 'invisible' ? 'offline' : status;
};

/** Discord's status shapes: full, moon, bar, ring. */
export function StatusDot({
  status,
  size,
  className
}: {
  status: Status;
  size: number;
  className?: string;
}): React.JSX.Element {
  const id = useId();
  return (
    <svg
      viewBox='0 0 10 10'
      width={size}
      height={size}
      className={className}
      role='img'
      aria-label={{ online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', offline: 'Offline' }[status]}
    >
      <mask id={id}>
        <rect width='10' height='10' fill='#fff' />
        {status === 'idle' && <circle cx='2.500' cy='2.500' r='3.750' fill='#000' />}
        {status === 'dnd' && <rect x='1.500' y='3.750' width='7' height='2.500' rx='1.250' fill='#000' />}
        {status === 'offline' && <circle cx='5' cy='5' r='2.500' fill='#000' />}
      </mask>
      <circle
        cx='5'
        cy='5'
        r='5'
        mask={`url(#${id})`}
        fill={{ online: 'var(--d-online)', idle: '#ca9654', dnd: '#da3e44', offline: '#82838b' }[status]}
      />
    </svg>
  );
}

export function UserAvatar({
  id,
  size = 40,
  status,
  typing,
  ring,
  className
}: {
  id: UserId;
  size?: number;
  /** Shows where they are; off in chat. */
  status?: boolean;
  typing?: boolean;
  /** Speaking. */
  ring?: boolean;
  className?: string;
}): React.JSX.Element {
  const user = useUser(id);
  const url = useMediaUrl(user.avatarUrl);
  const now = useNow(MINUTE);
  const large = size >= 56;
  const dot = Math.max(8, Math.round(size * (large ? 0.2 : 0.3)));
  const inset = large ? Math.round(size * 0.05) : -1;
  const edge = Math.max(3, Math.round(size * 0.075));
  const cut = status
    ? `radial-gradient(circle at ${size - dot / 2 - inset}px ${size - dot / 2 - inset}px, transparent ${dot / 2 + edge - 0.5}px, #000 ${dot / 2 + edge}px)`
    : undefined;
  return (
    <span className={cn('relative inline-block shrink-0', className)} style={{ width: size, height: size }}>
      <span
        className='grid size-full place-items-center overflow-hidden rounded-full text-white select-none'
        style={{
          background: url ? undefined : user.accent,
          maskImage: cut,
          boxShadow: ring ? '0 0 0 2px #3ba55c, inset 0 0 0 2px var(--d-lowest)' : undefined
        }}
      >
        {url ? (
          <img src={url} alt='' className='size-full object-cover' draggable={false} loading='lazy' />
        ) : (
          <BrandLogo brand='discord' mono size={size * 0.56} />
        )}
      </span>
      {status && (
        <span className='absolute' style={{ right: inset, bottom: inset }}>
          {typing ? (
            <span className='-mr-1.5 flex h-3 items-center gap-[2px] rounded-full bg-(--d-online) px-1'>
              <TypingDots size={3} />
            </span>
          ) : (
            <StatusDot status={statusOf(id, now)} size={dot} />
          )}
        </span>
      )}
    </span>
  );
}

export const TypingDots = ({ size = 6 }: { size?: number }): React.JSX.Element => (
  <span className='flex items-center gap-[3px]' aria-hidden>
    {[0, 1, 2].map((i) => (
      <span
        key={i}
        className='animate-[pulse_1.2s_ease-in-out_infinite] rounded-full bg-current'
        style={{ width: size, height: size, animationDelay: `${i * 180}ms` }}
      />
    ))}
  </span>
);

export function UserName({
  id,
  server,
  plain,
  className
}: {
  id: UserId;
  server?: Server;
  plain?: boolean;
  className?: string;
}): React.JSX.Element {
  const user = useUser(id);
  return (
    <span
      className={cn('min-w-0 truncate', className)}
      style={{ color: plain ? undefined : colorIn(server, id) }}
    >
      {server ? nameIn(server, id) : user.name}
    </span>
  );
}

/** APP tag, or the mark that Claude is speaking for a real organisation or public figure. */
export function UserTag({
  id,
  mirrored,
  className
}: {
  id: UserId;
  /** What stands here was really published by them: it comes in by itself, like from any feed. */
  mirrored?: boolean;
  className?: string;
}): React.JSX.Element | null {
  const user = useUser(id);
  if (user.isApp || mirrored)
    return (
      <span
        className={cn(
          'inline-flex h-[15px] shrink-0 items-center rounded-[4px] bg-[#5865f2] px-1 text-[10px] leading-none font-semibold text-white',
          className
        )}
      >
        APP
      </span>
    );
  return user.provenance === 'simulated' ? <SimMark provenance='simulated' className={className} /> : null;
}

/** 'MS' for Mirror Smith, like servers without an icon. */
export const initials = (name: string): string =>
  name
    .replace(/'s\b/g, '')
    .split(/\s+/)
    .map((word) => [...word][0] ?? '')
    .join('')
    .slice(0, 4);

export function ServerIcon({
  server,
  size = 40,
  className
}: {
  server: Pick<Server, 'name' | 'iconUrl'>;
  size?: number;
  className?: string;
}): React.JSX.Element {
  const url = useMediaUrl(server.iconUrl);
  const [broken, setBroken] = useState<string | null>(null);
  return url && url !== broken ? (
    <img
      src={url}
      alt=''
      draggable={false}
      referrerPolicy='no-referrer'
      onError={() => setBroken(url)}
      className={cn('object-cover', className)}
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden bg-(--d-selected) font-medium text-(--d-text)',
        className
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, size * (initials(server.name).length > 2 ? 0.3 : 0.4))
      }}
    >
      {initials(server.name)}
    </span>
  );
}

/** What Discord puts beside a server's name: verified, partner, or an ordinary community. */
export function ServerBadge({
  of,
  size = 16,
  className
}: {
  of?: { verified?: boolean; partnered?: boolean; community?: boolean };
  size?: number;
  className?: string;
}): React.JSX.Element | null {
  const [label, color] = of?.verified
    ? ['Verified', '#23a55a']
    : of?.partnered
      ? ['Discord Partner', '#5865f2']
      : of?.community
        ? ['Community Server', '#82838b']
        : [];
  if (!label) return null;
  return (
    <span
      title={label}
      role='img'
      aria-label={label}
      className={cn('relative inline-grid shrink-0 place-items-center', className)}
      style={{ color, width: size, height: size }}
    >
      {of?.verified ? (
        <>
          {/* The check is cut out of the badge; white shows through it on any banner. */}
          <span className='absolute inset-[24%] rounded-full bg-white' />
          <CheckBadgeIcon size={size} className='relative' />
        </>
      ) : (
        <BadgeShape size={size} partner={!!of?.partnered} />
      )}
    </span>
  );
}
const BadgeShape = ({ size, partner }: { size: number; partner: boolean }): React.JSX.Element => (
  <svg viewBox='0 0 24 24' width={size} height={size} aria-hidden>
    <path
      fill='currentColor'
      d='m12 1.500 2.700 2 3.300-.200 1 3.200 2.800 1.800-1.100 3.200 1.100 3.200-2.800 1.800-1 3.200-3.300-.200-2.700 2-2.700-2-3.300.200-1-3.200-2.800-1.800 1.100-3.200-1.100-3.200L5 6.500l1-3.200 3.300.200 2.700-2z'
    />
    {partner ? (
      <path
        fill='#fff'
        d='M7.300 11.700a3 3 0 0 1 3-3h1.200a3 3 0 0 1 2.300 1.100l-1.500 0a1.400 1.400 0 0 0-1 .400H10.300a1.500 1.500 0 1 0 0 3h1.200c.300 0 .500-.100.700-.200h1.900a3 3 0 0 1-2.600 1.700h-1.200a3 3 0 0 1-3-3zm9.400 0a3 3 0 0 1-3 3h-1a3 3 0 0 0 1.500-1.600 1.500 1.500 0 0 0 0-2.800 3 3 0 0 0-1.600-1.600h1.100a3 3 0 0 1 3 3z'
      />
    ) : (
      <path fill='#fff' d='m12 7 5 4.300h-1.300V16h-2.600v-3h-2.200v3H8.300v-4.700H7z' />
    )}
  </svg>
);
