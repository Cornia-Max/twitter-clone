import cn from 'clsx';
import { switchAccount } from '@/world/accounts';
import { useMe, useMyAccounts } from '../../engine';
import { GrokIcon, Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { AvatarImage, NameBadges } from '../parts/avatar';
import { XLink } from '../parts/link';
import { XMenu } from '../parts/menu';
import { sectionOf, useMainItems } from './nav-items';
import { useLogOut } from './use-log-out';
import type { NavItem } from './nav-items';

export const NavIcon = ({
  item,
  on,
  size = 26.25
}: {
  item: NavItem;
  on: boolean;
  size?: number;
}): React.JSX.Element =>
  item.icon === 'grok' ? (
    <GrokIcon size={size} />
  ) : (
    <Icon name={on && item.iconOn ? item.iconOn : item.icon} size={size} />
  );

export const Badge = ({ count }: { count?: number }): React.JSX.Element | null =>
  count ? (
    <span className='absolute -top-1.5 left-3 w-max min-w-[18px] rounded-full border-2 border-(--x-bg) bg-(--x-accent) px-1 text-center text-[11px] leading-[14px] font-normal text-(--x-on-accent)'>
      {count > 99 ? '99+' : count}
    </span>
  ) : null;

const ROW =
  'flex items-center gap-5 rounded-full p-3 text-xl leading-6 transition-colors duration-200 group-hover:bg-(--x-press)';

/** Left column: icons on a tablet, labels on a desktop. */
export function SideNav({ path, wide }: { path: string; wide: boolean }): React.JSX.Element {
  const me = useMe();
  const items = useMainItems(me);
  const { navigate } = useNav();
  const section = sectionOf(path, me?.handle);
  const shown = me
    ? [
        items.home,
        items.explore,
        items.notifications,
        items.messages,
        items.grok,
        items.premium,
        items.bookmarks,
        items.communities,
        items.profile
      ]
    : [items.explore];

  return (
    <div
      className={cn(
        'flex h-full flex-col justify-between px-1',
        wide ? 'w-[275px]' : 'w-[72px] items-center'
      )}
    >
      <div className={cn('flex min-h-0 flex-col', !wide && 'items-center')}>
        <XLink
          path={me ? to.home : '/'}
          aria-label='X'
          className='my-0.5 grid size-[52px] place-items-center rounded-full transition-colors hover:bg-(--x-press)'
        >
          <Icon name='x' size={30} />
        </XLink>
        <nav
          aria-label='Primary'
          className={cn('no-scrollbar flex min-h-0 flex-col overflow-y-auto', !wide && 'items-center')}
        >
          {shown.map((item) => (
            <XLink
              key={item.id}
              path={item.path}
              title={wide ? undefined : item.label}
              aria-label={item.badge ? `${item.label} (${item.badge} unread)` : item.label}
              aria-current={section === item.id ? 'page' : undefined}
              className='group flex w-fit shrink-0 py-0.5 outline-offset-0'
            >
              <span className={cn(ROW, section === item.id && 'font-bold')}>
                <span className='relative'>
                  <NavIcon item={item} on={section === item.id} />
                  <Badge count={item.badge} />
                </span>
                {wide && <span className='pr-4'>{item.label}</span>}
              </span>
            </XLink>
          ))}
          {me ? (
            <XMenu
              side='top'
              align='start'
              label='More menu items'
              trigger={
                <button
                  type='button'
                  aria-label='More menu items'
                  className='group flex w-fit shrink-0 py-0.5'
                >
                  <span className={ROW}>
                    <Icon name='moreCircle' size={26.25} />
                    {wide && <span className='pr-4'>More</span>}
                  </span>
                </button>
              }
              items={[
                { label: 'Lists', icon: <Icon name='list' />, onSelect: () => navigate(to.lists(me.handle)) },
                { label: 'Spaces', icon: <Icon name='mic' />, onSelect: () => navigate(to.spaces) },
                { label: 'Articles', icon: <Icon name='article' />, onSelect: () => navigate(to.articles) },
                {
                  label: 'Community Notes',
                  icon: <Icon name='people' />,
                  onSelect: () => navigate(to.notes)
                },
                { label: 'Jobs', icon: <Icon name='work' />, onSelect: () => navigate(to.jobs) },
                {
                  label: 'Monetization',
                  icon: <Icon name='money' />,
                  onSelect: () => navigate(to.monetization)
                },
                { label: 'Drafts', icon: <Icon name='edit' />, onSelect: () => navigate(to.drafts) },
                { label: 'Display', icon: <Icon name='brush' />, onSelect: () => navigate(to.display) },
                {
                  label: 'Keyboard shortcuts',
                  icon: <Icon name='sliders' />,
                  onSelect: () => navigate(to.shortcuts)
                },
                {
                  label: 'Settings and privacy',
                  icon: <Icon name='gear' />,
                  onSelect: () => navigate(to.settings)
                }
              ]}
            />
          ) : (
            <XLink path={to.display} aria-label='Settings' className='group flex w-fit shrink-0 py-0.5'>
              <span className={ROW}>
                <Icon name='gear' size={26.25} />
                {wide && <span className='pr-4'>Settings</span>}
              </span>
            </XLink>
          )}
        </nav>
        {me && (
          <XLink
            path='/compose/post'
            aria-label='Post'
            className={cn(
              'my-4 grid shrink-0 place-items-center rounded-full bg-(--x-solid) text-[17px] font-bold text-(--x-on-solid) shadow-sm transition-colors hover:bg-(--x-solid-hover)',
              wide ? 'h-[52px] w-[233px]' : 'size-[50px]'
            )}
          >
            {wide ? 'Post' : <Icon name='compose' size={24} />}
          </XLink>
        )}
      </div>
      {me && <AccountSwitcher wide={wide} />}
    </div>
  );
}

function AccountSwitcher({ wide }: { wide: boolean }): React.JSX.Element | null {
  const [me, ...others] = useMyAccounts();
  const { navigate } = useNav();
  const logOut = useLogOut();
  if (!me) return null;
  return (
    <XMenu
      side='top'
      align='start'
      label='Account menu'
      className='min-w-[300px]'
      trigger={
        <button
          type='button'
          aria-label='Account menu'
          className={cn(
            'my-3 flex items-center gap-3 rounded-full p-3 text-left transition-colors duration-200 hover:bg-(--x-press)',
            wide && 'w-full'
          )}
        >
          <AvatarImage account={me} />
          {wide && (
            <>
              <span className='min-w-0 flex-1'>
                <span className='flex items-center gap-0.5 font-bold'>
                  <span className='truncate'>{me.name}</span>
                  <NameBadges account={me} />
                </span>
                <span className='block truncate text-(--x-dim)'>@{me.handle}</span>
              </span>
              <Icon name='more' size={18.75} />
            </>
          )}
        </button>
      }
      items={[
        ...others.map((account) => ({
          label: (
            <span className='block'>
              <span className='flex items-center gap-0.5'>
                <span className='truncate'>{account.name}</span>
                <NameBadges account={account} />
              </span>
              <span className='block font-normal text-(--x-dim)'>@{account.handle}</span>
            </span>
          ),
          icon: <AvatarImage account={account} size={40} />,
          onSelect: () => {
            switchAccount(account.id);
            navigate(to.home);
          }
        })),
        !!others.length && ('divider' as const),
        { label: 'Add an existing account', onSelect: () => navigate(to.login) },
        { label: 'Create a new account', onSelect: () => navigate(to.signup) },
        {
          label: `Log out @${me.handle}`,
          onSelect: logOut
        }
      ]}
    />
  );
}
