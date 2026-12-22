import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Camera, Search } from 'lucide-react';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { copyText } from '@/ui/code-block';
import { Media } from '@/ui/media';
import { pickFiles } from '@/ui/file-picker';
import { useMediaUrl } from '@/ui/media-url';
import { EmojiPicker } from '@/ui/emoji-picker';
import { deleteMessage, send } from '../engine/messages';
import { addToGroup, createGroup, dmName, dmWith, openDms, othersIn } from '../engine/dms';
import { nameIn, useUser, userOf } from '../engine/people';
import { permissionsIn } from '../engine/permissions';
import {
  acceptRules,
  channelsOf,
  createChannel,
  createInvite,
  createServer,
  createThread,
  firstChannel,
  inviteFor,
  usableInvite,
  leaveServer,
  moderate,
  serverByInvite,
  setNick
} from '../engine/servers';
import {
  channelOf,
  guilds,
  messageOf,
  myId,
  setMe,
  useChannel,
  useMe,
  useMyServers,
  useServer
} from '../engine/state';
import { publicServers } from '../engine/catalogue';
import { resolveText } from '../engine/resolve-text';
import { BLANK, TEMPLATES } from '../engine/templates';
import { preview } from '../engine/notify';
import { ChannelIcon, LockIcon, SmileIcon } from './icons';
import {
  Area,
  Button,
  Choices,
  Empty,
  Field,
  Modal,
  ModalFooter,
  ModalHeader,
  SCROLL,
  Select,
  SettingRow,
  Toggle,
  useShell
} from './kit';
import { AnyEmoji } from './markup';
import { CreatePoll } from './poll';
import { ProfileModal } from './profile';
import { FOREVER, muteServer, setChannelNotify, setServerNotify } from './server-actions';
import { BoostModal } from './store';
import { ServerIcon, UserAvatar, UserName } from './user-bits';
import { ServerSettings } from './server-settings';
import { ChannelSettings } from './channel-settings';
import { UserSettings } from './user-settings';
import type { ModalState } from './kit';
import type { Me, NotifyLevel, ServerChannelKind, UserId } from '../engine/types';
import type { Template } from '../engine/templates';
import type { Id } from '@/contracts/common';

type Of<K extends ModalState['kind']> = Extract<ModalState, { kind: K }> & { onClose: () => void };

export function ModalHost({
  modal,
  onClose
}: {
  modal: ModalState | null;
  onClose: () => void;
}): React.JSX.Element | null {
  if (!modal) return null;
  switch (modal.kind) {
    case 'create-server':
      return <CreateServer onClose={onClose} />;
    case 'invite':
      return <Invite {...modal} onClose={onClose} />;
    case 'server-settings':
      return <ServerSettings {...modal} onClose={onClose} />;
    case 'channel-settings':
      return <ChannelSettings key={modal.channelId} {...modal} onClose={onClose} />;
    case 'create-channel':
      return <CreateChannel {...modal} onClose={onClose} />;
    case 'server-notifications':
      return <Notifications {...modal} onClose={onClose} />;
    case 'user-settings':
      return <UserSettings {...modal} onClose={onClose} />;
    case 'profile':
      return (
        <ProfileModal key={modal.userId} userId={modal.userId} serverId={modal.serverId} onClose={onClose} />
      );
    case 'moderate':
      return <Moderate {...modal} onClose={onClose} />;
    case 'leave':
      return <Leave {...modal} onClose={onClose} />;
    case 'rules':
      return <RulesModal {...modal} onClose={onClose} />;
    case 'status':
      return <StatusModal onClose={onClose} />;
    case 'switcher':
      return <Switcher onClose={onClose} />;
    case 'boost':
      return <BoostModal serverId={modal.serverId} onClose={onClose} />;
    case 'poll':
      return <CreatePoll channelId={modal.channelId} onClose={onClose} />;
    case 'nickname':
      return <Nickname {...modal} onClose={onClose} />;
    case 'new-group':
      return <NewGroup {...modal} onClose={onClose} />;
    case 'thread':
      return <NewThread {...modal} onClose={onClose} />;
    case 'image':
      return <ImageViewer {...modal} onClose={onClose} />;
    case 'delete-message':
      return <DeleteMessage {...modal} onClose={onClose} />;
    case 'confirm':
      return (
        <Modal open onClose={onClose} label={modal.title} className='w-[440px]'>
          <ModalHeader title={modal.title} />
          <div className='px-6 text-[15px] leading-5 break-words text-(--d-subtle)'>{modal.text}</div>
          <ModalFooter>
            {modal.action !== 'Close' && (
              <Button look='plain' onClick={onClose}>
                Cancel
              </Button>
            )}
            <Button
              look={modal.danger ? 'danger' : 'brand'}
              onClick={() => {
                onClose();
                modal.run();
              }}
            >
              {modal.action}
            </Button>
          </ModalFooter>
        </Modal>
      );
  }
}

/* ------------------------------------------------------ servers -------------------------------------------------- */

export function IconUpload({
  url,
  onChange,
  name
}: {
  url?: string;
  onChange: (url: string) => void;
  name: string;
}): React.JSX.Element {
  const src = useMediaUrl(url);
  return (
    <button
      type='button'
      aria-label='Upload an icon'
      className={cn(
        'relative mx-auto grid size-20 place-items-center rounded-full text-(--d-subtle)',
        !src && 'border-2 border-dashed border-(--d-line-strong)'
      )}
      onClick={() =>
        void pickFiles({ accept: 'image/*', title: 'Choose an icon' }).then(
          ([file]) => file && onChange(file.url)
        )
      }
    >
      {src ? (
        <img src={src} alt={name} className='size-full rounded-full object-cover' />
      ) : (
        <span className='text-center'>
          <Camera size={24} className='mx-auto' />
          <span className='mt-0.5 block text-[11px] font-bold'>UPLOAD</span>
        </span>
      )}
      <span className='absolute -top-0.5 -right-0.5 grid size-6 place-items-center rounded-full bg-[#5865f2] text-[18px] leading-none text-white'>
        +
      </span>
    </button>
  );
}

