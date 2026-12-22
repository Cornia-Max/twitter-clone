import { Fragment } from 'react';
import cn from 'clsx';
import { openUrl } from '@/os/api';
import { blocksOf } from '../engine/markup';
import { userOf } from '../engine/people';
import { ME } from '../engine/types';
import { useShell, useShortcodes } from './kit';
import type { Piece } from '../engine/markup';

const EMOJI_ONLY =
  /^(?:\p{Extended_Pictographic}[\p{Emoji_Modifier}\u200d\ufe0f\p{Extended_Pictographic}]*\s*){1,6}$/u;

function Pieces({ pieces }: { pieces: Piece[] }): React.JSX.Element {
  const { ws, to } = useShell();
  const codes = useShortcodes();
  return (
    <>
      {pieces.map((p, i) => {
        switch (p.type) {
          case 'text':
            return <Fragment key={i}>{p.text}</Fragment>;
          case 'bold':
            return (
              <b key={i} className='font-bold'>
                <Pieces pieces={p.pieces} />
              </b>
            );
          case 'italic':
            return (
              <i key={i}>
                <Pieces pieces={p.pieces} />
              </i>
            );
          case 'strike':
            return (
              <s key={i}>
                <Pieces pieces={p.pieces} />
              </s>
            );
          case 'code':
            return (
              <code
                key={i}
                className='rounded-[3px] border border-[var(--s-line)] bg-[var(--s-soft)] px-[3px] py-px font-mono text-[12px] break-words text-[var(--s-code)]'
              >
                {p.text}
              </code>
            );
          case 'link':
            return (
              <a
                key={i}
                href={p.url}
                className='break-words text-[var(--s-link)] hover:underline'
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  openUrl(p.url, { preferApp: true });
                }}
              >
                {p.text}
              </a>
            );
          case 'user': {
            const user = userOf(ws, p.id);
            return (
              <button
                key={i}
                type='button'
                onClick={(event) => {
                  event.stopPropagation();
                  if (p.id !== ME) to(`/user/${encodeURIComponent(p.id)}`);
                }}
                className={cn(
                  'rounded-[3px] px-[2px] text-[var(--s-link)] hover:underline',
                  p.id === ME ? 'bg-[#f2c74466]' : 'bg-[var(--s-mention)]'
                )}
              >
                @{user.name}
              </button>
            );
          }
          case 'channel': {
            const channel = ws.channels[p.id];
            return (
              <button
                key={i}
                type='button'
                onClick={(event) => {
                  event.stopPropagation();
                  if (channel) to(`/${channel.id}`);
                }}
                className='rounded-[3px] bg-[var(--s-mention)] px-[2px] text-[var(--s-link)] hover:underline'
              >
                #{channel?.name ?? 'channel'}
              </button>
            );
          }
          case 'group':
            return (
              <span key={i} className='rounded-[3px] bg-[#f2c74466] px-[2px] text-[var(--s-link)]'>
                @{p.name}
              </span>
            );
          case 'emoji':
            return <Fragment key={i}>{codes?.get(p.name) ?? `:${p.name}:`}</Fragment>;
        }
      })}
    </>
  );
}

export function Body({ text, className }: { text: string; className?: string }): React.JSX.Element {
  if (EMOJI_ONLY.test(text)) return <div className={cn('text-[30px] leading-10', className)}>{text}</div>;
  return (
    <div className={cn('text-[15px] leading-[22px] break-words [overflow-wrap:anywhere]', className)}>
      {blocksOf(text).map((block, i) => {
        if (block.type === 'code')
          return (
            <pre
              key={i}
              className='my-1 overflow-x-auto rounded border border-[var(--s-line)] bg-[var(--s-soft)] p-2 font-mono text-[12px] leading-[18px] whitespace-pre'
            >
              {block.text}
            </pre>
          );
        if (block.type === 'quote')
          return (
            <blockquote key={i} className='my-0.5 border-l-4 border-[var(--s-line)] pl-3'>
              {block.lines.map((line, j) => (
                <div key={j}>{line.length ? <Pieces pieces={line} /> : <br />}</div>
              ))}
            </blockquote>
          );
        if (block.type === 'list') {
          const List = block.ordered ? 'ol' : 'ul';
          return (
            <List key={i} className={cn('my-0.5 pl-6', block.ordered ? 'list-decimal' : 'list-disc')}>
              {block.items.map((item, j) => (
                <li key={j}>
                  <Pieces pieces={item} />
                </li>
              ))}
            </List>
          );
        }
        return (
          <div key={i}>
            {block.pieces.length ? <Pieces pieces={block.pieces} /> : <span className='block h-2' />}
          </div>
        );
      })}
    </div>
  );
}
