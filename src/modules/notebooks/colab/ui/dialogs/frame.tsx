import cn from 'clsx';
import { Dialog } from '@/ui/dialog';
import { useNotebook } from '../context';
import type { ReactNode } from 'react';

/** Google's dialog: title, content that scrolls, buttons at the bottom right. */
export function Frame({
  title,
  children,
  buttons,
  className,
  onClose
}: {
  title: string;
  children: ReactNode;
  buttons?: ReactNode;
  className?: string;
  onClose?: () => void;
}): React.JSX.Element {
  const { view } = useNotebook();
  return (
    <Dialog
      open
      label={title}
      onClose={onClose ?? (() => view.set({ dialog: null }))}
      className={cn(
        'flex max-h-[92cqh] w-[450px] max-w-full flex-col rounded-[28px] bg-(--c-card) text-(--c-text) shadow-2xl',
        className
      )}
    >
      <h2 className='shrink-0 px-6 pt-6 pb-4 text-2xl leading-8'>{title}</h2>
      <div className='min-h-0 flex-1 overflow-y-auto px-6 pb-2'>{children}</div>
      {buttons && <div className='flex shrink-0 flex-wrap justify-end gap-2 px-6 py-5'>{buttons}</div>}
    </Dialog>
  );
}