function CreateServer({ onClose }: { onClose: () => void }): React.JSX.Element {
  const shell = useShell();
  const mine = userOf(myId());
  const [step, setStep] = useState<'pick' | 'audience' | 'name' | 'join'>('pick');
  const [template, setTemplate] = useState<Template>(BLANK);
  const [name, setName] = useState(`${mine.name}'s server`);
  const [icon, setIcon] = useState<string>();
  const [link, setLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const choose = (picked: Template): void => {
    setTemplate(picked);
    setStep('audience');
  };
  const row =
    'flex h-16 w-full items-center gap-3 rounded-lg border border-(--d-line) px-4 text-left text-[16px] font-medium text-(--d-strong) hover:bg-(--d-hover)';
  const open = (serverId: Id): void => {
    onClose();
    const server = guilds.get().servers[serverId];
    if (server) shell.go(`/channels/${serverId}/${firstChannel(server)?.id ?? ''}`);
  };
  const join = (): void => {
    const code = link.trim().replace(/\/+$/, '').split('/').at(-1) ?? '';
    const known =
      serverByInvite(code) ??
      publicServers().find(({ vanity }) => vanity.toLowerCase() === code.toLowerCase());
    if (!code) return setError('Please enter a valid invite link or invite code.');
    if (!known && !/discord/.test(link)) return setError('The invite is invalid or has expired.');
    onClose();
    shell.go(`/invite/${code}`);
  };
  return (
    <Modal open onClose={onClose} label='Create a server' className='w-[460px]' fullScreenOnNarrow>
      <div className='text-center'>
        <ModalHeader
          onClose={onClose}
          title={
            <span className='block pl-10 text-[24px] leading-[30px]'>
              {
                {
                  pick: 'Create Your Server',
                  audience: 'Tell Us More About Your Server',
                  name: 'Customize Your Server',
                  join: 'Join a Server'
                }[step]
              }
            </span>
          }
          text={
            {
              pick: 'Your server is where you and your friends hang out. Make yours and start talking.',
              audience:
                'In order to help you with your setup, is your new server for just a few friends or a larger community?',
              name: 'Give your new server a personality with a name and an icon. You can always change it later.',
              join: 'Enter an invite below to join an existing server'
            }[step]
          }
        />
      </div>
      <div className={cn('flex-1 space-y-2 px-4 pb-2', SCROLL)}>
        {step === 'pick' && (
          <>
            <button type='button' className={row} onClick={() => choose(BLANK)}>
              <AnyEmoji value={BLANK.emoji} size={30} />
              <span className='flex-1'>Create My Own</span>
              <span aria-hidden>›</span>
            </button>
            <h3 className='px-1 pt-3 text-[14px] font-semibold text-(--d-strong)'>Start from a template</h3>
            {TEMPLATES.map((entry) => (
              <button key={entry.id} type='button' className={row} onClick={() => choose(entry)}>
                <AnyEmoji value={entry.emoji} size={30} />
                <span className='flex-1'>{entry.title}</span>
                <span aria-hidden>›</span>
              </button>
            ))}
          </>
        )}
        {step === 'audience' && (
          <>
            <button type='button' className={row} onClick={() => setStep('name')}>
              <span className='flex-1'>For a club or community</span>
              <span aria-hidden>›</span>
            </button>
            <button type='button' className={row} onClick={() => setStep('name')}>
              <span className='flex-1'>For me and my friends</span>
              <span aria-hidden>›</span>
            </button>
          </>
        )}
        {step === 'name' && (
          <form
            id='create-server'
            className='px-2'
            onSubmit={(event) => {
              event.preventDefault();
              if (name.trim().length < 2) return setError('Must be between 2 and 100 in length.');
              open(createServer({ name: name.trim(), iconUrl: icon, template }).id);
            }}
          >
            <IconUpload url={icon} onChange={setIcon} name={name} />
            <Field
              className='mt-5'
              label='Server Name'
              required
              autoFocus
              maxLength={100}
              value={name}
              error={error}
              onChange={(event) => (setName(event.target.value), setError(null))}
            />
            <p className='mt-2 text-[12px] text-(--d-muted)'>
              By creating a server, you agree to Discord&apos;s Community Guidelines.
            </p>
          </form>
        )}
        {step === 'join' && (
          <form
            id='join-server'
            className='px-2'
            onSubmit={(event) => {
              event.preventDefault();
              join();
            }}
          >
            <Field
              label='Invite Link'
              required
              autoFocus
              placeholder='https://discord.gg/hTKzmak'
              value={link}
              error={error}
              onChange={(event) => (setLink(event.target.value), setError(null))}
            />
            <h3 className='mt-5 text-[14px] font-semibold text-(--d-strong)'>Invites should look like</h3>
            <p className='mt-1 text-[14px] text-(--d-subtle)'>hTKzmak, https://discord.gg/hTKzmak</p>
            <button
              type='button'
              className={cn(row, 'mt-5')}
              onClick={() => {
                onClose();
                shell.go('/discover');
              }}
            >
              <span className='flex-1'>
                <span className='block'>Don&apos;t have an invite?</span>
                <span className='block text-[13px] font-normal text-(--d-subtle)'>
                  Check out discoverable communities.
                </span>
              </span>
              <span aria-hidden>›</span>
            </button>
          </form>
        )}
      </div>
      {step === 'pick' ? (
        <footer className='shrink-0 border-t border-(--d-line) p-4 text-center'>
          <h3 className='text-[20px] font-semibold text-(--d-strong)'>Have an invite already?</h3>
          <Button look='plain' className='mt-2 w-full' onClick={() => setStep('join')}>
            Join a Server
          </Button>
        </footer>
      ) : (
        <ModalFooter>
          <Button
            look='link'
            className='mr-auto'
            onClick={() => (setError(null), setStep(step === 'name' ? 'audience' : 'pick'))}
          >
            Back
          </Button>
          {step === 'name' && (
            <Button type='submit' form='create-server'>
              Create
            </Button>
          )}
          {step === 'join' && (
            <Button type='submit' form='join-server'>
              Join Server
            </Button>
          )}
        </ModalFooter>
      )}
    </Modal>
  );
}

const EXPIRY = [
  { value: 30 * MINUTE, label: '30 minutes' },
  { value: HOUR, label: '1 hour' },
  { value: 6 * HOUR, label: '6 hours' },
  { value: 12 * HOUR, label: '12 hours' },
  { value: DAY, label: '1 day' },
  { value: 7 * DAY, label: '7 days' },
  { value: 0, label: 'Never' }
];
const USES = [0, 1, 5, 10, 25, 50, 100].map((value) => ({
  value,
  label: value ? `${value} use${value > 1 ? 's' : ''}` : 'No limit'
}));

function Invite({ serverId, channelId, onClose }: Of<'invite'>): React.JSX.Element | null {
  const shell = useShell();
  const server = useServer(serverId);
  const { relations } = useMe();
  const target = channelId ?? (server && firstChannel(server)?.id) ?? '';
  const vanity = channelId ? undefined : server?.vanity;
  const [made, setCode] = useState<string>();
  const code = made ?? vanity ?? usableInvite(target)?.code;
  useEffect(() => {
    if (!code) inviteFor(target);
  }, [code, target]);
  const [query, setQuery] = useState('');
  const [sent, setSent] = useState<UserId[]>([]);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [expiresIn, setExpires] = useState(7 * DAY);
  const [maxUses, setUses] = useState(0);
  if (!server) return null;
  const link = code ? `https://discord.gg/${code}` : '';
  const people = [
    ...new Set([
      ...Object.entries(relations)
        .filter(([, { kind }]) => kind === 'friend')
        .map(([id]) => id),
      ...openDms()
        .filter(({ kind }) => kind === 'dm')
        .flatMap(othersIn)
    ])
  ].filter(
    (id) =>
      !server.members[id] && !userOf(id).isApp && userOf(id).name.toLowerCase().includes(query.toLowerCase())
  );
  if (editing)
    return (
      <Modal open onClose={onClose} label='Server invite link settings' className='w-[440px]'>
        <ModalHeader title='Server invite link settings' />
        <div className='space-y-4 px-6'>
          <div>
            <div className='mb-2 font-medium text-(--d-strong)'>Expire After</div>
            <Select label='Expire After' value={expiresIn} options={EXPIRY} onChange={setExpires} />
          </div>
          <div>
            <div className='mb-2 font-medium text-(--d-strong)'>Max Number of Uses</div>
            <Select label='Max Number of Uses' value={maxUses} options={USES} onChange={setUses} />
          </div>
        </div>
        <ModalFooter>
          <Button look='plain' onClick={() => setEditing(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              setCode(
                createInvite(target, { expiresIn: expiresIn || undefined, maxUses: maxUses || undefined })
                  ?.code
              );
              setEditing(false);
              setCopied(false);
            }}
          >
            Generate a New Link
          </Button>
        </ModalFooter>
      </Modal>
    );
  return (
    <Modal open onClose={onClose} label='Invite friends' className='w-[440px]'>
      <ModalHeader
        title={`Invite friends to ${server.name}`}
        text={`Recipients will land in #${channelOf(target)?.name ?? 'general'}`}
        onClose={onClose}
      />
      {people.length + query.length > 0 && (
        <div className='px-6'>
          <Field
            aria-label='Search for friends'
            placeholder='Search for friends'
            prefix={<Search size={18} />}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            inputClassName='h-10!'
          />
          <ul className={cn('mt-2 max-h-[180px]', SCROLL)}>
            {people.map((id) => (
              <li key={id} className='flex h-12 items-center gap-3 rounded-lg px-2 hover:bg-(--d-hover)'>
                <UserAvatar id={id} size={32} />
                <UserName id={id} plain className='flex-1 font-medium' />
                <Button
                  size='sm'
                  look={sent.includes(id) ? 'plain' : 'green'}
                  disabled={sent.includes(id)}
                  onClick={() => {
                    send(dmWith(id).id, { text: link });
                    setSent([...sent, id]);
                  }}
                >
                  {sent.includes(id) ? 'Sent' : 'Invite'}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className='mt-2 border-t border-(--d-line) px-6 pt-4 pb-6'>
        <div className='mb-2 text-[14px] font-medium text-(--d-strong)'>
          {people.length
            ? 'Or, send a server invite link to a friend'
            : 'Send a server invite link to a friend'}
        </div>
        <div
          className={cn(
            'flex h-11 items-center rounded-lg border bg-(--d-input) pr-1 pl-3',
            copied ? 'border-(--d-positive)' : 'border-(--d-line)'
          )}
        >
          <input
            readOnly
            aria-label='Invite link'
            value={link}
            className='min-w-0 flex-1 bg-transparent outline-none'
            onFocus={(event) => event.target.select()}
          />
          <Button
            size='sm'
            look={copied ? 'green' : 'brand'}
            onClick={() =>
              void copyText(link).then((ok) => {
                if (!ok) return shell.toast('Copying is not allowed here. Select the link instead.');
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
            }
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <p className='mt-2 text-[12px] text-(--d-muted)'>
          {code === server.vanity
            ? 'This link never expires.'
            : 'Your invite link expires in 7 days unless you changed it.'}{' '}
          <button type='button' className='text-(--d-link) hover:underline' onClick={() => setEditing(true)}>
            Edit invite link.
          </button>
        </p>
      </div>
    </Modal>
  );
}

const KINDS: { value: ServerChannelKind; label: string; text: string }[] = [
  { value: 'text', label: 'Text', text: 'Send messages, images, GIFs, emoji, opinions, and puns' },
  { value: 'voice', label: 'Voice', text: 'Hang out together with voice' },
  { value: 'forum', label: 'Forum', text: 'Create a space for organized discussions' },
  {
    value: 'announcement',
    label: 'Announcement',
    text: 'Important updates for people in and out of the server'
  }
];
function CreateChannel({
  serverId,
  parentId,
  category,
  voice,
  onClose
}: Of<'create-channel'>): React.JSX.Element | null {
  const shell = useShell();
  const server = useServer(serverId);
  const [kind, setKind] = useState<ServerChannelKind>(category ? 'category' : voice ? 'voice' : 'text');
  const [name, setName] = useState('');
  const [closed, setClosed] = useState(false);
  const [allowed, setAllowed] = useState<Id[]>([]);
  if (!server) return null;
  const parent = channelOf(parentId);
  const roles = server.roles.filter(({ id }) => id !== server.id);
  return (
    <Modal open onClose={onClose} label='Create Channel' className='w-[460px]' fullScreenOnNarrow>
      <ModalHeader
        title={category ? 'Create Category' : 'Create Channel'}
        text={parent ? `in ${parent.name}` : undefined}
        onClose={onClose}
      />
      <form
        id='create-channel'
        className={cn('flex-1 space-y-5 px-6', SCROLL)}
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          const channel = createChannel(serverId, { name, kind, parentId, private: closed, allowed });
          onClose();
          if (kind !== 'category' && kind !== 'voice') shell.go(`/channels/${serverId}/${channel.id}`);
        }}
      >
        {!category && (
          <div>
            <div className='mb-2 font-medium text-(--d-strong)'>Channel Type</div>
            <Choices
              label='Channel Type'
              value={kind}
              onChange={setKind}
              options={KINDS.map(({ value, label, text }) => ({
                value,
                text,
                label: (
                  <span className='flex items-center gap-2'>
                    <ChannelIcon kind={value} size={18} /> {label}
                  </span>
                )
              }))}
            />
          </div>
        )}
        <Field
          label={category ? 'Category Name' : 'Channel Name'}
          autoFocus
          maxLength={100}
          placeholder={category ? 'New Category' : 'new-channel'}
          prefix={category ? undefined : <ChannelIcon kind={kind} size={18} />}
          value={name}
          onChange={(event) =>
            setName(
              kind === 'text' || kind === 'forum' || kind === 'announcement'
                ? event.target.value.toLowerCase().replace(/\s/g, '-')
                : event.target.value
            )
          }
        />
        <SettingRow
          className='py-0!'
          title={
            <span className='flex items-center gap-2'>
              <LockIcon size={16} /> Private {category ? 'Category' : 'Channel'}
            </span>
          }
          text='Only selected members and roles will be able to view this channel.'
        >
          <Toggle label='Private channel' on={closed} onChange={setClosed} />
        </SettingRow>
        {closed && roles.length > 0 && (
          <div className='space-y-1'>
            <div className='text-[14px] font-medium text-(--d-strong)'>Who can access it?</div>
            {roles.map((role) => (
              <label
                key={role.id}
                className='flex h-9 cursor-pointer items-center gap-2 rounded-lg px-2 hover:bg-(--d-hover)'
              >
                <input
                  type='checkbox'
                  className='size-4 accent-[#5865f2]'
                  checked={allowed.includes(role.id)}
                  onChange={() =>
                    setAllowed(
                      allowed.includes(role.id)
                        ? allowed.filter((id) => id !== role.id)
                        : [...allowed, role.id]
                    )
                  }
                />
                <span className='size-3 rounded-full' style={{ background: role.color ?? '#81828a' }} />{' '}
                {role.name}
              </label>
            ))}
          </div>
        )}
      </form>
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button type='submit' form='create-channel' disabled={!name.trim()}>
          {category ? 'Create Category' : 'Create Channel'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

const LEVELS: { value: NotifyLevel; label: string }[] = [
  { value: 'all', label: 'All Messages' },
  { value: 'mentions', label: 'Only @mentions' },
  { value: 'nothing', label: 'Nothing' }
];
const MUTES = [
  { value: 0, label: 'Not muted' },
  { value: 15 * MINUTE, label: 'For 15 Minutes' },
  { value: HOUR, label: 'For 1 Hour' },
  { value: 8 * HOUR, label: 'For 8 Hours' },
  { value: DAY, label: 'For 24 Hours' },
  { value: FOREVER, label: 'Until I turn it back on' }
];
function Notifications({ serverId, onClose }: Of<'server-notifications'>): React.JSX.Element | null {
  const server = useServer(serverId);
  const { notify } = useMe();
  if (!server) return null;
  const settings = notify[serverId] ?? {};
  const muted = settings.mutedUntil ?? 0;
  const channels = channelsOf(serverId).filter(({ kind }) =>
    ['text', 'announcement', 'rules', 'forum'].includes(kind)
  );
  return (
    <Modal open onClose={onClose} label='Notification Settings' className='w-[520px]' fullScreenOnNarrow>
      <ModalHeader title='Notification Settings' text={server.name} onClose={onClose} />
      <div className={cn('flex-1 px-6 pb-6', SCROLL)}>
        <div className='mb-2 font-medium text-(--d-strong)'>Mute {server.name}</div>
        <Select
          label='Mute server'
          value={muted > clock.now() ? FOREVER : 0}
          options={
            muted > clock.now() && muted < FOREVER
              ? [
                  {
                    value: FOREVER,
                    label: `Until ${new Date(muted).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`
                  },
                  ...MUTES.filter(({ value }) => value !== FOREVER)
                ]
              : MUTES
          }
          onChange={(value) => muteServer(serverId, value === 0 ? false : value === FOREVER ? true : value)}
        />
        <p className='mt-2 text-[14px] text-(--d-muted)'>
          Muting a server prevents unread indicators and notifications from appearing unless you are
          mentioned.
        </p>
        <div className='mt-6 mb-2 font-medium text-(--d-strong)'>Server Notification Settings</div>
        <Choices
          label='Server Notification Settings'
          value={settings.level ?? server.notifyDefault}
          options={LEVELS}
          onChange={(level) => setServerNotify(serverId, { level })}
        />
        <SettingRow className='mt-3' title='Suppress @everyone and @here'>
          <Toggle
            label='Suppress @everyone and @here'
            on={settings.suppressEveryone ?? false}
            onChange={(on) => setServerNotify(serverId, { suppressEveryone: on })}
          />
        </SettingRow>
        <SettingRow title='Suppress All Role @mentions'>
          <Toggle
            label='Suppress All Role @mentions'
            on={settings.suppressRoles ?? false}
            onChange={(on) => setServerNotify(serverId, { suppressRoles: on })}
          />
        </SettingRow>
        <div className='mt-4 mb-2 font-medium text-(--d-strong)'>Notification Overrides</div>
        {channels.map((channel) => (
          <div key={channel.id} className='flex items-center gap-2 border-t border-(--d-line-muted) py-2'>
            <ChannelIcon kind={channel.kind} size={18} className='text-(--d-muted)' />
            <span className='min-w-0 flex-1 truncate'>{channel.name}</span>
            <Select<NotifyLevel | 'default'>
              label={`Notifications for ${channel.name}`}
              className='w-[168px]'
              value={settings.channels?.[channel.id]?.level ?? 'default'}
              options={[{ value: 'default', label: 'Server default' }, ...LEVELS]}
              onChange={(level) =>
                setChannelNotify(serverId, channel.id, { level: level === 'default' ? undefined : level })
              }
            />
          </div>
        ))}
      </div>
    </Modal>
  );
}

const TIMES = [
  { value: MINUTE, label: '60 secs' },
  { value: 5 * MINUTE, label: '5 mins' },
  { value: 10 * MINUTE, label: '10 mins' },
  { value: HOUR, label: '1 hour' },
  { value: DAY, label: '1 day' },
  { value: 7 * DAY, label: '1 week' }
];
function Moderate({ serverId, userId, action, onClose }: Of<'moderate'>): React.JSX.Element | null {
  const shell = useShell();
  const server = useServer(serverId);
  const user = useUser(userId);
  const [reason, setReason] = useState('');
  const [forMs, setFor] = useState(MINUTE);
  if (!server) return null;
  const name = nameIn(server, userId);
  const title = { kick: `Kick ${name} from Server`, ban: `Ban ${name}`, timeout: `Timeout ${name}` }[action];
  return (
    <Modal open onClose={onClose} label={title} className='w-[440px]'>
      <ModalHeader
        title={title}
        text={
          {
            kick: `Are you sure you want to kick @${user.username} from the server? They will be able to rejoin again with a new invite.`,
            ban: `They won't be able to come back until you lift the ban.`,
            timeout:
              'Members who are in timeout are temporarily not allowed to chat or react in text channels. They are also not allowed to connect to voice channels.'
          }[action]
        }
      />
      <div className='space-y-4 px-6'>
        {action === 'timeout' && (
          <div role='radiogroup' aria-label='Duration' className='grid grid-cols-3 gap-2'>
            {TIMES.map(({ value, label }) => (
              <button
                key={value}
                type='button'
                role='radio'
                aria-checked={forMs === value}
                className={cn(
                  'h-10 rounded-lg border text-[14px] font-medium',
                  forMs === value
                    ? 'border-[#5865f2] bg-[#5865f2] text-white'
                    : 'border-(--d-line) hover:bg-(--d-hover)'
                )}
                onClick={() => setFor(value)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <Area
          label={`Reason for ${{ kick: 'Kick', ban: 'Ban', timeout: 'Timeout' }[action]}`}
          maxLength={512}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button
          look='danger'
          onClick={() => {
            const done = moderate(serverId, userId, action, {
              reason,
              forMs: action === 'timeout' ? forMs : undefined
            });
            shell.toast(
              done
                ? { kick: `${name} was kicked`, ban: `${name} was banned`, timeout: `${name} is in timeout` }[
                    action
                  ]
                : 'Your role does not allow that.'
            );
            onClose();
          }}
        >
          {{ kick: 'Kick', ban: 'Ban', timeout: 'Timeout' }[action]}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function Leave({ serverId, onClose }: Of<'leave'>): React.JSX.Element | null {
  const shell = useShell();
  const server = useServer(serverId);
  if (!server) return null;
  return (
    <Modal open onClose={onClose} label='Leave server' className='w-[440px]'>
      <ModalHeader
        title={`Leave '${server.name}'`}
        text={`Are you sure you want to leave ${server.name}? You won't be able to rejoin this server unless you are re-invited.`}
      />
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button
          look='danger'
          onClick={() => {
            onClose();
            leaveServer(serverId);
            shell.go('/channels/@me', { replace: true });
          }}
        >
          Leave Server
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function RulesModal({ serverId, onClose }: Of<'rules'>): React.JSX.Element | null {
  const server = useServer(serverId);
  const [agreed, setAgreed] = useState(false);
  if (!server) return null;
  const pending = server.members[myId()]?.pending;
  return (
    <Modal open onClose={onClose} label='Server rules' className='w-[520px]' fullScreenOnNarrow>
      <div className='px-6 pt-8 pb-4 text-center'>
        <ServerIcon server={server} size={64} className='mx-auto rounded-2xl' />
        <h2 className='mt-3 text-[20px] font-bold text-(--d-strong)'>
          Before you can chat in {server.name}…
        </h2>
        <p className='mt-1 text-[14px] text-(--d-subtle)'>
          These are some rules set by the server moderators.
        </p>
      </div>
      <ol className={cn('flex-1 px-6', SCROLL)}>
        {(server.rules ?? []).map((rule, i) => (
          <li key={i} className='flex gap-3 border-t border-(--d-line) py-3 text-[15px]'>
            <span className='w-5 shrink-0 text-right font-semibold text-(--d-strong)'>{i + 1}.</span>
            {rule}
          </li>
        ))}
      </ol>
      {pending && (
        <label className='mx-6 mt-3 flex cursor-pointer items-center gap-3 rounded-lg bg-(--d-hover) p-3'>
          <input
            type='checkbox'
            checked={agreed}
            onChange={() => setAgreed(!agreed)}
            className='size-5 accent-[#5865f2]'
          />
          I have read and agree to the rules
        </label>
      )}
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Close
        </Button>
        {pending && (
          <Button
            look='green'
            disabled={!agreed}
            onClick={() => {
              acceptRules(serverId);
              onClose();
            }}
          >
            Submit
          </Button>
        )}
      </ModalFooter>
    </Modal>
  );
}

/* ------------------------------------------------------- people -------------------------------------------------- */

const STATUSES: { value: Me['status']; label: string; text?: string; color: string }[] = [
  { value: 'online', label: 'Online', color: 'var(--d-online)' },
  { value: 'idle', label: 'Idle', color: '#ca9654' },
  {
    value: 'dnd',
    label: 'Do Not Disturb',
    text: 'You will not receive desktop notifications',
    color: '#da3e44'
  },
  { value: 'invisible', label: 'Invisible', text: 'You will appear offline', color: '#82838b' }
];
const CLEAR = [
  { value: DAY, label: '24 hours' },
  { value: 4 * HOUR, label: '4 hours' },
  { value: HOUR, label: '1 hour' },
  { value: 30 * MINUTE, label: '30 minutes' },
  { value: 0, label: "Don't clear" }
];
function StatusModal({ onClose }: { onClose: () => void }): React.JSX.Element {
  const mine = useMe();
  const [text, setText] = useState(mine.customStatus?.text ?? '');
  const [emoji, setEmoji] = useState(mine.customStatus?.emoji);
  const [clear, setClear] = useState(DAY);
  return (
    <Modal open onClose={onClose} label='Set your status' className='w-[440px]'>
      <ModalHeader title='Set your status' onClose={onClose} />
      <div className='space-y-4 px-6'>
        <Choices
          label='Status'
          value={mine.status}
          onChange={(status) => setMe((m) => void (m.status = status))}
          options={STATUSES.map(({ value, label, text: note, color }) => ({
            value,
            text: note,
            label: (
              <span className='flex items-center gap-2'>
                <span className='size-3 rounded-full' style={{ background: color }} /> {label}
              </span>
            )
          }))}
        />
        <div className='flex items-end gap-2'>
          <EmojiPicker
            side='top'
            align='start'
            onPick={setEmoji}
            trigger={
              <button
                type='button'
                aria-label='Status emoji'
                className='grid size-11 place-items-center rounded-lg border border-(--d-line) text-(--d-subtle) hover:bg-(--d-hover)'
              >
                {emoji ? <AnyEmoji value={emoji} size={22} /> : <SmileIcon />}
              </button>
            }
          />
          <Field
            className='flex-1'
            label='Custom Status'
            autoFocus
            maxLength={128}
            placeholder='Support has arrived!'
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <div>
          <div className='mb-2 font-medium text-(--d-strong)'>Clear after</div>
          <Select label='Clear after' value={clear} options={CLEAR} onChange={setClear} />
        </div>
      </div>
      <ModalFooter>
        {mine.customStatus && (
          <Button
            look='link'
            className='mr-auto'
            onClick={() => {
              setMe((m) => void delete m.customStatus);
              onClose();
            }}
          >
            Clear Status
          </Button>
        )}
        <Button
          onClick={() => {
            setMe((m) => {
              if (text.trim() || emoji)
                m.customStatus = { text: text.trim(), emoji, until: clear ? clock.now() + clear : undefined };
              else delete m.customStatus;
            });
            onClose();
          }}
        >
          Save
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function Nickname({ serverId, userId, onClose }: Of<'nickname'>): React.JSX.Element | null {
  const server = useServer(serverId);
  const user = useUser(userId);
  const [nick, setValue] = useState(server?.members[userId]?.nick ?? '');
  if (!server) return null;
  const self = userId === myId();
  return (
    <Modal open onClose={onClose} label='Change nickname' className='w-[440px]'>
      <ModalHeader
        title={self ? 'Edit Server Profile' : 'Change Nickname'}
        text={
          self
            ? `Pick a name just for ${server.name}.`
            : 'Nicknames are visible to everyone on this server. Do not change them unless you are enforcing a naming system or clearing a bad nickname.'
        }
      />
      <form
        id='nickname'
        className='px-6'
        onSubmit={(event) => {
          event.preventDefault();
          setNick(serverId, userId, nick);
          onClose();
        }}
      >
        <Field
          label='Nickname'
          autoFocus
          maxLength={32}
          placeholder={user.name}
          value={nick}
          onChange={(event) => setValue(event.target.value)}
        />
      </form>
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button type='submit' form='nickname'>
          Save
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function NewGroup({ channelId, onClose }: Of<'new-group'>): React.JSX.Element {
  const shell = useShell();
  const { relations } = useMe();
  const group = channelOf(channelId);
  const [picked, setPicked] = useState<UserId[]>([]);
  const [query, setQuery] = useState('');
  const inside = group ? othersIn(group) : [];
  const room = 9 - inside.length;
  const friends = Object.entries(relations)
    .filter(
      ([id, { kind }]) =>
        kind === 'friend' &&
        !inside.includes(id) &&
        userOf(id).name.toLowerCase().includes(query.toLowerCase())
    )
    .map(([id]) => id);
  const done = (): void => {
    onClose();
    if (group?.kind === 'group') return picked.forEach((id) => addToGroup(group.id, id));
    const all = [...inside, ...picked];
    const channel = all.length === 1 ? dmWith(all[0]) : createGroup(all);
    shell.go(`/channels/@me/${channel.id}`);
  };
  return (
    <Modal open onClose={onClose} label='Select Friends' className='w-[440px]' fullScreenOnNarrow>
      <ModalHeader
        title='Select Friends'
        text={`You can add ${room - picked.length} more friend${room - picked.length === 1 ? '' : 's'}.`}
        onClose={onClose}
      />
      <div className='flex min-h-0 flex-1 flex-col px-6'>
        <Field
          aria-label='Type the username of a friend'
          placeholder='Type the username of a friend'
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ul className={cn('mt-3 min-h-[160px] flex-1', SCROLL)}>
          {friends.map((id) => (
            <li key={id}>
              <label className='flex h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-(--d-hover)'>
                <UserAvatar id={id} size={32} status />
                <UserName id={id} plain className='font-medium text-(--d-strong)' />
                <span className='flex-1 truncate text-[14px] text-(--d-muted)'>{userOf(id).username}</span>
                <input
                  type='checkbox'
                  checked={picked.includes(id)}
                  disabled={!picked.includes(id) && picked.length >= room}
                  onChange={() =>
                    setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id])
                  }
                  className='size-5 accent-[#5865f2]'
                />
              </label>
            </li>
          ))}
          {!friends.length && (
            <Empty title={query ? 'No friends match' : 'No friends to add yet'}>
              <Button
                size='sm'
                onClick={() => {
                  onClose();
                  shell.go('/channels/@me/friends/add');
                }}
              >
                Add Friend
              </Button>
            </Empty>
          )}
        </ul>
      </div>
      <ModalFooter>
        <Button className='w-full' disabled={!picked.length} onClick={done}>
          {group?.kind === 'group'
            ? 'Add'
            : picked.length > 1 || inside.length
              ? 'Create Group DM'
              : 'Create DM'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

/* ------------------------------------------------------- the rest ------------------------------------------------ */

function NewThread({ channelId, messageId, onClose }: Of<'thread'>): React.JSX.Element | null {
  const shell = useShell();
  const channel = useChannel(channelId);
  const server = useServer(channel?.serverId);
  const starter = messageOf(channelId, messageId);
  const [name, setName] = useState(starter ? preview(starter, server).slice(0, 60) : '');
  const [text, setText] = useState('');
  if (!channel || !server) return null;
  return (
    <Modal open onClose={onClose} label='New Thread' className='w-[460px]' fullScreenOnNarrow>
      <ModalHeader title='New Thread' text={starter ? undefined : `in #${channel.name}`} onClose={onClose} />
      <form
        id='thread'
        className={cn('flex-1 space-y-4 px-6', SCROLL)}
        onSubmit={(event) => {
          event.preventDefault();
          const thread = createThread(channelId, { name: name.trim() || 'New Thread', starterId: messageId });
          if (!thread) return;
          if (text.trim()) send(thread.id, { text: resolveText(text, { server, channel }) });
          onClose();
          shell.go(`/channels/${server.id}/${thread.id}`);
        }}
      >
        {starter && (
          <blockquote className='rounded-lg bg-(--d-hover) p-3 text-[14px]'>
            <UserName id={starter.authorId} server={server} className='font-semibold' />
            <p className='line-clamp-3 text-(--d-subtle)'>{preview(starter, server)}</p>
          </blockquote>
        )}
        <Field
          label='Thread Name'
          autoFocus
          maxLength={100}
          placeholder='New Thread'
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Area
          label='Starter Message'
          placeholder='Enter a message to start the conversation!'
          maxLength={2000}
          required={!starter}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </form>
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button type='submit' form='thread' disabled={!name.trim() || (!starter && !text.trim())}>
          Create Thread
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function DeleteMessage({ channelId, messageId, onClose }: Of<'delete-message'>): React.JSX.Element | null {
  const message = messageOf(channelId, messageId);
  const server = useServer(channelOf(channelId)?.serverId);
  if (!message) return null;
  return (
    <Modal open onClose={onClose} label='Delete Message' className='w-[440px]'>
      <ModalHeader title='Delete Message' text='Are you sure you want to delete this message?' />
      <div className='mx-6 flex gap-3 rounded-lg border border-(--d-line-muted) bg-(--d-lower) p-3'>
        <UserAvatar id={message.authorId} size={40} />
        <div className='min-w-0'>
          <UserName id={message.authorId} server={server} className='font-medium' />
          <p className='line-clamp-4 text-[15px] break-words'>{preview(message, server)}</p>
        </div>
      </div>
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button
          look='danger'
          autoFocus
          onClick={() => {
            deleteMessage(channelId, messageId);
            onClose();
          }}
        >
          Delete
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function ImageViewer({ urls, index, alt, onClose }: Of<'image'>): React.JSX.Element {
  const [at, setAt] = useState(index);
  const arrow =
    'absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-[26px] leading-none text-white hover:bg-black/80';
  return (
    <Modal
      open
      onClose={onClose}
      label={alt || 'Image'}
      className='border-0! bg-transparent! shadow-none!'
      backdropClassName='bg-black/85'
    >
      <div
        className='relative grid place-items-center'
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') setAt(Math.min(urls.length - 1, at + 1));
          if (event.key === 'ArrowLeft') setAt(Math.max(0, at - 1));
        }}
      >
        <Media
          item={{ id: urls[at], kind: 'image', url: urls[at], alt, provenance: 'player' }}
          className='max-h-[80cqh] max-w-full rounded-[4px] object-contain'
        />
        {at > 0 && (
          <button
            type='button'
            aria-label='Previous'
            className={cn(arrow, 'left-2')}
            onClick={() => setAt(at - 1)}
          >
            ‹
          </button>
        )}
        {at < urls.length - 1 && (
          <button
            type='button'
            aria-label='Next'
            className={cn(arrow, 'right-2')}
            onClick={() => setAt(at + 1)}
          >
            ›
          </button>
        )}
        <button
          type='button'
          aria-label='Close'
          className='absolute top-2 right-2 grid size-10 place-items-center rounded-full bg-black/60 text-[22px] leading-none text-white'
          onClick={onClose}
        >
          ×
        </button>
      </div>
    </Modal>
  );
}

/** Ctrl+K: any conversation in two keystrokes. */
function Switcher({ onClose }: { onClose: () => void }): React.JSX.Element {
  const shell = useShell();
  const servers = useMyServers();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const kind = /^[@#!*]/.exec(query)?.[0];
  const text = (kind ? query.slice(1) : query).trim().toLowerCase();
  const items = [
    ...(kind && kind !== '@'
      ? []
      : openDms().map((c) => ({
          key: c.id,
          name: dmName(c),
          hint: c.kind === 'dm' ? userOf(othersIn(c)[0]).username : 'Group',
          path: `/channels/@me/${c.id}`,
          icon: <UserAvatar id={othersIn(c)[0]} size={20} status={c.kind === 'dm'} />
        }))),
    ...(kind === '@' || kind === '*'
      ? []
      : servers.flatMap((server) =>
          channelsOf(server.id)
            .filter(
              (c) =>
                c.kind !== 'category' &&
                c.kind !== 'thread' &&
                (kind !== '!' || c.kind === 'voice') &&
                permissionsIn(server, myId(), c).has('view')
            )
            .map((c) => ({
              key: c.id,
              name: c.name,
              hint: server.name,
              path: `/channels/${server.id}/${c.id}`,
              icon: <ChannelIcon kind={c.kind} size={20} className='text-(--d-muted)' />
            }))
        )),
    ...(kind && kind !== '*'
      ? []
      : servers.map((server) => ({
          key: server.id,
          name: server.name,
          hint: 'Server',
          path: `/channels/${server.id}/${firstChannel(server)?.id ?? ''}`,
          icon: <ServerIcon server={server} size={20} className='rounded-[4px]' />
        })))
  ]
    .filter(({ name, hint }) => `${name} ${hint}`.toLowerCase().includes(text))
    .sort(
      (a, b) =>
        Number(!a.name.toLowerCase().startsWith(text)) - Number(!b.name.toLowerCase().startsWith(text))
    )
    .slice(0, 12);
  const pick = (path: string): void => {
    onClose();
    shell.go(path);
  };
  return (
    <Modal open onClose={onClose} label='Quick switcher' className='w-[570px]'>
      <div className='p-5'>
        <input
          autoFocus
          aria-label='Where would you like to go?'
          placeholder='Where would you like to go?'
          value={query}
          className='h-[60px] w-full rounded-lg border border-(--d-line) bg-(--d-input) px-4 text-[20px] outline-none placeholder:text-(--d-placeholder)'
          onChange={(event) => (setQuery(event.target.value), setActive(0))}
          onKeyDown={(event) => {
            const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (move && items.length) {
              event.preventDefault();
              setActive((active + move + items.length) % items.length);
            } else if (event.key === 'Enter' && items[active]) pick(items[active].path);
          }}
        />
        <div role='listbox' aria-label='Results' className={cn('mt-3 max-h-[320px]', SCROLL)}>
          {items.map((item, i) => (
            <button
              key={item.key}
              type='button'
              role='option'
              aria-selected={i === active}
              className={cn(
                'flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium',
                i === active && 'bg-(--d-active) text-(--d-strong)'
              )}
              onPointerMove={() => i !== active && setActive(i)}
              onClick={() => pick(item.path)}
            >
              {item.icon}
              <span className='truncate'>{item.name}</span>
              <span className='ml-auto max-w-[40%] truncate text-[12px] text-(--d-muted)'>{item.hint}</span>
            </button>
          ))}
          {!items.length && <Empty title='Nothing found' text='Try a different name.' />}
        </div>
        <p className='mt-3 text-[12px] text-(--d-muted)'>
          <b className='text-(--d-positive)'>PROTIP:</b> Start searches with @ # ! * to narrow results.
        </p>
      </div>
    </Modal>
  );
}
