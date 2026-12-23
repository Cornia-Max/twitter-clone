import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { Check, createLucideIcon, TriangleAlert } from 'lucide-react';
import { timeAgo } from '@/ui/format';
import { useNow } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { brandOfHost, getBrand } from '@/ui/brands';
import { Popover } from '@/ui/popover';
import { mail } from '@/world/comms';
import { actors } from '@/world/actors';
import { roleOf } from '@/world/inname';
import { pictureOf } from '@/world/pictures/face';
import { DAEMON } from '../engine/bounce';
import { companyAt } from '../engine/addresses';
import { addressesOf, gmail, googleAccounts } from '../engine/state';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { Email, EmailAddress } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Id, Ms } from '@/contracts/common';
import type { View } from '../engine/threads';

export const INK = 'text-[#1f1f1f] dark:text-[#e3e3e3]';
export const QUIET = 'text-[#444746] dark:text-[#c4c7c5]';
export const LINK = 'text-[#0b57d0] dark:text-[#a8c7fa]';
export const HOVER = 'hover:bg-[#1f1f1f]/8 dark:hover:bg-[#e3e3e3]/10';
export const LINE = 'border-[#e1e3e1] dark:border-[#37393b]';
export const MENU =
  'font-google min-w-52 rounded-xl bg-[#f0f4f9] py-2 text-[14px] text-[#1f1f1f] shadow-[0_2px_6px_2px_rgb(0_0_0/0.15),0_1px_2px_rgb(0_0_0/0.3)] dark:bg-[#282a2c] dark:text-[#e3e3e3]';
export const MENU_ITEM = 'px-4 py-2.5 focus:bg-[#1f1f1f]/8 dark:focus:bg-[#e3e3e3]/10';

/* ---------------------------------------------------- snackbar ---------------------------------------------------- */

interface Snack {
  id: number;
  text: string;
  actions: { label: string; run: () => void }[];
}
export const snacks = createSlice('gmailSnack', () => ({ now: null as Snack | null }), { persist: false });
let counter = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
export const closeSnack = (): void => snacks.set((s) => void (s.now = null));
/** Gmail's bar at the bottom: "Conversation archived. Undo". */
export function snack(text: string, actions: Snack['actions'] = [], ms = 6000): void {
  clearTimeout(timer);
  snacks.set((s) => void (s.now = { id: ++counter, text, actions }));
  timer = setTimeout(closeSnack, ms);
  // Sending a shared photo leads back to the app it came from: the message follows the player there.
  setTimeout(() => {
    if (bars > 0) return;
    closeSnack();
    toast(text, actions[0]);
  }, 60);
}
let bars = 0;
export const isOnScreen = (): boolean => bars > 0;
export const undoable = (text: string, undo: () => void): void => snack(text, [{ label: 'Undo', run: undo }]);

