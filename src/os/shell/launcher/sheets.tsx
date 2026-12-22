import { Bell, BellOff, Ban, ExternalLink, Trash2 } from 'lucide-react';
import { notifications } from '@/world/comms';
import { BrandLogo } from '@/ui/brand-logo';
import { closeTask, getApp, openApp, openSheet, os, toast, uninstallApp } from '../../api';
import { addToHome, findSpot, WIDGETS } from '../../home-layout';
import { Wallpaper, WALLPAPERS } from '../../wallpapers';
import { WidgetFace } from './widgets';
import type { WidgetId } from '../../home-layout';

/** Preinstalled system apps without a store page stay, as on a real phone. */
export const canUninstall = (id: string): boolean => Boolean(getApp(id)?.store) && id !== 'play';

function ConfirmUninstall({ id, close }: { id: string; close: (yes?: boolean) => void }): React.JSX.Element {
  const app = getApp(id);
  return (
    <div className='px-6 pt-2 pb-6'>
      <div className='flex items-center gap-3'>
        <BrandLogo brand={app?.brand ?? id} size={36} variant='tile' className='rounded-full!' />
        <h2 className='text-[18px] font-medium'>{app?.name}</h2>
      </div>
      <p className='py-5 text-[15px]'>Do you want to uninstall this app?</p>
      <div className='flex justify-end gap-2'>
        <button
          className='rounded-full px-5 py-2.5 text-[14px] font-medium hover:bg-neutral-500/10'
          onClick={() => close(false)}
        >
          Cancel
        </button>
        <button
          data-autofocus
          className='rounded-full bg-[#0b57d0] px-5 py-2.5 text-[14px] font-medium text-white hover:bg-[#0a4dba] dark:bg-[#a8c7fa] dark:text-[#062e6f]'
          onClick={() => close(true)}
        >
          Uninstall
        </button>
      </div>
    </div>
  );
}

export async function askUninstall(id: string): Promise<boolean> {
  const name = getApp(id)?.name;
  const yes = await openSheet<boolean>((close) => <ConfirmUninstall id={id} close={close} />);
  if (!yes) return false;
  uninstallApp(id);
  toast(`Uninstalled ${name}`);
  return true;
}

function Action({
  icon,
  label,
  onClick,
  disabled
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className='flex h-[72px] flex-1 flex-col items-center justify-center gap-1.5 rounded-[6px] bg-neutral-500/12 text-[13px] font-medium first:rounded-l-[22px] last:rounded-r-[22px] hover:bg-neutral-500/20 disabled:opacity-40'
    >
      {icon}
      {label}
    </button>
  );
}

function AppInfo({ id, close }: { id: string; close: () => void }): React.JSX.Element | null {
  const app = getApp(id);
  const { muted, running } = os.use((s) => ({
    muted: s.muted.includes(id),
    running: s.tasks.some((t) => t.appId === id)
  }));
  const waiting = notifications.use((s) => s.items.filter((n) => n.appId === id && !n.read).length);
  if (!app) return null;
  const toggle = (): void =>
    os.set((s) => void (s.muted = muted ? s.muted.filter((other) => other !== id) : [...s.muted, id]));
  return (
    <div className='px-5 pb-6'>
      <div className='flex flex-col items-center gap-2 pt-1 pb-5'>
        <BrandLogo brand={app.brand} size={60} variant='tile' className='rounded-full!' />
        <h2 className='text-[22px]'>{app.name}</h2>
        {app.store && <p className='text-[13px] opacity-65'>{app.store.developer}</p>}
      </div>
      <div className='flex gap-0.5'>
        <Action
          icon={<ExternalLink size={20} />}
          label='Open'
          onClick={() => {
            close();
            openApp(id);
          }}
        />
        {canUninstall(id) && (
          <Action
            icon={<Trash2 size={20} />}
            label='Uninstall'
            onClick={() => {
              close();
              void askUninstall(id);
            }}
          />
        )}
        <Action
          icon={<Ban size={20} />}
          label='Force stop'
          disabled={!running}
          onClick={() => closeTask(id)}
        />
      </div>
      <button
        role='switch'
        aria-checked={!muted}
        onClick={toggle}
        className='mt-4 flex w-full items-center gap-4 rounded-t-[22px] rounded-b-[6px] bg-neutral-500/12 p-4 text-left hover:bg-neutral-500/20'
      >
        {muted ? <BellOff size={20} /> : <Bell size={20} />}
        <span className='flex-1'>
          <span className='block text-[15px]'>Notifications</span>
          <span className='block text-[13px] opacity-65'>
            {muted ? 'Off: no sound and no banners' : waiting ? `On · ${waiting} waiting` : 'On'}
          </span>
        </span>
        <span
          aria-hidden
          className={`flex h-8 w-[52px] items-center rounded-full p-1 transition-colors ${muted ? 'bg-neutral-500/40' : 'bg-[#0b57d0] dark:bg-[#a8c7fa]'}`}
        >
          <span
            className={`h-6 w-6 rounded-full bg-white transition-transform dark:bg-[#1e1f24] ${muted ? '' : 'translate-x-5'}`}
          />
        </span>
      </button>
      <div className='mt-0.5 flex items-center justify-between rounded-t-[6px] rounded-b-[22px] bg-neutral-500/12 p-4 text-[15px]'>
        <span>Storage</span>
        <span className='text-[13px] opacity-65'>
          {app.store ? `${app.store.sizeMb} MB` : 'Part of the system'}
        </span>
      </div>
    </div>
  );
}

