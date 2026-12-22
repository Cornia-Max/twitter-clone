import cn from 'clsx';
import { openUrl } from '@/os/api';
import { Menu as PlainMenu } from '@/ui/menu';
import { MARK, WORDMARK } from '../engine/logo';
import css from './deals.module.css';
import type { ButtonHTMLAttributes, ComponentProps, InputHTMLAttributes, ReactNode } from 'react';

/** On everything that starts its own layer: Docusign has no dark mode. */
export const ROOT = cn(css.root, 'light');

export const Menu = ({ className, ...props }: ComponentProps<typeof PlainMenu>): React.JSX.Element => (
  <PlainMenu
    itemClassName='min-h-10 cursor-pointer px-4 py-2 text-[14px] hover:bg-[#1300320d] focus:bg-[#1300320d] data-[danger=true]:text-[#c70547]'
    dividerClassName='my-1.5 h-px bg-[#19182326]'
    {...props}
    className={cn(
      ROOT,
      'max-h-full min-w-[180px] overflow-y-auto rounded-[4px] border border-[#19182326] bg-white py-1.5 shadow-[0_4px_16px_rgba(19,0,50,0.18)]',
      className
    )}
  />
);

export function Logo({ height = 22, ink = '#000' }: { height?: number; ink?: string }): React.JSX.Element {
  return (
    <svg viewBox='0 0 1200 241.4' height={height} width={height * 4.97} role='img' aria-label='Docusign'>
      <path fill={ink} d={WORDMARK} />
      {MARK.map(({ d, fill }) => (
        <path key={d} d={d} fill={fill ?? '#000'} />
      ))}
    </svg>
  );
}

const LOOK = {
  primary: 'bg-[#4c00ff] text-white hover:bg-[#3d00cc] disabled:bg-[#4c00ff]/40',
  dark: 'bg-[#260559] text-white hover:bg-[#130032] disabled:bg-[#260559]/40',
  outline: 'border border-[#13003280] bg-white hover:bg-[#1300320d] disabled:opacity-40',
  soft: 'bg-[#1300320d] hover:bg-[#1300321a] disabled:opacity-40',
  danger: 'border border-[#c70547] bg-white text-[#c70547] hover:bg-[#c705470d] disabled:opacity-40',
  yellow: 'bg-[#ffd65b] text-[#130032] hover:bg-[#ffcc33] disabled:opacity-50'
};

export function Button({
  look = 'primary',
  className,
  small,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  look?: keyof typeof LOOK;
  small?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      {...props}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-[4px] font-medium whitespace-nowrap transition-colors',
        small ? 'h-8 px-3 text-[14px]' : 'h-10 px-4 text-[16px]',
        LOOK[look],
        className
      )}
    />
  );
}

export const INPUT =
  'w-full rounded-[4px] border border-[#130032a6] bg-white px-3 text-[16px] outline-none placeholder:text-[#13003299] focus:border-[#37039e] focus:ring-1 focus:ring-[#37039e]';

export function Field({
  label,
  required,
  error,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  hint?: ReactNode;
}): React.JSX.Element {
  return (
    <label className='block text-left'>
      <span className='mb-1 block text-[14px] leading-5 font-medium'>
        {label} {required && <span className='text-[#c70547]'>*</span>}
      </span>
      <input
        {...props}
        required={required}
        aria-invalid={!!error}
        className={cn(INPUT, 'h-10', error && 'border-[#c70547]')}
      />
      {error && <span className='mt-1 block text-[13px] text-[#c70547]'>{error}</span>}
      {hint && <span className='mt-1 block text-[12px] text-[#130032b3]'>{hint}</span>}
    </label>
  );
}

export const usDate = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' });
export const usTime = (at: number): string =>
  new Date(at)
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })
    .toLowerCase()
    .replace(/\u202f/g, ' ');
export const longDate = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });

export function Empty({ title, children }: { title: string; children?: ReactNode }): React.JSX.Element {
  return (
    <div className='mx-auto flex max-w-[420px] flex-col items-center px-6 py-16 text-center'>
      <svg viewBox='0 0 194 194' width='56' height='56' className='mb-5 opacity-90' aria-hidden>
        {MARK.map(({ d, fill }) => (
          <path key={d} d={d} fill={fill ?? '#130032'} />
        ))}
      </svg>
      <p className='text-[20px] leading-7'>{title}</p>
      {children && <div className='mt-2 text-[14px] leading-5 text-[#130032b3]'>{children}</div>}
    </div>
  );
}

/** A link that leaves Docusign. */
export const Out = ({
  href,
  className,
  children
}: {
  href: string;
  className?: string;
  children: ReactNode;
}): React.JSX.Element => (
  <button
    type='button'
    role='link'
    onClick={() => openUrl(href)}
    className={cn('hover:underline', className)}
  >
    {children}
  </button>
);

const TONE = {
  green: ['#b5f1d8', '#00805a'],
  teal: ['#dbf9fd', '#07485a'],
  magenta: ['#fef0f7', '#8a0053'],
  orange: ['#fce1c2', '#b23a00'],
  grey: ['#eeeeee', '#5a5a5a']
} as const;
export type Tone = keyof typeof TONE;

/** The small coloured state label of the agreement lists. */
export const Tag = ({ tone, children }: { tone: Tone; children: ReactNode }): React.JSX.Element => (
  <span
    className='inline-flex h-7 shrink-0 items-center gap-2 rounded-[4px] px-2.5 text-[13px] font-medium whitespace-nowrap'
    style={{ background: TONE[tone][0], color: TONE[tone][1] }}
  >
    <span className='size-2 rounded-full bg-current' />
    {children}
  </span>
);
