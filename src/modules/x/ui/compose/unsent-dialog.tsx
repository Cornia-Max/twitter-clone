import { useState } from 'react';
import cn from 'clsx';
import { deleteDraft, unschedule, useDrafts } from '../../engine';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { useActions } from '../core/act';
import { Icon } from '../core/icons';
import { XButton } from '../parts/button';
import { DialogHeader, XDialog } from '../parts/dialog';
import { Empty, XTabs } from '../parts/page';
import { PostImage } from '../post/media-grid';
import { threadLength } from './model';
import { sendTime } from './send-time';
import type { Id } from '@/contracts/common';

/** Unsent posts: drafts and what is waiting for its time. */
export function UnsentDialog({ tab }: { tab: 'drafts' | 'scheduled' }): React.JSX.Element {
  const { close, navigate } = useNav();
  const { confirm } = useActions();
  const all = useDrafts();
  const [editing, setEditing] = useState(false);
  const [marked, setMarked] = useState<Id[]>([]);
  const list = all[tab];
  return (
    <XDialog
      open
      onClose={close}
      label='Unsent posts'
      className='flex max-h-[90cqh] min-h-[400px] flex-col overflow-y-auto'
    >
      <DialogHeader title={tab === 'drafts' ? 'Drafts' : 'Scheduled'} onClose={close} back>
        {list.length > 0 && (
          <XButton
            look='text'
            size='sm'
            onClick={() => {
              setEditing(!editing);
              setMarked([]);
            }}
          >
            {editing ? 'Done' : 'Edit'}
          </XButton>
        )}
      </DialogHeader>
      <div className='border-b border-(--x-line)'>
        <XTabs
          label='Unsent posts'
          value={tab}
          tabs={[
            { id: 'drafts', label: 'Drafts' },
            { id: 'scheduled', label: 'Scheduled' }
          ]}
          onChange={(next) => navigate(next === 'drafts' ? to.drafts : to.scheduled, { replace: true })}
        />
      </div>
      {!list.length ? (
        <Empty title='Hold that thought'>
          {tab === 'drafts'
            ? 'Not ready to post just yet? Save it to your drafts or schedule it for later.'
            : 'Schedule posts and they’ll go out at the time you choose. You can find them here until then.'}
        </Empty>
      ) : (
        <ul className='flex-1'>
          {list.map(({ id, input }) => (
            <li key={id}>
              <button
                type='button'
                className='flex w-full items-center gap-3 border-b border-(--x-line) px-4 py-3 text-left transition-colors hover:bg-(--x-hover)'
                onClick={() => {
                  if (editing)
                    setMarked(marked.includes(id) ? marked.filter((m) => m !== id) : [...marked, id]);
                  else navigate(to.compose({ draft: id }), { replace: true });
                }}
              >
                {editing && (
                  <span
                    className={cn(
                      'grid size-5 shrink-0 place-items-center rounded-full border-2',
                      marked.includes(id)
                        ? 'border-(--x-accent) bg-(--x-accent) text-(--x-on-accent)'
                        : 'border-(--x-line-strong)'
                    )}
                  >
                    {marked.includes(id) && <Icon name='check' size={12} />}
                  </span>
                )}
                <span className='min-w-0 flex-1'>
                  {tab === 'scheduled' && input.scheduledFor && (
                    <span className='mb-1 flex items-center gap-2 text-[13px] text-(--x-dim)'>
                      <Icon name='schedule' size={16} /> Will send on {sendTime(input.scheduledFor)}
                    </span>
                  )}
                  <span className='line-clamp-3 whitespace-pre-wrap'>
                    {input.text || (input.poll ? 'Poll' : `${input.media?.length ?? 0} attached`)}
                  </span>
                  {threadLength(id) > 1 && (
                    <span className='text-[13px] text-(--x-dim)'>Thread · {threadLength(id)} posts</span>
                  )}
                </span>
                {input.media?.[0] && (
                  <PostImage item={input.media[0]} className='size-14 shrink-0 rounded-xl object-cover' />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <footer className='sticky bottom-0 flex justify-between border-t border-(--x-line) bg-(--x-bg) px-2 py-2'>
          <XButton
            look='text'
            size='sm'
            onClick={() => setMarked(marked.length === list.length ? [] : list.map(({ id }) => id))}
          >
            {marked.length === list.length ? 'Deselect all' : 'Select all'}
          </XButton>
          <XButton
            look='text'
            size='sm'
            className='text-(--x-danger)!'
            disabled={!marked.length}
            onClick={() =>
              confirm({
                title: 'Discard unsent posts?',
                text: 'This can’t be undone and you’ll lose what you wrote.',
                confirm: 'Delete',
                danger: true,
                run: () => {
                  marked.forEach(tab === 'drafts' ? deleteDraft : unschedule);
                  setMarked([]);
                  setEditing(false);
                }
              })
            }
          >
            Delete
          </XButton>
        </footer>
      )}
    </XDialog>
  );
}
