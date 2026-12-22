import { createContext, Fragment, useContext, useMemo, useState } from 'react';
import cn from 'clsx';
import { CodeBlock } from '@/ui/code-block';
import { RelativeTime } from '@/ui/format';
import { useMediaUrl } from '@/ui/media-url';
import { openUrl } from '@/os/api';
import { isJumbo, parseMessage } from '../engine/markdown';
import { nameIn } from '../engine/people';
import { channelOf, guilds } from '../engine/state';
import { ChannelIcon } from './icons';
import { Tip, useShell, useTheme } from './kit';
import type { Block, Inline } from '../engine/markdown';
import type { Server } from '../engine/types';

const PILL =
  'rounded-[3px] bg-[#5865f2]/24 px-0.5 font-medium text-(--d-mention) transition-colors hover:bg-[#5865f2] hover:text-white';

function Spoiler({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <span
      role={open ? undefined : 'button'}
      tabIndex={open ? undefined : 0}
      aria-label={open ? undefined : 'Spoiler'}
      className={cn(
        'rounded-[4px]',
        open ? 'bg-(--d-selected)' : 'cursor-pointer bg-(--d-spoiler) *:invisible'
      )}
      onClick={(event) => {
        if (open) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(true);
      }}
      onKeyDown={(event) => event.key === 'Enter' && setOpen(true)}
    >
      <span>{children}</span>
    </span>
  );
}

const STYLES: Record<string, Intl.DateTimeFormatOptions> = {
  t: { timeStyle: 'short' },
  T: { timeStyle: 'medium' },
  d: { dateStyle: 'short' },
  D: { dateStyle: 'long' },
  f: { dateStyle: 'long', timeStyle: 'short' },
  F: { dateStyle: 'full', timeStyle: 'short' }
};

/** Addresses from news feeds run over several lines; the full one is in the tooltip. */
const shorten = (nodes: Inline[]): Inline[] =>
  nodes.map((node) =>
    node.t === 'text' && node.v.length > 100 && /^https?:/.test(node.v)
      ? { t: 'text', v: `${/^https?:\/\/[^/]+\//.exec(node.v)?.[0] ?? node.v.slice(0, 60)}…` }
      : node
  );

/** Inside something that is a button itself nothing else can be pressed. */
const Still = createContext(false);

