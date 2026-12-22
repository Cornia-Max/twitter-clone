import { useCallback, useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Search, X } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { filesFromDrop } from '@/ui/file-picker';
import { useSwipe } from '@/ui/gestures';
import { os } from '@/os/api';
import { publicServer } from '../engine/catalogue';
import { dmName, othersIn, relationTo } from '../engine/dms';
import { unfriend } from '../engine/dm';
import { isEmployee } from '../engine/people';
import { permissionsIn } from '../engine/permissions';
import { clearNotifications, pathOf } from '../engine/notify';
import { channelOf, live, messagesIn, myId, setMe, useChannel, useMe, useServer } from '../engine/state';
import { openChannel } from '../engine/open';
import { call } from '../engine/voice';
import { Composer } from './composer';
import { Forum } from './forum';
import { BellIcon, BellOffIcon, ChannelIcon, MembersIcon, PhoneIcon, PinIcon, ThreadIcon } from './icons';
import { Button, DropMenu, Empty, IconButton, Pop, useShell } from './kit';
import { OneLine } from './markup';
import { MemberList } from './members';
import { MessageList } from './message-list';
import { Pins, Threads } from './panels';
import { ProfileSide } from './profile';
import { SearchPanel } from './search';
import { FOREVER, setChannelNotify } from './server-actions';
import { UserAvatar, UserTag } from './user-bits';
import { CallRoom, VoiceRoom } from './voice-room';
import type { ComposerHandle } from './composer';
import type { Channel, Message, Server } from '../engine/types';
import type { Id } from '@/contracts/common';

/** One conversation: header, messages, composer, and whatever is open beside it. */
export function Chat({
  channelId,
  messageId,
  onBack
}: {
  channelId: Id;
  messageId?: string;
  onBack?: () => void;
}): React.JSX.Element {
  const shell = useShell();
  const channel = useChannel(channelId);
  const server = useServer(channel?.serverId);
  const front = os.use((s) => ({ front: s.front })).front;
  useEffect(() => {
    if (!channelId) return;
    // Counts as being read only while Discord is what the player looks at.
    if (front && front !== 'discord' && front !== 'chrome') return;
    const closed = openChannel(channelId);
    clearNotifications(channelId);
    const known = channelOf(channelId);
    if (known?.serverId) {
      const serverId = known.serverId;
      setMe((m) => void (m.lastChannel[serverId] = channelId));
    }
    return () => {
      closed();
      live.set((s) => void (s.openId === channelId && (s.openId = null)));
    };
  }, [channelId, front]);

  if (!channel || (server && !server.members[myId()]))
    return (
      <div className='grid flex-1 place-items-center'>
        <Empty
          title='No Text Channels'
          text="You find yourself in a strange place. This channel doesn't exist, or you don't have access to it."
        >
          <Button onClick={() => shell.go('/channels/@me')}>Go to Messages</Button>
        </Empty>
      </div>
    );
  if (channel.kind === 'voice') return <VoiceRoom channel={channel} server={server} onBack={onBack} />;
  if (channel.kind === 'forum' && server) return <Forum channel={channel} server={server} onBack={onBack} />;
  return (
    <Conversation key={channel.id} channel={channel} server={server} messageId={messageId} onBack={onBack} />
  );
}

/** From this width on the member list stands beside the messages; below, it opens over them. */
const ROOMY = 1020;

type Panel = 'members' | 'search' | null;

