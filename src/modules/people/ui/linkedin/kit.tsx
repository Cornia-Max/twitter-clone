import { createContext, useContext, useEffect, useEffectEvent, useId, useState } from 'react';
import cn from 'clsx';
import { ChevronLeft, LoaderCircle, X } from 'lucide-react';
import { brainAvailable, brainState } from '@/brain';
import { secrets } from '@/world/settings';
import { mirror } from '@/mirror';
import { openApp, openUrl } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { useMediaUrl } from '@/ui/media';
import { SimMark } from '@/ui/sim-mark';
import { getActor, useActor } from '@/world/actors';
import { useCompany } from '@/world/company';
import { orgOf } from '@/world/orgs';
import { playerName } from '@/world/player';
import { isConnected, profilePath } from '../../engine/network';
import { pages } from '../../engine/pages';
import { linkedin, ME, PAGE, useMember } from '../../engine/state';
import look from './look.module.css';
import type { Id } from '@/contracts/common';
import type { SurfaceProps } from '@/contracts/module';

/* ----------------------------------------------------- navigation ------------------------------------------------- */

export type Nav = Pick<SurfaceProps, 'path' | 'navigate' | 'back' | 'surface'>;
export const NavContext = createContext<Nav | null>(null);
export function useNav(): Nav {
  const nav = useContext(NavContext);
  if (!nav) throw new Error('LinkedIn screens need their navigation');
  return nav;
}

/** A link inside LinkedIn, or to anywhere else. */
export function Go({
  to,
  children,
  className,
  label,
  onGo
}: {
  to: string;
  children: React.ReactNode;
  className?: string;
  label?: string;
  onGo?: () => void;
}): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <a
      href={to}
      aria-label={label}
      draggable={false}
      className={className}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onGo?.();
        if (to.startsWith('/')) navigate(to);
        else openUrl(to, { preferApp: true });
      }}
    >
      {children}
    </a>
  );
}

/* ------------------------------------------------------- buttons -------------------------------------------------- */

const LOOKS = {
  fill: 'bg-(--li-blue) text-(--li-on-blue) hover:bg-(--li-blue-strong)',
  line: 'text-(--li-blue) shadow-[inset_0_0_0_1px_var(--li-blue)] hover:bg-(--li-blue-wash) hover:shadow-[inset_0_0_0_2px_var(--li-blue)]',
  grey: 'text-(--li-button) shadow-[inset_0_0_0_1px_var(--li-edge)] hover:bg-(--li-hover) hover:shadow-[inset_0_0_0_2px_var(--li-edge)]',
  text: 'text-(--li-button) hover:bg-(--li-hover)',
  link: 'text-(--li-blue) hover:bg-(--li-blue-wash)',
  gold: 'bg-[#f8c77e] text-black/90 hover:bg-[#eab364]'
};
export function Button({
  look: style = 'fill',
  size = 'sm',
  busy,
  className,
  children,
  ...props
}: React.ComponentProps<'button'> & {
  look?: keyof typeof LOOKS;
  size?: 'sm' | 'md' | 'lg';
  busy?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      {...props}
      disabled={props.disabled || busy}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-semibold transition-colors disabled:cursor-not-allowed',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--li-blue)',
        size === 'sm' && 'h-8 px-4 text-[14px]',
        size === 'md' && 'h-10 px-5 text-[16px]',
        size === 'lg' && 'h-12 px-6 text-[16px]',
        props.disabled && !busy && style === 'fill' ? 'bg-(--li-hover) text-(--li-soft)' : LOOKS[style],
        props.disabled && !busy && style !== 'fill' && 'opacity-45',
        className
      )}
    >
      {busy && <LoaderCircle size={16} className='animate-spin' />}
      {children}
    </button>
  );
}
export const RoundButton = ({ className, ...props }: React.ComponentProps<'button'>): React.JSX.Element => (
  <button
    type='button'
    {...props}
    className={cn(
      'grid size-10 shrink-0 place-items-center rounded-full text-(--li-button) transition-colors hover:bg-(--li-hover) disabled:opacity-40',
      className
    )}
  />
);

/* -------------------------------------------------------- blocks -------------------------------------------------- */

