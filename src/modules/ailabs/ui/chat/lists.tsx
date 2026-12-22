import { useState } from 'react';
import cn from 'clsx';
import { Search } from 'lucide-react';
import { timeAgo } from '@/ui/format';
import { Media } from '@/ui/media';
import { SafeSvg } from '@/ui/safe-svg';
import { startChat } from '../../engine/chat/send';
import { listed, searchChats } from '../../engine/chat/store';
import { ArtifactIcon, subtitleOf } from './artifact-icon';
import { useApp } from './app';
import { FIELD, Main } from './kit';
import { ChatRows, Empty, Page } from './projects';
import { openArtifact, worksOf } from './view';
import type { Chat, Message } from '../../engine/chat/store';

export function Recents(): React.JSX.Element {
  const { desk, skin, go } = useApp();
  const [query, setQuery] = useState('');
  const hits = searchChats(desk, query).map(({ chat }) => chat);
  const total = listed(desk).length;
  return (
    <Page title='Chats' action={<Main onClick={() => go('home')}>{skin.words.newChat}</Main>}>
      {total ? (
        <>
          <label className='relative mb-3 block'>
            <Search size={17} strokeWidth={1.7} className='absolute top-3 left-3 text-(--soft)' />
            <input
              aria-label='Search your chats'
              placeholder='Search your chats…'
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={cn(FIELD, 'h-10.5 pl-10')}
            />
          </label>
          {hits.length ? (
            <ChatRows chats={hits} />
          ) : (
            <Empty title='Nothing found' text={`No chat contains “${query}”.`} />
          )}
        </>
      ) : (
        <Empty title='No chats yet' text='What you ask is kept here.' />
      )}
    </Page>
  );
}

/** Every document the assistant made, from all chats. */
export function Artifacts(): React.JSX.Element {
  const { desk, product, go } = useApp();
  const all = listed(desk).flatMap((chat) =>
    worksOf(chat).map((work) => ({ chat, work, artifact: work.versions[work.versions.length - 1].artifact }))
  );
  const claude = product.id === 'claude';
  return (
    <Page title={claude ? 'Artifacts' : 'Library'} action={<Main onClick={() => go('home')}>New chat</Main>}>
      {!claude && <PictureGrid />}
      {all.length ? (
        <ul className='grid gap-3 @2xl/app:grid-cols-2'>
          {all.map(({ chat, work, artifact }) => (
            <li key={`${chat.id}${work.id}`}>
              <button
                type='button'
                onClick={() => {
                  openArtifact(chat.id, work.id);
                  go('chat', chat.id);
                }}
                className='w-full cursor-pointer overflow-hidden rounded-2xl border border-(--line) bg-(--box) text-left hover:border-(--soft)'
              >
                <span className='relative block h-32 overflow-hidden border-b border-(--line) bg-(--card)'>
                  {artifact.kind === 'svg' ? (
                    <SafeSvg svg={artifact.body} alt='' className='size-full bg-white object-contain p-2' />
                  ) : (
                    <span className='block p-4 font-mono text-[10px] leading-4 whitespace-pre text-(--soft)'>
                      {artifact.body.slice(0, 600)}
                    </span>
                  )}
                </span>
                <span className='flex items-center gap-3 p-3'>
                  <ArtifactIcon kind={artifact.kind} size={34} />
                  <span className='min-w-0'>
                    <span className='block truncate font-medium'>{artifact.title}</span>
                    <span className='block truncate text-[13px] text-(--soft)'>
                      {subtitleOf(artifact)} · {timeAgo(chat.updatedAt, { style: 'long' })}
                    </span>
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          title={claude ? 'No artifacts yet' : 'Nothing written yet'}
          text={`Ask ${product.name} for a web page, a drawing, code or a document. It opens next to the chat and is kept here.`}
        />
      )}
    </Page>
  );
}

const picturesOf = (
  chats: Chat[]
): { chat: Chat; message: Message & { picture: NonNullable<Message['picture']> } }[] =>
  chats
    .flatMap((chat) =>
      Object.values(chat.messages).flatMap((message) =>
        message.picture ? [{ chat, message: { ...message, picture: message.picture } }] : []
      )
    )
    .sort((a, b) => b.message.at - a.message.at);

export function PictureGrid(): React.JSX.Element | null {
  const { desk, go } = useApp();
  const pictures = picturesOf(listed(desk));
  if (!pictures.length) return null;
  return (
    <ul className='mb-6 grid grid-cols-2 gap-2 @2xl/app:grid-cols-3'>
      {pictures.map(({ chat, message }) => (
        <li key={message.id}>
          <button
            type='button'
            aria-label={`Open the chat with this picture: ${message.picture.alt ?? chat.title}`}
            onClick={() => go('chat', chat.id)}
            className='block aspect-square w-full cursor-pointer overflow-hidden rounded-2xl bg-(--card)'
          >
            <Media item={message.picture} className='size-full object-cover' />
          </button>
        </li>
      ))}
    </ul>
  );
}

export const drawingOf = (text: string): string => `Create an image: ${text}`;
const IDEAS = [
  'A quiet harbour at dawn, flat colours, seen from above',
  'An isometric desk of a developer who works at night',
  'A poster for a jazz concert in a small club',
  'A friendly robot watering plants on a balcony'
];
/** The page of an app that only makes pictures. */
export function Images(): React.JSX.Element {
  const { skin, product } = useApp();
  return (
    <Page title={product.id === 'grok' ? 'Imagine' : 'Images'}>
      <skin.Composer
        placeholder={product.id === 'grok' ? 'Type to imagine' : 'Describe a new image'}
        autoFocus
        drawing
      />
      <Ideas />
      <h2 className='mt-8 mb-3 text-[15px] font-medium'>My images</h2>
      <PictureGrid />
      <NoPictures />
    </Page>
  );
}
function NoPictures(): React.JSX.Element | null {
  const { desk } = useApp();
  return picturesOf(listed(desk)).length ? null : (
    <p className='text-(--soft)'>Pictures you ask for are kept here.</p>
  );
}
function Ideas(): React.JSX.Element {
  const { product, go, desk } = useApp();
  return (
    <ul className='mt-4 flex flex-wrap gap-2'>
      {IDEAS.map((idea) => (
        <li key={idea}>
          <button
            type='button'
            onClick={() =>
              go(
                'chat',
                startChat(product.id, { text: drawingOf(idea), files: [] }, { modelId: desk.prefs.modelId })
              )
            }
            className='cursor-pointer rounded-full border border-(--line) px-3.5 py-1.5 text-left text-[13px] text-(--soft) hover:bg-(--hover) hover:text-(--ink)'
          >
            {idea}
          </button>
        </li>
      ))}
    </ul>
  );
}
