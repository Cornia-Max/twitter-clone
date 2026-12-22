import { useState } from 'react';
import {
  block,
  deleteConversation,
  mute,
  setConversation,
  useConversation,
  useMe,
  useRelation
} from '../../../engine';
import { Field, Icon, IconButton, to, useActions, useNav, UserCell, XButton } from '../../../ui';
import { CheckRow, Section } from '../parts';
import { Faces } from './faces';
import { titleOf } from './names';
import type { Id } from '@/contracts/common';

/** "Conversation info": who is in it, and what to do about them. */
export function ChatInfo({ id }: { id: Id }): React.JSX.Element | null {
  const { navigate, close } = useNav();
  const { confirm, report, attempt } = useActions();
  const me = useMe();
  const { view } = useConversation(id);
  const [name, setName] = useState(view?.conversation.name ?? '');
  const one = view?.others.length === 1 ? view.others[0] : undefined;
  const { blocked, muted } = useRelation(one?.id);
  if (!view || !me) return null;
  const { conversation, others } = view;
  const group = conversation.memberIds.length > 2;
  return (
    <div className='h-full overflow-y-auto pb-8'>
      <header className='sticky top-0 z-10 flex h-[53px] items-center gap-5 bg-(--x-glass) px-2 backdrop-blur-md'>
        <IconButton label='Back' onClick={close} className='ml-1'>
          <Icon name='back' />
        </IconButton>
        <h1 className='text-xl font-bold'>{group ? 'Group info' : 'Conversation info'}</h1>
      </header>
      {group && (
        <Section>
          <div className='flex items-center gap-4 px-4 py-3'>
            <Faces people={others} size={56} />
            <p className='min-w-0 flex-1 truncate text-[17px] font-bold'>{titleOf(view)}</p>
          </div>
          <form
            className='flex items-start gap-2 px-4 pb-3'
            onSubmit={(event) => {
              event.preventDefault();
              setConversation(id, { name: name.trim() || undefined });
            }}
          >
            <Field label='Group name' value={name} onText={setName} counter={50} className='flex-1' />
            <XButton
              type='submit'
              look='outline'
              className='mt-3'
              disabled={name.trim() === (conversation.name ?? '')}
            >
              Save
            </XButton>
          </form>
        </Section>
      )}
      <Section title={group ? 'People' : undefined}>
        {others.map((account) => (
          <UserCell key={account.id} account={account} bio={!group} />
        ))}
      </Section>
      <Section title='Notifications'>
        <CheckRow
          title={group ? 'Snooze notifications from this group' : `Snooze notifications from ${one?.name}`}
          checked={conversation.muted}
          onChange={(on) => setConversation(id, { muted: on })}
        />
        <CheckRow
          title='Pin to the top of your inbox'
          checked={conversation.pinned}
          onChange={(on) => setConversation(id, { pinned: on })}
        />
        {one && (
          <CheckRow
            title={`Mute @${one.handle} on X`}
            text='Their posts disappear from your timeline. They won’t know.'
            checked={muted}
            onChange={() => void attempt(() => mute(one.id))}
          />
        )}
      </Section>
      <div className='flex flex-col'>
        {one && (
          <>
            <Action onClick={() => void attempt(() => block(one.id))}>
              {blocked ? 'Unblock' : 'Block'} @{one.handle}
            </Action>
            <Action onClick={() => report({ accountId: one.id })}>Report @{one.handle}</Action>
          </>
        )}
        <Action
          danger
          onClick={() =>
            confirm({
              title: 'Leave conversation?',
              text: 'This conversation will be deleted from your inbox. Other people in the conversation will still be able to see it.',
              confirm: 'Leave',
              danger: true,
              run: () => {
                deleteConversation(id);
                navigate(to.messages, { replace: true });
              }
            })
          }
        >
          {group ? 'Leave conversation' : 'Delete conversation'}
        </Action>
      </div>
    </div>
  );
}

const Action = ({
  children,
  onClick,
  danger
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}): React.JSX.Element => (
  <button
    type='button'
    onClick={onClick}
    className={`h-[52px] w-full hover:bg-(--x-hover) ${danger ? 'text-(--x-danger)' : 'text-(--x-accent)'}`}
  >
    {children}
  </button>
);