export function InlineText({
  nodes,
  server,
  big
}: {
  nodes: Inline[];
  server?: Server;
  big?: boolean;
}): React.JSX.Element {
  const shell = useShell();
  const still = useContext(Still);
  return (
    <>
      {nodes.map((node, i) => {
        switch (node.t) {
          case 'text':
            return <Fragment key={i}>{node.v}</Fragment>;
          case 'br':
            return <br key={i} />;
          case 'b':
            return (
              <strong key={i} className='font-bold'>
                <InlineText nodes={node.c} server={server} />
              </strong>
            );
          case 'i':
            return (
              <em key={i}>
                <InlineText nodes={node.c} server={server} />
              </em>
            );
          case 'u':
            return (
              <u key={i}>
                <InlineText nodes={node.c} server={server} />
              </u>
            );
          case 's':
            return (
              <s key={i}>
                <InlineText nodes={node.c} server={server} />
              </s>
            );
          case 'spoiler':
            return (
              <Spoiler key={i}>
                <InlineText nodes={node.c} server={server} />
              </Spoiler>
            );
          case 'code':
            return (
              <code
                key={i}
                className='rounded-[4px] border border-(--d-line-muted) bg-[#5865f2]/8 px-[0.3em] py-[0.05em] font-mono text-[0.86em] break-words whitespace-pre-wrap text-(--d-code) [font-size-adjust:none]'
              >
                {node.v}
              </code>
            );
          case 'link': {
            const invite = /^https?:\/\/(?:discord\.gg|discord(?:app)?\.com\/invite)\/([\w-]+)/i.exec(
              node.url
            );
            if (still) return <InlineText key={i} nodes={shorten(node.c)} server={server} />;
            return (
              <a
                key={i}
                href={node.url}
                title={node.url}
                className='break-words text-(--d-link) hover:underline'
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (invite) shell.go(`/invite/${invite[1]}`);
                  else openUrl(node.url);
                }}
              >
                <InlineText nodes={shorten(node.c)} server={server} />
              </a>
            );
          }
          case 'user':
            if (still)
              return (
                <span key={i} className={PILL}>
                  @{nameIn(server, node.id)}
                </span>
              );
            return (
              <button
                key={i}
                type='button'
                className={cn(PILL, 'inline cursor-pointer text-left')}
                onClick={(event) => shell.peek(node.id, event.currentTarget, server?.id)}
              >
                @{nameIn(server, node.id)}
              </button>
            );
          case 'role': {
            const role = server?.roles.find(({ id }) => id === node.id);
            return (
              <span
                key={i}
                className='rounded-[3px] px-0.5 font-medium'
                style={
                  role?.color
                    ? { color: role.color, background: `color-mix(in srgb, ${role.color} 12%, transparent)` }
                    : { background: 'rgb(88 101 242/.24)' }
                }
              >
                @{role?.name ?? 'deleted-role'}
              </span>
            );
          }
          case 'channel': {
            const channel = channelOf(node.id);
            if (still)
              return (
                <span key={i} className={PILL}>
                  #{channel?.name ?? 'deleted-channel'}
                </span>
              );
            return (
              <button
                key={i}
                type='button'
                disabled={!channel}
                className={cn(PILL, 'inline-flex max-w-full items-center gap-0.5 align-bottom leading-[1.3]')}
                onClick={() => channel && shell.go(`/channels/${channel.serverId}/${channel.id}`)}
              >
                <ChannelIcon kind={channel?.kind ?? 'text'} size={16} />
                <span className='truncate'>{channel?.name ?? 'deleted-channel'}</span>
              </button>
            );
          }
          case 'everyone':
            return (
              <span key={i} className='rounded-[3px] bg-[#5865f2]/24 px-0.5 font-medium text-(--d-mention)'>
                {node.v}
              </span>
            );
          case 'emoji':
            return <CustomEmoji key={i} id={node.id} name={node.name} size={big ? 48 : 22} />;
          case 'time':
            return (
              <Tip key={i} text={new Date(node.at).toLocaleString('en-US', STYLES.F)}>
                <time className='rounded-[3px] bg-(--d-hover) px-0.5'>
                  {node.style === 'R' ? (
                    <RelativeTime at={node.at} style='long' />
                  ) : (
                    new Date(node.at).toLocaleString('en-US', STYLES[node.style] ?? STYLES.f)
                  )}
                </time>
              </Tip>
            );
        }
      })}
    </>
  );
}

export function CustomEmoji({
  id,
  name,
  size = 22
}: {
  id: string;
  name: string;
  size?: number;
}): React.JSX.Element {
  const found = guilds.use((s) => ({
    emoji: Object.values(s.servers)
      .flatMap(({ emojis }) => emojis)
      .find((e) => e.id === id)
  })).emoji;
  const url = useMediaUrl(found?.url);
  return url ? (
    <img
      src={url}
      alt={`:${name}:`}
      title={`:${name}:`}
      className='inline-block object-contain align-bottom'
      style={{ width: size, height: size }}
    />
  ) : (
    <span>:{name}:</span>
  );
}
/** A reaction or status emoji: '🎉' or '<:blob:id>'. */
export function AnyEmoji({ value, size = 16 }: { value: string; size?: number }): React.JSX.Element {
  const custom = /^<a?:(\w+):([\w-]+)>$/.exec(value);
  return custom ? (
    <CustomEmoji id={custom[2]} name={custom[1]} size={size} />
  ) : (
    <span
      className='inline-grid place-items-center leading-none [font-size-adjust:none]'
      style={{ width: size, height: size, fontSize: size * 0.9 }}
    >
      {value}
    </span>
  );
}

