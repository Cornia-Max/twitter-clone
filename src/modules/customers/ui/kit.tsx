import cn from 'clsx';
import type { ReactNode } from 'react';

export const line = 'border-[color-mix(in_srgb,currentColor_16%,transparent)]';
export const soft = 'opacity-65';

export function Button({
  children,
  onClick,
  disabled,
  quiet
}: {
  children: ReactNode;
  /** Without it, it sends the form it is in. */
  onClick?: () => void;
  disabled?: boolean;
  quiet?: boolean;
}): React.JSX.Element {
  return (
    <button
      type={onClick ? 'button' : 'submit'}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-(--round) px-4 text-[15px] font-medium disabled:cursor-default disabled:opacity-45',
        quiet ? cn('border', line) : 'bg-(--accent) text-(--on-accent)'
      )}
    >
      {children}
    </button>
  );
}

export const Section = ({
  title,
  id,
  children
}: {
  title: string;
  id?: string;
  children: ReactNode;
}): React.JSX.Element => (
  <section id={id} className={cn('border-t py-6', line)}>
    <h2 className='mb-3 text-[19px] font-semibold' style={{ fontFamily: 'var(--heading)' }}>
      {title}
    </h2>
    {children}
  </section>
);
