import cn from 'clsx';
import { Menu } from '@/ui/menu';
import { useXClass } from '../core/theme';
import type { ComponentProps } from 'react';

const PANEL = 'min-w-[200px] max-w-[384px] rounded-xl py-0 shadow-(--x-shadow)';
const ITEM =
  'px-4 py-3 text-[15px] leading-5 font-bold focus:bg-(--x-hover) data-[danger=true]:text-(--x-danger)';

/** The menus of X: bold rows with an icon in front. */
export function XMenu({
  className,
  itemClassName,
  ...props
}: ComponentProps<typeof Menu>): React.JSX.Element {
  const theme = useXClass();
  return (
    <Menu
      className={cn(theme, PANEL, className)}
      itemClassName={cn(ITEM, itemClassName)}
      dividerClassName='h-px bg-(--x-line)'
      gap={0}
      {...props}
    />
  );
}
