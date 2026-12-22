import { createContext, useContext, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft } from 'lucide-react';
import { FOCUS, RadioMark, Toggle } from '../shared/controls';
import type { ReactNode } from 'react';

export interface Nav {
  navigate: (to: string, options?: { replace?: boolean }) => void;
  back: () => void;
  /** List and page side by side. */
  wide: boolean;
  /** The page stands next to the list that opened it, so it needs no back arrow. */
  top: boolean;
}
export const NavContext = createContext<Nav>({
  navigate: () => undefined,
  back: () => undefined,
  wide: false,
  top: false
});
export const useNav = (): Nav => useContext(NavContext);

/** A sub-page: the large title scrolls away and reappears small in the bar. */
export function Page({ title, children }: { title: string; children: ReactNode }): React.JSX.Element {
  const { back, top } = useNav();
  const [scrolled, setScrolled] = useState(false);
  return (
    <div
      data-page={title}
      className='thin-scrollbar h-full overflow-x-hidden overflow-y-auto overscroll-contain'
      onScroll={(event) => {
        if (event.target === event.currentTarget) setScrolled(event.currentTarget.scrollTop > 52);
      }}
    >
      <header
        className={cn(
          'sticky top-0 z-10 flex h-16 items-center gap-1 border-b bg-(--m-bg) px-2 transition-colors',
          scrolled ? 'border-(--m-hair)' : 'border-transparent'
        )}
      >
        {!top && (
          <button
            aria-label='Back'
            className={`grid h-12 w-12 shrink-0 place-items-center rounded-full hover:bg-(--m-text)/8 ${FOCUS}`}
            onClick={back}
          >
            <ArrowLeft size={24} />
          </button>
        )}
        <span
          aria-hidden
          className={cn(
            'min-w-0 flex-1 truncate pl-2 text-[22px] transition-[opacity,translate] duration-200',
            scrolled ? 'opacity-100' : 'translate-y-1.5 opacity-0'
          )}
        >
          {title}
        </span>
      </header>
      <div className='mx-auto w-full max-w-[680px] px-4 pb-10'>
        <h1
          className={cn(
            'px-2 pb-6 text-[32px] leading-10 transition-opacity duration-200',
            top ? '-mt-2' : 'pt-7',
            scrolled && 'opacity-0'
          )}
        >
          {title}
        </h1>
        <div className='flex flex-col gap-6'>{children}</div>
      </div>
    </div>
  );
}

const CELL = 'rounded-[4px] bg-(--m-card) first:rounded-t-[20px] last:rounded-b-[20px]';

/** Related rows, set apart from each other by a hairline gap and from the next group by air. */
export function Group({
  title,
  note,
  children,
  role,
  label
}: {
  title?: string;
  /** Small print below the group. */
  note?: ReactNode;
  children: ReactNode;
  role?: 'radiogroup';
  label?: string;
}): React.JSX.Element {
  return (
    <section>
      {title && <h2 className='px-3 pb-2.5 text-[14px] font-medium text-(--m-accent)'>{title}</h2>}
      <div role={role} aria-label={label} className='flex flex-col gap-0.5'>
        {children}
      </div>
      {note && <p className='px-3 pt-2.5 text-[13px] leading-[18px] text-(--m-sub)'>{note}</p>}
    </section>
  );
}

/** Free content with the look of a row. */
export const Cell = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => <div className={cn(CELL, 'px-5 py-4', className)}>{children}</div>;

interface RowProps {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  /** At the end of the line: a value, a mark. */
  end?: ReactNode;
  danger?: boolean;
  selected?: boolean;
}

function RowBody({ icon, title, detail, end, danger }: RowProps): React.JSX.Element {
  return (
    <>
      {icon && <span className='flex w-10 shrink-0 justify-center'>{icon}</span>}
      <span className='min-w-0 flex-1'>
        <span className={cn('block text-[16px] leading-[22px]', danger && 'text-(--m-error)')}>{title}</span>
        {detail && (
          <span className='mt-0.5 block text-[14px] leading-[19px] break-words text-(--m-sub)'>{detail}</span>
        )}
      </span>
      {end && <span className='shrink-0 text-[14px] text-(--m-sub)'>{end}</span>}
    </>
  );
}
const ROW = 'flex min-h-[72px] w-full items-center gap-4 px-4 py-3 text-left';
const TAP = `${FOCUS} transition-[background-color,border-radius] duration-150 hover:bg-[color-mix(in_oklab,var(--m-text)_6%,var(--m-card))] active:rounded-[20px] focus-visible:-outline-offset-2 disabled:pointer-events-none disabled:opacity-45`;

