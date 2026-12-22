import { useState } from 'react';
import cn from 'clsx';
import { Ellipsis, FolderInput, FolderMinus, Pencil, Pin, PinOff, Share, Trash2 } from 'lucide-react';
import { stop } from '../../engine/chat/send';
import { editDesk } from '../../engine/chat/store';
import { PATHS, useApp } from './app';
import { AppDialog, AppMenu, FIELD, IconButton, Main, Outline } from './kit';
import type { ReactNode } from 'react';
import type { Chat } from '../../engine/chat/store';

/** Rename, pin, share, move and delete, wherever a chat is named. */
export function ChatMenu({
  chat,
  trigger,
  share = true
}: {
  chat: Chat;
  trigger?: ReactNode;
  share?: boolean;
}): React.JSX.Element {
  const { product, desk, open, place, go } = useApp();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [asking, setAsking] = useState<'delete' | 'move' | null>(null);
  const change = (patch: Partial<Chat>): void =>
    editDesk(desk.key, ({ chats }) => void Object.assign(chats[chat.id], patch));
  const hasProjects = Boolean(PATHS[product.id].project);
  const projects = Object.values(desk.projects);
  const size = { size: 16, strokeWidth: 1.7 };
  return (
    <>
      <AppMenu
        label={`Options for ${chat.title}`}
        trigger={
          trigger ?? (
            <IconButton label={`Options for ${chat.title}`} className='size-7!'>
              <Ellipsis {...size} />
            </IconButton>
          )
        }
        items={[
          share && {
            label: 'Share',
            icon: <Share {...size} />,
            onSelect: () => open({ kind: 'share', chatId: chat.id })
          },
          {
            label: chat.pinned ? 'Unpin' : 'Pin',
            icon: chat.pinned ? <PinOff {...size} /> : <Pin {...size} />,
            onSelect: () => change({ pinned: !chat.pinned })
          },
          { label: 'Rename', icon: <Pencil {...size} />, onSelect: () => setRenaming(chat.title) },
          hasProjects &&
            (chat.projectId
              ? {
                  label: 'Remove from project',
                  icon: <FolderMinus {...size} />,
                  onSelect: () => change({ projectId: undefined })
                }
              : {
                  label: 'Add to project',
                  icon: <FolderInput {...size} />,
                  onSelect: () => setAsking('move')
                }),
          'divider',
          { label: 'Delete', icon: <Trash2 {...size} />, danger: true, onSelect: () => setAsking('delete') }
        ]}
      />
      <AppDialog
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        label='Rename chat'
        title='Rename chat'
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (renaming?.trim()) change({ title: renaming.trim().slice(0, 100) });
            setRenaming(null);
          }}
        >
          <input
            autoFocus
            aria-label='Name'
            maxLength={100}
            value={renaming ?? ''}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setRenaming(event.target.value)}
            className={FIELD}
          />
          <div className='mt-5 flex justify-end gap-2'>
            <Outline onClick={() => setRenaming(null)}>Cancel</Outline>
            <Main type='submit' disabled={!renaming?.trim()}>
              Save
            </Main>
          </div>
        </form>
      </AppDialog>
      <AppDialog
        open={asking === 'delete'}
        onClose={() => setAsking(null)}
        label='Delete chat'
        title='Delete chat?'
      >
        <p className='leading-6 text-(--soft)'>
          This deletes <b className='font-semibold text-(--ink)'>{chat.title}</b> for good.
        </p>
        <div className='mt-5 flex justify-end gap-2'>
          <Outline onClick={() => setAsking(null)}>Cancel</Outline>
          <Main
            className='bg-(--danger)! text-white!'
            onClick={() => {
              setAsking(null);
              stop(chat.id);
              if ('id' in place && place.id === chat.id) go('home', '', { replace: true });
              editDesk(desk.key, ({ chats }) => void delete chats[chat.id]);
            }}
          >
            Delete
          </Main>
        </div>
      </AppDialog>
      <AppDialog
        open={asking === 'move'}
        onClose={() => setAsking(null)}
        label='Add to project'
        title='Add to project'
      >
        {projects.length ? (
          <ul className='-mx-2'>
            {projects.map((project) => (
              <li key={project.id}>
                <button
                  type='button'
                  onClick={() => {
                    change({ projectId: project.id });
                    setAsking(null);
                  }}
                  className={cn(
                    'w-full cursor-pointer truncate rounded-lg px-3 py-2.5 text-left hover:bg-(--hover)'
                  )}
                >
                  {project.name}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <p className='text-(--soft)'>You have no projects yet.</p>
            <Main
              className='mt-4'
              onClick={() => {
                setAsking(null);
                go('projects');
              }}
            >
              Create a project
            </Main>
          </>
        )}
      </AppDialog>
    </>
  );
}
