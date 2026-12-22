import cn from 'clsx';
import { X } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { useApp } from './app';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { DialogProps } from '@/ui/dialog';
import type { MenuEntry } from '@/ui/menu';
import type { Align, Side } from '@/ui/place';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export const RING = 'outline-none focus-visible:ring-2 focus-visible:ring-(--link)/60';

/** A button that is only its picture. `label` is what it says to those who cannot see it. */
export const IconButton = ({
  label,
  className,
  children,
  ...props
}: ButtonProps & { label: string }): React.JSX.Element => (
  <button
    type='button'
    aria-label={label}
    title={label}
    {...props}
    className={cn(
      'grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-(--soft) hover:bg-(--hover) hover:text-(--ink) disabled:cursor-default disabled:opacity-40',
      RING,
      className
    )}
  >
    {children}
  </button>
);

export const Main = ({ className, ...props }: ButtonProps): React.JSX.Element => (
  <button
    type='button'
    {...props}
    className={cn(
      'inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg bg-(--button) px-4 text-sm font-medium text-(--button-ink) hover:opacity-88 disabled:cursor-default disabled:opacity-40',
      RING,
      className
    )}
  />
);
export const Outline = ({ className, ...props }: ButtonProps): React.JSX.Element => (
  <button
    type='button'
    {...props}
    className={cn(
      'inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-(--line) bg-transparent px-4 text-sm font-medium text-(--ink) hover:bg-(--hover) disabled:cursor-default disabled:opacity-40',
      RING,
      className
    )}
  />
);
export const TextLink = ({ className, ...props }: ButtonProps): React.JSX.Element => (
  <button
    type='button'
    {...props}
    className={cn(
      'cursor-pointer rounded-sm text-(--link) hover:underline disabled:cursor-default disabled:opacity-60',
      RING,
      className
    )}
  />
);

/** Menus and dialogs open outside of the app's own box, so they bring its colours with them. */
export function AppMenu({
  trigger,
  items,
  align,
  side,
  label,
  className
}: {
  trigger: ReactNode;
  items: MenuEntry[];
  align?: Align;
  side?: Side;
  label?: string;
  className?: string;
}): React.JSX.Element {
  const { theme, skin } = useApp();
  return (
    <Menu
      trigger={trigger}
      items={items}
      align={align}
      side={side}
      label={label}
      className={cn(
        theme,
        skin.menu,
        'min-w-52 border border-(--line) bg-(--menu)! p-1.5 text-[14px] shadow-[0_8px_30px_rgb(0_0_0/0.14)]',
        className
      )}
      itemClassName={cn(
        skin.menuItem,
        'cursor-pointer px-2.5 py-2 text-(--ink) focus:bg-(--hover) data-[danger=true]:text-(--danger) [&_.opacity-65]:text-(--soft) [&_.opacity-65]:opacity-100'
      )}
      dividerClassName='my-1 border-t border-(--line)'
    />
  );
}

export function AppDialog({
  className,
  title,
  children,
  ...props
}: DialogProps & { title?: ReactNode }): React.JSX.Element {
  const { theme } = useApp();
  return (
    <Dialog
      {...props}
      className={cn(
        theme,
        '@container max-h-full w-full overflow-y-auto rounded-2xl bg-(--menu)! p-6 text-[14px] leading-5 shadow-2xl',
        !className?.includes('max-w-') && 'max-w-md',
        className
      )}
    >
      {title && (
        <div className='mb-3 flex items-start gap-3'>
          <h2 className='min-w-0 flex-1 text-lg leading-6 font-semibold'>{title}</h2>
          {props.dismissable !== false && (
            <IconButton label='Close' className='-mt-1 -mr-2' onClick={props.onClose}>
              <X size={19} />
            </IconButton>
          )}
        </div>
      )}
      {children}
    </Dialog>
  );
}

export const FIELD =
  'w-full rounded-lg border border-(--box-line) bg-(--box) px-3 py-2 text-[15px] leading-6 text-(--ink) outline-none placeholder:text-(--faint) focus:border-(--link) focus:ring-1 focus:ring-(--link)';

export const Switch = ({
  on,
  onChange,
  label
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
}): React.JSX.Element => (
  <button
    type='button'
    role='switch'
    aria-checked={on}
    aria-label={label}
    onClick={() => onChange(!on)}
    className={cn(
      'relative h-5.5 w-9.5 shrink-0 cursor-pointer rounded-full transition-colors',
      RING,
      on ? 'bg-(--link)' : 'bg-(--faint)/50'
    )}
  >
    <span
      className={cn(
        'absolute top-0.5 left-0.5 size-4.5 rounded-full bg-white shadow transition-transform',
        on && 'translate-x-4'
      )}
    />
  </button>
);
