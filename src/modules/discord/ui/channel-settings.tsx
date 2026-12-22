import { useState } from 'react';
import cn from 'clsx';
import { Check, Plus, Slash, X } from 'lucide-react';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { nameIn } from '../engine/people';
import { ALL_PERMISSIONS, PERMISSIONS } from '../engine/permissions';
import { channelsOf, deleteChannel, firstChannel, revokeInvite, updateChannel } from '../engine/servers';
import { myId, useChannel, useServer } from '../engine/state';
import { Area, Button, Empty, Field, IconButton, Select, SettingRow, Toggle, useShell } from './kit';
import { SaveBar, SettingsLayout } from './settings-layout';
import type { Permission } from '../engine/permissions';
import type { Channel, Overwrite, Server } from '../engine/types';
import type { Id } from '@/contracts/common';

export function ChannelSettings({
  channelId,
  tab,
  onClose
}: {
  channelId: Id;
  tab?: string;
  onClose: () => void;
}): React.JSX.Element | null {
  const shell = useShell();
  const channel = useChannel(channelId);
  const server = useServer(channel?.serverId);
  if (!channel || !server) return null;
  const word = channel.kind === 'category' ? 'Category' : 'Channel';
  return (
    <SettingsLayout
      title={channel.kind === 'category' || channel.kind === 'voice' ? channel.name : `#${channel.name}`}
      tab={tab}
      onClose={onClose}
      pages={[
        { id: 'overview', label: 'Overview', content: () => <Overview channel={channel} server={server} /> },
        {
          id: 'permissions',
          label: 'Permissions',
          content: () => <Permissions channel={channel} server={server} />
        },
        channel.kind !== 'category' && {
          id: 'invites',
          label: 'Invites',
          content: () => <Invites channel={channel} server={server} />
        },
        {
          id: 'delete',
          label: `Delete ${word}`,
          group: '',
          danger: true,
          run: () =>
            shell.open({
              kind: 'confirm',
              title: `Delete ${word}`,
              text: `Are you sure you want to delete ${channel.name}? This cannot be undone.`,
              action: `Delete ${word}`,
              danger: true,
              run: () => {
                deleteChannel(channelId);
                if (shell.path.includes(channelId))
                  shell.go(`/channels/${server.id}/${firstChannel(server)?.id ?? ''}`, { replace: true });
              }
            })
        }
      ]}
    />
  );
}

const SLOW = [0, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 21_600].map((value) => ({
  value,
  label: !value
    ? 'Off'
    : value < 60
      ? `${value}s`
      : value * SECOND < HOUR
        ? `${(value * SECOND) / MINUTE}m`
        : `${(value * SECOND) / HOUR}h`
}));

