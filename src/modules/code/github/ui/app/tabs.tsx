import cn from 'clsx';
import { asPerson, useMe } from '../../engine/account';
import { inbox } from '../../engine/state';
import { usePage } from '../context';
import { Icon } from '../icon';
import { Face } from '../kit';
import type { IconName } from '../icon';

const TABS: { to: string; icon: IconName; label: string }[] = [
  { to: '/', icon: 'home', label: 'Home' },
  { to: '/notifications', icon: 'inbox', label: 'Inbox' },
  { to: '/explore', icon: 'telescope', label: 'Explore' },
  { to: '/me', icon: 'person', label: 'Profile' }
];

export function TabBar({ active }: { active: string }): React.JSX.Element {
  const { navigate } = usePage();
  const account = useMe();
  const { unread } = inbox.use((s) => ({ unread: s.items.some((item) => item.unread && !item.done) }));
  return (
    <nav aria-label='Main' className='flex h-[76px] shrink-0 border-t border-(--c-line-soft) bg-(--c-bg)'>
      {TABS.map(({ to, icon, label }) => {
        const on = to === active;
        return (
          <button
            key={to}
            type='button'
            aria-current={on ? 'page' : undefined}
            onClick={() => navigate(to)}
            className='flex flex-1 cursor-pointer flex-col items-center gap-1.5 pt-3 text-xs font-medium'
          >
            <span
              className={cn(
                'relative grid h-8 w-16 place-items-center rounded-full',
                on ? 'bg-(--c-chip) text-(--c-link)' : 'text-(--c-fg2)'
              )}
            >
              {to === '/me' && account ? (
                <Face person={asPerson(account)} size={24} />
              ) : (
                <Icon name={icon} size={24} />
              )}
              {to === '/notifications' && unread && (
                <span className='absolute top-1 right-4 size-2.5 rounded-full border-2 border-(--c-bg) bg-(--c-link) box-content' />
              )}
            </span>
            {label}
          </button>
        );
      })}
    </nav>
  );
}