export const Card = ({ className, ...props }: React.ComponentProps<'section'>): React.JSX.Element => (
  <section
    {...props}
    className={cn('bg-(--li-card) @3xl:rounded-lg @3xl:border @3xl:border-(--li-line)', className)}
  />
);
/** Heading, optional link on the right, content. */
export function Block({
  title,
  action,
  children,
  className
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <Card className={cn('px-4 py-4 @3xl:px-6', className)}>
      <div className='mb-2 flex min-h-8 items-center justify-between gap-3'>
        <h2 className='text-[18px] leading-6 font-semibold @3xl:text-[20px] @3xl:leading-7'>{title}</h2>
        {action}
      </div>
      {children}
    </Card>
  );
}
export const Empty = ({
  title,
  text,
  children,
  art = 'box'
}: {
  title: string;
  text?: string;
  children?: React.ReactNode;
  art?: 'box' | 'people' | 'letter';
}): React.JSX.Element => (
  <div className='flex flex-col items-center px-6 py-10 text-center'>
    <Art kind={art} />
    <h2 className='mt-3 text-[20px] leading-7 font-semibold'>{title}</h2>
    {text && <p className='mt-1 max-w-[42ch] text-[14px] leading-5 text-(--li-soft)'>{text}</p>}
    {children && <div className='mt-4 flex flex-wrap justify-center gap-2'>{children}</div>}
  </div>
);
/** Small drawings in LinkedIn's muted sand and blue. */
function Art({ kind }: { kind: 'box' | 'people' | 'letter' }): React.JSX.Element {
  return (
    <svg viewBox='0 0 160 104' width={160} height={104} aria-hidden>
      <ellipse cx='80' cy='96' rx='66' ry='6' fill='#8c8c8c' opacity='.18' />
      {kind === 'people' ? (
        <>
          <circle cx='56' cy='38' r='15' fill='#e7a33e' />
          <path d='M30 94c0-20 10-32 26-32s26 12 26 32H30Z' fill='#378fe9' />
          <circle cx='104' cy='34' r='15' fill='#b6d4a0' />
          <path d='M78 94c0-22 10-34 26-34s26 12 26 34H78Z' fill='#56687a' />
        </>
      ) : kind === 'letter' ? (
        <>
          <rect x='32' y='26' width='96' height='66' rx='5' fill='#a4bac6' />
          <path d='M32 32l48 34 48-34v-1a5 5 0 0 0-5-5H37a5 5 0 0 0-5 5v1Z' fill='#cfdde4' />
          <circle cx='122' cy='28' r='12' fill='#cb112d' />
        </>
      ) : (
        <>
          <rect x='38' y='44' width='84' height='48' rx='3' fill='#d6b38a' />
          <path d='M38 44l14-18h56l14 18H38Z' fill='#e8d0b0' />
          <rect x='68' y='44' width='24' height='16' fill='#b98f5f' />
          <circle cx='118' cy='26' r='9' fill='#378fe9' />
        </>
      )}
    </svg>
  );
}
export const Bones = ({ rows = 3, className }: { rows?: number; className?: string }): React.JSX.Element => (
  <div className={cn('space-y-4 p-4', className)} aria-label='Loading' role='status'>
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className='flex gap-3'>
        <span className={cn(look.shine, 'size-12 shrink-0 rounded-full')} />
        <span className='flex-1 space-y-2 pt-1'>
          <span className={cn(look.shine, 'block h-3 w-1/3 rounded')} />
          <span className={cn(look.shine, 'block h-3 w-2/3 rounded')} />
          <span className={cn(look.shine, 'block h-3 w-1/2 rounded')} />
        </span>
      </div>
    ))}
  </div>
);
export const Trouble = ({ text, onRetry }: { text: string; onRetry?: () => void }): React.JSX.Element => (
  <p
    role='alert'
    className='flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-[14px] text-(--li-soft)'
  >
    {text}
    {onRetry && (
      <button type='button' className='font-semibold text-(--li-blue) hover:underline' onClick={onRetry}>
        Try again
      </button>
    )}
  </p>
);

