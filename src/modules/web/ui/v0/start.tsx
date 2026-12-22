import { useState } from 'react';
import { MoreHorizontal, Plus, Search } from 'lucide-react';
import { timeAgo } from '@/ui/format';
import { wiring } from '@/world/connect';
import { currentCompany } from '@/world/company';
import { patchChat } from '../../engine/v0/state';
import { removeChat } from '../../engine/v0/project';
import { ask, keepPicture, newChat } from '../../engine/v0/work';
import { Button, Dropdown, IconButton, Input } from '../vercel/kit/controls';
import { V0Mark } from '../vercel/kit/marks';
import { Modal } from '../vercel/kit/surface';
import { AutoChip } from './auto-chip';
import { Composer } from './composer';
import { useChats } from './use';
import type { Chat } from '../../engine/v0/state';
import type { Sent } from './composer';

export type Go = (to: string, options?: { replace?: boolean }) => void;

/** A new chat with its first message. */
export async function begin({ text, pictures }: Sent, go: Go): Promise<void> {
  const chat = newChat();
  if (!chat) return;
  const kept = await Promise.all(pictures.map(({ name, data }) => keepPicture(chat.id, name, data)));
  void ask(chat.id, text, kept);
  go(`/chat/${chat.id}`);
}

function ChatMenu({ chat }: { chat: Chat }): React.JSX.Element {
  const [open, setOpen] = useState<'rename' | 'delete' | null>(null);
  const [name, setName] = useState(chat.title);
  return (
    <>
      <Dropdown
        label={`Options for ${chat.title}`}
        trigger={
          <IconButton label={`Options for ${chat.title}`} className='size-11!'>
            <MoreHorizontal size={18} />
          </IconButton>
        }
        items={[
          { label: 'Rename', onSelect: () => setOpen('rename') },
          { label: 'Delete', danger: true, onSelect: () => setOpen('delete') }
        ]}
      />
      <Modal
        open={open === 'rename'}
        onClose={() => setOpen(null)}
        title='Rename chat'
        action='Save'
        disabled={!name.trim()}
        onAction={() => {
          patchChat(chat.id, (c) => void (c.title = name.trim()));
          setOpen(null);
        }}
      >
        <Input value={name} autoFocus aria-label='Name' onChange={(event) => setName(event.target.value)} />
      </Modal>
      <Modal
        open={open === 'delete'}
        onClose={() => setOpen(null)}
        title='Delete chat'
        text='The chat and its versions are deleted. A site you published stays online: delete that project on Vercel.'
        action='Delete'
        look='danger'
        onAction={() => {
          setOpen(null);
          void removeChat(chat.id);
        }}
      />
    </>
  );
}

export function ChatList({ chats, go }: { chats: Chat[]; go: Go }): React.JSX.Element {
  const [wanted, setWanted] = useState('');
  const shown = chats.filter(({ title }) => title.toLowerCase().includes(wanted.trim().toLowerCase()));
  return (
    <div className='grid gap-3'>
      {chats.length > 5 && (
        <Input
          before={<Search size={16} />}
          value={wanted}
          placeholder='Search chats'
          aria-label='Search chats'
          size='large'
          onChange={(event) => setWanted(event.target.value)}
        />
      )}
      <ul className='divide-y divide-(--line) rounded-xl bg-(--card) shadow-[0_0_0_1px_var(--edge)]'>
        {shown.map((chat) => (
          <li key={chat.id} className='flex items-center gap-2 pr-2'>
            <button
              type='button'
              className='min-w-0 flex-1 px-4 py-3 text-left'
              onClick={() => go(`/chat/${chat.id}`)}
            >
              <span className='block truncate font-medium'>{chat.title}</span>
              <span className='block text-[13px] text-(--muted)'>
                {chat.versions.length
                  ? `${chat.versions.length} ${chat.versions.length === 1 ? 'version' : 'versions'}, `
                  : ''}
                {timeAgo(chat.at)}
              </span>
            </button>
            <ChatMenu chat={chat} />
          </li>
        ))}
        {!shown.length && <li className='px-4 py-6 text-center text-(--muted)'>No chat with this name.</li>}
      </ul>
    </div>
  );
}

export function StartPage({
  wish,
  accountId,
  go
}: {
  wish: string;
  accountId: string;
  go: Go;
}): React.JSX.Element {
  const chats = useChats(accountId);
  const auto = wiring.use((s) => s.auto);
  const company = currentCompany();
  const ideas = company
    ? [
        `A site for ${company.name} with sign-up and a Pro plan for $19 a month`,
        `A waitlist page for ${company.name} that keeps every email`,
        `A booking page where customers of ${company.name} pick a day and time`
      ]
    : [
        'An app for running clubs with sign-up and a Pro plan for $9 a month',
        'A small shop for handmade cups with a card payment',
        'A booking page for a hair salon'
      ];
  return (
    <main className='mx-auto w-full max-w-3xl px-4 pt-14 pb-16 @3xl:pt-28'>
      <h1 className='mb-7 text-center text-[32px] leading-10 font-semibold tracking-[-0.04em] text-balance @3xl:text-5xl @3xl:leading-14'>
        What do you want to create?
      </h1>
      <Composer
        key={wish}
        tall
        start={wish}
        placeholder='Ask v0 to build…'
        onSend={(sent) => void begin(sent, go)}
      >
        <AutoChip on={auto} onChange={(on) => wiring.set((s) => void (s.auto = on))} />
      </Composer>
      <ul className='mt-4 grid gap-2'>
        {ideas.map((idea) => (
          <li key={idea}>
            <button
              type='button'
              className='min-h-11 w-full rounded-xl px-4 py-2.5 text-left text-sm leading-5 text-(--soft) shadow-[0_0_0_1px_var(--edge)] hover:bg-(--hover)'
              onClick={() => void begin({ text: idea, pictures: [] }, go)}
            >
              {idea}
            </button>
          </li>
        ))}
      </ul>
      {!!chats.length && (
        <section className='mt-12 text-sm'>
          <h2 className='mb-3 font-medium'>Your chats</h2>
          <ChatList chats={chats} go={go} />
        </section>
      )}
    </main>
  );
}

export function TopBar({ go, children }: { go: Go; children?: React.ReactNode }): React.JSX.Element {
  return (
    <header className='flex h-14 shrink-0 items-center gap-2 border-b border-(--line) px-3'>
      <button
        type='button'
        aria-label='v0 start page'
        className='grid h-11 place-items-center px-1.5'
        onClick={() => go('/')}
      >
        <V0Mark size={30} />
      </button>
      {children ?? (
        <>
          <span className='flex-1' />
          <Button
            look='secondary'
            size='small'
            className='h-9!'
            icon={<Plus size={16} />}
            onClick={() => go('/')}
          >
            New Chat
          </Button>
        </>
      )}
    </header>
  );
}
