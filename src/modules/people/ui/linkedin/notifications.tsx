import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Settings, Trash2 } from 'lucide-react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { Menu } from '@/ui/menu';
import { reactionsAt } from '../../engine/feed';
import { answerInvite } from '../../engine/network';
import { linkedin, posts } from '../../engine/state';
import { Rail } from './feed';
import { InMark } from './icons';
import { Button, Card, Chip, Empty, Face, look, useNav, useWho } from './kit';
import { age, Dots } from './post';
import type { Notice, NoticeKind } from '../../engine/types';

const GROUPS = [
  { id: 'all', label: 'All', kinds: null },
  { id: 'jobs', label: 'Jobs', kinds: ['job', 'applicant'] },
  { id: 'posts', label: 'My posts', kinds: ['reaction', 'comment', 'post'] },
  { id: 'invitations', label: 'Invitations', kinds: ['invite', 'accepted', 'follow'] }
] as const satisfies readonly { id: string; label: string; kinds: readonly NoticeKind[] | null }[];

export function Notifications(): React.JSX.Element {
  const [group, setGroup] = useState<(typeof GROUPS)[number]['id']>('all');
  const notices = linkedin.use((s) => s.notices);
  const kinds = GROUPS.find(({ id }) => id === group)?.kinds as readonly NoticeKind[] | null;
  const list = [...notices].filter((n) => !kinds || kinds.includes(n.kind)).sort((a, b) => b.at - a.at);
  const newest = notices.reduce((at, n) => Math.max(at, n.at), 0);
  useEffect(() => linkedin.set((s) => void (s.noticesSeenAt = Math.max(clock.now(), newest))), [newest]);
  return (
    <div className='h-full overflow-y-auto'>
      <div className='mx-auto grid max-w-[1128px] items-start gap-2 @3xl:gap-6 @3xl:px-4 @3xl:py-6 @5xl:grid-cols-[225px_minmax(0,1fr)_300px] @7xl:px-0'>
        <Rail side='me' className='hidden @5xl:block' />
        <div className='min-w-0 space-y-2'>
          <Card className={cn('flex gap-2 overflow-x-auto p-3', look.hideBar)}>
            {GROUPS.map(({ id, label }) => (
              <Chip key={id} on={id === group} onClick={() => setGroup(id)}>
                {label}
              </Chip>
            ))}
          </Card>
          <Card className='overflow-hidden'>
            <ul>
              {list.slice(0, 80).map((n) => (
                <Row key={n.id} notice={n} />
              ))}
            </ul>
            {!list.length && (
              <Empty
                art='letter'
                title='No new notifications'
                text='What happens with your posts, your jobs and your network shows up here.'
              />
            )}
          </Card>
        </div>
        <Rail side='news' className='hidden @5xl:block' />
      </div>
    </div>
  );
}
function Row({ notice: n }: { notice: Notice }): React.JSX.Element {
  const now = useNow(MINUTE);
  const { navigate } = useNav();
  const who = useWho(n.actorId ?? '');
  const waiting = linkedin.use(
    (s) => n.kind === 'invite' && s.invites.some((i) => i.actorId === n.actorId && i.direction === 'in')
  );
  // As many as under the post itself by now.
  const reactions = posts.use((s) => {
    const post = n.kind === 'reaction' && s.items.find(({ id }) => n.path.endsWith(id));
    return post ? reactionsAt(post, now) : 0;
  });
  const open = (): void => {
    linkedin.set((s) => {
      const it = s.notices.find(({ id }) => id === n.id);
      if (it) it.read = true;
    });
    navigate(n.path);
  };
  return (
    <li
      className={cn(
        'relative flex items-start gap-2 border-b border-(--li-line) py-3 pr-3 pl-1.5',
        !n.read && 'bg-(--li-new)'
      )}
    >
      <span className='mt-5 w-3 shrink-0'>
        {!n.read && <span className='block h-1.5 w-2.5 rounded-full bg-(--li-blue)' />}
      </span>
      <button type='button' className='flex min-w-0 flex-1 items-start gap-3 text-left' onClick={open}>
        {n.actorId ? <Face id={n.actorId} size={48} /> : <InMark size={48} />}
        <span className='min-w-0 flex-1 pt-0.5 text-[14px] leading-5'>
          {n.actorId && <b className='font-semibold'>{who.name} </b>}
          <span className='[overflow-wrap:anywhere]'>
            {reactions > 2
              ? `and ${(reactions - 1).toLocaleString('en-US')} others reacted to your post`
              : n.text}
          </span>
        </span>
      </button>
      <span className='flex shrink-0 flex-col items-center text-[12px] text-(--li-soft)'>
        {age(n.at, now)}
        <Menu
          align='end'
          trigger={
            <button
              type='button'
              aria-label='Notification options'
              className='grid size-8 place-items-center rounded-full hover:bg-(--li-hover)'
            >
              <Dots size={20} />
            </button>
          }
          items={[
            {
              label: 'Delete notification',
              icon: <Trash2 size={18} />,
              onSelect: () =>
                linkedin.set((s) => void (s.notices = s.notices.filter(({ id }) => id !== n.id)))
            },
            {
              label: 'Notification settings',
              icon: <Settings size={18} />,
              onSelect: () => navigate('/settings')
            }
          ]}
        />
      </span>
      {waiting && n.actorId && (
        <span className='absolute right-14 bottom-3 flex gap-1'>
          <Button look='line' className='h-7' onClick={() => answerInvite(n.actorId!, true)}>
            Accept
          </Button>
        </span>
      )}
    </li>
  );
}
