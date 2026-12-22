import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { Overlay } from '@/os/surface';
import { SEALED, trapTab, useFocusReturn } from './focus';
import type { CSSProperties, ReactNode } from 'react';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Names the dialog for screen readers, usually its title. */
  label: string;
  children: ReactNode;
  /** The panel. It has no look of its own: give it background, radius, width and padding. */
  className?: string;
  style?: CSSProperties;
  /** The dimmed area behind the panel. */
  backdropClassName?: string;
  /** Where the panel sits. `sheet` slides up from the bottom edge, `right`/`left` are full-height drawers. */
  placement?: 'center' | 'top' | 'sheet' | 'left' | 'right';
  /** Covers the whole app on narrow windows (< 640 px), like most products do on phones. */
  fullScreenOnNarrow?: boolean;
  /** Set to false for dialogs that must be answered with one of their buttons. */
  dismissable?: boolean;
  role?: 'dialog' | 'alertdialog';
}

const PLACE = {
  center: 'items-center justify-center p-4',
  top: 'items-start justify-center p-4 pt-[8cqh]',
  sheet: 'items-end justify-center',
  left: 'items-stretch justify-start',
  right: 'items-stretch justify-end'
};
const ENTER: Record<NonNullable<DialogProps['placement']>, Keyframe> = {
  center: { opacity: 0, transform: 'scale(0.97)' },
  top: { opacity: 0, transform: 'translateY(-8px)' },
  sheet: { transform: 'translateY(100%)' },
  left: { transform: 'translateX(-100%)' },
  right: { transform: 'translateX(100%)' }
};

function DialogPanel({
  onClose,
  label,
  children,
  className,
  style,
  backdropClassName = 'bg-black/50',
  placement = 'center',
  fullScreenOnNarrow,
  dismissable = true,
  role = 'dialog'
}: Omit<DialogProps, 'open'>): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const pressedBackdrop = useRef(false);
  useFocusReturn(panel);

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const slides = placement === 'sheet' || placement === 'left' || placement === 'right';
    panel.current?.animate?.([ENTER[placement], {}], {
      duration: slides ? 240 : 140,
      easing: 'cubic-bezier(0.2, 0, 0, 1)'
    });
    root.current?.firstElementChild?.animate?.([{ opacity: 0 }, {}], { duration: 140 });
  }, [placement]);

  return (
    <div
      ref={root}
      {...SEALED}
      className='absolute inset-0 overflow-hidden'
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape' && dismissable && !event.defaultPrevented) {
          event.preventDefault();
          onClose();
        }
        trapTab(event, panel.current);
      }}
    >
      <div className={cn('absolute inset-0', backdropClassName)} />
      <div
        className={cn(
          'absolute inset-0 flex',
          PLACE[placement],
          fullScreenOnNarrow && '@max-[40rem]:items-stretch @max-[40rem]:p-0'
        )}
        // A drag that starts inside (selecting text) and ends outside must not close the dialog.
        onPointerDown={(event) => (pressedBackdrop.current = event.target === event.currentTarget)}
        onClick={(event) => {
          if (dismissable && pressedBackdrop.current && event.target === event.currentTarget) onClose();
        }}
      >
        <div
          ref={panel}
          role={role}
          aria-modal
          aria-label={label}
          tabIndex={-1}
          className={cn(
            'relative max-h-full max-w-full overflow-y-auto outline-none',
            className,
            fullScreenOnNarrow &&
              '@max-[40rem]:h-full! @max-[40rem]:max-h-none! @max-[40rem]:w-full! @max-[40rem]:max-w-none! @max-[40rem]:rounded-none!'
          )}
          style={style}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** Modal inside the current app window: dims the app, traps focus, closes on Esc and on a press outside. */
export function Dialog({ open, ...props }: DialogProps): React.JSX.Element | null {
  return open ? (
    <Overlay>
      <DialogPanel {...props} />
    </Overlay>
  ) : null;
}