function Conversation({
  channel,
  server,
  messageId,
  onBack
}: {
  channel: Channel;
  server?: Server;
  messageId?: string;
  onBack?: () => void;
}): React.JSX.Element {
  const shell = useShell();
  const mine = useMe();
  const { narrow, width } = shell;
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [jumpTo, setJumpTo] = useState(messageId);
  const [dropping, setDropping] = useState(false);
  const composer = useRef<ComposerHandle>(null);
  if (messageId && messageId !== jumpTo && !panel) setJumpTo(messageId);
  const room = width >= ROOMY;
  const swipe = useSwipe({
    onRight: () => (panel ? setPanel(null) : onBack?.()),
    onLeft: () => !panel && channel.kind !== 'dm' && setPanel('members'),
    disabled: !narrow
  });

  const [other] = othersIn(channel);
  const home = channel.kind === 'thread' ? channelOf(channel.parentId) : channel;
  const rights = server && permissionsIn(server, myId(), home, clock.now());
  const member = server?.members[myId()];
  const canWrite = !rights || rights.has(channel.kind === 'thread' ? 'send_threads' : 'send');
  const jump = useCallback((id: string) => {
    setJumpTo(undefined);
    requestAnimationFrame(() => setJumpTo(id));
  }, []);
  const onReply = useCallback((message: Message) => {
    setReplyTo(message);
    composer.current?.focus();
  }, []);

  const showMembers = !narrow && room && mine.showMembers && panel !== 'search';
  const side =
    panel === 'search'
      ? 'search'
      : showMembers || (panel === 'members' && !room)
        ? channel.kind === 'dm'
          ? 'profile'
          : 'members'
        : null;
  return (
    <section
      aria-label={server ? `#${channel.name}` : dmName(channel)}
      className='relative flex min-h-0 min-w-0 flex-1 flex-col'
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) =>
        !event.currentTarget.contains(event.relatedTarget as Node | null) && setDropping(false)
      }
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDropping(false);
        void filesFromDrop(event.dataTransfer).then((files) =>
          composer.current?.addFiles(files.map(({ file }) => file))
        );
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && panel === 'search') setPanel(null);
      }}
    >
      <ChatHeader
        channel={channel}
        server={server}
        panel={panel}
        setPanel={setPanel}
        onBack={onBack}
        jump={jump}
      />
      <div className='flex min-h-0 flex-1'>
        <div className='flex min-h-0 min-w-0 flex-1 flex-col' {...(narrow ? swipe : {})}>
          {!server && <CallRoom channel={channel} />}
          <MessageList
            channel={channel}
            server={server}
            jumpTo={jumpTo}
            editing={editing}
            onEdit={setEditing}
            onReply={onReply}
            canWrite={canWrite && !member?.pending}
          />
          {member?.pending ? (
            <Gate
              text='You must complete a few more steps before you can talk in this server.'
              action='Complete'
              onAction={() => server && shell.open({ kind: 'rules', serverId: server.id })}
            />
          ) : other && channel.kind === 'dm' && relationTo(other) === 'blocked' ? (
            <Gate
              text='You cannot send messages to a user you have blocked.'
              action='Unblock'
              onAction={() => unfriend(other)}
            />
          ) : (member?.timeoutUntil ?? 0) > clock.now() ? (
            <Gate
              text={`You are timed out in this server until ${new Date(member?.timeoutUntil ?? 0).toLocaleTimeString('en-US', { timeStyle: 'short' })}. You can still read messages.`}
            />
          ) : channel.locked ? (
            <Gate text='This thread is locked. You cannot send messages in it.' />
          ) : !canWrite ? (
            <Gate
              text={
                channel.kind === 'announcement' || home?.kind === 'rules'
                  ? 'Only the team of this server can post here.'
                  : 'You do not have permission to send messages in this channel.'
              }
            />
          ) : (
            <Composer
              ref={composer}
              channel={channel}
              server={server}
              replyTo={replyTo}
              onCancelReply={() => setReplyTo(null)}
              onSent={() => setEditing(null)}
              onEditLast={() => {
                const last = messagesIn(channel.id).findLast(
                  ({ authorId, kind, poll }) => authorId === myId() && kind === 'text' && !poll
                );
                if (last) setEditing(last.id);
              }}
            />
          )}
        </div>
        {!narrow && side === 'members' && (
          <MemberList
            channel={channel}
            server={server}
            className={cn(
              'w-[264px] shrink-0 border-l border-(--d-line-muted)',
              !room && 'absolute top-12 right-0 bottom-0 z-20 bg-(--d-low) shadow-[-8px_0_24px_rgb(0_0_0/.3)]'
            )}
          />
        )}
        {!narrow && side === 'profile' && other && (
          <div
            className={cn(
              'flex shrink-0',
              !room && 'absolute top-12 right-0 bottom-0 z-20 shadow-[-8px_0_24px_rgb(0_0_0/.3)]'
            )}
          >
            <ProfileSide id={other} />
          </div>
        )}
        {!narrow && side === 'search' && (
          <SearchPanel
            channel={channel}
            server={server}
            onClose={() => setPanel(null)}
            onJump={jump}
            className='w-[min(420px,42%)] shrink-0 border-l border-(--d-line-muted)'
          />
        )}
      </div>
      {narrow && panel && (
        <div className='absolute inset-0 z-20 flex animate-[slide-in_.2s_ease-out] flex-col bg-(--d-low)'>
          <header className='flex h-14 shrink-0 items-center gap-2 border-b border-(--d-line-muted) px-2'>
            <IconButton label='Back' className='size-10' onClick={() => setPanel(null)}>
              <ArrowLeft />
            </IconButton>
            <h2 className='text-[18px] font-bold text-(--d-strong)'>
              {panel === 'search' ? 'Search' : server ? `#${home?.name}` : dmName(channel)}
            </h2>
          </header>
          {panel === 'members' ? (
            <MemberList channel={channel} server={server} className='flex-1' />
          ) : (
            <SearchPanel
              channel={channel}
              server={server}
              onClose={() => setPanel(null)}
              onJump={(id) => {
                setPanel(null);
                jump(id);
              }}
              className='min-h-0 flex-1'
            />
          )}
        </div>
      )}
      {dropping && (
        <div className='pointer-events-none absolute inset-0 z-30 grid place-items-center bg-black/70'>
          <div className='rounded-lg bg-[#5865f2] px-10 py-8 text-center text-white'>
            <div className='text-[20px] font-bold'>
              Upload to {server ? `#${channel.name}` : `@${dmName(channel)}`}
            </div>
            <div className='mt-1 text-[14px]'>You can add comments before uploading.</div>
          </div>
        </div>
      )}
    </section>
  );
}

