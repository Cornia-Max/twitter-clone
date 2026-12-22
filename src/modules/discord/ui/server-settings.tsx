import { useState } from 'react';
import cn from 'clsx';
import { Minus, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { copyText } from '@/ui/code-block';
import { pickFiles } from '@/ui/file-picker';
import { bytes, plural } from '@/ui/format';
import { useMediaUrl } from '@/ui/media-url';
import { APPS, DIRECTORY } from '../engine/apps';
import { nameIn, userOf } from '../engine/people';
import {
  ALL_PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSIONS,
  permissionsIn,
  rankOf
} from '../engine/permissions';
import {
  addEmoji,
  boostLevel,
  channelsOf,
  createRole,
  deleteRole,
  deleteServer,
  emojiSlots,
  memberCount,
  moderate,
  moderatorRole,
  moveRole,
  removeEmoji,
  renameEmoji,
  revokeInvite,
  toggleApp,
  toggleRole,
  updateRole,
  updateServer
} from '../engine/servers';
import { channelOf, myId, useServer } from '../engine/state';
import {
  Area,
  Button,
  Choices,
  Empty,
  Field,
  IconButton,
  Modal,
  ModalFooter,
  ModalHeader,
  Select,
  SettingRow,
  Toggle,
  useShell
} from './kit';
import { OneLine } from './markup';
import { stamp } from './message';
import { IconUpload } from './modals';
import { SaveBar, SettingsLayout } from './settings-layout';
import { UserAvatar, UserName } from './user-bits';
import type { NotifyLevel, Role, Server } from '../engine/types';
import type { Id } from '@/contracts/common';

export function ServerSettings({
  serverId,
  tab,
  onClose
}: {
  serverId: Id;
  tab?: string;
  onClose: () => void;
}): React.JSX.Element | null {
  const shell = useShell();
  const server = useServer(serverId);
  const [deleting, setDeleting] = useState(false);
  if (!server) return null;
  const mine = permissionsIn(server, myId());
  const manage = mine.has('manage_server');
  return (
    <>
      <SettingsLayout
        title={server.name}
        tab={tab}
        onClose={onClose}
        pages={[
          manage && { id: 'overview', label: 'Server Profile', content: () => <Overview server={server} /> },
          manage && { id: 'engagement', label: 'Engagement', content: () => <Engagement server={server} /> },
          { id: 'boost', label: 'Boost Perks', run: () => shell.open({ kind: 'boost', serverId }) },
          mine.has('manage_emoji') && {
            id: 'emoji',
            label: 'Emoji',
            group: 'Expressions',
            content: () => <Emojis server={server} />
          },
          { id: 'members', label: 'Members', group: 'People', content: () => <Members server={server} /> },
          mine.has('manage_roles') && {
            id: 'roles',
            label: 'Roles',
            content: () => <Roles server={server} />
          },
          manage && { id: 'invites', label: 'Invites', content: () => <Invites server={server} /> },
          manage && {
            id: 'apps',
            label: 'App Directory',
            group: 'Apps',
            content: () => <Apps server={server} />
          },
          manage && {
            id: 'safety',
            label: 'Safety Setup',
            group: 'Moderation',
            content: () => <Safety server={server} />
          },
          mine.has('view_audit') && {
            id: 'audit',
            label: 'Audit Log',
            content: () => <Audit server={server} />
          },
          mine.has('ban') && { id: 'bans', label: 'Bans', content: () => <Bans server={server} /> },
          server.ownerId === myId() && {
            id: 'delete',
            label: 'Delete Server',
            group: '',
            danger: true,
            run: () => setDeleting(true)
          }
        ]}
      />
      {deleting && <DeleteServer server={server} onClose={() => setDeleting(false)} onDone={onClose} />}
    </>
  );
}

function Overview({ server }: { server: Server }): React.JSX.Element {
  const saved = {
    name: server.name,
    iconUrl: server.iconUrl,
    bannerUrl: server.bannerUrl,
    description: server.description ?? '',
    vanity: server.vanity ?? ''
  };
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const banner = useMediaUrl(draft.bannerUrl);
  const level = boostLevel(server);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  return (
    <div className='max-w-[640px] space-y-5'>
      <div className='flex items-center gap-6'>
        <IconUpload
          url={draft.iconUrl}
          name={server.name}
          onChange={(iconUrl) => setDraft({ ...draft, iconUrl })}
        />
        <Field
          className='flex-1'
          label='Name'
          maxLength={100}
          value={draft.name}
          error={error}
          onChange={(event) => (setDraft({ ...draft, name: event.target.value }), setError(null))}
        />
      </div>
      <Area
        label='Description'
        maxLength={300}
        placeholder='Tell the world a bit about this server.'
        value={draft.description}
        onChange={(event) => setDraft({ ...draft, description: event.target.value })}
      />
      <div>
        <div className='mb-2 font-medium text-(--d-strong)'>Banner</div>
        <div
          className='h-[120px] rounded-lg border border-(--d-line) bg-(--d-active) bg-cover bg-center'
          style={{ backgroundImage: banner ? `url(${banner})` : undefined }}
        />
        <div className='mt-2 flex items-center gap-2'>
          <Button
            look='plain'
            size='sm'
            disabled={level < 1}
            onClick={() =>
              void pickFiles({ accept: 'image/*', title: 'Choose a banner' }).then(
                ([file]) => file && setDraft({ ...draft, bannerUrl: file.url })
              )
            }
          >
            Change Banner
          </Button>
          {draft.bannerUrl && (
            <Button look='link' size='sm' onClick={() => setDraft({ ...draft, bannerUrl: undefined })}>
              Remove
            </Button>
          )}
          {level < 1 && <span className='text-[14px] text-(--d-muted)'>Unlocks with 2 Boosts.</span>}
        </div>
      </div>
      <Field
        label='Custom Invite Link'
        prefix={<span className='text-[14px]'>discord.gg/</span>}
        inputClassName='pl-[92px]!'
        disabled={level < 3}
        maxLength={25}
        value={draft.vanity}
        hint={level < 3 ? 'Unlocks with 14 Boosts.' : 'Lower case letters, numbers and dashes.'}
        onChange={(event) =>
          setDraft({ ...draft, vanity: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })
        }
      />
      <SaveBar
        dirty={dirty}
        onReset={() => setDraft(saved)}
        onSave={() => {
          if (draft.name.trim().length < 2) return setError('Must be between 2 and 100 in length.');
          updateServer(server.id, {
            ...draft,
            name: draft.name.trim(),
            description: draft.description.trim() || undefined,
            vanity: draft.vanity || undefined
          });
        }}
      />
    </div>
  );
}

function Engagement({ server }: { server: Server }): React.JSX.Element {
  const text = channelsOf(server.id).filter(({ kind }) => kind === 'text');
  return (
    <div className='max-w-[640px] space-y-6'>
      <div>
        <div className='mb-1 font-medium text-(--d-strong)'>System Messages Channel</div>
        <p className='mb-2 text-[14px] text-(--d-subtle)'>Welcome messages and boosts are sent here.</p>
        <Select
          label='System Messages Channel'
          value={server.systemChannelId ?? ''}
          options={[
            { value: '', label: 'No system messages' },
            ...text.map(({ id, name }) => ({ value: id, label: `#${name}` }))
          ]}
          onChange={(id) => updateServer(server.id, { systemChannelId: id || undefined })}
        />
      </div>
      <div>
        <div className='mb-1 font-medium text-(--d-strong)'>Default Notification Settings</div>
        <p className='mb-2 text-[14px] text-(--d-subtle)'>
          What members get who have not chosen for themselves.
        </p>
        <Choices<NotifyLevel>
          label='Default Notification Settings'
          value={server.notifyDefault}
          options={[
            { value: 'all', label: 'All Messages' },
            { value: 'mentions', label: 'Only @mentions' }
          ]}
          onChange={(notifyDefault) => updateServer(server.id, { notifyDefault })}
        />
      </div>
    </div>
  );
}

function EmojiRow({
  server,
  id,
  name,
  url,
  byId
}: Server['emojis'][number] & { server: Server }): React.JSX.Element {
  const src = useMediaUrl(url);
  return (
    <li className='group/em flex h-14 items-center gap-4 border-t border-(--d-line-muted) px-2'>
      <img src={src ?? undefined} alt='' className='size-8 object-contain' />
      <label className='min-w-0 flex-1'>
        <span className='sr-only'>Name of the emoji</span>
        <input
          defaultValue={name}
          maxLength={32}
          className='h-8 w-full max-w-[220px] rounded-[4px] bg-transparent px-2 hover:bg-(--d-hover) focus:bg-(--d-input)'
          onBlur={(event) => event.target.value !== name && renameEmoji(server.id, id, event.target.value)}
        />
      </label>
      <span className='flex min-w-0 items-center gap-2 text-[14px] text-(--d-subtle)'>
        <UserAvatar id={byId} size={24} />
        <span className='truncate @max-[44rem]:hidden'>{userOf(byId).username}</span>
      </span>
      <IconButton label='Delete' onClick={() => removeEmoji(server.id, id)}>
        <Trash2 size={18} />
      </IconButton>
    </li>
  );
}
function Emojis({ server }: { server: Server }): React.JSX.Element {
  const [error, setError] = useState<string | null>(null);
  const slots = emojiSlots(server);
  const add = (): void =>
    void pickFiles({ accept: 'image/*', multiple: true, title: 'Upload emoji' }).then((files) => {
      const big = files.find(({ sizeBytes }) => sizeBytes > 256 * 1024 * 4);
      if (big) return setError(`${big.name} is ${bytes(big.sizeBytes)}. Emoji can be up to 1 MB here.`);
      setError(
        files.every(({ name, url }) => addEmoji(server.id, name, url))
          ? null
          : 'There are no free slots left. Boosts unlock more.'
      );
    });
  return (
    <div>
      <p className='text-[14px] text-(--d-subtle)'>
        Add up to {slots} custom emoji that anyone can use in this server. In a message, type :name: or pick
        it.
      </p>
      <Button className='mt-4' onClick={add}>
        Upload Emoji
      </Button>
      {error && (
        <p role='alert' className='mt-2 text-[14px] text-(--d-critical)'>
          {error}
        </p>
      )}
      <h3 className='mt-6 mb-2 text-[14px] font-semibold text-(--d-muted)'>
        Emoji — {slots - server.emojis.length} slots available
      </h3>
      <ul>
        {server.emojis.map((emoji) => (
          <EmojiRow key={emoji.id} {...emoji} server={server} />
        ))}
      </ul>
      {!server.emojis.length && (
        <Empty title='No emoji' text='Get the party started by uploading an emoji.' />
      )}
    </div>
  );
}

function Members({ server }: { server: Server }): React.JSX.Element {
  const shell = useShell();
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const list = Object.entries(server.members)
    .filter(
      ([id, member]) =>
        (!role || member.roleIds.includes(role)) &&
        `${nameIn(server, id)} ${userOf(id).username}`.toLowerCase().includes(query.toLowerCase())
    )
    .sort(([, a], [, b]) => b.joinedAt - a.joinedAt)
    .slice(0, 200);
  return (
    <div>
      <div className='flex gap-2'>
        <Field
          className='flex-1'
          aria-label='Search by username'
          placeholder='Search by username'
          prefix={<Search size={18} />}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Select
          label='Role'
          className='w-[160px]'
          value={role}
          options={[
            { value: '', label: 'All roles' },
            ...server.roles
              .filter(({ id }) => id !== server.id)
              .map(({ id, name }) => ({ value: id, label: name }))
          ]}
          onChange={setRole}
        />
      </div>
      <p className='mt-3 mb-1 text-[14px] text-(--d-muted)'>{plural(memberCount(server), 'member')}</p>
      <ul>
        {list.map(([id, member]) => (
          <li
            key={id}
            className='flex min-h-14 items-center gap-3 border-t border-(--d-line-muted) px-1 py-2'
          >
            <button
              type='button'
              className='flex min-w-0 flex-1 items-center gap-3 text-left'
              onClick={(event) => shell.peek(id, event.currentTarget, server.id)}
            >
              <UserAvatar id={id} size={32} />
              <span className='min-w-0'>
                <UserName id={id} server={server} className='block leading-5 font-medium' />
                <span className='block truncate text-[12px] text-(--d-muted)'>{userOf(id).username}</span>
              </span>
            </button>
            <span className='w-[104px] shrink-0 text-[13px] text-(--d-subtle) @max-[44rem]:hidden'>
              {new Date(member.joinedAt).toLocaleDateString('en-US', { dateStyle: 'medium' })}
            </span>
            <span className='flex max-w-[45%] flex-wrap gap-1 @min-[44rem]:w-[180px] @min-[44rem]:max-w-none @min-[44rem]:shrink-0'>
              {server.roles
                .filter((r) => member.roleIds.includes(r.id))
                .slice(0, 3)
                .map((r) => (
                  <span
                    key={r.id}
                    className='flex items-center gap-1 rounded-[4px] bg-(--d-active) px-1.5 text-[12px] leading-5'
                  >
                    <span className='size-2.5 rounded-full' style={{ background: r.color ?? '#81828a' }} />{' '}
                    {r.name}
                  </span>
                ))}
            </span>
            <IconButton
              label='More'
              onClick={(event) => {
                const { left, bottom } = event.currentTarget.getBoundingClientRect();
                shell.menu(id, { x: left, y: bottom }, server.id);
              }}
            >
              <span className='text-[20px] leading-none'>⋮</span>
            </IconButton>
          </li>
        ))}
      </ul>
      {!list.length && <Empty title='No members found' />}
      {server.extraMembers > 0 && !query && (
        <p className='border-t border-(--d-line-muted) py-3 text-[13px] text-(--d-muted)'>
          {plural(server.extraMembers, 'more member')} who only read are not listed one by one.
        </p>
      )}
    </div>
  );
}

const COLORS = [
  '#1abc9c',
  '#2ecc71',
  '#3498db',
  '#9b59b6',
  '#e91e63',
  '#f1c40f',
  '#e67e22',
  '#e74c3c',
  '#95a5a6',
  '#607d8b'
];
function Roles({ server }: { server: Server }): React.JSX.Element {
  const [openId, setOpen] = useState<Id | null>(null);
  const role = server.roles.find(({ id }) => id === openId);
  // Only roles below one's own can be changed.
  const rank = rankOf(server, myId());
  const editable = (id: Id): boolean =>
    server.ownerId === myId() || server.roles.length - server.roles.findIndex((r) => r.id === id) < rank;
  if (role) return <RoleEditor key={role.id} server={server} role={role} onBack={() => setOpen(null)} />;
  const roles = server.roles.filter(({ id }) => id !== server.id);
  return (
    <div>
      <p className='text-[14px] text-(--d-subtle)'>
        Use roles to group your server members and assign permissions. Members use the colour of the highest
        role they have on this list.
      </p>
      <div className='mt-4 flex flex-wrap gap-2'>
        <Button onClick={() => setOpen(createRole(server.id).id)}>Create Role</Button>
        {!roles.some(({ name }) => /mod/i.test(name)) && (
          <Button look='plain' onClick={() => setOpen(createRole(server.id, moderatorRole()).id)}>
            Create Moderator Role
          </Button>
        )}
      </div>
      <button
        type='button'
        className='mt-4 flex h-14 w-full items-center gap-3 rounded-lg border border-(--d-line) px-4 text-left hover:bg-(--d-hover)'
        onClick={() => setOpen(server.id)}
      >
        <span className='flex-1'>
          <span className='block font-medium text-(--d-strong)'>Default Permissions</span>
          <span className='block text-[13px] text-(--d-muted)'>
            @everyone · applies to all server members
          </span>
        </span>
        <span aria-hidden>›</span>
      </button>
      <ul className='mt-4'>
        {roles.map((entry) => (
          <li key={entry.id} className='flex h-14 items-center gap-2 border-t border-(--d-line-muted) px-2'>
            <span
              className='size-3.5 shrink-0 rounded-full'
              style={{ background: entry.color ?? '#81828a' }}
            />
            <span className='min-w-0 flex-1 truncate font-medium text-(--d-strong)'>{entry.name}</span>
            <span className='text-[14px] text-(--d-muted)'>
              {Object.values(server.members).filter(({ roleIds }) => roleIds.includes(entry.id)).length}
            </span>
            <IconButton label='Move Up' onClick={() => moveRole(server.id, entry.id, -1)}>
              <span aria-hidden>↑</span>
            </IconButton>
            <IconButton label='Move Down' onClick={() => moveRole(server.id, entry.id, 1)}>
              <span aria-hidden>↓</span>
            </IconButton>
            <IconButton label='Edit' disabled={!editable(entry.id)} onClick={() => setOpen(entry.id)}>
              <Pencil size={18} />
            </IconButton>
          </li>
        ))}
      </ul>
      {!roles.length && (
        <Empty title='No roles yet' text='Give trusted members a role that lets them moderate.' />
      )}
    </div>
  );
}

function RoleEditor({
  server,
  role,
  onBack
}: {
  server: Server;
  role: Role;
  onBack: () => void;
}): React.JSX.Element {
  const everyone = role.id === server.id;
  const [tab, setTab] = useState<'display' | 'permissions' | 'members'>(everyone ? 'permissions' : 'display');
  const [draft, setDraft] = useState(role);
  const [query, setQuery] = useState('');
  const dirty = JSON.stringify(draft) !== JSON.stringify(role);
  const toggle = (permission: (typeof ALL_PERMISSIONS)[number]): void =>
    setDraft({
      ...draft,
      permissions: draft.permissions.includes(permission)
        ? draft.permissions.filter((p) => p !== permission)
        : [...draft.permissions, permission]
    });
  const wanted = query.toLowerCase();
  const holders = Object.keys(server.members).filter((id) => server.members[id].roleIds.includes(role.id));
  const others = Object.keys(server.members)
    .filter((id) => !holders.includes(id) && wanted && nameIn(server, id).toLowerCase().includes(wanted))
    .slice(0, 8);
  return (
    <div className='max-w-[680px]'>
      <div className='flex items-center gap-2'>
        <Button look='plain' size='sm' onClick={onBack}>
          Back
        </Button>
        <h3 className='min-w-0 flex-1 truncate font-semibold text-(--d-strong)'>Edit role — {role.name}</h3>
        {!everyone && (
          <IconButton
            label='Delete role'
            onClick={() => {
              deleteRole(server.id, role.id);
              onBack();
            }}
          >
            <Trash2 size={18} />
          </IconButton>
        )}
      </div>
      <div role='tablist' className='mt-4 flex gap-6 border-b border-(--d-line)'>
        {(everyone ? (['permissions'] as const) : (['display', 'permissions', 'members'] as const)).map(
          (id) => (
            <button
              key={id}
              type='button'
              role='tab'
              aria-selected={tab === id}
              className={cn(
                '-mb-px border-b-2 pb-3 text-[16px] font-medium',
                tab === id ? 'border-[#5865f2] text-(--d-strong)' : 'border-transparent text-(--d-subtle)'
              )}
              onClick={() => setTab(id)}
            >
              {
                {
                  display: 'Display',
                  permissions: 'Permissions',
                  members: `Manage Members (${holders.length})`
                }[id]
              }
            </button>
          )
        )}
      </div>
      {tab === 'display' && (
        <div className='mt-5 space-y-5'>
          <Field
            label='Role Name'
            required
            maxLength={100}
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
          <div>
            <div className='mb-2 font-medium text-(--d-strong)'>Role Colour</div>
            <div className='flex flex-wrap gap-2'>
              <button
                type='button'
                aria-label='No colour'
                aria-pressed={!draft.color}
                className={cn(
                  'size-9 rounded-lg bg-[#81828a]',
                  !draft.color && 'outline-2 outline-offset-2 outline-(--d-strong)'
                )}
                onClick={() => setDraft({ ...draft, color: null })}
              />
              {COLORS.map((color) => (
                <button
                  key={color}
                  type='button'
                  aria-label={`Colour ${color}`}
                  aria-pressed={draft.color === color}
                  className={cn(
                    'size-9 rounded-lg',
                    draft.color === color && 'outline-2 outline-offset-2 outline-(--d-strong)'
                  )}
                  style={{ background: color }}
                  onClick={() => setDraft({ ...draft, color })}
                />
              ))}
              <label
                className='relative size-9 overflow-hidden rounded-lg border border-(--d-line)'
                style={{ background: 'conic-gradient(#f44,#fd4,#4d6,#4cf,#54f,#f4c,#f44)' }}
              >
                <span className='sr-only'>Any colour</span>
                <input
                  type='color'
                  className='absolute inset-0 size-full opacity-0'
                  value={draft.color ?? '#81828a'}
                  onChange={(event) => setDraft({ ...draft, color: event.target.value })}
                />
              </label>
            </div>
          </div>
          <SettingRow title='Display role members separately from online members'>
            <Toggle
              label='Display separately'
              on={draft.hoist}
              onChange={(hoist) => setDraft({ ...draft, hoist })}
            />
          </SettingRow>
          <SettingRow title='Allow anyone to @mention this role'>
            <Toggle
              label='Allow anyone to mention'
              on={draft.mentionable}
              onChange={(mentionable) => setDraft({ ...draft, mentionable })}
            />
          </SettingRow>
        </div>
      )}
      {tab === 'permissions' &&
        PERMISSION_GROUPS.map((group) => (
          <section key={group.id} className='mt-6'>
            <h4 className='text-[14px] font-semibold text-(--d-muted)'>{group.title}</h4>
            {ALL_PERMISSIONS.filter((key) => PERMISSIONS[key][0] === group.id).map((key) => (
              <SettingRow
                key={key}
                className='border-b border-(--d-line-muted)'
                title={PERMISSIONS[key][1]}
                text={PERMISSIONS[key][2]}
              >
                <Toggle
                  label={PERMISSIONS[key][1]}
                  on={draft.permissions.includes(key)}
                  onChange={() => toggle(key)}
                />
              </SettingRow>
            ))}
          </section>
        ))}
      {tab === 'members' && (
        <div className='mt-5'>
          <Field
            aria-label='Search members'
            placeholder='Search members to add'
            prefix={<Search size={18} />}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {[...others, ...holders].map((id) => {
            const has = holders.includes(id);
            return (
              <div key={id} className='flex h-12 items-center gap-3 px-1'>
                <UserAvatar id={id} size={24} />
                <UserName id={id} server={server} className='flex-1' />
                <IconButton
                  label={has ? 'Remove from role' : 'Add to role'}
                  onClick={() => toggleRole(server.id, id, role.id)}
                >
                  {has ? <Minus size={18} /> : <Plus size={18} />}
                </IconButton>
              </div>
            );
          })}
          {!holders.length && !others.length && (
            <Empty title='No members were found' text='Search for somebody to give them this role.' />
          )}
        </div>
      )}
      <SaveBar
        dirty={dirty && !!draft.name.trim()}
        onReset={() => setDraft(role)}
        onSave={() =>
          updateRole(server.id, role.id, {
            name: draft.name.trim(),
            color: draft.color,
            hoist: draft.hoist,
            mentionable: draft.mentionable,
            permissions: draft.permissions
          })
        }
      />
    </div>
  );
}

function Invites({ server }: { server: Server }): React.JSX.Element {
  const shell = useShell();
  return (
    <div>
      <div className='flex items-start gap-4'>
        <p className='flex-1 text-[14px] text-(--d-subtle)'>
          Here&apos;s a list of all active invite links. You can revoke any one. Links that you publish on X
          or your website bring the people in who see them there.
        </p>
        <Button onClick={() => shell.open({ kind: 'invite', serverId: server.id })}>Create Invite</Button>
      </div>
      <ul className='mt-4'>
        {server.invites.map((invite) => (
          <li
            key={invite.code}
            className='flex min-h-14 flex-wrap items-center gap-3 border-t border-(--d-line-muted) px-1 py-2 text-[14px]'
          >
            <UserAvatar id={invite.byId} size={24} />
            <button
              type='button'
              aria-label='Copy invite link'
              className='min-w-0 flex-1 truncate text-left font-mono text-[14px] [font-size-adjust:none] hover:underline'
              onClick={() =>
                void copyText(`https://discord.gg/${invite.code}`).then(() => shell.toast('Link copied'))
              }
            >
              {invite.code}
            </button>
            <span className='text-(--d-subtle)'>#{channelOf(invite.channelId)?.name ?? 'deleted'}</span>
            <span className='tabular-nums'>
              {invite.uses}
              {invite.maxUses ? `/${invite.maxUses}` : ''} uses
            </span>
            <span className='text-(--d-muted)'>
              {invite.expiresAt
                ? `Expires ${new Date(invite.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
                : 'Never expires'}
            </span>
            <IconButton label='Revoke' onClick={() => revokeInvite(server.id, invite.code)}>
              <Trash2 size={18} />
            </IconButton>
          </li>
        ))}
      </ul>
      {!server.invites.length && (
        <Empty
          title='No invites yet'
          text='Feeling aimless? Like a paper plane drifting through the skies? Get some friends in here by creating an invite link!'
        />
      )}
    </div>
  );
}

function Apps({ server }: { server: Server }): React.JSX.Element {
  return (
    <div className='space-y-3'>
      <p className='text-[14px] text-(--d-subtle)'>Apps answer slash commands with live data.</p>
      {DIRECTORY.map((app) => {
        const on = server.apps.includes(app.id);
        return (
          <div
            key={app.id}
            className='flex items-center gap-4 rounded-lg border border-(--d-line) bg-(--d-high) p-4'
          >
            <img src={APPS[app.id].iconUrl} alt='' className='size-12 rounded-[14px]' />
            <div className='min-w-0 flex-1'>
              <div className='font-semibold text-(--d-strong)'>{app.name}</div>
              <p className='text-[14px] text-(--d-subtle)'>{app.description}</p>
              <p className='mt-1 text-[13px] text-(--d-muted)'>
                {app.commands.map(({ name }) => `/${name}`).join('  ')}
              </p>
            </div>
            <Button look={on ? 'plain' : 'brand'} size='sm' onClick={() => toggleApp(server.id, app.id)}>
              {on ? 'Remove' : 'Add'}
            </Button>
          </div>
        );
      })}
    </div>
  );
}

function Safety({ server }: { server: Server }): React.JSX.Element {
  const saved = {
    community: server.community,
    rules: (server.rules ?? []).join('\n'),
    words: server.blockedWords.join(', '),
    verification: server.verification ?? 'low',
    invitesPaused: !!server.invitesPaused
  };
  const [draft, setDraft] = useState(saved);
  return (
    <div className='max-w-[640px] space-y-5'>
      <SettingRow
        title='Community Server'
        text='New members agree to the rules before they can talk, and the server is visible as a community.'
      >
        <Toggle
          label='Community Server'
          on={draft.community}
          onChange={(community) => setDraft({ ...draft, community })}
        />
      </SettingRow>
      <SettingRow
        title='Verification level'
        text='What new members have to meet before they can send messages.'
      >
        <Select
          label='Verification level'
          className='w-[150px] shrink-0'
          value={draft.verification}
          options={[
            { value: 'low', label: 'Low' },
            { value: 'high', label: 'High' }
          ]}
          onChange={(verification) => setDraft({ ...draft, verification })}
        />
      </SettingRow>
      <p className='-mt-4 text-[13px] text-(--d-muted)'>
        {draft.verification === 'high'
          ? 'Must also be a member of this server for longer than 10 minutes.'
          : 'Must have a verified email on their Discord account.'}
      </p>
      <SettingRow title='Pause Invites' text='New members will not be able to join while invites are paused.'>
        <Toggle
          label='Pause Invites'
          on={draft.invitesPaused}
          onChange={(invitesPaused) => setDraft({ ...draft, invitesPaused })}
        />
      </SettingRow>
      <Area
        label='Rules, one per line'
        rows={6}
        value={draft.rules}
        placeholder={'Be civil and respectful\nNo spam or self-promotion'}
        onChange={(event) => setDraft({ ...draft, rules: event.target.value })}
      />
      <Area
        label='AutoMod: block custom words'
        rows={3}
        value={draft.words}
        placeholder='Separate words or phrases with a comma'
        onChange={(event) => setDraft({ ...draft, words: event.target.value })}
      />
      <p className='text-[13px] text-(--d-muted)'>
        Messages that contain one of these words are blocked before anyone sees them.
      </p>
      <SaveBar
        dirty={JSON.stringify(draft) !== JSON.stringify(saved)}
        onReset={() => setDraft(saved)}
        onSave={() =>
          updateServer(server.id, {
            community: draft.community,
            verification: draft.verification,
            invitesPaused: draft.invitesPaused,
            rules: draft.rules
              .split('\n')
              .map((rule) => rule.trim())
              .filter(Boolean)
              .slice(0, 16),
            blockedWords: draft.words
              .split(/[,\n]/)
              .map((word) => word.trim().toLowerCase())
              .filter(Boolean)
              .slice(0, 200)
          })
        }
      />
    </div>
  );
}

function Audit({ server }: { server: Server }): React.JSX.Element {
  const [by, setBy] = useState('');
  const people = [...new Set(server.audit.map(({ byId }) => byId))];
  const list = server.audit.filter(({ byId }) => !by || byId === by);
  return (
    <div>
      <Select
        label='Filter by User'
        className='max-w-[260px]'
        value={by}
        options={[
          { value: '', label: 'All users' },
          ...people.map((id) => ({ value: id, label: nameIn(server, id) }))
        ]}
        onChange={setBy}
      />
      <ul className='mt-4 space-y-2'>
        {list.map((entry) => (
          <li
            key={entry.id}
            className='flex items-center gap-3 rounded-lg border border-(--d-line-muted) bg-(--d-high) px-3 py-2.5'
          >
            <span
              className={cn(
                'grid size-5 shrink-0 place-items-center',
                {
                  create: 'text-(--d-positive)',
                  update: 'text-(--d-warning)',
                  delete: 'text-(--d-critical)'
                }[entry.icon]
              )}
            >
              {entry.icon === 'create' ? (
                <Plus size={18} strokeWidth={3} />
              ) : entry.icon === 'delete' ? (
                <Minus size={18} strokeWidth={3} />
              ) : (
                <Pencil size={15} />
              )}
            </span>
            <UserAvatar id={entry.byId} size={32} />
            <span className='min-w-0 flex-1'>
              <span className='block text-[15px] leading-5'>
                <b className='font-semibold text-(--d-strong)'>{userOf(entry.byId).username}</b>{' '}
                <OneLine text={entry.text} />
              </span>
              <span className='block text-[12px] text-(--d-muted)'>
                {stamp(entry.at)}
                {entry.detail && ` · ${entry.detail}`}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {!list.length && (
        <Empty
          title='No logs yet'
          text='Once moderators begin moderating, you can moderate the moderation here.'
        />
      )}
    </div>
  );
}

function Bans({ server }: { server: Server }): React.JSX.Element {
  return (
    <div>
      <p className='text-[14px] text-(--d-subtle)'>
        Bans by default are by account. Right-click a member and choose Ban to add somebody here.
      </p>
      <ul className='mt-4'>
        {server.bans.map(({ userId, reason, at }) => (
          <li
            key={userId}
            className='flex min-h-14 items-center gap-3 border-t border-(--d-line-muted) px-1 py-2'
          >
            <UserAvatar id={userId} size={32} />
            <span className='min-w-0 flex-1'>
              <span className='block truncate font-medium text-(--d-strong)'>{userOf(userId).username}</span>
              <span className='block text-[13px] text-(--d-muted)'>
                {reason || 'No reason provided'} · {stamp(at)}
              </span>
            </span>
            <Button look='plain' size='sm' onClick={() => moderate(server.id, userId, 'unban')}>
              Revoke Ban
            </Button>
          </li>
        ))}
      </ul>
      {!server.bans.length && (
        <Empty
          title='No Bans'
          text="You haven't banned anybody… but if and when you must, do not hesitate!"
        />
      )}
    </div>
  );
}

function DeleteServer({
  server,
  onClose,
  onDone
}: {
  server: Server;
  onClose: () => void;
  onDone: () => void;
}): React.JSX.Element {
  const shell = useShell();
  const [name, setName] = useState('');
  return (
    <Modal open onClose={onClose} label='Delete server' className='w-[440px]'>
      <ModalHeader
        title={`Delete '${server.name}'`}
        text={`Are you sure you want to delete ${server.name}? This action cannot be undone.`}
      />
      <div className='px-6'>
        <Field
          label='Enter server name'
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button
          look='danger'
          disabled={name.trim() !== server.name.trim()}
          onClick={() => {
            onDone();
            shell.go('/channels/@me', { replace: true });
            deleteServer(server.id);
          }}
        >
          Delete Server
        </Button>
      </ModalFooter>
    </Modal>
  );
}
