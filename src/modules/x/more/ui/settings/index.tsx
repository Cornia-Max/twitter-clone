import { useState } from 'react';
import { useMe } from '../../../engine';
import { Icon, IconButton, to, useNav } from '../../../ui';
import { LinkRow } from '../parts';
import { SCREENS } from './screens';
import type { MoreScreenProps } from '../../../ui';

const MENU: [title: string, path: string][] = [
  ['Your account', 'account'],
  ['Monetization', 'monetization'],
  ['Premium', 'premium'],
  ['Security and account access', 'security_and_account_access'],
  ['Privacy and safety', 'privacy_and_safety'],
  ['Notifications', 'notifications'],
  ['Accessibility, display, and languages', 'accessibility_display_and_languages'],
  ['Additional resources', 'about']
];

/** Settings: the list, and beside it (or instead of it, on a phone) one screen. */
export default function Settings({ path }: MoreScreenProps): React.JSX.Element | null {
  const { layout, navigate, close } = useNav();
  const me = useMe();
  const [query, setQuery] = useState('');
  const key = path
    .split('?')[0]
    .replace(/^\/settings\/?/, '')
    .replace(/\/$/, '');
  const phone = layout === 'narrow';
  if (!me) return null;
  const screen = SCREENS[key] ?? (key ? undefined : phone ? undefined : SCREENS.account);
  const wanted = query.trim().toLowerCase();
  const found = wanted
    ? Object.entries(SCREENS).filter(([, s]) => `${s.title} ${s.words ?? ''}`.toLowerCase().includes(wanted))
    : [];
  const section = (key || 'account').split('/')[0];
  const list = (
    <div className='h-full overflow-y-auto pb-8'>
      <header className='sticky top-0 z-10 flex h-[53px] items-center gap-5 bg-(--x-glass) px-2 backdrop-blur-md'>
        {phone && (
          <IconButton label='Back' onClick={close} className='ml-1'>
            <Icon name='back' />
          </IconButton>
        )}
        <div className='min-w-0 px-2'>
          <h1 className='text-xl leading-6 font-bold'>Settings</h1>
          {phone && <p className='text-[13px] leading-4 text-(--x-dim)'>@{me.handle}</p>}
        </div>
      </header>
      <label className='mx-4 my-2 flex h-10 items-center gap-3 rounded-full border border-(--x-line-strong) px-4 focus-within:border-(--x-accent)'>
        <Icon name='search' size={17} className='text-(--x-dim)' />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder='Search settings'
          aria-label='Search settings'
          className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--x-dim)'
        />
      </label>
      <nav aria-label='Settings'>
        {wanted
          ? found.map(([id, s]) => (
              <LinkRow key={id} title={s.title} text={s.text} path={`${to.settings}/${id}`} />
            ))
          : MENU.map(([title, id]) => (
              <LinkRow
                key={id}
                title={title}
                path={`${to.settings}/${id}`}
                active={!phone && section === id}
              />
            ))}
        {wanted && !found.length && (
          <p className='px-8 py-8 text-center text-(--x-dim)'>No setting matches “{query.trim()}”.</p>
        )}
      </nav>
    </div>
  );
  const Body = screen?.body;
  const detail = (
    <div key={key} className='h-full overflow-y-auto pb-10'>
      <header className='sticky top-0 z-10 flex h-[53px] items-center gap-5 bg-(--x-glass) px-2 backdrop-blur-md'>
        {(phone || key.includes('/')) && (
          <IconButton
            label='Back'
            onClick={
              phone ? close : () => navigate(`${to.settings}/${key.split('/').slice(0, -1).join('/')}`)
            }
            className='ml-1'
          >
            <Icon name='back' />
          </IconButton>
        )}
        <h2 className='min-w-0 truncate px-2 text-xl font-bold'>{screen?.title ?? 'Settings'}</h2>
      </header>
      {screen?.text && <p className='px-4 py-3 text-[14px] leading-5 text-(--x-dim)'>{screen.text}</p>}
      {Body ? <Body /> : <p className='px-4 py-6 text-(--x-dim)'>This settings page doesn’t exist.</p>}
    </div>
  );
  if (phone) return key ? detail : list;
  return (
    <div className='flex h-full min-h-0'>
      <div className='h-full min-h-0 w-[42%] max-w-[400px] min-w-[270px] border-r border-(--x-line)'>
        {list}
      </div>
      <div className='h-full min-h-0 min-w-0 flex-1'>{detail}</div>
    </div>
  );
}