export function Chip({
  on,
  children,
  ...props
}: React.ComponentProps<'button'> & { on?: boolean }): React.JSX.Element {
  return (
    <button
      type='button'
      aria-pressed={on}
      {...props}
      className={cn(
        'h-8 shrink-0 rounded-full px-3 text-[14px] font-semibold whitespace-nowrap',
        on
          ? 'bg-[#057642] text-white'
          : 'text-(--li-button) shadow-[inset_0_0_0_1px_var(--li-edge)] hover:bg-(--li-hover)'
      )}
    >
      {children}
    </button>
  );
}
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className
}: {
  tabs: readonly { id: T; label: React.ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
}): React.JSX.Element {
  return (
    <div role='tablist' className={cn('flex gap-1 overflow-x-auto', look.hideBar, className)}>
      {tabs.map(({ id, label }) => (
        <button
          key={id}
          type='button'
          role='tab'
          aria-selected={id === value}
          onClick={() => onChange(id)}
          className={cn(
            'relative h-12 shrink-0 px-3 text-[14px] font-semibold whitespace-nowrap @3xl:text-[16px]',
            id === value
              ? 'text-(--li-green) after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-(--li-green)'
              : 'text-(--li-soft) hover:bg-(--li-hover)'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/* --------------------------------------------------------- forms -------------------------------------------------- */

const FIELD =
  'w-full rounded-[4px] bg-(--li-card) px-3 text-[14px] leading-5 text-(--li-text) shadow-[inset_0_0_0_1px_var(--li-edge)] outline-none placeholder:text-(--li-soft) focus:shadow-[inset_0_0_0_2px_var(--li-text)]';

function Frame({
  id,
  label,
  error,
  hint,
  required,
  className,
  children,
  count
}: {
  id: string;
  label: React.ReactNode;
  error?: string;
  hint?: React.ReactNode;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
  count?: string;
}): React.JSX.Element {
  return (
    <div className={className}>
      <label htmlFor={id} className='mb-1 block text-[14px] leading-5 text-(--li-soft)'>
        {label}
        {required && '*'}
      </label>
      {children}
      {(error || hint || count) && (
        <p
          className={cn(
            'mt-1 flex justify-between gap-3 text-[12px] leading-4',
            error ? 'text-(--li-red)' : 'text-(--li-soft)'
          )}
        >
          <span>{error ?? hint}</span>
          {count && <span className='tabular-nums'>{count}</span>}
        </p>
      )}
    </div>
  );
}
interface Labelled {
  label: React.ReactNode;
  error?: string;
  hint?: React.ReactNode;
  boxClass?: string;
}
export function Field({
  label,
  error,
  hint,
  boxClass,
  className,
  ...props
}: React.ComponentProps<'input'> & Labelled): React.JSX.Element {
  const id = useId();
  return (
    <Frame id={id} label={label} error={error} hint={hint} required={props.required} className={boxClass}>
      <input
        id={id}
        autoComplete='off'
        {...props}
        aria-invalid={!!error}
        className={cn(FIELD, 'h-8', error && 'shadow-[inset_0_0_0_2px_var(--li-red)]', className)}
      />
    </Frame>
  );
}
export function Area({
  label,
  error,
  hint,
  boxClass,
  className,
  max,
  ...props
}: React.ComponentProps<'textarea'> & Labelled & { max?: number }): React.JSX.Element {
  const id = useId();
  return (
    <Frame
      id={id}
      label={label}
      error={error}
      hint={hint}
      required={props.required}
      className={boxClass}
      count={max ? `${String(props.value ?? '').length}/${max.toLocaleString('en-US')}` : undefined}
    >
      <textarea
        id={id}
        rows={4}
        maxLength={max}
        {...props}
        aria-invalid={!!error}
        className={cn(FIELD, 'block py-1.5', className)}
      />
    </Frame>
  );
}
export function Select({
  label,
  error,
  hint,
  boxClass,
  className,
  children,
  ...props
}: React.ComponentProps<'select'> & Labelled): React.JSX.Element {
  const id = useId();
  return (
    <Frame id={id} label={label} error={error} hint={hint} required={props.required} className={boxClass}>
      <select id={id} {...props} className={cn(FIELD, 'h-8 [&>option]:bg-(--li-card)', className)}>
        {children}
      </select>
    </Frame>
  );
}

/** Title bar, scrolling body, footer: LinkedIn's dialogs. Covers the app on a phone. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  width = 'w-[744px]',
  small
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
  /** Stays a small box on a phone as well. */
  small?: boolean;
}): React.JSX.Element {
  const dark = useDark();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      fullScreenOnNarrow={!small}
      backdropClassName='bg-black/75'
      placement={small ? 'center' : 'top'}
      className={cn(
        look.root,
        dark && look.dark,
        'flex max-h-full flex-col overflow-hidden rounded-lg bg-(--li-card)',
        width
      )}
    >
      <header className='flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-(--li-rule) py-1 pr-2 pl-5'>
        <h2 className='text-[20px] leading-7 font-semibold'>{title}</h2>
        <RoundButton onClick={onClose} aria-label='Dismiss'>
          <X size={24} />
        </RoundButton>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 py-4'>{children}</div>
      {footer && (
        <footer className='flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-(--li-rule) px-5 py-3'>
          {footer}
        </footer>
      )}
    </Dialog>
  );
}

/** The bar of a screen that was opened on top of another one, on a phone. */
export function SubBar({
  title,
  children
}: {
  title: React.ReactNode;
  children?: React.ReactNode;
}): React.JSX.Element {
  const { back } = useNav();
  return (
    <header className='flex h-14 shrink-0 items-center gap-1 border-b border-(--li-line) bg-(--li-bar) pr-2 pl-1 @3xl:hidden'>
      <RoundButton aria-label='Back' onClick={back}>
        <ChevronLeft size={26} />
      </RoundButton>
      <h1 className='min-w-0 flex-1 truncate text-[18px] font-semibold'>{title}</h1>
      {children}
    </header>
  );
}

/* -------------------------------------------------------- theme --------------------------------------------------- */

export const DarkContext = createContext(false);
export const useDark = (): boolean => useContext(DarkContext);

/* --------------------------------------------------------- people ------------------------------------------------- */

/** Name, line under it and picture of a person, an organisation, the player or their company. */
export interface Who {
  id: Id;
  name: string;
  headline: string;
  picture?: string;
  square: boolean;
  path: string;
  /** Text by a real organisation in this world is Claude's. */
  real: boolean;
}
export function useWho(id: Id): Who {
  const actor = useActor(id === ME || id === PAGE ? undefined : id);
  const member = useMember(id);
  const { me, page } = linkedin.use((s) => ({ me: s.me, page: s.page }));
  const company = useCompany();
  const changed = pages.use((s) => s.byId[id]);
  if (id === ME)
    return {
      id,
      name: me ? `${me.firstName} ${me.lastName}` : playerName(),
      headline: me?.headline ?? '',
      picture: me?.photoUrl,
      square: false,
      path: '/me',
      real: false
    };
  if (id === PAGE)
    return {
      id,
      name: company?.name ?? 'Company page',
      headline: page?.tagline ?? '',
      picture: page?.logoUrl ?? company?.logoUrl,
      square: true,
      path: `/company/${page?.slug ?? ''}`,
      real: false
    };
  const org = actor?.kind === 'org' ? orgOf(actor) : undefined;
  const domain =
    org?.domain ??
    (actor?.kind === 'org' ? actor.website?.replace(/^https?:\/\/(www\.)?|\/.*$/g, '') : undefined);
  return {
    id,
    name: actor?.name ?? 'LinkedIn Member',
    headline:
      changed?.tagline ??
      member?.headline ??
      actor?.headline ??
      (actor?.kind === 'org' ? (actor.bio ?? '') : (actor?.occupation ?? '')),
    picture: changed?.logoUrl ?? actor?.avatarUrl ?? (domain ? mirror.faviconUrl(domain, 128) : undefined),
    square: actor?.kind === 'org' || actor?.kind === 'service',
    path: actor ? profilePath(id) : '/feed',
    real: !!actor?.real
  };
}
export function Face({
  id,
  size = 48,
  className
}: {
  id: Id;
  size?: number;
  className?: string;
}): React.JSX.Element {
  const { name, picture, square } = useWho(id);
  const url = useMediaUrl(picture);
  const open = useMember(id)?.openToWork;
  return (
    <span className={cn('relative inline-block shrink-0', className)} style={{ width: size, height: size }}>
      <Avatar
        name={name}
        src={url ?? undefined}
        size={size}
        square={square}
        className={square ? 'rounded-[2px]! bg-white' : undefined}
      />
      {open && size >= 72 && <OpenRing size={size} />}
    </span>
  );
}
/** The green "open to work" ring around a photo. */
function OpenRing({ size }: { size: number }): React.JSX.Element {
  const id = useId();
  return (
    <svg
      viewBox='0 0 200 200'
      width={size}
      height={size}
      className='absolute inset-0'
      aria-label='Open to work'
      role='img'
    >
      <defs>
        <path id={id} d='M100 14a86 86 0 0 0 0 172a86 86 0 0 0 86 -86' />
        <linearGradient id={`${id}g`} x1='1' y1='.2' x2='.2' y2='.9'>
          <stop offset='.35' stopColor='#457032' stopOpacity='0' />
          <stop offset='.6' stopColor='#457032' />
        </linearGradient>
      </defs>
      <circle cx='100' cy='100' r='86' fill='none' stroke={`url(#${id}g)`} strokeWidth='28' />
      <text fill='#fff' fontSize='19' fontWeight='700' letterSpacing='1.5'>
        <textPath href={`#${id}`} startOffset='24%'>
          #OPENTOWORK
        </textPath>
      </text>
    </svg>
  );
}
export const degree = (id: Id): string | null =>
  id === ME || id === PAGE || getActor(id)?.kind === 'org' ? null : isConnected(id) ? '1st' : '3rd+';

export function NameLine({
  id,
  sim,
  className
}: {
  id: Id;
  sim?: boolean;
  className?: string;
}): React.JSX.Element {
  const { name, real, path } = useWho(id);
  const rank = degree(id);
  return (
    <span className={cn('flex min-w-0 items-center gap-1 text-[14px] leading-5', className)}>
      <Go to={path} className='truncate font-semibold hover:text-(--li-blue) hover:underline'>
        {name}
      </Go>
      {rank && <span className='shrink-0 text-(--li-soft)'>· {rank}</span>}
      {id === ME && <span className='shrink-0 text-(--li-soft)'>· You</span>}
      {sim && real && <SimMark provenance='simulated' className='shrink-0' />}
    </span>
  );
}

const COVERS = ['#a0b4b7', '#b9a895', '#8fa7bf', '#a9b79a', '#c0a9b4'];
/** The picture behind a profile. Without one LinkedIn draws a plain pattern. */
export function Cover({
  seed,
  url,
  className
}: {
  seed: string;
  url?: string;
  className?: string;
}): React.JSX.Element {
  const own = useMediaUrl(url);
  const n = [...seed].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  const [failed, setFailed] = useState(false);
  const picture =
    own ??
    (url === undefined && n % 5 < 3
      ? `https://picsum.photos/seed/${encodeURIComponent(seed)}/800/200`
      : undefined);
  return (
    <div className={cn('overflow-hidden', className)} style={{ background: COVERS[n % COVERS.length] }}>
      {picture && !failed ? (
        <img
          src={picture}
          alt=''
          className='size-full object-cover'
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <svg viewBox='0 0 800 200' preserveAspectRatio='xMidYMid slice' className='size-full' aria-hidden>
          <circle cx='690' cy='20' r='150' fill='#fff' opacity='.16' />
          <circle cx='560' cy='210' r='110' fill='#000' opacity='.07' />
          <path d='M0 0h330L120 200H0Z' fill='#fff' opacity='.12' />
        </svg>
      )}
    </div>
  );
}
export { look };
export const Small = ({ className, ...props }: React.ComponentProps<'p'>): React.JSX.Element => (
  <p {...props} className={cn('text-[12px] leading-4 text-(--li-soft)', className)} />
);
/** Text with links that work and hashtags in blue. */
export function Rich({ text }: { text: string }): React.JSX.Element {
  return (
    <>
      {text.split(/((?:https?:\/\/|www\.)[^\s]+[^\s.,;:!?)]|#[\p{L}\p{N}_]+)/gu).map((part, i) =>
        /^(https?:|www\.)/.test(part) ? (
          <Go
            key={i}
            to={part.startsWith('www.') ? `https://${part}` : part}
            className='font-semibold text-(--li-blue) hover:underline'
          >
            {part}
          </Go>
        ) : part.startsWith('#') && part.length > 1 ? (
          <Go
            key={i}
            to={`/search/results/content?keywords=${encodeURIComponent(part)}`}
            className='font-semibold text-(--li-blue) hover:underline'
          >
            {part}
          </Go>
        ) : (
          part
        )
      )}
    </>
  );
}

const WHY = {
  key: 'Connect Claude in Settings to bring people to life.',
  budget: 'Today’s Claude budget is used up. Raise it in Settings, or wait until tomorrow.'
};
/** Says why nobody answers when Claude is not connected or today's budget is gone. */
export function Silent({ what }: { what: string }): React.JSX.Element | null {
  brainState.use();
  const hasKey = secrets.use((s) => !!s.anthropicKey);
  if (brainAvailable('live')) return null;
  return (
    <p role='note' className='mx-4 my-3 rounded bg-(--li-box) px-3 py-2 text-[14px] leading-5'>
      {what} right now. {hasKey ? WHY.budget : WHY.key}{' '}
      <button
        type='button'
        className='font-semibold text-(--li-blue) hover:underline'
        onClick={() => openApp('settings', '/claude')}
      >
        Open Settings
      </button>
    </p>
  );
}

/* ------------------------------------------------------ loading --------------------------------------------------- */

export type Loading = 'idle' | 'loading' | 'failed';

/** Something written the moment it is looked at: when the page opens, for each `key` anew, and `again` on request. */
export function useLoad(
  key: string,
  run: (again: boolean) => Promise<unknown> | undefined
): [Loading, () => void] {
  const [state, setState] = useState<Loading>('loading');
  const load = async (again: boolean): Promise<void> => {
    const asked = run(again);
    if (!asked) return setState('idle');
    setState('loading');
    await asked.then(
      () => setState('idle'),
      () => setState('failed')
    );
  };
  const opened = useEffectEvent(() => void load(false));
  useEffect(() => {
    const timer = setTimeout(opened);
    return () => clearTimeout(timer);
  }, [key]);
  return [state, () => void load(true)];
}