const HEADINGS = [
  'mt-4 mb-2 text-[24px] leading-[1.375] first:mt-2',
  'mt-4 mb-2 text-[20px] leading-[1.375] first:mt-2',
  'mt-4 mb-2 text-[16px] leading-[1.375] first:mt-2'
];

function Blocks({
  blocks,
  server,
  big,
  tail
}: {
  blocks: Block[];
  server?: Server;
  big?: boolean;
  tail?: React.ReactNode;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <>
      {blocks.map((block, i) => {
        const end = i === blocks.length - 1 ? tail : null;
        switch (block.t) {
          case 'p':
            return (
              <div key={i} className={cn(big && 'text-[44px] leading-[1.2] [font-size-adjust:none]')}>
                <InlineText nodes={block.c} server={server} big={big} />
                {end}
              </div>
            );
          case 'sub':
            return (
              <div key={i} className='text-[13px] leading-[1.38] text-(--d-muted)'>
                <InlineText nodes={block.c} server={server} />
                {end}
              </div>
            );
          case 'h': {
            const Heading = `h${block.level}` as 'h1' | 'h2' | 'h3';
            return (
              <Heading key={i} className={cn('font-bold text-(--d-strong)', HEADINGS[block.level - 1])}>
                <InlineText nodes={block.c} server={server} />
                {end}
              </Heading>
            );
          }
          case 'quote':
            return (
              <div key={i} className='flex'>
                <span className='my-px w-1 shrink-0 rounded-[4px] bg-(--d-faint)' />
                <blockquote className='min-w-0 max-w-[90%] pr-2 pl-3'>
                  <Blocks blocks={block.c} server={server} tail={end} />
                </blockquote>
              </div>
            );
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul';
            return (
              <List
                key={i}
                start={block.ordered ? block.start : undefined}
                className={cn('my-1 ml-6', block.ordered ? 'list-decimal' : 'list-disc')}
              >
                {block.items.map((item, j) => (
                  <li key={j} className='mb-1 last:mb-0'>
                    <Blocks blocks={item} server={server} />
                  </li>
                ))}
              </List>
            );
          }
          case 'pre':
            return (
              <div key={i} className='my-1.5 max-w-[90%] @max-[30rem]:max-w-full'>
                <CodeBlock
                  code={block.v}
                  language={block.lang || undefined}
                  theme={theme === 'light' ? 'light' : 'dark'}
                  copy
                  className='rounded-[4px] border border-(--d-line) bg-(--d-lower)! p-2! font-mono text-[14px]! leading-[1.125rem]! text-(--d-code) [font-size-adjust:none]'
                />
                {end}
              </div>
            );
        }
      })}
    </>
  );
}

/** A message's text the way Discord draws it. */
export function Markup({
  text,
  server,
  tail
}: {
  text: string;
  server?: Server;
  tail?: React.ReactNode;
}): React.JSX.Element {
  const blocks = useMemo(() => parseMessage(text), [text]);
  const jumbo = useMemo(() => isJumbo(text), [text]);
  return <Blocks blocks={blocks} server={server} big={jumbo} tail={tail} />;
}

/** Same rules on one line, for topics, statuses and previews. */
export function OneLine({ text, server }: { text: string; server?: Server }): React.JSX.Element {
  const nodes = useMemo(
    () =>
      parseMessage(text).flatMap((block): Inline[] =>
        'c' in block && block.t !== 'quote' ? [...(block.c as Inline[]), { t: 'text', v: ' ' }] : []
      ),
    [text]
  );
  return (
    <Still value>
      <InlineText
        nodes={nodes.map((node) => (node.t === 'br' ? { t: 'text', v: ' ' } : node))}
        server={server}
      />
    </Still>
  );
}