function Overview({ channel, server }: { channel: Channel; server: Server }): React.JSX.Element {
  const saved = {
    name: channel.name,
    topic: channel.topic ?? '',
    slowmodeSec: channel.slowmodeSec,
    userLimit: channel.userLimit ?? 0,
    parentId: channel.parentId ?? '',
    tags: channel.tags
  };
  const [draft, setDraft] = useState(saved);
  const [tag, setTag] = useState('');
  const written = ['text', 'forum', 'announcement', 'rules'].includes(channel.kind);
  const categories = channelsOf(server.id).filter(({ kind }) => kind === 'category');
  return (
    <div className='max-w-[640px] space-y-5'>
      <Field
        label={channel.kind === 'category' ? 'Category Name' : 'Channel Name'}
        maxLength={100}
        value={draft.name}
        onChange={(event) =>
          setDraft({
            ...draft,
            name: written ? event.target.value.toLowerCase().replace(/\s/g, '-') : event.target.value
          })
        }
      />
      {written && (
        <Area
          label={channel.kind === 'forum' ? 'Post Guidelines' : 'Channel Topic'}
          maxLength={1024}
          placeholder='Let everyone know how to use this channel!'
          value={draft.topic}
          onChange={(event) => setDraft({ ...draft, topic: event.target.value })}
        />
      )}
      {channel.kind === 'forum' && (
        <div>
          <div className='mb-2 font-medium text-(--d-strong)'>Tags</div>
          <div className='flex flex-wrap items-center gap-2'>
            {(draft.tags ?? []).map(({ id, name }) => (
              <span
                key={id}
                className='flex h-7 items-center gap-1 rounded-full bg-(--d-active) pr-1.5 pl-3 text-[14px]'
              >
                {name}
                <button
                  type='button'
                  aria-label={`Remove ${name}`}
                  onClick={() => setDraft({ ...draft, tags: draft.tags?.filter((t) => t.id !== id) })}
                >
                  <X size={14} />
                </button>
              </span>
            ))}
            <form
              className='flex gap-1'
              onSubmit={(event) => {
                event.preventDefault();
                if (!tag.trim() || (draft.tags?.length ?? 0) >= 20) return;
                setDraft({ ...draft, tags: [...(draft.tags ?? []), { id: newId('tag'), name: tag.trim() }] });
                setTag('');
              }}
            >
              <Field
                aria-label='New tag'
                placeholder='New tag'
                maxLength={20}
                value={tag}
                onChange={(event) => setTag(event.target.value)}
                inputClassName='h-8! w-[120px]'
              />
              <IconButton label='Add tag' type='submit'>
                <Plus size={18} />
              </IconButton>
            </form>
          </div>
        </div>
      )}
      {(channel.kind === 'text' || channel.kind === 'forum') && (
        <div>
          <div className='mb-2 font-medium text-(--d-strong)'>Slowmode</div>
          <Select
            label='Slowmode'
            value={draft.slowmodeSec}
            options={SLOW}
            onChange={(slowmodeSec) => setDraft({ ...draft, slowmodeSec })}
          />
          <p className='mt-2 text-[14px] text-(--d-muted)'>
            Members will be restricted to sending one message per this interval, unless they have Manage
            Channels or Manage Messages permissions.
          </p>
        </div>
      )}
      {channel.kind === 'voice' && (
        <div>
          <label className='mb-2 block font-medium text-(--d-strong)' htmlFor='user-limit'>
            User Limit: {draft.userLimit || 'No limit'}
          </label>
          <input
            id='user-limit'
            type='range'
            min={0}
            max={99}
            value={draft.userLimit}
            onChange={(event) => setDraft({ ...draft, userLimit: Number(event.target.value) })}
            className='w-full accent-[#5865f2]'
          />
        </div>
      )}
      {channel.kind !== 'category' && categories.length > 0 && (
        <div>
          <div className='mb-2 font-medium text-(--d-strong)'>Category</div>
          <Select
            label='Category'
            value={draft.parentId}
            options={[
              { value: '', label: 'None' },
              ...categories.map(({ id, name }) => ({ value: id, label: name }))
            ]}
            onChange={(parentId) => setDraft({ ...draft, parentId })}
          />
        </div>
      )}
      <SaveBar
        dirty={JSON.stringify(draft) !== JSON.stringify(saved) && !!draft.name.trim()}
        onReset={() => setDraft(saved)}
        onSave={() =>
          updateChannel(channel.id, {
            ...draft,
            name: draft.name.trim(),
            topic: draft.topic.trim() || undefined,
            userLimit: draft.userLimit || undefined,
            parentId: draft.parentId || undefined
          })
        }
      />
    </div>
  );
}

