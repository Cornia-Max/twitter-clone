import cn from 'clsx';
import { X } from 'lucide-react';
import { openUrl } from '@/os/api';
import { count } from '@/ui/format';
import { useMediaUrl } from '@/ui/media-url';
import { Media } from '@/ui/media';
import { MINUTE, useNow } from '@/kernel/clock';
import { presenceOf } from '../engine/people';

import {
  onlineCount,
  publicServers,
  joinPublic,
  serverIcon,
  membersNow,
  onlineNow
} from '../engine/catalogue';
import { guilds, useMe } from '../engine/state';
import { firstChannel, joinServer, memberCount, serverByInvite } from '../engine/servers';
import { Button, IconButton, useShell } from './kit';
import { Markup } from './markup';
import { ServerIcon } from './user-bits';
import type { MediaItem } from '@/contracts/common';
import type { Embed, Server } from '../engine/types';

function EmbedImage({
  url,
  className,
  onClick
}: {
  url: string;
  className: string;
  onClick?: () => void;
}): React.JSX.Element | null {
  const source = useMediaUrl(url);
  if (!source) return null;
  return (
    <button
      type='button'
      aria-label='Open image'
      className={cn('block overflow-hidden', className)}
      onClick={onClick}
    >
      <img
        src={source}
        alt=''
        loading='lazy'
        className='size-full object-cover'
        onError={(event) => (event.currentTarget.parentElement!.hidden = true)}
      />
    </button>
  );
}

