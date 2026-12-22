import { useState } from 'react';
import { Ban, Bell, BellOff, ExternalLink, HardDrive, Search, Store, Trash2 } from 'lucide-react';
import { closeTask, getApp, openApp, os } from '@/os/api';
import { askUninstall, canUninstall } from '@/os/shell/launcher/sheets';
import { notificationHistory } from '../../engine/state';
import { BrandLogo } from '@/ui/brand-logo';
import { plural } from '@/ui/format';
import { FOCUS } from '../../shared/controls';
import { Empty, Group, Line, Page, Row, SwitchRow, useNav } from '../kit';
import type { AppManifest } from '@/contracts/module';

export const AppIcon = ({ app, size = 40 }: { app: AppManifest; size?: number }): React.JSX.Element => (
  <BrandLogo brand={app.brand} size={size} variant='tile' className='rounded-full!' />
);

/** Installed apps with an icon, by name. */
export function useInstalledApps(): AppManifest[] {
  const installed = os.use((s) => s.installed);
  return installed
    .map(getApp)
    .filter((app): app is AppManifest => !!app && !app.hidden)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const setMuted = (id: string, muted: boolean): void =>
  os.set(
    (s) => void (s.muted = muted ? [...new Set([...s.muted, id])] : s.muted.filter((other) => other !== id))
  );

const size = (app: AppManifest): string =>
  app.store ? `${app.store.sizeMb.toLocaleString('en-US')} MB` : 'Part of the system';

export function AppsPage(): React.JSX.Element {
  const apps = useInstalledApps();
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLowerCase();
  const shown = apps.filter((app) => app.name.toLowerCase().includes(wanted));
  return (
    <Page title='Apps'>
      <div className='flex h-14 items-center gap-4 rounded-full bg-(--m-card) px-5 outline-(--m-accent) focus-within:outline-2'>
        <Search size={20} className='shrink-0 text-(--m-sub)' />
        <input
          type='search'
          aria-label='Search apps'
          placeholder={`Search ${plural(apps.length, 'app')}`}
          value={query}
          className='h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-(--m-sub)'
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {shown.length ? (
        <Group>
          {shown.map((app) => (
            <Row
              key={app.id}
              to={`/apps/${encodeURIComponent(app.id)}`}
              icon={<AppIcon app={app} />}
              title={app.name}
              detail={size(app)}
            />
          ))}
        </Group>
      ) : (
        <Empty icon={<Search />} title={`No app called “${query.trim()}”`} />
      )}
      {!wanted && (
        <Group>
          <Row
            icon={<Line>{<Store />}</Line>}
            title='Get more apps'
            detail='Play Store'
            onClick={() => openApp('play')}
          />
        </Group>
      )}
    </Page>
  );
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
      className={`flex h-[76px] flex-1 flex-col items-center justify-center gap-2 rounded-[4px] bg-(--m-tonal) text-[14px] font-medium text-(--m-on-tonal) transition-[border-radius] first:rounded-l-[24px] last:rounded-r-[24px] active:rounded-[24px] disabled:opacity-40 ${FOCUS} focus-visible:-outline-offset-2`}
    >
      {icon}
      {label}
    </button>
  );
}

export function AppInfoPage({ id }: { id: string }): React.JSX.Element {
  const { back } = useNav();
  const app = getApp(id);
  const { muted, running, installed } = os.use((s) => ({
    muted: s.muted.includes(id),
    running: s.tasks.some((t) => t.appId === id),
    installed: s.installed.includes(id)
  }));
  const today = notificationHistory.use((s) => s.items.filter((n) => n.appId === id).length);
  if (!app || !installed)
    return (
      <Page title='App info'>
        <Empty icon={<Store />} title='This app is not installed' />
      </Page>
    );
  const removable = canUninstall(id);
  return (
    <Page title='App info'>
      <div className='-mt-3 flex flex-col items-center gap-3 text-center'>
        <AppIcon app={app} size={72} />
        <div>
          <h2 className='text-[24px] leading-8'>{app.name}</h2>
          {app.store && <p className='text-[14px] text-(--m-sub)'>{app.store.developer}</p>}
        </div>
      </div>
      <div className='flex gap-0.5'>
        <Action icon={<ExternalLink size={22} />} label='Open' onClick={() => openApp(id)} />
        {removable && (
          <Action
            icon={<Trash2 size={22} />}
            label='Uninstall'
            onClick={() => void askUninstall(id).then((gone) => gone && back())}
          />
        )}
        {id !== 'settings' && (
          <Action
            icon={<Ban size={22} />}
            label='Force stop'
            disabled={!running}
            onClick={() => closeTask(id)}
          />
        )}
      </div>
      <Group note={removable ? 'Uninstalling keeps your account and everything you did there.' : undefined}>
        <SwitchRow
          icon={<Line>{muted ? <BellOff /> : <Bell />}</Line>}
          title='Notifications'
          detail={muted ? 'Off: no sound and no banners' : today ? `On, ${today} in the last 24 hours` : 'On'}
          on={!muted}
          onChange={(on) => setMuted(id, !on)}
        />
        <Row icon={<Line>{<HardDrive />}</Line>} title='App size' detail={size(app)} />
        {app.store && (
          <Row
            icon={<Line>{<Store />}</Line>}
            title='App details'
            detail='In the Play Store'
            onClick={() => openApp('play', `/details/${id}`)}
          />
        )}
      </Group>
    </Page>
  );
}