export function Snackbar({ wide }: { wide: boolean }): React.JSX.Element {
  const current = snacks.use((s) => s.now);
  useEffect(() => {
    bars++;
    return () => void bars--;
  }, []);
  return (
    <div
      aria-live='polite'
      className={cn('pointer-events-none absolute z-40', wide ? 'bottom-6 left-6' : 'inset-x-3 bottom-3')}
    >
      {current && (
        <div
          key={current.id}
          className='pointer-events-auto flex min-h-12 items-center gap-1 rounded-[8px] bg-[#303030] py-1 pr-2 pl-4 text-[14px] text-[#f2f2f2] shadow-lg dark:bg-[#e3e3e3] dark:text-[#1f1f1f]'
        >
          <span className='min-w-0 flex-1 pr-3'>{current.text}</span>
          {current.actions.map(({ label, run }) => (
            <button
              key={label}
              type='button'
              className='h-9 shrink-0 rounded-full px-3 font-medium text-[#a8c7fa] hover:bg-white/10 dark:text-[#0b57d0] dark:hover:bg-black/8'
              onClick={() => {
                closeSnack();
                run();
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------- pieces ----------------------------------------------------- */

export function IconButton({
  label,
  className,
  size = 40,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: number }): React.JSX.Element {
  return (
    <button
      type='button'
      title={label}
      aria-label={label}
      {...props}
      style={{ width: size, height: size }}
      className={cn(
        'grid shrink-0 place-items-center rounded-full outline-offset-[-2px] focus-visible:outline-2 disabled:opacity-35 disabled:hover:bg-transparent',
        HOVER,
        className ?? QUIET
      )}
    />
  );
}

export function Switch({
  on,
  onChange,
  label
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn(
        'relative h-8 w-13 shrink-0 rounded-full border-2 transition-colors',
        on
          ? 'border-[#0b57d0] bg-[#0b57d0] dark:border-[#a8c7fa] dark:bg-[#a8c7fa]'
          : 'border-[#747775] bg-[#e1e3e1] dark:border-[#8e918f] dark:bg-[#444746]'
      )}
    >
      <span
        className={cn(
          'absolute top-1/2 -translate-y-1/2 rounded-full transition-all',
          on
            ? 'left-[22px] h-6 w-6 bg-white dark:bg-[#062e6f]'
            : 'left-1.5 h-4 w-4 bg-[#747775] dark:bg-[#8e918f]'
        )}
      />
    </button>
  );
}

export function Pill({
  children,
  onClick,
  primary,
  disabled,
  type = 'button',
  className
}: {
  children: ReactNode;
  onClick?: () => void;
  primary?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'h-10 shrink-0 rounded-full px-5 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40',
        primary
          ? 'bg-[#0b57d0] text-white hover:bg-[#1f64d4] dark:bg-[#a8c7fa] dark:text-[#062e6f] dark:hover:bg-[#b5cffb]'
          : cn(LINK, 'hover:bg-[#0b57d0]/8 dark:hover:bg-[#a8c7fa]/10'),
        className
      )}
    >
      {children}
    </button>
  );
}

/** Gmail's yellow marker for important conversations. */
/** The pointed yellow marker of an important conversation, or its grey outline. */
export const ImportantMark = ({ size = 18, off }: { size?: number; off?: boolean }): React.JSX.Element => (
  <svg
    viewBox='0 0 24 24'
    width={size}
    height={size}
    role='img'
    aria-label={off ? undefined : 'Important'}
    aria-hidden={off}
    className={cn('shrink-0', off ? 'fill-none stroke-current opacity-60' : 'fill-[#f4b400]')}
    strokeWidth={1.8}
  >
    <path d='M3.5 18.99l11 .01c.67 0 1.27-.33 1.63-.84L20.5 12l-4.37-6.16c-.36-.51-.96-.84-1.63-.84l-11 .01L8.34 12z' />
  </svg>
);

/** The shape of a label in the lists of folders. */
export const LabelMark = createLucideIcon('label', [
  [
    'path',
    {
      d: 'M5 6h10a2 2 0 0 1 1.6.8L20.5 12l-3.9 5.2A2 2 0 0 1 15 18H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
      key: 'm'
    }
  ]
]);

const RESERVED_BRANDS = new Set(['google', 'gmail']);
/** Round picture of a sender: the brand's logo, the person's photo, or the initial on Gmail's colours. */
export function SenderAvatar({
  item,
  address,
  size = 40,
  selected
}: {
  item?: Email;
  address?: EmailAddress;
  size?: number;
  selected?: boolean;
}): React.JSX.Element {
  const { from, face, brand, logo } = useSender(item, address);
  if (selected)
    return (
      <span
        className='grid shrink-0 place-items-center rounded-full bg-[#0b57d0] text-white dark:bg-[#a8c7fa] dark:text-[#062e6f]'
        style={{ width: size, height: size }}
      >
        <Check size={size * 0.55} />
      </span>
    );
  if (from.email === DAEMON.email)
    return (
      <span
        className='grid shrink-0 place-items-center rounded-full bg-[#d93025] text-white'
        style={{ width: size, height: size }}
      >
        <TriangleAlert size={size * 0.5} strokeWidth={2.2} />
      </span>
    );
  if (brand)
    return (
      <span
        className={cn(
          'grid shrink-0 place-items-center overflow-hidden rounded-full',
          RESERVED_BRANDS.has(brand) && 'border border-[#e1e3e1] bg-white dark:border-0'
        )}
        style={{ width: size, height: size }}
      >
        {RESERVED_BRANDS.has(brand) ? (
          <BrandLogo brand={brand} size={size * 0.56} />
        ) : (
          <BrandLogo brand={brand} size={size} variant='tile' className='rounded-full!' />
        )}
      </span>
    );
  return <Avatar name={from.name || from.email} src={face ?? logo} size={size} />;
}

/** One of the player's accounts. The mailbox of a company carries its logo, or all of them would look the same. */
export function AccountFace({
  account,
  size,
  className
}: {
  account: SimAccount;
  size: number;
  className?: string;
}): React.JSX.Element {
  const role = roleOf(account);
  const logo = actors.use((s) => (role ? s.byId[role.companyId]?.avatarUrl : undefined));
  const face = <Avatar name={account.displayName} src={account.avatarUrl} size={size} />;
  if (!role?.domain) return <span className={cn('block w-fit', className)}>{face}</span>;
  const brand = brandOfHost(role.domain);
  const badge = Math.round(size * 0.46);
  return (
    <span className={cn('relative block w-fit shrink-0', className)} title={role.name}>
      {face}
      <span className='absolute -right-1 -bottom-1 rounded-full border-2 border-white bg-white dark:border-[#1e1f20] dark:bg-[#1e1f20]'>
        {brand ? (
          <BrandLogo brand={brand} size={badge} variant='tile' className='block rounded-full!' />
        ) : (
          <Avatar name={role.name} src={logo} size={badge} />
        )}
      </span>
    </span>
  );
}

/** What stands for a sender: a face, the logo of the company whose address it is, or only the initial. */
function useSender(
  item: Email | undefined,
  address?: EmailAddress
): { from: EmailAddress; face?: string; brand?: string; logo?: string; owner?: string } {
  const from = item?.from ?? address!;
  const host = (from.email.split('@').pop() ?? '').toLowerCase();
  const actor = actors.use((s) => (item?.actorId ? s.byId[item.actorId] : undefined));
  const mine =
    item?.provenance === 'player'
      ? googleAccounts().find((a) => addressesOf(a).includes(from.email.toLowerCase()))?.avatarUrl
      : undefined;
  // Somebody's own picture comes before the logo of where they work.
  const company = actor?.kind === 'org' || actor?.kind === 'service';
  const face = mine ?? (company ? undefined : actor?.avatarUrl);
  return {
    from,
    face,
    brand: getBrand(item?.brand) ? item?.brand : face ? undefined : brandOfHost(host),
    logo: pictureOf({ address: from.email, actor: company ? actor : undefined }),
    owner:
      face || item?.provenance === 'player' || item?.folder === 'spam' ? undefined : companyAt(from.email)
  };
}

/** Gmail's blue tick: the company has proven that the domain and the logo are its own. A lookalike never has it. */
export function VerifiedSender({ item }: { item: Email }): React.JSX.Element | null {
  const { owner } = useSender(item);
  const [anchor, setAnchor] = useState<Element | null>(null);
  if (!owner) return null;
  return (
    <>
      <button
        type='button'
        aria-label={`Verified sender: ${owner}`}
        onClick={({ currentTarget }) => setAnchor(currentTarget)}
        className='grid size-6 shrink-0 place-items-center rounded-full text-[#0b57d0] dark:text-[#a8c7fa]'
      >
        <svg viewBox='0 0 24 24' width={18} height={18} fill='currentColor' aria-hidden>
          <path d='m23 12-2.44-2.79.34-3.69-3.61-.82-1.89-3.2L12 2.96 8.6 1.5 6.71 4.69 3.1 5.5l.34 3.7L1 12l2.44 2.79-.34 3.7 3.61.82 1.89 3.19 3.4-1.47 3.4 1.46 1.89-3.19 3.61-.82-.34-3.69L23 12zm-12.91 4.72-3.8-3.81 1.48-1.48 2.32 2.33 5.85-5.87 1.48 1.48-7.33 7.35z' />
        </svg>
      </button>
      <Popover
        open={!!anchor}
        onClose={() => setAnchor(null)}
        anchor={anchor}
        label='Verified sender'
        className='w-[272px] rounded-xl bg-white p-4 text-[13px] leading-5 text-[#1f1f1f] shadow-[0_2px_10px_rgba(0,0,0,.25)] dark:bg-[#2d2f31] dark:text-[#e3e3e3]'
      >
        <p>
          The sender of this email has verified that they own <b className='break-all'>{owner}</b> and the
          logo in the profile image.
        </p>
      </Popover>
    </>
  );
}

/* ------------------------------------------------------- data ------------------------------------------------------ */

export interface Box {
  id: Id;
  addresses: string[];
}
export const boxOf = (account: SimAccount): Box => ({ id: account.id, addresses: addressesOf(account) });

/** Everything a list depends on; the clock ticks once a minute for snoozed and relative times. */
export function useMailSource(): { items: Email[]; muted: Id[]; now: Ms } {
  const items = mail.use((s) => s.items);
  const muted = gmail.use((s) => s.muted);
  const now = useNow(60_000);
  return useMemo(() => ({ items, muted, now }), [items, muted, now]);
}

/** '3:42 PM' today, 'Dec 9' this year, '12/9/25' before. */
export function listDate(at: Ms, now: Ms): string {
  const date = new Date(at);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) return clockTime(at);
  if (date.getFullYear() === today.getFullYear())
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return date.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit' });
}
export const clockTime = (at: Ms): string =>
  new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\u202f/g, ' ');
/** ' (2 days ago)' behind the date of a message; nothing once two weeks have passed. Whole days count midnights. */
export function messageAge(at: Ms, now: Ms): string {
  const days = Math.round(
    (new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000
  );
  if (days > 14) return '';
  return ` (${now - at < 86_400_000 ? timeAgo(at, { style: 'long', now }) : `${days} ${days === 1 ? 'day' : 'days'} ago`})`;
}
/** 'Tomorrow, 8:00 AM' / 'Mon, Dec 28, 8:00 AM'. */
export function futureDate(at: Ms, now: Ms): string {
  const day = (n: Ms): number => Math.floor((n - new Date(n).getTimezoneOffset() * 60_000) / 86_400_000);
  const distance = day(at) - day(now);
  const name =
    distance === 0
      ? 'Today'
      : distance === 1
        ? 'Tomorrow'
        : new Date(at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  return `${name}, ${clockTime(at)}`;
}

/** The same inside a sentence: 'tomorrow, 8:00 AM'. */
export const spokenDate = (at: Ms, now: Ms): string => futureDate(at, now).replace(/^To(day|morrow)/, 'to$1');

/** The same function for the component's whole life, always calling the newest version. */
export function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  // eslint-disable-next-line react-hooks/refs -- read only from events, never while rendering
  latest.current = fn;
  // eslint-disable-next-line react-hooks/refs
  return useRef((...args: A) => latest.current(...args)).current;
}

export const LABEL_COLOURS = [
  '#444746',
  '#0b57d0',
  '#146c2e',
  '#b3261e',
  '#b06000',
  '#7c4dff',
  '#00639b',
  '#a50e5a'
];
export function LabelChip({
  name,
  colour,
  onRemove
}: {
  name: string;
  colour?: string;
  onRemove?: () => void;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex h-[18px] max-w-36 shrink-0 items-center rounded-[4px] px-1.5 text-[12px] leading-none',
        colour ? 'text-white' : 'bg-[#dddfe2] text-[#444746] dark:bg-[#444746] dark:text-[#e3e3e3]'
      )}
      style={colour ? { background: colour } : undefined}
    >
      <span className='truncate'>{name}</span>
      {onRemove && (
        <button
          type='button'
          aria-label={`Remove label ${name}`}
          onClick={onRemove}
          className='-mr-0.5 ml-1 px-0.5 opacity-70 hover:opacity-100'
        >
          &times;
        </button>
      )}
    </span>
  );
}

/* ------------------------------------------------------ routes ----------------------------------------------------- */

export type Route =
  | { kind: 'list'; view: View; path: string }
  | { kind: 'thread'; id: Id }
  | { kind: 'compose'; params: URLSearchParams }
  | { kind: 'search'; query: string }
  | { kind: 'settings'; page: string };

const SIMPLE = [
  'starred',
  'snoozed',
  'important',
  'sent',
  'scheduled',
  'drafts',
  'all',
  'spam',
  'trash',
  'all-inboxes'
] as const;
const CATEGORIES = ['primary', 'promotions', 'social', 'updates', 'forums'] as const;

export function parseRoute(path: string): Route {
  const url = new URL(path, 'https://mail.google.com');
  const parts = url.pathname
    .replace(/^\/mail(\/u\/\d+)?/, '')
    .split('/')
    .filter(Boolean)
    .map(decodeURIComponent);
  const [head = '', ...rest] = parts;
  const simple = SIMPLE.find((kind) => kind === head);
  if (simple) return { kind: 'list', view: { kind: simple }, path: `/${simple}` };
  const category = head === 'category' && CATEGORIES.find((c) => c === rest[0]);
  if (category)
    return {
      kind: 'list',
      view: { kind: 'inbox', category },
      path: category === 'primary' ? '/' : `/category/${category}`
    };
  if (head === 'label' && rest.length)
    return { kind: 'list', view: { kind: 'label', label: rest.join('/') }, path: labelPath(rest.join('/')) };
  if (head === 'thread' && rest[0]) return { kind: 'thread', id: rest[0] };
  if (head === 'compose') return { kind: 'compose', params: url.searchParams };
  if (head === 'search') return { kind: 'search', query: url.searchParams.get('q') ?? '' };
  if (head === 'settings') return { kind: 'settings', page: rest[0] ?? '' };
  return { kind: 'list', view: { kind: 'inbox', category: 'primary' }, path: '/' };
}
export const labelPath = (name: string): string =>
  `/label/${name.split('/').map(encodeURIComponent).join('/')}`;
export const searchPath = (query: string): string => `/search?q=${encodeURIComponent(query)}`;

export const VIEW_NAMES: Record<string, string> = {
  '/': 'Primary',
  '/category/promotions': 'Promotions',
  '/category/social': 'Social',
  '/category/updates': 'Updates',
  '/category/forums': 'Forums',
  '/all-inboxes': 'All inboxes',
  '/starred': 'Starred',
  '/snoozed': 'Snoozed',
  '/important': 'Important',
  '/sent': 'Sent',
  '/scheduled': 'Scheduled',
  '/drafts': 'Drafts',
  '/all': 'All mail',
  '/spam': 'Spam',
  '/trash': 'Trash'
};
