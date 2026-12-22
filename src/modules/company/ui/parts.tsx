import { useContext } from 'react';
import cn from 'clsx';
import { ChevronRight } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { FILL, FOCUS, LookContext, PRESS, QUIET } from './look';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export const Primary = ({ className, children, ...rest }: ButtonProps): React.JSX.Element => (
  <button
    type='button'
    {...rest}
    className={cn(
      'h-14 min-w-0 rounded-[20px] bg-(--go) px-5 text-[17px] font-semibold text-(--go-on) active:rounded-[14px] disabled:opacity-45',
      'transition-[border-radius,transform,opacity] duration-200 active:scale-[.985]',
      FOCUS,
      'focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#1a1d23]',
      className
    )}
  >
    {children}
  </button>
);

export const Quiet = ({ className, children, ...rest }: ButtonProps): React.JSX.Element => (
  <button
    type='button'
    {...rest}
    className={cn(
      'h-14 rounded-[20px] px-5 text-[16px] font-medium disabled:opacity-45',
      FILL,
      PRESS,
      FOCUS,
      className
    )}
  >
    {children}
  </button>
);

export const Link = ({ className, children, ...rest }: ButtonProps): React.JSX.Element => (
  <button
    type='button'
    {...rest}
    className={cn(
      'rounded-md py-1 text-[14px] font-semibold text-(--co-text) disabled:opacity-50',
      FOCUS,
      className
    )}
  >
    {children}
  </button>
);

export function Row({
  icon,
  title,
  detail,
  end,
  danger,
  onClick
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  end?: ReactNode;
  danger?: boolean;
  onClick?: () => void;
}): React.JSX.Element {
  const inside = (
    <>
      {icon}
      <span className='min-w-0 flex-1'>
        <span
          className={cn(
            'block truncate text-[16px] font-medium',
            danger && 'text-[#c02b2b] dark:text-[#ff9a92]'
          )}
        >
          {title}
        </span>
        {detail && <span className={cn('block text-[14px] leading-5', QUIET)}>{detail}</span>}
      </span>
      {end ?? (onClick && <ChevronRight size={18} className={cn('shrink-0', QUIET)} aria-hidden />)}
    </>
  );
  const look = 'flex w-full min-h-14 items-center gap-3.5 px-5 py-2.5 text-left';
  return onClick ? (
    <button
      type='button'
      onClick={onClick}
      className={cn(look, FOCUS, 'focus-visible:ring-inset active:bg-black/4 dark:active:bg-white/5')}
    >
      {inside}
    </button>
  ) : (
    <div className={look}>{inside}</div>
  );
}

/** Everything that opens over the page. */
export function Sheet({
  title,
  label = title,
  action,
  onClose,
  children,
  className
}: {
  title: string;
  label?: string;
  /** Next to the title. */
  action?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  const look = useContext(LookContext);
  return (
    <Dialog
      open
      onClose={onClose}
      label={label}
      placement='sheet'
      style={look}
      className='max-h-[92cqh] w-full max-w-[520px] overflow-y-auto rounded-t-[32px] bg-white pt-6 pb-6 font-google text-[#15181d] dark:bg-[#1a1d23] dark:text-[#eceef2]'
    >
      <div className='flex items-center justify-between gap-4 px-6 pb-2'>
        <h2 className='text-[22px] leading-7 font-semibold tracking-[-0.02em]'>{title}</h2>
        {action}
      </div>
      <div className={className}>{children}</div>
    </Dialog>
  );
}
