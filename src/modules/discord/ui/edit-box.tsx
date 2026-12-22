import { useLayoutEffect, useRef, useState } from 'react';
import { preview } from '../engine/notify';
import { nameIn, userOf } from '../engine/people';
import { resolveText } from '../engine/resolve-text';
import { channelOf } from '../engine/state';
import type { Channel, Message, Server } from '../engine/types';

/** Stored markup back to what one types: '<@id>' to '@mika'. */
export const editable = (text: string, server?: Server): string =>
  text
    .replace(/<@([\w:.-]+)>/g, (_, id: string) => `@${userOf(id).username || nameIn(server, id)}`)
    .replace(
      /<@&([\w:.-]+)>/g,
      (_, id: string) => `@${server?.roles.find((role) => role.id === id)?.name ?? 'role'}`
    )
    .replace(/<#([\w:.-]+)>/g, (_, id: string) => `#${channelOf(id)?.name ?? 'channel'}`)
    .replace(/<a?:(\w+):[\w-]+>/g, ':$1:');

export function EditBox({
  message,
  channel,
  server,
  onDone
}: {
  message: Message;
  channel: Channel;
  server?: Server;
  onDone: (text?: string) => void;
}): React.JSX.Element {
  const [text, setText] = useState(() => editable(message.text, server));
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = '0';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  const save = (): void => onDone(resolveText(text, { server, channel }));
  return (
    <div className='py-1'>
      <textarea
        ref={field}
        autoFocus
        aria-label={`Edit message: ${preview(message, server).slice(0, 60)}`}
        value={text}
        rows={1}
        onFocus={(event) => event.currentTarget.setSelectionRange(text.length, text.length)}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onDone();
          } else if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            save();
          }
        }}
        className='block max-h-[50cqh] w-full resize-none rounded-lg border border-(--d-line) bg-(--d-composer) px-3 py-[11px] text-[16px] leading-[1.375rem] text-(--d-text) outline-none'
      />
      <div className='mt-1 text-[12px] text-(--d-text)'>
        escape to{' '}
        <button type='button' className='text-(--d-link) hover:underline' onClick={() => onDone()}>
          cancel
        </button>{' '}
        · enter to{' '}
        <button type='button' className='text-(--d-link) hover:underline' onClick={save}>
          save
        </button>
      </div>
    </div>
  );
}
