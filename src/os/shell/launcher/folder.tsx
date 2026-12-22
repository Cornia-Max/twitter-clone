import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { notifications } from '@/world/comms';
import { BrandLogo } from '@/ui/brand-logo';
import { createSlice } from '@/kernel/slice';
import { useLongPress } from '@/ui/gestures';
import { getApp, onBack, os } from '../../api';
import { useMetrics } from '../metrics';
import { AppIcon } from './app-icon';
import type { IconPress } from './app-icon';

/** The folder that is open right now. */
export const openFolder = createSlice('osOpenFolder', () => ({ id: null as string | null }), {
  persist: false
});
const close = (): void => openFolder.set((s) => void (s.id = null));

/** What Android would call it: the shelf of the Play Store both apps stand on. */
export function folderName(apps: string[]): string {
  const [first, ...others] = apps.map((id) => getApp(id)?.store?.category);
  return first && others.every((category) => category === first) ? first : '';
}

/** Four small icons on a round plate. */
export function FolderTile({ id }: { id: string }): React.JSX.Element {
  const { icon: size } = useMetrics();
  const apps = os.use((s) => s.folders[id]?.apps ?? []);
  return (
    <span
      className='grid grid-cols-2 place-content-center gap-[3px] rounded-full bg-white/28 backdrop-blur-md dark:bg-white/20'
      style={{ width: size, height: size }}
    >
      {apps.slice(0, 4).map((app) => (
        <BrandLogo
          key={app}
          brand={getApp(app)?.brand ?? app}
          size={size * 0.31}
          variant='tile'
          className='rounded-full!'
        />
      ))}
    </span>
  );
}

export function FolderIcon({
  id,
  label = true,
  lifted,
  onHold,
  onNudge,
  className
}: {
  id: string;
  label?: boolean;
  lifted?: boolean;
  onHold?: (press: IconPress) => void;
  onNudge?: (key: string) => void;
  className?: string;
}): React.JSX.Element | null {
  const folder = os.use((s) => s.folders[id]);
  const dot = notifications.use((s) => s.items.some((n) => !n.read && folder?.apps.includes(n.appId)));
  const hold = useLongPress(
    ({ target, x, y }) => {
      const tile = target.querySelector<HTMLElement>('[data-tile]');
      if (tile) onHold?.({ id, tile, x, y });
    },
    { ms: 420, disabled: !onHold }
  );
  if (!folder) return null;
  return (
    <button
      {...hold}
      aria-label={`Folder ${folder.name || folder.apps.map((app) => getApp(app)?.name).join(', ')}${dot ? ', new notifications' : ''}`}
      aria-haspopup='dialog'
      className={cn(
        'group flex min-w-0 flex-col items-center gap-1.5 rounded-2xl font-google outline-none select-none',
        lifted && 'opacity-0',
        className
      )}
      onClick={() => openFolder.set((s) => void (s.id = id))}
      onKeyDown={(event) => {
        if (!onNudge || !event.altKey || !event.key.startsWith('Arrow')) return;
        event.preventDefault();
        onNudge(event.key);
      }}
    >
      <span className='relative transition-transform duration-150 group-focus-visible:scale-110 group-active:scale-90'>
        <span
          data-tile
          data-icon={id}
          className='block rounded-full group-focus-visible:ring-2 group-focus-visible:ring-white'
        >
          <FolderTile id={id} />
        </span>
        {dot && (
          <span
            aria-hidden
            className='absolute top-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-black/20 bg-[var(--accent)] bg-clip-padding'
          />
        )}
      </span>
      {label && (
        <span className='min-h-4 w-full truncate px-0.5 text-center text-[12.5px] leading-4 font-medium'>
          {folder.name}
        </span>
      )}
    </button>
  );
}

/** The open folder: its apps, and its name to write over. */
export function FolderSheet({ onHold }: { onHold: (press: IconPress) => void }): React.JSX.Element | null {
  const id = openFolder.use((s) => s.id);
  const folder = os.use((s) => (id ? s.folders[id] : undefined));
  const front = os.use((s) => s.front);
  const box = useRef<HTMLDivElement>(null);
  const [name, setName] = useState('');
  useEffect(() => setName(folder?.name ?? ''), [id, folder?.name]);
  useEffect(() => {
    if (!id) return;
    box.current?.querySelector('button')?.focus({ preventScroll: true });
    return onBack(() => (close(), true));
  }, [id]);
  useEffect(() => {
    if (front || !folder) close();
  }, [front, folder]);
  if (!id || !folder) return null;
  const rename = (): void =>
    os.set((s) => {
      if (s.folders[id]) s.folders[id].name = name.trim().slice(0, 40);
    });
  return (
    <div
      className='absolute inset-0 z-[51] grid place-items-center bg-black/35 font-google backdrop-blur-md transition-opacity duration-150 starting:opacity-0'
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.target === event.currentTarget && close()}
      onKeyDown={(event) => event.key === 'Escape' && (event.stopPropagation(), close())}
    >
      <div
        ref={box}
        role='dialog'
        aria-label={folder.name || 'Folder'}
        className='w-[min(88%,380px)] rounded-[32px] bg-[color-mix(in_oklab,var(--accent)_12%,#f6f7fb)] px-3 pt-6 pb-4 text-neutral-900 transition-[scale] duration-200 dark:bg-[color-mix(in_oklab,var(--accent)_16%,#0e0f18)] dark:text-white starting:scale-75'
      >
        <div className='no-scrollbar grid max-h-[330px] grid-cols-4 gap-y-6 overflow-y-auto'>
          {folder.apps.map((app) => (
            <AppIcon key={app} id={app} onHold={onHold} onOpen={close} />
          ))}
        </div>
        <input
          aria-label='Folder name'
          placeholder='Edit name'
          value={name}
          enterKeyHint='done'
          className='mt-5 h-11 w-full rounded-full bg-transparent text-center text-[16px] font-medium outline-none placeholder:text-current/50 focus:bg-black/6 dark:focus:bg-white/10'
          onChange={(event) => setName(event.target.value)}
          onBlur={rename}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        />
      </div>
    </div>
  );
}
