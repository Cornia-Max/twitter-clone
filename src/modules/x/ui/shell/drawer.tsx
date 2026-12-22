import cn from 'clsx';
import { os } from '@/os/api';
import { switchAccount } from '@/world/accounts';
import { Dialog } from '@/ui/dialog';
import { useMe, useMyAccounts } from '../../engine';
import { GrokIcon, Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { display, useBackground, useXClass } from '../core/theme';
import { AvatarImage, NameBadges, XAvatar } from '../parts/avatar';
import { IconButton } from '../parts/button';
import { XMenu } from '../parts/menu';
import { FollowStats } from '../parts/hover-card';
import { useLogOut } from './use-log-out';
import type { IconName } from '../core/icons';

/** Behind the avatar on a phone: the account, everything without a tab, and the theme. */
export function Drawer({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element | null {
  const theme = useXClass();
  const me = useMe();
  const [, ...others] = useMyAccounts();
  const { navigate } = useNav();
  const background = useBackground();
  const logOut = useLogOut();
  if (!me) return null;
  const go = (path: string): void => {
    onClose();
    navigate(path);
  };
  const rows: [IconName | 'grok', string, string][] = [
    ['user', 'Profile', to.profile(me.handle)],
    ['x', 'Premium', to.premium],
    ['people', 'Communities', to.communities(me.handle)],
    ['bookmark', 'Bookmarks', to.bookmarks],
    ['list', 'Lists', to.lists(me.handle)],
    ['mic', 'Spaces', to.spaces],
    ['article', 'Articles', to.articles],
    ['money', 'Monetization', to.monetization],
    ['work', 'Jobs', to.jobs],
    ['edit', 'Drafts', to.drafts]
  ];
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Account menu'
      placement='left'
      backdropClassName='bg-(--x-scrim)'
      className={cn(theme, 'flex w-[300px] max-w-[82cqw] flex-col rounded-r-2xl')}
    >
      <div className='px-5 pt-5 pb-4'>
        <div className='flex items-start justify-between'>
          <span onClick={onClose}>
            <XAvatar account={me} />
          </span>
          <span className='flex items-center gap-2'>
            {others.slice(0, 2).map((account) => (
              <button
                key={account.id}
                type='button'
                aria-label={`Switch to @${account.handle}`}
                onClick={() => {
                  switchAccount(account.id);
                  go(to.home);
                }}
              >
                <AvatarImage account={account} size={32} />
              </button>
            ))}
            <XMenu
              align='end'
              label='Accounts'
              trigger={
                <IconButton label='Accounts' className='size-8! border border-(--x-line-strong)'>
                  <Icon name='more' size={18} />
                </IconButton>
              }
              items={[
                ...others.map((account) => ({
                  label: `@${account.handle}`,
                  icon: <AvatarImage account={account} size={24} />,
                  onSelect: () => {
                    switchAccount(account.id);
                    go(to.home);
                  }
                })),
                { label: 'Create a new account', onSelect: () => go(to.signup) },
                { label: 'Add an existing account', onSelect: () => go(to.login) },
                {
                  label: `Log out @${me.handle}`,
                  onSelect: () => {
                    onClose();
                    logOut();
                  }
                }
              ]}
            />
          </span>
        </div>
        <button
          type='button'
          className='mt-2 block max-w-full text-left'
          onClick={() => go(to.profile(me.handle))}
        >
          <span className='flex items-center gap-0.5 text-[17px] leading-6 font-bold'>
            <span className='truncate'>{me.name}</span>
            <NameBadges account={me} />
          </span>
          <span className='block truncate text-(--x-dim)'>@{me.handle}</span>
        </button>
        <div onClick={onClose}>
          <FollowStats account={me} className='mt-3 text-[14px]' />
        </div>
      </div>
      <nav aria-label='Account' className='no-scrollbar min-h-0 flex-1 overflow-y-auto'>
        {rows.map(([icon, label, path]) => (
          <button
            key={label}
            type='button'
            className='flex w-full items-center gap-6 px-5 py-3 text-left text-xl leading-6 font-bold transition-colors hover:bg-(--x-hover)'
            onClick={() => go(path)}
          >
            {icon === 'grok' ? <GrokIcon size={24} /> : <Icon name={icon} size={24} />} {label}
          </button>
        ))}
        <button
          type='button'
          className='mt-1 flex w-full items-center gap-6 border-t border-(--x-line) px-5 py-4 text-left font-medium hover:bg-(--x-hover)'
          onClick={() => go(to.settings)}
        >
          <Icon name='gear' /> Settings and privacy
        </button>
      </nav>
      <div className='flex shrink-0 items-center justify-between px-4 py-3'>
        <IconButton
          label={background === 'default' ? 'Dark mode' : 'Light mode'}
          onClick={() =>
            display.set((s) => {
              const dark = background === 'default';
              // Back to following the phone when that gives the same result.
              const same = (os.get().theme === 'dark') === dark;
              s.background = same ? 'auto' : dark ? s.darkStyle : 'default';
            })
          }
        >
          <Icon name='sun' size={24} />
        </IconButton>
        <button
          type='button'
          className='text-[14px] font-bold text-(--x-accent)'
          onClick={() => go(to.display)}
        >
          Display
        </button>
      </div>
    </Dialog>
  );
}
