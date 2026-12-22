import { useId } from 'react';
import cn from 'clsx';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { useMediaUrl } from '@/ui/media-url';
import { SimMark } from '@/ui/sim-mark';
import { BrandLogo } from '@/ui/brand-logo';
import { colorIn, nameIn, presenceOf, useUser } from '../engine/people';
import { me, myId } from '../engine/state';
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
export function UserTag({ id, className }: { id: UserId; className?: string }): React.JSX.Element | null {
  const user = useUser(id);
  if (user.isApp)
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
  return url ? (
    <img
      src={url}
      alt=''
      draggable={false}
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
