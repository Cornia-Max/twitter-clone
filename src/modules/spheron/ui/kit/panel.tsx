import cn from 'clsx';
import { css } from './theme';
import type { CSSProperties, ReactNode } from 'react';

/*
 * Defaults a caller may replace carry the :where(&) variant: it has no specificity, so any class passed in wins.
 */

/** Cut corner at the top right; the border follows the cut. */
const corner = (cut: number): CSSProperties => ({
  clipPath: `polygon(0 0, calc(100% - ${cut}px) 0, 100% ${cut}px, 100% 100%, 0 100%)`
});

/** The signature card: square, with one cut corner. The look is painted behind, so menus inside are never clipped. */
export function Panel({
  children,
  className,
  tone = 'plain',
  fill = 'card',
  pattern,
  cut = 14
}: {
  children: ReactNode;
  className?: string;
  tone?: 'plain' | 'blue' | 'balance';
  fill?: 'card' | 'inner' | 'balance' | 'accent';
  pattern?: 'dots' | 'grid';
  cut?: number;
}): React.JSX.Element {
  const width = tone === 'balance' ? 2 : 1;
  return (
    <div className={cn('relative isolate min-w-0', className)}>
      <span
        aria-hidden
        className={cn(
          'absolute inset-0 -z-10',
          tone === 'plain' ? 'bg-(--line)' : tone === 'balance' ? css.balance : css.blue
        )}
        style={corner(cut)}
      />
      <span
        aria-hidden
        className={cn(
          'absolute -z-10',
          fill === 'card' && 'bg-(--card)',
          fill === 'inner' && 'bg-(--inner)',
          fill === 'balance' && 'bg-(--card) dark:bg-[#09090b]',
          fill === 'accent' && 'bg-(--accent)',
          pattern && css[pattern]
        )}
        style={{ inset: width, ...corner(cut - width * 0.586) }}
      />
      {children}
    </div>
  );
}

/** Square box inside a card. `mark` draws the short coloured line on its left edge. */
export const Box = ({
  children,
  className,
  mark
}: {
  children: ReactNode;
  className?: string;
  mark?: 'blue' | 'grey' | 'amber' | 'red';
}): React.JSX.Element => (
  <div className={cn('relative min-w-0 border border-(--hair) [:where(&)]:bg-(--inner)', className)}>
    {mark && (
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-3 left-0 w-0.5',
          { blue: 'bg-(--accent)', grey: 'bg-(--raised)', amber: 'bg-[#f0883e]', red: 'bg-(--bad)' }[mark]
        )}
      />
    )}
    {children}
  </div>
);

export const IconBox = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <span
    aria-hidden
    className={cn('grid size-10 shrink-0 place-items-center border border-(--hair)', className)}
  >
    {children}
  </span>
);

/** Small capitals in mono, the label style used everywhere. */
export const Caps = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <span
    className={cn(
      'font-mono tracking-[0.17em] uppercase [:where(&)]:text-[10px] [:where(&)]:text-(--muted)',
      className
    )}
  >
    {children}
  </span>
);

/** '— AUTHENTICATION' above a card title. */
export const Eyebrow = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <p className='flex items-center gap-2'>
    <span aria-hidden className='h-px w-[11px] bg-(--accent)' />
    <Caps>{children}</Caps>
  </p>
);

export const Square = ({ className }: { className?: string }): React.JSX.Element => (
  <span
    aria-hidden
    className={cn('inline-block shrink-0 [:where(&)]:size-1.5 [:where(&)]:bg-(--accent)', className)}
  />
);

/** '01 Overview  Your balance …' above a part of a page. */
export const SectionHead = ({
  number,
  title,
  hint
}: {
  number: string;
  title: string;
  hint: string;
}): React.JSX.Element => (
  <div className='flex items-center gap-3'>
    <span className='grid h-6 w-[33px] shrink-0 place-items-center bg-(--accent) font-mono text-[11px] tracking-[0.12em] text-white'>
      {number}
    </span>
    <h2 className='flex min-w-0 flex-wrap items-baseline gap-x-3 font-mono text-base'>
      {title}
      <span className='font-sans text-xs text-(--muted)'>{hint}</span>
    </h2>
    <span aria-hidden className='ml-auto hidden h-px w-16 shrink-0 bg-(--hair) @3xl:block' />
  </div>
);

/** Title with its blue full stop, subtitle and today's date. */
export const PageHead = ({
  title,
  hint,
  aside,
  small
}: {
  title: string;
  hint: ReactNode;
  aside?: ReactNode;
  /** Settings has a smaller head than the other pages. */
  small?: boolean;
}): React.JSX.Element => (
  <header>
    <h1
      className={cn(
        'font-mono text-[34px] leading-tight font-bold',
        small ? '@3xl:text-[42px] @3xl:leading-[50px]' : '@3xl:text-[46px] @3xl:leading-[56px]'
      )}
    >
      {title}
      <span className='text-(--accent)'>.</span>
    </h1>
    <div className='mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3'>
      <p className={cn('text-(--soft)', small ? 'text-[14px]' : 'text-[15px]')}>{hint}</p>
      {aside}
    </div>
    <span aria-hidden className='mt-6 block h-px bg-linear-to-r from-(--line) to-transparent' />
  </header>
);
