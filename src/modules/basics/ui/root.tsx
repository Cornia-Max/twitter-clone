import { Fragment, useEffect, useId } from 'react';
import cn from 'clsx';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { Overlay } from '@/os/surface';
import { M3, Palette } from './kit';
import type { CSSProperties, ReactNode } from 'react';

interface Asked {
  id: string;
  host: string;
  render: (close: (value?: unknown) => void) => ReactNode;
  resolve: (value: unknown) => void;
}
const dialogs = createSlice('basics_dialogs', () => ({ open: [] as Asked[] }), { persist: false });

/** The app window that was used last; dialogs opened from code belong there. */
let host = '';

/** Shows a dialog in the app that is being used, and resolves with what it was closed with. */
export function ask<T>(render: (close: (value?: T) => void) => ReactNode): Promise<T | undefined> {
  return new Promise((resolve) =>
    dialogs.set((s) => {
      s.open.push({
        id: newId('dialog'),
        host,
        render: render as Asked['render'],
        resolve: resolve as Asked['resolve']
      });
    })
  );
}

const close = ({ id, resolve }: Asked, value?: unknown): void => {
  dialogs.set((s) => void (s.open = s.open.filter((d) => d.id !== id)));
  resolve(value);
};

/** Outermost element of every app here: Google's colours and room for dialogs. */
export function Root({
  className,
  palette = '',
  style,
  children
}: {
  className?: string;
  /** The app's own colours: important, and for both themes. */
  palette?: string;
  style?: CSSProperties;
  children: ReactNode;
}): React.JSX.Element {
  const id = useId();
  const open = dialogs.use((s) => s.open).filter((d) => d.host === id);
  useEffect(() => {
    host = id;
    return () => {
      for (const dialog of dialogs.get().open) if (dialog.host === id) close(dialog);
    };
  }, [id]);
  const mine = (): void => void (host = id);
  return (
    <div
      className={cn(M3, palette, 'relative flex h-full overflow-hidden', className)}
      style={style}
      onPointerDownCapture={mine}
      onKeyDownCapture={mine}
    >
      <Palette value={palette}>
        {children}
        {open.map((dialog) => (
          <Overlay key={dialog.id}>
            <Fragment>{dialog.render((value) => close(dialog, value))}</Fragment>
          </Overlay>
        ))}
      </Palette>
    </div>
  );
}
