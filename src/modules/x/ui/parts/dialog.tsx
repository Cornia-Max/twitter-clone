import cn from 'clsx';
import { Dialog } from '@/ui/dialog';
import { Icon } from '../core/icons';
import { useXClass } from '../core/theme';
import { IconButton, XButton } from './button';
import type { DialogProps } from '@/ui/dialog';
import type { ReactNode } from 'react';

/** X's 600 px modal; on a phone it covers the screen. */
export function XDialog({
  className,
  backdropClassName,
  fill = true,
  ...props
}: DialogProps & {
  /** False keeps it a small card on phones too. */
  fill?: boolean;
}): React.JSX.Element {
  const theme = useXClass();
  return (
    <Dialog
      fullScreenOnNarrow={fill}
      placement={fill ? 'top' : 'center'}
      backdropClassName={cn(theme, 'bg-(--x-scrim)!', backdropClassName)}
      className={cn(theme, 'rounded-2xl', fill && 'w-[600px]', className)}
      {...props}
    />
  );
}

/** Sticky top row of a dialog: close or back, title, action. */
export function DialogHeader({
  title,
  onClose,
  back,
  children
}: {
  title?: ReactNode;
  onClose: () => void;
  back?: boolean;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <header className='sticky top-0 z-10 flex h-[53px] shrink-0 items-center gap-6 bg-(--x-glass) px-2 backdrop-blur-md'>
      <IconButton label={back ? 'Back' : 'Close'} onClick={onClose} className='ml-1'>
        <Icon name={back ? 'back' : 'close'} />
      </IconButton>
      <h2 className='min-w-0 flex-1 truncate text-xl leading-6 font-bold'>{title}</h2>
      {children && <div className='flex items-center gap-2 pr-2'>{children}</div>}
    </header>
  );
}

/** The small "are you sure" card. */
export function ConfirmDialog({
  open,
  title,
  text,
  confirm,
  cancel = 'Cancel',
  danger,
  onConfirm,
  onCancel,
  onDismiss = onCancel
}: {
  open: boolean;
  title: string;
  text: ReactNode;
  confirm: string;
  cancel?: string | false;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Escape and a click outside, when that is not the same as the second button. */
  onDismiss?: () => void;
}): React.JSX.Element {
  return (
    <XDialog
      open={open}
      onClose={onDismiss}
      label={title}
      fill={false}
      role='alertdialog'
      className='w-80 p-8'
    >
      <h2 className='text-xl leading-6 font-bold'>{title}</h2>
      <p className='mt-2 text-(--x-dim)'>{text}</p>
      <div className='mt-6 flex flex-col gap-3'>
        <XButton look={danger ? 'danger' : 'solid'} size='lg' onClick={onConfirm} data-autofocus>
          {confirm}
        </XButton>
        {cancel && (
          <XButton look='outline' size='lg' onClick={onCancel}>
            {cancel}
          </XButton>
        )}
      </div>
    </XDialog>
  );
}
