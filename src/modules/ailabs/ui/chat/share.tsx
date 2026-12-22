import { useState } from 'react';
import { Check, Copy, Share } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { share, toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { fullDate } from '@/ui/format';
import { branch, chats, editDesk } from '../../engine/chat/store';
import { others } from '../../engine/people';
import { useApp } from './app';
import { Disclaimer } from './conversation';
import { AppDialog, FIELD, Main, Outline } from './kit';
import { Answered, Asked } from './message';
import { ArtifactPanel } from './artifact';
import { view, worksOf } from './view';
import type { Id } from '@/contracts/common';

export function ShareDialog({
  chatId,
  onClose
}: {
  chatId: Id;
  onClose: () => void;
}): React.JSX.Element | null {
  const { product, desk } = useApp();
  const [copied, setCopied] = useState(false);
  const chat = desk.chats[chatId];
  if (!chat) return null;
  const link = `https://${product.host}/share/${chat.id}`;
  const set = (sharedAt: number | undefined): void =>
    editDesk(desk.key, (state) => void (state.chats[chatId].sharedAt = sharedAt));
  return (
    <AppDialog open onClose={onClose} label='Share chat' title='Share chat'>
      <p className='leading-6 text-(--soft)'>
        {chat.sharedAt
          ? 'Anyone with the link can read this chat.'
          : 'Only you can see this chat. Create a link to let others read it, with everything you add later.'}
      </p>
      {chat.sharedAt ? (
        <>
          <div className='mt-4 flex gap-2'>
            <input
              readOnly
              aria-label='Link'
              value={link}
              onFocus={(event) => event.target.select()}
              className={FIELD}
            />
            <Main
              className='h-auto!'
              onClick={() =>
                void copyText(link).then((ok) => {
                  setCopied(ok);
                  if (!ok) toast('Copying is not allowed here');
                })
              }
            >
              {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy'}
            </Main>
          </div>
          <div className='mt-4 flex flex-wrap justify-between gap-2'>
            <Outline onClick={() => set(undefined)}>Stop sharing</Outline>
            <Outline onClick={() => void share({ title: chat.title, text: chat.title, url: link })}>
              <Share size={16} /> Share to…
            </Outline>
          </div>
        </>
      ) : (
        <Main className='mt-5 w-full' onClick={() => set(clock.now())}>
          Create link
        </Main>
      )}
    </AppDialog>
  );
}

/** What somebody sees who was sent the link. */
export function SharedChat({ id }: { id: Id }): React.JSX.Element {
  const { product, skin, go } = useApp();
  const opened = view.use((s) => s.open);
  const { own } = chats.use((s) => ({
    own: Object.entries(s.desks).find(
      ([key, desk]) => key.startsWith(`${product.id}:`) && desk.chats[id]?.sharedAt
    )?.[1].chats[id]
  }));
  const theirs = others.use((s) => (s.shared[id]?.productId === product.id ? s.shared[id] : undefined));
  const chat = own ?? theirs;
  if (!chat)
    return (
      <div className='grid h-full flex-1 place-items-center p-6 text-center'>
        <div>
          <skin.Mark size={36} />
          <h1 className='mt-4 text-xl font-semibold'>This chat is not shared</h1>
          <p className='mt-2 text-(--soft)'>The link is wrong, or its owner stopped sharing.</p>
          <Main className='mt-5' onClick={() => go('home')}>
            {skin.words.newChat}
          </Main>
        </div>
      </div>
    );
  const works = worksOf(chat);
  const work = works.find((entry) => entry.id === opened?.artifactId && opened.chatId === id);
  return (
    <div className='flex h-full min-w-0 flex-1'>
      <div className='thin-scrollbar min-w-0 flex-1 overflow-y-auto px-4'>
        <div className={`mx-auto grid grid-cols-[minmax(0,1fr)] gap-6 py-10 ${skin.column}`}>
          <header className='flex flex-wrap items-center justify-between gap-4 border-b border-(--line) pb-5'>
            <div className='min-w-0'>
              <h1 className='text-2xl leading-8 font-semibold'>{chat.title}</h1>
              <p className='text-[13px] text-(--soft)'>
                {theirs && !own ? `Shared by ${theirs.by}` : 'Shared chat'},{' '}
                {fullDate(chat.sharedAt ?? chat.updatedAt)}
              </p>
            </div>
            <Outline onClick={() => go('home')}>{skin.words.newChat}</Outline>
          </header>
          {branch(chat).map((message) =>
            message.role === 'user' ? (
              <Asked key={message.id} message={message} busy readOnly />
            ) : (
              <Answered key={message.id} message={message} works={works} last={false} busy={false} readOnly />
            )
          )}
          <Disclaimer />
        </div>
      </div>
      {work && <ArtifactPanel work={work} />}
    </div>
  );
}
