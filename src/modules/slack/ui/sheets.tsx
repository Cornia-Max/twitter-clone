import { useState } from 'react';
import cn from 'clsx';
import { ChevronLeft, ChevronRight, Hash, Lock, Plus, X } from 'lucide-react';
import { clock, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { Overlay } from '@/os/surface';
import { EmojiPicker } from '@/ui/emoji-picker';
import { fullDate } from '@/ui/format';
import { Media } from '@/ui/media';
import { begin, dmWith } from '../engine/setup';
import { remove } from '../engine/messages';
import { nameOf } from '../engine/notify';
import { staffOf, userOf } from '../engine/people';
import {
  addMembers,
  archive,
  createChannel,
  leaveChannel,
  openGroup,
  remindMe,
  removeMember,
  renameChannel,
  sendLater,
  setStatus,
  setTopic,
  toggleMuted,
  whenIn
} from '../engine/player';
import { toggleSaved } from '../engine/messages';
import { editChannel, editWs, pathOf, slack, unreadOf } from '../engine/state';
import { ME } from '../engine/types';
import { Button, Face, FIELD, IconButton, Sheet, useShell, useSkin, WsIcon } from './kit';
import type { Id, Ms } from '@/contracts/common';
import type { Message } from '../engine/types';
import type { Modal } from './kit';

/** Choosing people by name, several of them. */
function PeoplePicker({
  chosen,
  onChange,
  without = []
}: {
  chosen: Id[];
  onChange: (ids: Id[]) => void;
  without?: Id[];
}): React.JSX.Element {
  const { ws } = useShell();
  const [text, setText] = useState('');
  const word = text.trim().toLowerCase();
  const list = staffOf(ws)
    .filter(({ actorId }) => !without.includes(actorId))
    .map(({ actorId }) => userOf(ws, actorId))
    .filter((u) => `${u.name} ${u.title} ${u.department}`.toLowerCase().includes(word))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div>
      {chosen.length > 0 && (
        <div className='mb-2 flex flex-wrap gap-1.5'>
          {chosen.map((id) => (
            <button
              key={id}
              type='button'
              aria-label={`Remove ${userOf(ws, id).name}`}
              onClick={() => onChange(chosen.filter((c) => c !== id))}
              className='flex h-8 items-center gap-1.5 rounded-md bg-[var(--s-mention)] pr-2 pl-1 text-[14px] font-bold'
            >
              <Face user={userOf(ws, id)} size={22} />
              {userOf(ws, id).name}
              <X size={14} />
            </button>
          ))}
        </div>
      )}
      <input
        type='search'
        value={text}
        aria-label='Search people'
        placeholder='Name, title or team'
        onChange={(event) => setText(event.target.value)}
        className={FIELD}
      />
      <div className='mt-2 max-h-72 overflow-y-auto'>
        {list.map((u) => (
          <label
            key={u.id}
            className='flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-1 hover:bg-[var(--s-hover)]'
          >
            <Face user={u} />
            <span className='min-w-0 flex-1'>
              <b className='block truncate text-[15px] leading-5'>{u.name}</b>
              <span className='block truncate text-[13px] text-[var(--s-dim)]'>{u.title}</span>
            </span>
            <input
              type='checkbox'
              aria-label={u.name}
              checked={chosen.includes(u.id)}
              onChange={() =>
                onChange(chosen.includes(u.id) ? chosen.filter((c) => c !== u.id) : [...chosen, u.id])
              }
              className='size-5 accent-[var(--s-link)]'
            />
          </label>
        ))}
        {!list.length && (
          <p className='py-6 text-center text-[15px] text-[var(--s-dim)]'>
            {staffOf(ws).length ? 'Nobody found.' : 'Nobody works here yet.'}
          </p>
        )}
      </div>
    </div>
  );
}