export function EmbedCard({
  embed,
  server,
  onRemove
}: {
  embed: Embed;
  server?: Server;
  onRemove?: () => void;
}): React.JSX.Element {
  const { open } = useShell();
  const view = (): void => open({ kind: 'image', urls: [embed.imageUrl ?? ''], index: 0 });
  if (embed.imageUrl && !embed.title && !embed.description && !embed.author)
    return (
      <EmbedImage
        url={embed.imageUrl}
        className='max-h-[300px] max-w-[min(400px,100%)] rounded-lg'
        onClick={view}
      />
    );
  const thumb = embed.imageUrl && !embed.large;
  return (
    <div className='group/embed relative grid max-w-[432px]'>
      <article
        className='grid max-w-full justify-self-start overflow-hidden rounded-[4px] border border-l-4 border-(--d-line-muted) bg-(--d-high) py-2 pr-4 pl-3'
        style={{ borderLeftColor: embed.color ?? 'var(--d-faint)' }}
      >
        <div className='flex gap-4'>
          <div className='min-w-0 flex-1 pb-2'>
            {embed.site && <div className='mt-2 text-[12px] leading-4 text-(--d-text)'>{embed.site}</div>}
            {embed.author && (
              <div className='mt-2 flex items-center gap-2 text-[14px] font-semibold text-(--d-strong)'>
                {embed.author.iconUrl && (
                  <EmbedImage url={embed.author.iconUrl} className='size-6 shrink-0 rounded-full' />
                )}
                <span className='truncate'>{embed.author.name}</span>
              </div>
            )}
            {embed.title &&
              (embed.url ? (
                <a
                  href={embed.url}
                  className='mt-2 block text-[16px] leading-[1.375] font-semibold break-words text-(--d-link) hover:underline'
                  onClick={(event) => {
                    event.preventDefault();
                    if (embed.url) openUrl(embed.url);
                  }}
                >
                  {embed.title}
                </a>
              ) : (
                <div className='mt-2 text-[16px] leading-[1.375] font-semibold text-(--d-strong)'>
                  {embed.title}
                </div>
              ))}
            {embed.description && (
              <div className='mt-2 text-[14px] leading-[1.125rem] break-words whitespace-pre-line'>
                <Markup text={embed.description} server={server} />
              </div>
            )}
            {embed.fields && (
              <div className='mt-2 grid grid-cols-12 gap-2 text-[14px] leading-[1.125rem]'>
                {embed.fields.map((field, i) => (
                  <div key={i} className={field.inline ? 'col-span-4 min-w-0' : 'col-span-12'}>
                    <div className='mb-0.5 truncate font-semibold text-(--d-strong)'>{field.name}</div>
                    <div className='break-words'>{field.value}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {thumb && embed.imageUrl && (
            <EmbedImage url={embed.imageUrl} className='mt-2 size-20 shrink-0 rounded-[4px]' onClick={view} />
          )}
        </div>
        {embed.large && embed.imageUrl && (
          <EmbedImage
            url={embed.imageUrl}
            className='mt-2 mb-2 max-h-[300px] w-full max-w-[400px] rounded-[4px]'
            onClick={view}
          />
        )}
        {embed.footer && <div className='mb-1 text-[12px] text-(--d-muted)'>{embed.footer}</div>}
      </article>
      {onRemove && (
        <IconButton
          bare
          label='Remove all embeds'
          className='absolute top-0 -right-5 size-4 opacity-0 group-hover/embed:opacity-100 focus-visible:opacity-100'
          onClick={onRemove}
        >
          <X size={16} />
        </IconButton>
      )}
    </div>
  );
}

/** The card under a discord.gg link. */
export function InviteCard({ code, sentByMe }: { code: string; sentByMe: boolean }): React.JSX.Element {
  const { go } = useShell();
  const { servers } = useMe();
  guilds.use((s) => s.servers);
  const now = useNow(MINUTE);
  const server = serverByInvite(code);
  const entry = server ? undefined : publicServers().find(({ vanity }) => vanity === code.toLowerCase());
  if (!server && !entry)
    return (
      <div className='w-full max-w-[432px] rounded-lg border border-(--d-line-muted) bg-(--d-high) p-4'>
        <h3 className='mb-3 text-[12px] font-bold text-(--d-muted)'>
          {sentByMe ? 'You sent an invite, but…' : 'You received an invite, but…'}
        </h3>
        <div className='flex items-center gap-4'>
          <div className='grid size-[50px] shrink-0 place-items-center rounded-2xl bg-(--d-selected) text-(--d-muted)'>
            <X size={26} />
          </div>
          <div className='min-w-0'>
            <div className='font-semibold text-(--d-critical)'>Invalid Invite</div>
            <div className='text-[14px] text-(--d-subtle)'>
              {sentByMe ? 'Try sending a new invite!' : 'Ask for a new invite!'}
            </div>
          </div>
        </div>
      </div>
    );
  const joined = server && servers.includes(server.id);
  const online = server
    ? onlineCount(
        server,
        Object.keys(server.members).filter((id) => presenceOf(id, now) !== 'offline').length,
        now
      )
    : entry
      ? onlineNow(entry, now)
      : 0;
  const members = server ? memberCount(server) : entry ? membersNow(entry, now) : 0;
  const enter = (): void => {
    const target = server ?? (entry && joinPublic(entry.id));
    if (!target) return;
    if (server && !joined) joinServer(server.id);
    go(`/channels/${target.id}/${firstChannel(target)?.id ?? ''}`);
  };
  return (
    <div className='w-full max-w-[432px] rounded-lg border border-(--d-line-muted) bg-(--d-high) p-4'>
      <h3 className='mb-3 text-[14px] text-(--d-subtle)'>
        {sentByMe ? 'You sent an invite to join a server' : "You've been invited to join a server"}
      </h3>
      <div className='flex flex-wrap items-center gap-4'>
        <div className='overflow-hidden rounded-2xl'>
          <ServerIcon
            server={server ?? { name: entry?.name ?? '', iconUrl: entry && serverIcon(entry.icon) }}
            size={50}
          />
        </div>
        <div className='min-w-[120px] flex-1'>
          <div className='truncate font-semibold text-(--d-strong)'>{server?.name ?? entry?.name}</div>
          <Counts online={online} members={members} />
        </div>
        <Button look='green' onClick={enter}>
          {joined ? 'Joined' : 'Join'}
        </Button>
      </div>
    </div>
  );
}
export const Counts = ({
  online,
  members,
  className
}: {
  online: number;
  members: number;
  className?: string;
}): React.JSX.Element => (
  <div className={cn('flex flex-wrap items-center gap-x-3 text-[14px] text-(--d-subtle)', className)}>
    <span className='flex items-center gap-1'>
      <span className='size-2 rounded-full bg-(--d-online)' />
      {count(online)} Online
    </span>
    <span className='flex items-center gap-1'>
      <span className='size-2 rounded-full bg-[#82838b]' />
      {count(members)} {members === 1 ? 'Member' : 'Members'}
    </span>
  </div>
);

/** One picture large, several as a mosaic; everything else as its own kind of card. */
export function Attachments({ items }: { items: MediaItem[] }): React.JSX.Element {
  const { open } = useShell();
  const pictures = items.filter(({ kind }) => kind === 'image' || kind === 'gif' || kind === 'svg');
  const rest = items.filter((item) => !pictures.includes(item));
  const urls = pictures.map(({ url }) => url);
  return (
    <div className='grid justify-items-start gap-1'>
      {pictures.length === 1 && (
        <Media
          item={pictures[0]}
          className='max-h-[350px] max-w-[min(550px,100%)] cursor-pointer rounded-lg object-contain'
          onClick={() => open({ kind: 'image', urls, index: 0, alt: pictures[0].alt })}
        />
      )}
      {pictures.length > 1 && (
        <div
          className={cn(
            'grid w-full max-w-[550px] gap-1 overflow-hidden rounded-lg',
            pictures.length === 2 || pictures.length === 4 ? 'grid-cols-2' : 'grid-cols-3'
          )}
        >
          {pictures.map((item, i) => (
            <Media
              key={item.id}
              item={item}
              className='aspect-square w-full cursor-pointer rounded-[4px] object-cover'
              onClick={() => open({ kind: 'image', urls, index: i, alt: item.alt })}
            />
          ))}
        </div>
      )}
      {rest.map((item) =>
        item.kind === 'video' ? (
          <Media
            key={item.id}
            item={item}
            controls
            className='max-h-[350px] max-w-[min(550px,100%)] rounded-lg'
          />
        ) : (
          <Media
            key={item.id}
            item={item}
            className='w-full max-w-[432px] rounded-lg border border-(--d-line) bg-(--d-high)'
            onClick={item.url.startsWith('vfs:') ? undefined : () => openUrl(item.url)}
          />
        )
      )}
    </div>
  );
}
