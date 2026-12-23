import cn from 'clsx';
import { Menu } from '@/ui/menu';
import { useNav } from '../core/nav';
import { useXClass } from '../core/theme';
import type { ComponentProps } from 'react';

const PANEL = 'min-w-[200px] max-w-[384px] rounded-xl py-0 shadow-(--x-shadow)';
const SHEET =
  "rounded-t-[20px] pb-7 before:mx-auto before:my-3 before:block before:h-1 before:w-9 before:rounded-full before:bg-(--x-line-strong) before:content-['']";
const ITEM =
  'px-4 py-3 text-[15px] leading-5 font-bold focus:bg-(--x-hover) data-[danger=true]:text-(--x-danger)';
const ROW = 'min-h-[52px] gap-4! px-5 text-[16px]!';

/** The menus of X: bold rows with an icon in front. On a phone they come up from the bottom edge. */
export function XMenu({
  className,
  itemClassName,
  sheet = true,
  ...props
}: ComponentProps<typeof Menu>): React.JSX.Element {
  const theme = useXClass();
  const up = useNav().layout === 'narrow' && sheet;
  return (
    <Menu
      className={cn(theme, up ? SHEET : PANEL, className)}
      itemClassName={cn(ITEM, up && ROW, itemClassName)}
      dividerClassName='h-px bg-(--x-line)'
      backdropClassName={up ? 'bg-black/50' : undefined}
      gap={0}
      sheet={up}
      {...props}
    />
  );
}