export const openAppInfo = (id: string): void =>
  void openSheet<void>((close) => <AppInfo id={id} close={() => close()} />);

function StyleSheet(): React.JSX.Element {
  const { wallpaper, theme } = os.use((s) => ({ wallpaper: s.wallpaper, theme: s.theme }));
  return (
    <div className='pb-6'>
      <h2 className='px-6 pb-4 text-[20px]'>Wallpaper &amp; style</h2>
      <div
        role='radiogroup'
        aria-label='Wallpaper'
        className='thin-scrollbar flex gap-3 overflow-x-auto px-6 pt-1 pb-3'
      >
        {WALLPAPERS.map(({ id, name }) => (
          <button
            key={id}
            role='radio'
            aria-checked={wallpaper === id}
            className='group shrink-0 text-center text-[13px]'
            onClick={() => os.set((s) => void (s.wallpaper = id))}
          >
            <span className='relative mb-2 block h-[164px] w-[78px] overflow-hidden rounded-[16px] ring-offset-2 ring-offset-white group-aria-checked:ring-3 group-aria-checked:ring-[#0b57d0] dark:ring-offset-[#1e1f24] dark:group-aria-checked:ring-[#a8c7fa]'>
              <Wallpaper id={id} />
            </span>
            {name}
          </button>
        ))}
      </div>
      <div role='radiogroup' aria-label='Theme' className='mx-6 mt-3 flex gap-0.5'>
        {(['light', 'dark'] as const).map((value) => (
          <button
            key={value}
            role='radio'
            aria-checked={theme === value}
            className='h-12 flex-1 rounded-[6px] bg-neutral-500/12 text-[14px] font-medium first:rounded-l-full last:rounded-r-full aria-checked:bg-[#0b57d0] aria-checked:text-white dark:aria-checked:bg-[#a8c7fa] dark:aria-checked:text-[#062e6f]'
            onClick={() => os.set((s) => void (s.theme = value))}
          >
            {value === 'light' ? 'Light theme' : 'Dark theme'}
          </button>
        ))}
      </div>
    </div>
  );
}
function WidgetSheet({ page, close }: { page: number; close: () => void }): React.JSX.Element {
  const home = os.use((s) => ({ dock: s.dock, pages: s.pages, folders: s.folders }));
  return (
    <div className='px-5 pb-6'>
      <h2 className='pb-4 text-center text-[20px]'>Widgets</h2>
      <ul className='grid grid-cols-2 gap-3'>
        {(Object.keys(WIDGETS) as WidgetId[]).map((id) => {
          const there = Boolean(findSpot(home, id));
          return (
            <li key={id} className={WIDGETS[id].w > 2 ? 'col-span-2' : undefined}>
              <button
                disabled={there}
                className='flex w-full flex-col items-center gap-3 rounded-[22px] bg-neutral-500/12 p-4 hover:bg-neutral-500/20 disabled:opacity-50'
                onClick={() => {
                  close();
                  os.set((s) => void Object.assign(s, addToHome(home, id, page)));
                }}
              >
                <span className='block h-32' style={{ width: WIDGETS[id].w > 2 ? 220 : 128 }} aria-hidden>
                  <WidgetFace id={id} />
                </span>
                <span className='text-[14px] font-medium'>
                  {WIDGETS[id].name}
                  <span className='block text-[12px] font-normal opacity-65'>
                    {there ? 'On your home screen' : `${WIDGETS[id].w} × ${WIDGETS[id].h}`}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
/** New widgets go to the page the player was looking at, or the next one with room. */
export const openWidgetPicker = (page: number): void =>
  void openSheet<void>((close) => <WidgetSheet page={page} close={() => close()} />);

export const openWallpaperPicker = (): void => void openSheet<void>(() => <StyleSheet />);
