import { ChevronRight } from 'lucide-react';
import { useMediaUrl } from '@/ui/media-url';
import { useUser } from '../engine/people';
import { myId, useMe } from '../engine/state';
import { BellIcon, BoostIcon, FriendsIcon, GearIcon, NitroIcon, PencilIcon } from './icons';
import { Button, SCROLL, useShell } from './kit';
import { AnyEmoji, Markup } from './markup';
import { UserAvatar } from './user-bits';

/** The third tab of the phone layout. */
export function You(): React.JSX.Element {
  const shell = useShell();
  const mine = useMe();
  const user = useUser(myId());
  const banner = useMediaUrl(mine.bannerUrl);
  const friends = Object.entries(mine.relations)
    .filter(([, { kind }]) => kind === 'friend')
    .map(([id]) => id);
  const row =
    'flex h-14 w-full items-center gap-3 border-t border-(--d-line-muted) px-4 text-left text-[16px] font-medium first:border-0 active:bg-(--d-active)';
  return (
    <div className={`flex-1 pb-6 ${SCROLL}`}>
      <div
        className='relative h-[128px] bg-cover bg-center'
        style={{ backgroundColor: user.accent, backgroundImage: banner ? `url(${banner})` : undefined }}
      >
        <button
          type='button'
          aria-label='User Settings'
          className='absolute top-3 right-3 grid size-9 place-items-center rounded-full bg-black/45 text-white'
          onClick={() => shell.open({ kind: 'user-settings' })}
        >
          <GearIcon size={20} />
        </button>
      </div>
      <div className='px-4'>
        <div className='flex items-end gap-3'>
          <span className='-mt-11 rounded-full border-[6px] border-(--d-lowest)'>
            <UserAvatar id={myId()} size={84} status />
          </span>
          <button
            type='button'
            className='mb-2 flex h-9 min-w-0 items-center gap-2 rounded-full bg-(--d-high) px-4 text-[14px] text-(--d-subtle)'
            onClick={() => shell.open({ kind: 'status' })}
          >
            {mine.customStatus?.emoji && <AnyEmoji value={mine.customStatus.emoji} size={16} />}
            <span className='truncate'>{mine.customStatus?.text || 'Set a status'}</span>
          </button>
        </div>
        <h1 className='mt-2 text-[24px] leading-7 font-bold text-(--d-strong)'>{user.name}</h1>
        <p className='text-[14px]'>
          {user.username}
          {mine.pronouns && ` · ${mine.pronouns}`}
        </p>
        {mine.bio && (
          <div className='mt-3 text-[14px]'>
            <Markup text={mine.bio} />
          </div>
        )}
        <Button
          className='mt-4 w-full rounded-full!'
          size='lg'
          onClick={() => shell.open({ kind: 'user-settings', tab: 'profile' })}
        >
          <PencilIcon size={18} /> Edit Profile
        </Button>
        <div className='mt-5 overflow-hidden rounded-2xl bg-(--d-high)'>
          <button type='button' className={row} onClick={() => shell.go('/store')}>
            <NitroIcon size={22} className='text-[#b377f3]' />
            <span className='flex-1'>
              {mine.nitro.tier === 'none'
                ? 'Get Nitro'
                : mine.nitro.tier === 'basic'
                  ? 'Nitro Basic'
                  : 'Nitro'}
            </span>
            <ChevronRight size={18} className='text-(--d-muted)' />
          </button>
          <button
            type='button'
            className={row}
            onClick={() => shell.open({ kind: 'user-settings', tab: 'boosts' })}
          >
            <BoostIcon size={22} className='text-[#ff73fa]' />
            <span className='flex-1'>Server Boost</span>
            <ChevronRight size={18} className='text-(--d-muted)' />
          </button>
          <button
            type='button'
            className={row}
            onClick={() => shell.open({ kind: 'user-settings', tab: 'notifications' })}
          >
            <BellIcon size={22} className='text-(--d-subtle)' />
            <span className='flex-1'>Notifications</span>
            <ChevronRight size={18} className='text-(--d-muted)' />
          </button>
        </div>
        <button
          type='button'
          className='mt-4 flex h-16 w-full items-center gap-3 rounded-2xl bg-(--d-high) px-4 text-left'
          onClick={() => shell.go('/channels/@me/friends/all')}
        >
          <FriendsIcon size={22} className='text-(--d-subtle)' />
          <span className='flex-1 font-medium'>Your Friends</span>
          <span className='flex -space-x-2'>
            {friends.slice(0, 5).map((id) => (
              <UserAvatar key={id} id={id} size={28} className='rounded-full border-2 border-(--d-high)' />
            ))}
          </span>
          <ChevronRight size={18} className='text-(--d-muted)' />
        </button>
      </div>
    </div>
  );
}