const SHOWN: Permission[] = ALL_PERMISSIONS.filter((key) =>
  [
    'view',
    'manage_channels',
    'create_invite',
    'send',
    'send_threads',
    'create_threads',
    'embed',
    'attach',
    'react',
    'mention_everyone',
    'manage_messages',
    'pin',
    'history',
    'polls',
    'use_apps',
    'connect',
    'speak'
  ].includes(key)
);
function Permissions({ channel, server }: { channel: Channel; server: Server }): React.JSX.Element {
  const [target, setTarget] = useState<Id>(server.id);
  const [draft, setDraft] = useState(channel.overwrites);
  const voice = channel.kind === 'voice';
  const closed = draft.some(({ id, deny }) => id === server.id && deny.includes('view'));
  const row = (id: Id): Overwrite => draft.find((o) => o.id === id) ?? { id, allow: [], deny: [] };
  const put = (next: Overwrite): void =>
    setDraft(
      [...draft.filter(({ id }) => id !== next.id), next].filter(
        ({ allow, deny, id }) => id === next.id || allow.length || deny.length
      )
    );
  const set = (id: Id, key: Permission, to: 'allow' | 'deny' | null): void => {
    const { allow, deny } = row(id);
    put({
      id,
      allow: [...allow.filter((k) => k !== key), ...(to === 'allow' ? [key] : [])],
      deny: [...deny.filter((k) => k !== key), ...(to === 'deny' ? [key] : [])]
    });
  };
  const nameOf = (id: Id): string =>
    id === server.id
      ? '@everyone'
      : (server.roles.find((role) => role.id === id)?.name ?? nameIn(server, id));
  const listed = [...new Set([...server.roles.map(({ id }) => id), ...draft.map(({ id }) => id)])];
  const more = Object.keys(server.members).filter((id) => !listed.includes(id));
  const current = row(target);
  return (
    <div className='max-w-[760px]'>
      <SettingRow
        className='rounded-lg border border-(--d-line) bg-(--d-high) px-4'
        title={`Private ${channel.kind === 'category' ? 'Category' : 'Channel'}`}
        text='Only select members and roles will be able to view it.'
      >
        <Toggle
          label='Private'
          on={closed}
          onChange={(on) => {
            const { allow, deny } = row(server.id);
            const mine = row(myId());
            setDraft([
              ...draft.filter(({ id }) => id !== server.id && id !== myId()),
              {
                id: server.id,
                allow: allow.filter((k) => k !== 'view'),
                deny: on ? [...new Set([...deny, 'view' as const])] : deny.filter((k) => k !== 'view')
              },
              ...(on ? [{ ...mine, allow: [...new Set([...mine.allow, 'view' as const])] }] : [])
            ]);
          }}
        />
      </SettingRow>
      <div className='mt-6 flex gap-6 @max-[44rem]:flex-col'>
        <div className='w-[200px] shrink-0 @max-[44rem]:w-full'>
          <h3 className='mb-2 text-[14px] font-semibold text-(--d-muted)'>Roles/Members</h3>
          {listed.map((id) => (
            <button
              key={id}
              type='button'
              aria-pressed={target === id}
              className={cn(
                'flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left font-medium',
                target === id
                  ? 'bg-(--d-selected) text-(--d-strong)'
                  : 'text-(--d-subtle) hover:bg-(--d-hover)'
              )}
              onClick={() => setTarget(id)}
            >
              <span
                className='size-3 shrink-0 rounded-full'
                style={{ background: server.roles.find((role) => role.id === id)?.color ?? '#81828a' }}
              />
              <span className='truncate'>{nameOf(id)}</span>
            </button>
          ))}
          {more.length > 0 && (
            <Select
              label='Add member'
              className='mt-2'
              value=''
              options={[
                { value: '', label: 'Add a member…' },
                ...more.slice(0, 120).map((id) => ({ value: id, label: nameIn(server, id) }))
              ]}
              onChange={(id) => {
                if (!id) return;
                put({ id, allow: ['view'], deny: [] });
                setTarget(id);
              }}
            />
          )}
        </div>
        <div className='min-w-0 flex-1'>
          <h3 className='mb-1 text-[14px] font-semibold text-(--d-muted)'>
            Permissions for {nameOf(target)}
          </h3>
          {SHOWN.filter((key) =>
            voice ? PERMISSIONS[key][0] !== 'text' : PERMISSIONS[key][0] !== 'voice'
          ).map((key) => {
            const value = current.allow.includes(key) ? 'allow' : current.deny.includes(key) ? 'deny' : null;
            return (
              <div key={key} className='flex items-center gap-3 border-b border-(--d-line-muted) py-3'>
                <span className='min-w-0 flex-1 font-medium text-(--d-strong)'>{PERMISSIONS[key][1]}</span>
                <div
                  role='radiogroup'
                  aria-label={PERMISSIONS[key][1]}
                  className='flex overflow-hidden rounded-[4px] border border-(--d-line-normal)'
                >
                  {(
                    [
                      [
                        'deny',
                        'Deny',
                        <X key='x' size={16} />,
                        'bg-[#d22d39] text-white',
                        'text-(--d-critical)'
                      ],
                      [
                        null,
                        'Inherit',
                        <Slash key='s' size={14} />,
                        'bg-(--d-line-strong) text-white',
                        'text-(--d-subtle)'
                      ],
                      [
                        'allow',
                        'Allow',
                        <Check key='c' size={16} />,
                        'bg-[#00863a] text-white',
                        'text-(--d-positive)'
                      ]
                    ] as const
                  ).map(([to, label, icon, on, off]) => (
                    <button
                      key={label}
                      type='button'
                      role='radio'
                      aria-checked={value === to}
                      aria-label={label}
                      className={cn(
                        'grid h-7 w-8 place-items-center border-l border-(--d-line-normal) first:border-0',
                        value === to ? on : off
                      )}
                      onClick={() => set(target, key, to)}
                    >
                      {icon}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <SaveBar
        dirty={JSON.stringify(draft) !== JSON.stringify(channel.overwrites)}
        onReset={() => setDraft(channel.overwrites)}
        onSave={() =>
          updateChannel(channel.id, {
            overwrites: draft.filter(({ allow, deny }) => allow.length || deny.length)
          })
        }
      />
    </div>
  );
}

function Invites({ channel, server }: { channel: Channel; server: Server }): React.JSX.Element {
  const shell = useShell();
  const list = server.invites.filter(({ channelId }) => channelId === channel.id);
  return (
    <div>
      <Button onClick={() => shell.open({ kind: 'invite', serverId: server.id, channelId: channel.id })}>
        Create Invite
      </Button>
      {list.map((invite) => (
        <div
          key={invite.code}
          className='mt-2 flex h-12 items-center gap-3 border-t border-(--d-line-muted) text-[14px]'
        >
          <span className='flex-1 font-mono [font-size-adjust:none]'>{invite.code}</span>
          <span>{invite.uses} uses</span>
          <span className='text-(--d-muted)'>
            {!invite.expiresAt
              ? 'Never expires'
              : invite.expiresAt > clock.now()
                ? `Expires ${new Date(invite.expiresAt).toLocaleDateString('en-US')}`
                : 'Expired'}
          </span>
          <IconButton label='Revoke' onClick={() => revokeInvite(server.id, invite.code)}>
            <X size={18} />
          </IconButton>
        </div>
      ))}
      {!list.length && <Empty title='No invites yet' />}
    </div>
  );
}