const Gate = ({
  text,
  action,
  onAction
}: {
  text: string;
  action?: string;
  onAction?: () => void;
}): React.JSX.Element => (
  <div className='mx-2 mb-8 flex min-h-[54px] shrink-0 items-center gap-3 rounded-lg border border-(--d-line) bg-(--d-composer) px-4 py-2 text-[15px] text-(--d-muted)'>
    <span className='flex-1'>{text}</span>
    {action && (
      <Button size='sm' onClick={onAction}>
        {action}
      </Button>
    )}
  </div>
);

function ChatHeader({
  channel,
  server,
  panel,
  setPanel,
  onBack,
  jump
}: {
  channel: Channel;
  server?: Server;
  panel: Panel;
  setPanel: (panel: Panel) => void;
  onBack?: () => void;
  jump: (id: string) => void;
}): React.JSX.Element {
  const shell = useShell();
  const mine = useMe();
  const { narrow } = shell;
  const [pop, setPop] = useState<{ kind: 'pins' | 'threads'; anchor: Element } | null>(null);
  const [other] = othersIn(channel);
  const direct = !server;
  const parent = channel.kind === 'thread' ? channelOf(channel.parentId) : undefined;
  const muted = !!mine.notify[server?.id ?? '@me']?.channels?.[channel.id]?.mutedUntil;
  const topic = server && (channel.topic || (publicServer(server.catalogueId) ? undefined : ''));
  const toggleMute = (): void =>
    setChannelNotify(server?.id ?? '@me', channel.id, { mutedUntil: muted ? undefined : FOREVER });
  const open = (kind: NonNullable<typeof pop>['kind']) => (event: React.MouseEvent) =>
    setPop({ kind, anchor: event.currentTarget });
  const wide = shell.width >= ROOMY;
  const listed = wide ? mine.showMembers : panel === 'members';
  const calling = live.use((s) => ({ id: s.voice?.channelId })).id === channel.id;
  const canCall = channel.kind === 'dm' && (relationTo(other) === 'friend' || isEmployee(other));
  const title = (
    <>
      {direct ? (
        channel.kind === 'group' ? (
          <MembersIcon size={24} className='shrink-0 text-(--d-muted)' />
        ) : (
          <UserAvatar id={other} size={narrow ? 28 : 24} status />
        )
      ) : parent && !narrow ? (
        <button
          type='button'
          className='flex items-center gap-2 text-(--d-muted) hover:text-(--d-strong)'
          onClick={() => shell.go(pathOf(parent))}
        >
          <ChannelIcon kind={parent.kind} size={24} />
          <span className='max-w-[160px] truncate font-semibold'>{parent.name}</span>
          <span aria-hidden>›</span>
        </button>
      ) : null}
      {!direct && <ChannelIcon kind={channel.kind} size={narrow ? 20 : 24} className='text-(--d-muted)' />}
      <h1 className='min-w-0 truncate text-[16px] leading-5 font-semibold text-(--d-strong)'>
        {direct ? dmName(channel) : channel.name}
      </h1>
      {direct && channel.kind === 'dm' && <UserTag id={other} />}
    </>
  );
  return (
    <header
      className={cn(
        'z-[2] flex shrink-0 items-center gap-2 border-b border-(--d-line-muted) px-2',
        narrow ? 'h-14' : 'h-12'
      )}
    >
      {onBack && (
        <IconButton label='Back' side='bottom' className='size-10' onClick={onBack}>
          <ArrowLeft />
        </IconButton>
      )}
      {narrow ? (
        <button
          type='button'
          className='flex min-w-0 flex-1 items-center gap-2 text-left'
          aria-label='Channel details'
          onClick={() =>
            channel.kind === 'dm' ? shell.open({ kind: 'profile', userId: other }) : setPanel('members')
          }
        >
          {title}
          <span aria-hidden className='text-(--d-muted)'>
            ›
          </span>
        </button>
      ) : (
        <div className='flex min-w-0 flex-1 items-center gap-2 px-2'>
          {title}
          {topic && (
            <>
              <span className='mx-1 h-6 w-px shrink-0 bg-(--d-line)' />
              <button
                type='button'
                className='min-w-0 flex-1 truncate text-left text-[14px] text-(--d-subtle)'
                onClick={() =>
                  shell.open({
                    kind: 'confirm',
                    title: `#${channel.name}`,
                    text: <OneLine text={topic} server={server} />,
                    action: 'Close',
                    run: () => undefined
                  })
                }
              >
                <OneLine text={topic} server={server} />
              </button>
            </>
          )}
        </div>
      )}
      {canCall && (
        <IconButton label='Start Voice Call' side='bottom' disabled={calling} onClick={() => call(channel)}>
          <PhoneIcon size={20} />
        </IconButton>
      )}
      {!narrow && server && channel.kind !== 'thread' && (
        <IconButton label='Threads' side='bottom' onClick={open('threads')}>
          <ThreadIcon size={20} />
        </IconButton>
      )}
      {!narrow && (
        <IconButton
          label={muted ? 'Unmute Channel' : 'Mute Channel'}
          side='bottom'
          className={muted ? 'text-(--d-critical)!' : ''}
          onClick={toggleMute}
        >
          {muted ? <BellOffIcon size={20} /> : <BellIcon size={20} />}
        </IconButton>
      )}
      {!narrow && (
        <IconButton label='Pinned Messages' side='bottom' onClick={open('pins')}>
          <PinIcon size={20} />
        </IconButton>
      )}
      {!narrow && (
        <IconButton
          label={
            listed
              ? channel.kind === 'dm'
                ? 'Hide User Profile'
                : 'Hide Member List'
              : channel.kind === 'dm'
                ? 'Show User Profile'
                : 'Show Member List'
          }
          side='bottom'
          className={listed ? 'text-(--d-strong)!' : ''}
          onClick={() =>
            wide
              ? setMe((m) => void (m.showMembers = !m.showMembers))
              : setPanel(panel === 'members' ? null : 'members')
          }
        >
          <MembersIcon size={20} />
        </IconButton>
      )}
      {narrow ? (
        <>
          <IconButton label='Search' className='size-10' onClick={() => setPanel('search')}>
            <Search size={21} />
          </IconButton>
          <DropMenu
            label='More'
            items={[
              {
                label: 'Pinned Messages',
                icon: <PinIcon size={18} />,
                onSelect: () =>
                  setPop({ kind: 'pins', anchor: document.querySelector('[data-discord-root]') as Element })
              },
              server &&
                channel.kind !== 'thread' && {
                  label: 'Threads',
                  icon: <ThreadIcon size={18} />,
                  onSelect: () =>
                    setPop({
                      kind: 'threads',
                      anchor: document.querySelector('[data-discord-root]') as Element
                    })
                },
              {
                label: muted ? 'Unmute' : 'Mute',
                icon: muted ? <BellIcon size={18} /> : <BellOffIcon size={18} />,
                onSelect: toggleMute
              },
              server && {
                label: 'Invite People',
                onSelect: () =>
                  shell.open({ kind: 'invite', serverId: server.id, channelId: parent?.id ?? channel.id })
              },
              server &&
                permissionsIn(server, myId(), channel).has('manage_channels') && {
                  label: 'Channel Settings',
                  onSelect: () => shell.open({ kind: 'channel-settings', channelId: channel.id })
                }
            ]}
            trigger={
              <button
                type='button'
                aria-label='More'
                className='grid size-10 place-items-center text-(--d-subtle)'
              >
                <svg viewBox='0 0 24 24' width={22} height={22} fill='currentColor' aria-hidden>
                  <path d='M12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4z' />
                </svg>
              </button>
            }
          />
        </>
      ) : panel === 'search' ? (
        <IconButton label='Close Search' side='bottom' onClick={() => setPanel(null)}>
          <X size={22} />
        </IconButton>
      ) : (
        <button
          type='button'
          className='mx-1 flex h-7 w-[200px] items-center gap-2 rounded-lg border border-(--d-line) bg-(--d-input) px-2 text-left text-[14px] text-(--d-muted)'
          onClick={() => setPanel('search')}
        >
          <span className='min-w-0 flex-1 truncate'>Search {server ? server.name : dmName(channel)}</span>
          <Search size={15} />
        </button>
      )}

      <Pop
        open={pop !== null}
        anchor={pop?.anchor ?? null}
        onClose={() => setPop(null)}
        side='bottom'
        align='end'
        label={pop?.kind ?? 'Panel'}
        className='w-[480px]! max-w-[calc(100cqw-16px)] overflow-hidden'
      >
        {pop?.kind === 'pins' && (
          <Pins
            channel={channel}
            server={server}
            onJump={(id) => {
              setPop(null);
              jump(id);
            }}
          />
        )}
        {pop?.kind === 'threads' && server && (
          <Threads channel={channel} server={server} onClose={() => setPop(null)} />
        )}
      </Pop>
    </header>
  );
}