/** A line of settings: a button when it leads somewhere, plain text when it only tells something. */
export function Row({
  to,
  onClick,
  disabled,
  ...body
}: RowProps & { to?: string; onClick?: () => void; disabled?: boolean }): React.JSX.Element {
  const { navigate } = useNav();
  if (!to && !onClick)
    return (
      <div className={cn(CELL, ROW)}>
        <RowBody {...body} />
      </div>
    );
  return (
    <button
      aria-current={body.selected ? 'page' : undefined}
      disabled={disabled}
      className={cn(
        CELL,
        ROW,
        TAP,
        'aria-[current=page]:bg-(--m-tonal) aria-[current=page]:text-(--m-on-tonal)'
      )}
      onClick={onClick ?? (() => to && navigate(to))}
    >
      <RowBody {...body} />
    </button>
  );
}

export function SwitchRow({
  on,
  onChange,
  disabled,
  ...body
}: Omit<RowProps, 'end'> & {
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      role='switch'
      aria-checked={on}
      disabled={disabled}
      className={cn(CELL, ROW, TAP)}
      onClick={() => onChange(!on)}
    >
      <RowBody {...body} />
      <Toggle on={on} />
    </button>
  );
}

/** The one switch a page is about, as a coloured bar on top. */
export function MainSwitch({
  label,
  on,
  onChange
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}): React.JSX.Element {
  return (
    <button
      role='switch'
      aria-checked={on}
      className={cn(
        'flex min-h-[72px] items-center gap-4 rounded-full px-6 py-3 text-left text-[18px] transition-colors',
        on ? 'bg-(--m-tonal) text-(--m-on-tonal)' : 'bg-(--m-card)',
        FOCUS
      )}
      onClick={() => onChange(!on)}
    >
      <span className='flex-1'>{label}</span>
      <Toggle on={on} />
    </button>
  );
}

export function RadioRow({
  on,
  onSelect,
  disabled,
  ...body
}: Omit<RowProps, 'icon'> & { on: boolean; onSelect: () => void; disabled?: boolean }): React.JSX.Element {
  return (
    <button
      role='radio'
      aria-checked={on}
      disabled={disabled}
      className={cn(CELL, ROW, TAP, on && 'bg-(--m-tonal) text-(--m-on-tonal) hover:bg-(--m-tonal)')}
      onClick={onSelect}
    >
      <span className='flex w-10 shrink-0 justify-center'>
        <RadioMark on={on} />
      </span>
      <RowBody {...body} />
    </button>
  );
}

const TONES = {
  blue: ['#c3d7ff', '#0b3a82'],
  sky: ['#bfe5ff', '#004a70'],
  teal: ['#aeeadf', '#00504a'],
  green: ['#bdeec0', '#0d5223'],
  lime: ['#dbeba4', '#3d4c00'],
  amber: ['#ffe08a', '#594200'],
  orange: ['#ffd2b0', '#743500'],
  red: ['#ffc9c3', '#8c1d18'],
  pink: ['#ffc8dc', '#7d1f48'],
  purple: ['#e2d0ff', '#4f2d8c'],
  grey: ['#dfe1e8', '#3c4049']
} as const;
export type Tone = keyof typeof TONES;

/** The round, coloured icon in front of a category. */
export const Badge = ({ tone, children }: { tone: Tone; children: ReactNode }): React.JSX.Element => (
  <span
    className='grid h-10 w-10 place-items-center rounded-full [&>svg]:h-[21px] [&>svg]:w-[21px]'
    style={{ background: TONES[tone][0], color: TONES[tone][1] }}
  >
    {children}
  </span>
);

/** Thin line icon for rows inside a page. */
export const Line = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <span className='text-(--m-sub) [&>svg]:h-6 [&>svg]:w-6 [&>svg]:stroke-[1.75]'>{children}</span>
);

export const Empty = ({
  icon,
  title,
  children
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}): React.JSX.Element => (
  <div className='flex flex-col items-center px-8 py-14 text-center'>
    <span className='mb-4 text-(--m-sub) [&>svg]:h-10 [&>svg]:w-10 [&>svg]:stroke-[1.5]'>{icon}</span>
    <p className='text-[17px]'>{title}</p>
    {children && <p className='mt-1.5 max-w-xs text-[14px] leading-5 text-(--m-sub)'>{children}</p>}
  </div>
);

/** Used and left, as one bar. */
export function Meter({
  share,
  label,
  over
}: {
  share: number;
  label: string;
  over?: boolean;
}): React.JSX.Element {
  const width = Math.max(0, Math.min(1, share)) * 100;
  return (
    <div
      role='meter'
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(width)}
      className='flex h-4 gap-1'
    >
      {width > 0 && (
        <span
          className={cn(
            'min-w-3 rounded-full transition-[width] duration-500',
            over ? 'bg-(--m-error)' : 'bg-(--m-accent)'
          )}
          style={{ width: `${width}%` }}
        />
      )}
      <span className='flex-1 rounded-full bg-(--m-tonal)' />
    </div>
  );
}
