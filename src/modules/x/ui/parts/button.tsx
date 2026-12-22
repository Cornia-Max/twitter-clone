import cn from 'clsx';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Look = 'solid' | 'accent' | 'outline' | 'outline-accent' | 'danger' | 'outline-danger' | 'text';

const LOOKS: Record<Look, string> = {
  solid: 'bg-(--x-solid) text-(--x-on-solid) hover:bg-(--x-solid-hover)',
  accent: 'bg-(--x-accent) text-(--x-on-accent) hover:brightness-90',
  outline: 'border border-(--x-line-strong) text-(--x-text) hover:bg-(--x-press)',
  'outline-accent': 'border border-(--x-line-strong) text-(--x-accent) hover:bg-(--x-accent-soft)',
  danger: 'bg-(--x-danger) text-white hover:brightness-90',
  'outline-danger': 'border border-(--x-line-strong) text-(--x-danger) hover:bg-(--x-danger)/10',
  text: 'text-(--x-accent) hover:underline'
};
const SIZES = {
  xs: 'h-6 px-3 text-[13px]',
  sm: 'h-8 px-4 text-[14px]',
  md: 'h-9 px-4 text-[15px]',
  lg: 'h-11 px-6 text-[15px]',
  xl: 'h-[52px] px-8 text-[17px]'
};

/** X's pill buttons. */
export function XButton({
  look = 'solid',
  size = 'md',
  className,
  ...props
}: { look?: Look; size?: keyof typeof SIZES } & ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element {
  return (
    <button
      type='button'
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1 rounded-full font-bold whitespace-nowrap transition-[background-color,filter,opacity] duration-200 disabled:cursor-default disabled:opacity-50',
        LOOKS[look],
        look === 'text' ? 'font-normal!' : SIZES[size],
        className
      )}
      {...props}
    />
  );
}

/** A round button that is only an icon. `label` is what screen readers and the tooltip say. */
export function IconButton({
  label,
  children,
  className,
  tone = 'plain',
  ...props
}: {
  label: string;
  children: ReactNode;
  tone?: 'plain' | 'accent' | 'dark';
} & ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      className={cn(
        'grid size-[34px] shrink-0 place-items-center rounded-full transition-colors duration-200 disabled:cursor-default disabled:opacity-50',
        tone === 'plain' && 'text-(--x-text) hover:bg-(--x-press)',
        tone === 'accent' && 'text-(--x-accent) hover:bg-(--x-accent-soft)',
        tone === 'dark' &&
          'bg-[rgb(15_20_25/0.75)] text-white backdrop-blur-xs hover:bg-[rgb(39_44_48/0.75)]',
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
