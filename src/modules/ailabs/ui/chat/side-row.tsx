import cn from 'clsx';
import { RING } from './kit';
import type { ReactNode } from 'react';

export const SideRow = ({
  icon,
  children,
  active,
  onClick,
  className
}: {
  icon?: ReactNode;
  children: ReactNode;
  active?: boolean;
  onClick: () => void;
  className?: string;
}): React.JSX.Element => (
  <button
    type='button'
    aria-current={active ? 'page' : undefined}
    onClick={onClick}
    className={cn(
      'flex w-full shrink-0 cursor-pointer items-center text-left',
      RING,
      active ? 'bg-(--select)' : 'hover:bg-(--hover)',
      className
    )}
  >
    {icon && <span className='grid size-5 shrink-0 place-items-center'>{icon}</span>}
    <span className='min-w-0 flex-1 truncate'>{children}</span>
  </button>
);