function NewChannel({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { ws, go, to } = useShell();
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [secret, setSecret] = useState(false);
  const [members, setMembers] = useState<Id[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const create = (): void => {
    const made = createChannel(ws, { name, purpose, private: secret, members });
    if (typeof made === 'string') return setProblem(made);
    onClose();
    go(pathOf(made));
  };
  return (
    <Sheet
      label='Create a channel'
      title='Create a channel'
      onClose={onClose}
      footer={
        <>
          <Button onClick={() => (onClose(), to('/channels'))}>Browse channels</Button>
          <Button tone='green' disabled={!name.trim()} onClick={create}>
            Create
          </Button>
        </>
      }
    >
      <label className='block text-[15px] font-bold'>
        Name
        <span className='relative mt-1 block'>
          <Hash size={17} className='absolute top-3.5 left-3 text-[var(--s-dim)]' />
          <input
            autoFocus
            value={name}
            maxLength={80}
            placeholder='e.g. launch-week'
            onChange={(event) => (
              setName(event.target.value.toLowerCase().replace(/\s/g, '-')),
              setProblem(null)
            )}
            className={cn(FIELD, 'pl-9 font-normal')}
          />
        </span>
      </label>
      {problem && (
        <p role='alert' className='mt-1 text-[14px] text-[var(--s-red)]'>
          {problem}
        </p>
      )}
      <label className='mt-4 block text-[15px] font-bold'>
        What is it about? <span className='font-normal text-[var(--s-dim)]'>(optional)</span>
        <input
          value={purpose}
          maxLength={250}
          onChange={(event) => setPurpose(event.target.value)}
          className={cn(FIELD, 'mt-1 font-normal')}
        />
      </label>
      <label className='my-4 flex items-center gap-3 text-[15px]'>
        <input
          type='checkbox'
          checked={secret}
          onChange={(event) => setSecret(event.target.checked)}
          className='size-5 accent-[var(--s-link)]'
        />
        <span>
          <b>Private</b>, only who is added can read it
        </span>
      </label>
      <p className='mb-1 text-[15px] font-bold'>Add people</p>
      <PeoplePicker chosen={members} onChange={setMembers} />
    </Sheet>
  );
}

function NewMessage({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { ws, go } = useShell();
  const [members, setMembers] = useState<Id[]>([]);
  return (
    <Sheet
      label='New message'
      title='New message'
      onClose={onClose}
      footer={
        <Button
          tone='green'
          disabled={!members.length}
          onClick={() => (onClose(), go(pathOf(openGroup(ws, members))))}
        >
          {members.length > 1 ? 'Start group message' : 'Go to message'}
        </Button>
      }
    >
      <PeoplePicker chosen={members} onChange={(ids) => setMembers(ids.slice(0, 8))} />
      <button
        type='button'
        onClick={() => (onClose(), go(pathOf(dmWith(ws, ME))))}
        className='mt-2 text-[15px] font-bold text-[var(--s-link)]'
      >
        Message yourself
      </button>
    </Sheet>
  );
}

function AddPeople({ channelId, onClose }: { channelId: Id; onClose: () => void }): React.JSX.Element | null {
  const { ws } = useShell();
  const [members, setMembers] = useState<Id[]>([]);
  const channel = ws.channels[channelId];
  if (!channel) return null;
  return (
    <Sheet
      label='Add people'
      title={`Add people to #${channel.name}`}
      onClose={onClose}
      footer={
        <Button
          tone='green'
          className='w-full'
          disabled={!members.length}
          onClick={() => (addMembers(channelId, members), onClose())}
        >
          Add
        </Button>
      }
    >
      <PeoplePicker chosen={members} onChange={setMembers} without={channel.members} />
    </Sheet>
  );
}

const STATUSES: [string, string, Ms | undefined][] = [
  ['📅', 'In a meeting', HOUR],
  ['🚌', 'Commuting', 30 * MINUTE],
  ['🤒', 'Out sick', 24 * HOUR],
  ['🌴', 'Vacationing', undefined],
  ['🏡', 'Working remotely', 24 * HOUR]
];
function Status({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { ws } = useShell();
  const [emoji, setEmoji] = useState(ws.me.status?.emoji ?? '💬');
  const [text, setText] = useState(ws.me.status?.text ?? '');
  const [until, setUntil] = useState<Ms | undefined>();
  const save = (): void => {
    setStatus(
      ws.id,
      text.trim()
        ? { emoji, text: text.trim().slice(0, 100), ...(until && { until: clock.now() + until }) }
        : undefined
    );
    onClose();
  };
  return (
    <Sheet
      label='Set a status'
      title='Set a status'
      onClose={onClose}
      footer={
        <Button tone='green' onClick={save}>
          Save
        </Button>
      }
    >
      <div className='flex gap-2'>
        <EmojiPicker
          align='start'
          side='bottom'
          onPick={setEmoji}
          trigger={
            <button
              type='button'
              aria-label='Choose an emoji'
              className='grid size-12 shrink-0 place-items-center rounded-lg border border-[var(--s-line)] text-[22px]'
            >
              {emoji}
            </button>
          }
        />
        <input
          value={text}
          maxLength={100}
          aria-label='Status'
          placeholder='What’s your status?'
          onChange={(event) => setText(event.target.value)}
          className={FIELD}
        />
      </div>
      <div className='mt-3'>
        {STATUSES.map(([e, t, ms]) => (
          <button
            key={t}
            type='button'
            onClick={() => (setEmoji(e), setText(t), setUntil(ms))}
            className='flex min-h-11 w-full items-center gap-3 rounded-lg px-1 text-left text-[15px] hover:bg-[var(--s-hover)]'
          >
            <span className='text-[19px]'>{e}</span>
            <b>{t}</b>
            <span className='text-[var(--s-dim)]'>
              {ms ? (ms === HOUR ? '1 hour' : ms < HOUR ? '30 minutes' : 'Today') : 'Do not clear'}
            </span>
          </button>
        ))}
      </div>
      {ws.me.status && (
        <button
          type='button'
          onClick={() => (setStatus(ws.id, undefined), onClose())}
          className='mt-2 text-[15px] font-bold text-[var(--s-link)]'
        >
          Clear status
        </button>
      )}
    </Sheet>
  );
}

function Details({
  channelId,
  tab,
  onClose
}: {
  channelId: Id;
  tab?: 'about' | 'members' | 'settings';
  onClose: () => void;
}): React.JSX.Element | null {
  const { ws, to, go, open } = useShell();
  const [at, setAt] = useState(tab ?? 'about');
  const channel = ws.channels[channelId];
  const [name, setName] = useState(channel?.name ?? '');
  const [topic, setTopicText] = useState(channel?.topic ?? '');
  const [purpose, setPurpose] = useState(channel?.purpose ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  if (!channel) return null;
  const group = channel.kind !== 'channel';
  const heads = channel.members.length + channel.more + (channel.joined ? 1 : 0);
  const tabs = group ? (['members'] as const) : (['about', 'members', 'settings'] as const);
  const shown = group ? 'members' : at;
  const save = (): void => {
    if (name !== channel.name) {
      const error = renameChannel(channelId, name);
      if (error) return setProblem(error);
    }
    if (topic.trim() !== (channel.topic ?? '')) setTopic(channelId, topic);
    if (purpose.trim() !== (channel.purpose ?? ''))
      editChannel(channelId, (c) => void (c.purpose = purpose.trim() || undefined));
    onClose();
  };
  const changed =
    name !== channel.name ||
    topic.trim() !== (channel.topic ?? '') ||
    purpose.trim() !== (channel.purpose ?? '');
  const field = (label: string, value: string, set: (v: string) => void, max: number): React.JSX.Element => (
    <label className='mb-4 block text-[15px] font-bold'>
      {label}
      <input
        value={value}
        maxLength={max}
        onChange={(event) => set(event.target.value)}
        className={cn(FIELD, 'mt-1 font-normal')}
      />
    </label>
  );
  return (
    <Sheet
      wide
      label='Channel details'
      title={
        <span className='flex items-center gap-1.5'>
          {!group && (channel.private ? <Lock size={19} /> : <Hash size={21} />)}
          {nameOf(ws, channel)}
        </span>
      }
      onClose={onClose}
      footer={
        shown === 'about' && changed ? (
          <Button tone='green' onClick={save}>
            Save changes
          </Button>
        ) : undefined
      }
    >
      <div role='tablist' className='mb-4 flex gap-5 border-b border-[var(--s-line)]'>
        {tabs.map((t) => (
          <button
            key={t}
            type='button'
            role='tab'
            aria-selected={shown === t}
            onClick={() => setAt(t)}
            className={cn(
              '-mb-px h-10 border-b-2 text-[15px] font-bold capitalize',
              shown === t ? 'border-[var(--s-green)]' : 'border-transparent text-[var(--s-dim)]'
            )}
          >
            {t} {t === 'members' && heads.toLocaleString('en-US')}
          </button>
        ))}
      </div>
      {shown === 'about' && (
        <>
          {field('Name', name, (v) => (setName(v), setProblem(null)), 80)}
          {problem && (
            <p role='alert' className='-mt-3 mb-3 text-[14px] text-[var(--s-red)]'>
              {problem}
            </p>
          )}
          {field('Topic', topic, setTopicText, 250)}
          {field('Description', purpose, setPurpose, 250)}
          <p className='text-[14px] text-[var(--s-dim)]'>
            Created by {userOf(ws, channel.by).name} on{' '}
            {new Date(channel.at).toLocaleDateString('en-US', { dateStyle: 'long' })}
          </p>
        </>
      )}
      {shown === 'members' && (
        <>
          {!group && (
            <button
              type='button'
              onClick={() => open({ kind: 'add-people', channelId })}
              className='flex min-h-12 w-full items-center gap-3 text-left text-[15px] font-bold'
            >
              <span className='grid size-9 place-items-center rounded-lg bg-[var(--s-mention)] text-[var(--s-link)]'>
                <Plus size={19} />
              </span>
              Add people
            </button>
          )}
          {[...(channel.joined ? [ME] : []), ...channel.members].map((id) => {
            const u = userOf(ws, id);
            return (
              <div key={id} className='flex min-h-12 items-center gap-3'>
                <button
                  type='button'
                  disabled={u.isMe}
                  onClick={() => (onClose(), to(`/user/${encodeURIComponent(id)}`))}
                  className='flex min-w-0 flex-1 items-center gap-3 text-left'
                >
                  <Face user={u} />
                  <span className='min-w-0'>
                    <b className='block truncate text-[15px] leading-5'>
                      {u.name}
                      {u.isMe && ' (you)'}
                    </b>
                    <span className='block truncate text-[13px] text-[var(--s-dim)]'>{u.title}</span>
                  </span>
                </button>
                {!group && !channel.all && !u.isMe && (
                  <button
                    type='button'
                    onClick={() => removeMember(channelId, id)}
                    className='text-[14px] font-bold text-[var(--s-red)]'
                  >
                    Remove
                  </button>
                )}
              </div>
            );
          })}
          {channel.more > 0 && (
            <p className='py-3 text-[14px] text-[var(--s-dim)]'>
              And {channel.more.toLocaleString('en-US')} more.
            </p>
          )}
        </>
      )}
      {shown === 'settings' && (
        <div className='space-y-2'>
          <Button className='w-full justify-start' onClick={() => void toggleMuted(ws.id, channelId)}>
            {ws.muted.includes(channelId) ? 'Unmute channel' : 'Mute channel'}
          </Button>
          {channel.all ? (
            <p className='text-[14px] text-[var(--s-dim)]'>
              Everybody who works here is in this channel. It cannot be left or archived.
            </p>
          ) : (
            <>
              {channel.joined && (
                <Button
                  className='w-full justify-start'
                  onClick={() => (leaveChannel(channelId), onClose(), go(`/client/${ws.key}`))}
                >
                  Leave channel
                </Button>
              )}
              <Button
                className='w-full justify-start text-[var(--s-red)]!'
                onClick={() => (archive(channelId, !channel.archived), onClose())}
              >
                {channel.archived ? 'Un-archive channel' : 'Archive channel for everyone'}
              </Button>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

/** Moments in the near future, as Slack offers them. */
function moments(): [string, Ms][] {
  const now = clock.now();
  const nine = new Date(now);
  nine.setDate(nine.getDate() + 1);
  nine.setHours(9, 0, 0, 0);
  const monday = new Date(nine);
  monday.setDate(nine.getDate() + ((8 - nine.getDay()) % 7));
  return [
    ['In 20 minutes', now + 20 * MINUTE],
    ['In 1 hour', now + HOUR],
    ['In 3 hours', now + 3 * HOUR],
    ['Tomorrow at 9:00 AM', nine.getTime()],
    ['Monday at 9:00 AM', monday.getTime()]
  ];
}
function When({
  title,
  onPick,
  onClose
}: {
  title: string;
  onPick: (at: Ms) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const own = whenIn(text);
  return (
    <Sheet label={title} title={title} onClose={onClose}>
      {moments().map(([label, at]) => (
        <button
          key={label}
          type='button'
          onClick={() => (onPick(at), onClose())}
          className='flex min-h-12 w-full items-center justify-between border-b border-[var(--s-faint)] text-left text-[16px]'
        >
          <b>{label}</b>
          <span className='text-[14px] text-[var(--s-dim)]'>{fullDate(at)}</span>
        </button>
      ))}
      <label className='mt-4 block text-[15px] font-bold'>
        Or your own time
        <input
          value={text}
          placeholder='tomorrow at 3pm, in 2 days'
          onChange={(event) => setText(event.target.value)}
          className={cn(FIELD, 'mt-1 font-normal')}
        />
      </label>
      <Button
        tone='green'
        disabled={!own || own.at <= clock.now()}
        onClick={() => own && (onPick(own.at), onClose())}
        className='mt-3 w-full'
      >
        {own ? fullDate(own.at) : 'Choose a time'}
      </Button>
    </Sheet>
  );
}

function Workspaces({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { ws, go } = useShell();
  const { byId } = slack.use();
  const firms = tryService('hq')?.firms() ?? [];
  return (
    <Sheet label='Workspaces' title='Workspaces' onClose={onClose}>
      {firms.map(({ id, name }) => {
        const one = byId[id];
        const n = one ? unreadOf(one) : 0;
        return (
          <button
            key={id}
            type='button'
            aria-current={id === ws.id}
            onClick={() => {
              const next = one ?? begin(id);
              onClose();
              if (next) go(`/client/${next.key}`);
            }}
            className={cn(
              'flex min-h-15 w-full items-center gap-3 rounded-xl px-2 text-left',
              id === ws.id && 'bg-[var(--s-soft)]'
            )}
          >
            {one ? (
              <WsIcon ws={one} size={42} />
            ) : (
              <span className='grid size-[42px] place-items-center rounded-lg bg-[var(--s-soft)] font-black'>
                {name[0]}
              </span>
            )}
            <span className='min-w-0 flex-1'>
              <b className='block truncate text-[16px]'>{name}</b>
              <span className='block text-[13px] text-[var(--s-dim)]'>
                {one
                  ? one.stage === 'ready'
                    ? `${staffOf(one).length} people you can write to`
                    : 'Being set up'
                  : 'Open its Slack'}
              </span>
            </span>
            {n > 0 && (
              <span className='grid h-5 min-w-5 place-items-center rounded-full bg-[var(--s-red)] px-1.5 text-[12px] font-bold text-white'>
                {n}
              </span>
            )}
          </button>
        );
      })}
    </Sheet>
  );
}

function Preferences({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { ws } = useShell();
  const paused = (ws.me.pausedUntil ?? 0) > useNow(30_000);
  return (
    <Sheet label='Preferences' title='Preferences' onClose={onClose}>
      <p className='mb-1 text-[15px] font-bold'>Notify me about</p>
      {(
        [
          ['all', 'All new messages'],
          ['mentions', 'Direct messages, mentions and threads I follow'],
          ['nothing', 'Nothing']
        ] as const
      ).map(([value, label]) => (
        <label key={value} className='flex min-h-11 items-center gap-3 text-[15px]'>
          <input
            type='radio'
            name='slack-notify'
            checked={ws.notify === value}
            onChange={() => void editWs(ws.id, (w) => void (w.notify = value))}
            className='size-5 accent-[var(--s-link)]'
          />
          {label}
        </label>
      ))}
      <p className='mt-5 mb-1 text-[15px] font-bold'>Pause notifications</p>
      <div className='flex flex-wrap gap-2'>
        {paused ? (
          <Button onClick={() => void editWs(ws.id, (w) => void delete w.me.pausedUntil)}>Resume now</Button>
        ) : (
          (
            [
              ['30 minutes', 30 * MINUTE],
              ['1 hour', HOUR],
              ['8 hours', 8 * HOUR]
            ] as const
          ).map(([label, ms]) => (
            <Button
              key={label}
              onClick={() => void editWs(ws.id, (w) => void (w.me.pausedUntil = clock.now() + ms))}
            >
              {label}
            </Button>
          ))
        )}
      </div>
      <label className='mt-6 flex min-h-11 items-center gap-3 text-[15px]'>
        <input
          type='checkbox'
          checked={!!ws.me.away}
          onChange={(event) => void editWs(ws.id, (w) => void (w.me.away = event.target.checked))}
          className='size-5 accent-[var(--s-link)]'
        />
        Show me as away
      </label>
    </Sheet>
  );
}

function PictureViewer({
  message,
  index,
  onClose
}: {
  message: Message;
  index: number;
  onClose: () => void;
}): React.JSX.Element | null {
  const [at, setAt] = useState(index);
  const { ws } = useShell();
  const skin = useSkin();
  const pictures = (message.files ?? []).filter((f) => ['image', 'gif', 'svg'].includes(f.kind));
  const start = message.files?.[at];
  const now = start && pictures.includes(start) ? pictures.indexOf(start) : 0;
  const item = pictures[now];
  if (!item) return null;
  const step = (by: number): void =>
    setAt(message.files!.indexOf(pictures[(now + by + pictures.length) % pictures.length]));
  return (
    <Overlay>
      <div
        role='dialog'
        aria-label={item.name ?? 'Image'}
        className={cn(skin, 'absolute inset-0 flex flex-col bg-black/92 text-white')}
        tabIndex={-1}
        ref={(el) => el?.focus()}
        onKeyDown={(event) => event.key === 'Escape' && onClose()}
      >
        <header className='flex items-center gap-3 p-3'>
          <Face user={userOf(ws, message.by)} />
          <div className='min-w-0 flex-1'>
            <p className='truncate text-[15px] font-bold'>{userOf(ws, message.by).name}</p>
            <p className='truncate text-[13px] opacity-70'>{item.name}</p>
          </div>
          <IconButton label='Close' onClick={onClose} className='text-white'>
            <X size={24} />
          </IconButton>
        </header>
        <div className='relative grid min-h-0 flex-1 place-items-center overflow-auto p-2 [touch-action:pinch-zoom]'>
          <Media item={item} eager className='max-h-full max-w-full object-contain' />
          {pictures.length > 1 && (
            <>
              <IconButton
                label='Previous'
                onClick={() => step(-1)}
                className='absolute left-2 rounded-full bg-black/60 text-white'
              >
                <ChevronLeft size={24} />
              </IconButton>
              <IconButton
                label='Next'
                onClick={() => step(1)}
                className='absolute right-2 rounded-full bg-black/60 text-white'
              >
                <ChevronRight size={24} />
              </IconButton>
            </>
          )}
        </div>
      </div>
    </Overlay>
  );
}

export function Modals({ modal, onClose }: { modal: Modal; onClose: () => void }): React.JSX.Element | null {
  const { ws } = useShell();
  switch (modal.kind) {
    case 'new-channel':
      return <NewChannel onClose={onClose} />;
    case 'new-message':
      return <NewMessage onClose={onClose} />;
    case 'add-people':
      return <AddPeople channelId={modal.channelId} onClose={onClose} />;
    case 'status':
      return <Status onClose={onClose} />;
    case 'details':
      return <Details channelId={modal.channelId} tab={modal.tab} onClose={onClose} />;
    case 'workspaces':
      return <Workspaces onClose={onClose} />;
    case 'preferences':
      return <Preferences onClose={onClose} />;
    case 'picture':
      return <PictureViewer message={modal.message} index={modal.index} onClose={onClose} />;
    case 'remind':
      return (
        <When
          title='Remind me'
          onClose={onClose}
          onPick={(at) => {
            const { channelId, id } = modal.message;
            toggleSaved(channelId, id, at);
            remindMe(ws.id, at, { channelId, messageId: id });
          }}
        />
      );
    case 'later':
      return (
        <When
          title='Schedule message'
          onClose={onClose}
          onPick={(at) => {
            sendLater(modal.channelId, modal.text, at);
            modal.done();
          }}
        />
      );
    case 'reactions':
      return (
        <Sheet label='Reactions' title='Reactions' onClose={onClose}>
          {modal.message.reactions?.map(({ emoji, by }) => (
            <div key={emoji} className='mb-3 flex gap-3'>
              <span className='text-[24px]'>{emoji}</span>
              <span className='text-[15px]'>{by.map((id) => userOf(ws, id).name).join(', ')}</span>
            </div>
          ))}
        </Sheet>
      );
    case 'delete':
      return (
        <Sheet
          label='Delete message'
          title='Delete message'
          onClose={onClose}
          footer={
            <>
              <Button onClick={onClose}>Cancel</Button>
              <Button
                tone='red'
                onClick={() => (remove(modal.message.channelId, modal.message.id), onClose())}
              >
                Delete
              </Button>
            </>
          }
        >
          <p className='text-[15px]'>Are you sure you want to delete this message? This cannot be undone.</p>
        </Sheet>
      );
    case 'confirm':
      return (
        <Sheet
          label={modal.title}
          title={modal.title}
          onClose={onClose}
          footer={
            <>
              <Button onClick={onClose}>Cancel</Button>
              <Button tone={modal.danger ? 'red' : 'green'} onClick={() => (onClose(), modal.run())}>
                {modal.action}
              </Button>
            </>
          }
        >
          <p className='text-[15px]'>{modal.text}</p>
        </Sheet>
      );
  }
}
