import { Fragment, useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Paperclip, SendHorizontal, X } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import { brainAvailable } from '@/brain';
import { Avatar } from '@/ui/avatar';
import { pickFiles } from '@/ui/file-picker';
import { timeOfDay } from '@/ui/format';
import { writeToLawyer } from '../../engine/counsel';
import { law } from '../../engine/state';
import { SOFT, weekday } from './parts';
import type { Engagement } from '../../engine/state';

export function Messages({
  matter,
  go
}: {
  matter: Engagement;
  go: (to: string) => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<{ name: string; url: string }[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const lawyer = law.get().lawyers[matter.lawyerId];
  const { length } = matter.messages;

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
    law.set((s) => void (s.engagements[matter.id].readAt = clock.now()));
  }, [matter.id, length]);

  const send = (): void => {
    if (!text.trim() && !files.length) return;
    writeToLawyer(matter.id, text, files);
    setText('');
    setFiles([]);
  };
  return (
    <div className='flex h-full flex-col bg-white'>
      <div className='border-b border-[#dde3e9] px-4 py-2.5'>
        <h2 className='text-[18px] font-semibold'>Messages</h2>
        <p className={cn(SOFT, 'text-[13px]')}>{lawyer?.name}, You</p>
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto px-3 py-4 @2xl:px-6'>
        {!length && (
          <p className={cn(SOFT, 'mt-8 text-center')}>
            Write to {lawyer?.name}.{' '}
            {matter.status === 'active' &&
              !matter.contingency &&
              'Reading and answering is billed like any other work.'}
          </p>
        )}
        {matter.messages.map((message, i) => {
          const before = matter.messages[i - 1];
          const mine = message.from === 'player';
          const doc = matter.documents.find(({ id }) => id === message.documentId);
          return (
            <Fragment key={message.id}>
              {(!before || weekday(before.at) !== weekday(message.at)) && (
                <p className='my-4 text-center'>
                  <span className='rounded-full bg-[#e9edf1] px-3 py-1 text-[13px] font-medium'>
                    {weekday(message.at)}
                  </span>
                </p>
              )}
              <div className={cn('mb-2 flex items-start gap-2', mine && 'justify-end')}>
                {!mine && (
                  <Avatar name={lawyer?.name ?? ''} src={getActor(matter.lawyerId)?.avatarUrl} size={28} />
                )}
                <div className='flex max-w-[78%] flex-col gap-2 @4xl:max-w-[560px]'>
                  <div className={cn('rounded-[12px] px-3.5 py-2.5', mine ? 'bg-[#c8e7ff]' : 'bg-[#e9edf1]')}>
                    {!mine && <p className='font-medium'>{lawyer?.name}</p>}
                    <p className='break-words whitespace-pre-wrap'>{message.text}</p>
                    <p className={cn(SOFT, 'mt-1 text-right text-[12.5px]')}>{timeOfDay(message.at)}</p>
                  </div>
                  {doc && <Chip name={doc.name} onClick={() => go(`documents/${doc.id}`)} />}
                  {message.files?.map((f) => (
                    <Chip key={f.url} name={f.name} href={f.url} />
                  ))}
                </div>
              </div>
            </Fragment>
          );
        })}
        {length > 0 &&
          matter.messages[length - 1].from === 'player' &&
          matter.status !== 'ended' &&
          !brainAvailable() && (
            <p className={cn(SOFT, 'mt-2 text-center text-[13px]')}>
              Answers need a Claude key. Add one in Settings.
            </p>
          )}
        <div ref={end} />
      </div>
      {matter.status === 'ended' ? (
        <p className={cn(SOFT, 'border-t border-[#dde3e9] p-4 text-center')}>
          This matter is closed. No more messages can be sent.
        </p>
      ) : (
        <form
          className='border-t border-[#dde3e9] p-3'
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          {files.length > 0 && (
            <div className='mb-2 flex flex-wrap gap-2'>
              {files.map((f) => (
                <span
                  key={f.url}
                  className='flex items-center gap-1.5 rounded-[6px] border border-[#dde3e9] px-2 py-1 text-[13px]'
                >
                  {f.name}
                  <button
                    type='button'
                    aria-label={`Remove ${f.name}`}
                    onClick={() => setFiles(files.filter((x) => x !== f))}
                  >
                    <X className='size-3.5' />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className='flex items-end gap-2'>
            <button
              type='button'
              aria-label='Attach files'
              className='grid size-11 shrink-0 place-items-center rounded-full hover:bg-[#f0f3f5]'
              onClick={async () => setFiles([...files, ...(await pickFiles({ multiple: true }))])}
            >
              <Paperclip className='size-5' />
            </button>
            <textarea
              rows={1}
              aria-label='Message'
              placeholder='Message'
              className='field-sizing-content max-h-40 min-h-11 flex-1 resize-none rounded-[22px] border border-[#90a6bc] px-4 py-2.5 text-[16px] leading-[22px] outline-none focus:border-[#006cd8]'
              value={text}
              onChange={({ target }) => setText(target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.shiftKey) return;
                event.preventDefault();
                send();
              }}
            />
            <button
              aria-label='Send'
              className='grid size-11 shrink-0 place-items-center rounded-full bg-[#006cd8] text-white disabled:opacity-40'
              disabled={!text.trim() && !files.length}
            >
              <SendHorizontal className='size-5' />
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function Chip({
  name,
  onClick,
  href
}: {
  name: string;
  onClick?: () => void;
  href?: string;
}): React.JSX.Element {
  const look =
    'flex items-center gap-2 rounded-[8px] border border-[#dde3e9] bg-white px-3 py-2 text-left text-[14px] font-medium';
  const content = (
    <>
      <span className='rounded-[3px] bg-[#c20e2b] px-1 text-[9px] leading-4 font-bold text-white uppercase'>
        {name.split('.').pop()?.slice(0, 4)}
      </span>
      <span className='truncate'>{name}</span>
    </>
  );
  return href ? (
    <a className={look} href={href} download={name}>
      {content}
    </a>
  ) : (
    <button className={look} onClick={onClick}>
      {content}
    </button>
  );
}
