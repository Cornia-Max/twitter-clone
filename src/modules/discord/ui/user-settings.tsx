import { useState } from 'react';
import { copyText } from '@/ui/code-block';
import { pickFiles } from '@/ui/file-picker';
import { useMediaUrl } from '@/ui/media-url';
import { money, usd } from '@/world/money';
import {
  accountsOf,
  hashPassword,
  signIn,
  signOut,
  switchAccount,
  updateAccount,
  useAccount
} from '@/world/accounts';
import { freeBoosts } from '../engine/nitro';
import { canListen, canSpeak, hush, retryEar, switchEarOff, voiceSettings, whereItGoes } from '@/world/voice';
import { guilds, myId, SERVICE, setMe, useMe } from '../engine/state';
import {
  Area,
  Button,
  Choices,
  Empty,
  Field,
  Modal,
  ModalFooter,
  ModalHeader,
  SettingRow,
  Toggle,
  useShell
} from './kit';
import { SaveBar, SettingsLayout } from './settings-layout';
import { THEMES } from './theme';
import { UserAvatar } from './user-bits';
import { BrandLogo } from '@/ui/brand-logo';
import type { Me } from '../engine/types';

export function UserSettings({
  tab,
  onClose
}: {
  tab?: string;
  onClose: () => void;
}): React.JSX.Element | null {
  const shell = useShell();
  const login = useAccount(SERVICE);
  if (!login) return null;
  return (
    <SettingsLayout
      title='User Settings'
      tab={tab}
      onClose={onClose}
      pages={[
        { id: 'account', label: 'My Account', content: () => <Account /> },
        { id: 'profile', label: 'Profiles', content: () => <Profile /> },
        { id: 'privacy', label: 'Content & Social', content: () => <Privacy /> },
        {
          id: 'nitro',
          label: 'Nitro',
          group: 'Billing Settings',
          run: () => {
            onClose();
            shell.go('/store');
          }
        },
        { id: 'boosts', label: 'Server Boost', content: () => <Boosts /> },
        { id: 'subscriptions', label: 'Subscriptions', content: () => <Billing /> },
        { id: 'appearance', label: 'Appearance', group: 'App Settings', content: () => <Appearance /> },
        { id: 'voice', label: 'Voice & Video', content: () => <Voice /> },
        { id: 'notifications', label: 'Notifications', content: () => <Notifications /> },
        { id: 'advanced', label: 'Advanced', content: () => <Advanced /> },
        {
          id: 'logout',
          label: 'Log Out',
          group: '',
          danger: true,
          run: () =>
            shell.open({
              kind: 'confirm',
              title: 'Log Out',
              text: 'Are you sure you want to logout?',
              action: 'Log Out',
              danger: true,
              run: () => {
                signOut(SERVICE);
                shell.go('/login', { replace: true });
              }
            })
        }
      ]}
    />
  );
}

function Account(): React.JSX.Element | null {
  const shell = useShell();
  const login = useAccount(SERVICE);
  const [editing, setEditing] = useState<'displayName' | 'username' | 'password' | null>(null);
  const [shown, setShown] = useState(false);
  if (!login) return null;
  const others = accountsOf(SERVICE).filter(({ id }) => id !== login.id);
  const email = login.email ?? '';
  const row = (label: string, value: React.ReactNode, action?: React.ReactNode): React.JSX.Element => (
    <div className='flex items-center gap-3 py-2.5'>
      <div className='min-w-0 flex-1'>
        <div className='text-[14px] font-medium text-(--d-strong)'>{label}</div>
        <div className='truncate text-[16px]'>{value}</div>
      </div>
      {action}
    </div>
  );
  return (
    <div className='max-w-[660px]'>
      <div className='overflow-hidden rounded-lg border border-(--d-line) bg-(--d-high)'>
        <div className='h-[100px] bg-[#5865f2]' />
        <div className='flex items-end gap-4 px-4'>
          <span className='-mt-6 rounded-full border-[6px] border-(--d-high)'>
            <UserAvatar id={login.id} size={80} status />
          </span>
          <span className='flex-1 truncate pb-3 text-[20px] font-bold text-(--d-strong)'>
            {login.displayName}
          </span>
          <Button
            className='mb-3'
            size='sm'
            onClick={() => shell.open({ kind: 'user-settings', tab: 'profile' })}
          >
            Edit User Profile
          </Button>
        </div>
        <div className='m-4 rounded-lg bg-(--d-lower) px-4 py-2'>
          {row('Display Name', login.displayName, <Edit onClick={() => setEditing('displayName')} />)}
          {row('Username', login.username, <Edit onClick={() => setEditing('username')} />)}
          {row(
            'Email',
            <>
              {shown ? email : email.replace(/^[^@]+/, (name) => '*'.repeat(name.length))}{' '}
              <button
                type='button'
                className='text-[14px] text-(--d-link) hover:underline'
                onClick={() => setShown(!shown)}
              >
                {shown ? 'Hide' : 'Reveal'}
              </button>
            </>
          )}
        </div>
      </div>
      <h3 className='mt-8 text-[16px] font-semibold text-(--d-strong)'>Password and Authentication</h3>
      {login.via === 'google' ? (
        <p className='mt-2 text-[14px] text-(--d-subtle)'>
          You sign in with Google. There is no Discord password.
        </p>
      ) : (
        <Button className='mt-3' onClick={() => setEditing('password')}>
          Change Password
        </Button>
      )}
      <SettingRow
        className='mt-3'
        title='Codes by email'
        text='Ask for a code from your email when you sign in with a password.'
      >
        <Toggle
          label='Codes by email'
          on={login.twoFactor}
          disabled={login.via === 'google'}
          onChange={(twoFactor) => updateAccount(login.id, { twoFactor })}
        />
      </SettingRow>
      {others.length > 0 && (
        <>
          <h3 className='mt-6 text-[16px] font-semibold text-(--d-strong)'>Switch Accounts</h3>
          {others.map((other) => (
            <div key={other.id} className='flex h-14 items-center gap-3 border-b border-(--d-line-muted)'>
              <UserAvatar id={other.id} size={32} />
              <span className='flex-1 truncate'>{other.username}</span>
              <Button
                look='plain'
                size='sm'
                onClick={() => {
                  switchAccount(other.id);
                  shell.open(null);
                  shell.go('/channels/@me', { replace: true });
                }}
              >
                Switch
              </Button>
            </div>
          ))}
        </>
      )}
      {editing === 'password' ? (
        <ChangePassword onClose={() => setEditing(null)} />
      ) : (
        editing && <EditName field={editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
const Edit = ({ onClick }: { onClick: () => void }): React.JSX.Element => (
  <Button look='plain' size='sm' onClick={onClick}>
    Edit
  </Button>
);

function EditName({
  field,
  onClose
}: {
  field: 'displayName' | 'username';
  onClose: () => void;
}): React.JSX.Element {
  const login = useAccount(SERVICE);
  const [value, setValue] = useState(login?.[field] ?? '');
  const [error, setError] = useState<string | null>(null);
  const title = field === 'username' ? 'Change your username' : 'Change your display name';
  const save = (): void => {
    if (!login) return;
    const next = value.trim();
    if (field === 'username' && !/^(?!.*\.\.)[a-z0-9._]{2,32}$/.test(next))
      return setError(
        'Please only use numbers, letters, underscores _, or periods. Between 2 and 32 characters.'
      );
    if (field === 'username' && accountsOf(SERVICE).some((a) => a.id !== login.id && a.username === next))
      return setError('Username is unavailable.');
    if (!next) return setError('This field is required.');
    updateAccount(login.id, { [field]: next });
    onClose();
  };
  return (
    <Modal open onClose={onClose} label={title} className='w-[440px]'>
      <ModalHeader title={title} />
      <div className='px-6'>
        <Field
          label={field === 'username' ? 'Username' : 'Display Name'}
          autoFocus
          maxLength={32}
          value={value}
          error={error}
          onChange={(event) => (
            setValue(field === 'username' ? event.target.value.toLowerCase() : event.target.value),
            setError(null)
          )}
          onKeyDown={(event) => event.key === 'Enter' && save()}
        />
      </div>
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={save}>Done</Button>
      </ModalFooter>
    </Modal>
  );
}
function ChangePassword({ onClose }: { onClose: () => void }): React.JSX.Element {
  const shell = useShell();
  const login = useAccount(SERVICE);
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<{ old?: string; next?: string }>({});
  const save = async (): Promise<void> => {
    if (!login) return;
    if (next.length < 8) return setErrors({ next: 'Must be 8 or more in length.' });
    if (login.passwordHash && !(await signIn(SERVICE, login.username ?? login.email ?? '', old)).ok)
      return setErrors({ old: 'Password does not match.' });
    updateAccount(login.id, { passwordHash: await hashPassword(next, login.id) });
    shell.toast('Password changed');
    onClose();
  };
  const note = "Simulated sign-in. Don't use a real password.";
  return (
    <Modal open onClose={onClose} label='Update your password' className='w-[440px]'>
      <ModalHeader title='Update your password' text='Enter your current password and a new password.' />
      <div className='space-y-4 px-6'>
        <Field
          label='Current Password'
          type='password'
          autoFocus
          value={old}
          error={errors.old}
          hint={note}
          onChange={(event) => (setOld(event.target.value), setErrors({}))}
        />
        <Field
          label='New Password'
          type='password'
          value={next}
          error={errors.next}
          hint={note}
          onChange={(event) => (setNext(event.target.value), setErrors({}))}
        />
      </div>
      <ModalFooter>
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => void save()}>Done</Button>
      </ModalFooter>
    </Modal>
  );
}

function Profile(): React.JSX.Element | null {
  const shell = useShell();
  const mine = useMe();
  const login = useAccount(SERVICE);
  const saved = {
    name: login?.displayName ?? '',
    pronouns: mine.pronouns,
    bio: mine.bio,
    accent: mine.accent ?? '#5865f2',
    avatar: login?.avatarUrl,
    banner: mine.bannerUrl
  };
  const [draft, setDraft] = useState(saved);
  const avatar = useMediaUrl(draft.avatar);
  const banner = useMediaUrl(draft.banner);
  if (!login) return null;
  const nitro = mine.nitro.tier === 'nitro';
  const pick = (key: 'avatar' | 'banner'): void =>
    void pickFiles({
      accept: 'image/*',
      title: key === 'avatar' ? 'Choose an avatar' : 'Choose a banner'
    }).then(([file]) => file && setDraft({ ...draft, [key]: file.url }));
  return (
    <div className='flex flex-wrap gap-8'>
      <div className='min-w-[260px] flex-1 space-y-5'>
        <Field
          label='Display Name'
          maxLength={32}
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
        <Field
          label='Pronouns'
          maxLength={40}
          placeholder='Add your pronouns'
          value={draft.pronouns}
          onChange={(event) => setDraft({ ...draft, pronouns: event.target.value })}
        />
        <div>
          <div className='mb-2 font-medium text-(--d-strong)'>Avatar</div>
          <div className='flex gap-2'>
            <Button size='sm' onClick={() => pick('avatar')}>
              Change Avatar
            </Button>
            {draft.avatar && (
              <Button look='link' size='sm' onClick={() => setDraft({ ...draft, avatar: undefined })}>
                Remove Avatar
              </Button>
            )}
          </div>
        </div>
        <div>
          <div className='mb-2 font-medium text-(--d-strong)'>
            Profile Banner{' '}
            {!nitro && <span className='text-[14px] font-normal text-(--d-muted)'>· with Nitro</span>}
          </div>
          <div className='flex gap-2'>
            <Button
              look={nitro ? 'brand' : 'plain'}
              size='sm'
              onClick={() => {
                if (nitro) return pick('banner');
                shell.open(null);
                shell.go('/store');
              }}
            >
              {nitro ? 'Change Banner' : 'Unlock with Nitro'}
            </Button>
            {draft.banner && (
              <Button look='link' size='sm' onClick={() => setDraft({ ...draft, banner: undefined })}>
                Remove Banner
              </Button>
            )}
          </div>
        </div>
        <label className='flex items-center gap-3 font-medium text-(--d-strong)'>
          Banner Colour
          <input
            type='color'
            className='h-9 w-16 cursor-pointer rounded-lg border border-(--d-line) bg-transparent'
            value={draft.accent}
            onChange={(event) => setDraft({ ...draft, accent: event.target.value })}
          />
        </label>
        <Area
          label='About Me'
          rows={4}
          maxLength={190}
          placeholder='You can use markdown and links if you’d like.'
          value={draft.bio}
          onChange={(event) => setDraft({ ...draft, bio: event.target.value })}
        />
        <SaveBar
          dirty={JSON.stringify(draft) !== JSON.stringify(saved) && !!draft.name.trim()}
          onReset={() => setDraft(saved)}
          onSave={() => {
            updateAccount(login.id, { displayName: draft.name.trim(), avatarUrl: draft.avatar });
            setMe(
              (m) =>
                void Object.assign(m, {
                  pronouns: draft.pronouns.trim(),
                  bio: draft.bio.trim(),
                  accent: draft.accent,
                  bannerUrl: draft.banner
                })
            );
          }}
        />
      </div>
      <div className='w-[300px]'>
        <div className='mb-2 font-medium text-(--d-strong)'>Preview</div>
        <div className='overflow-hidden rounded-lg border border-(--d-line) bg-(--d-high)'>
          <div
            className='h-[105px] bg-cover bg-center'
            style={{ backgroundColor: draft.accent, backgroundImage: banner ? `url(${banner})` : undefined }}
          />
          <div className='relative px-4 pt-14 pb-4'>
            <span
              className='absolute -top-[46px] left-4 grid size-[92px] place-items-center overflow-hidden rounded-full border-[6px] border-(--d-high)'
              style={{ background: draft.accent }}
            >
              {avatar ? (
                <img src={avatar} alt='' className='size-full object-cover' />
              ) : (
                <BrandLogo brand='discord' mono size={46} className='text-white' />
              )}
            </span>
            <div className='text-[20px] font-bold text-(--d-strong)'>{draft.name || login.username}</div>
            <div className='text-[14px]'>
              {login.username}
              {draft.pronouns && ` · ${draft.pronouns}`}
            </div>
            {draft.bio && <p className='mt-3 text-[14px] leading-[18px] whitespace-pre-wrap'>{draft.bio}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function Privacy(): React.JSX.Element {
  const { allowDms } = useMe();
  return (
    <div className='max-w-[640px]'>
      <SettingRow
        title='Allow direct messages from server members'
        text='When this is off, only friends can write to you.'
      >
        <Toggle
          label='Allow direct messages'
          on={allowDms}
          onChange={(on) => setMe((m) => void (m.allowDms = on))}
        />
      </SettingRow>
    </div>
  );
}

function Boosts(): React.JSX.Element {
  const { boosts } = useMe();
  const servers = guilds.use((s) => ({ all: s.servers })).all;
  return (
    <div className='max-w-[640px]'>
      <p className='text-[15px] text-(--d-subtle)'>
        {freeBoosts()
          ? `${freeBoosts()} Boost${freeBoosts() === 1 ? ' is' : 's are'} waiting to be used. Open a server's menu and choose Server Boost.`
          : 'Boosts unlock emoji slots, bigger uploads and a banner for a whole server.'}
      </p>
      {boosts.map((boost) => (
        <div
          key={boost.id}
          className='mt-2 flex h-12 items-center justify-between rounded-lg border border-(--d-line) px-4'
        >
          <span className='font-medium text-(--d-strong)'>
            {boost.serverId ? (servers[boost.serverId]?.name ?? 'A server you left') : 'Not used yet'}
          </span>
          <span className='text-[14px] text-(--d-muted)'>
            {boost.subscriptionId ? 'Paid monthly' : 'Included with Nitro'}
          </span>
        </div>
      ))}
      {!boosts.length && <Empty title="You don't have any Boosts" />}
    </div>
  );
}

function Billing(): React.JSX.Element {
  const shell = useShell();
  const all = money.use((s) => ({ all: s.subscriptions })).all;
  const list = Object.values(all).filter(
    ({ merchant, ref }) => merchant === 'Discord' && ref?.endsWith(myId())
  );
  return (
    <div className='max-w-[640px]'>
      {list.map((sub) => (
        <div
          key={sub.id}
          className='mb-2 flex items-center justify-between rounded-lg border border-(--d-line) bg-(--d-high) px-4 py-3'
        >
          <span>
            <span className='block font-semibold text-(--d-strong)'>{sub.plan}</span>
            <span className='block text-[14px] text-(--d-subtle)'>
              {sub.status === 'canceled'
                ? 'Cancelled'
                : sub.status === 'past_due'
                  ? 'Payment failed, we will try again'
                  : `Renews ${new Date(sub.nextAt).toLocaleDateString('en-US', { dateStyle: 'medium' })}`}
            </span>
          </span>
          <span className='font-medium'>
            {usd(sub.amountCents)} / {sub.interval}
          </span>
        </div>
      ))}
      {!list.length && (
        <Empty title='No subscriptions' text='Nitro and Boosts you pay for appear here.'>
          <Button
            onClick={() => {
              shell.open(null);
              shell.go('/store');
            }}
          >
            See Nitro
          </Button>
        </Empty>
      )}
    </div>
  );
}

const THEME_NAMES: { value: Me['theme']; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'ash', label: 'Ash' },
  { value: 'dark', label: 'Dark' },
  { value: 'onyx', label: 'Onyx' },
  { value: 'device', label: 'Sync with device' }
];
function Appearance(): React.JSX.Element {
  const mine = useMe();
  return (
    <div className='max-w-[640px]'>
      <h3 className='mb-3 font-medium text-(--d-strong)'>Theme</h3>
      <div role='radiogroup' aria-label='Theme' className='flex flex-wrap gap-3'>
        {THEME_NAMES.map(({ value, label }) => (
          <button
            key={value}
            type='button'
            role='radio'
            aria-checked={mine.theme === value}
            className='w-[76px] text-center text-[13px] leading-4'
            onClick={() => setMe((m) => void (m.theme = value))}
          >
            <span
              className='mx-auto mb-1.5 block size-[60px] rounded-full border'
              style={{
                background:
                  value === 'device'
                    ? 'linear-gradient(135deg,#fbfbfb 50%,#1a1a1e 50%)'
                    : (THEMES[value] as Record<string, string>)['--d-lower'],
                borderColor: mine.theme === value ? '#5865f2' : 'var(--d-line-strong)',
                boxShadow: mine.theme === value ? '0 0 0 2px #5865f2' : undefined
              }}
            />
            {label}
          </button>
        ))}
      </div>
      <h3 className='mt-8 mb-3 font-medium text-(--d-strong)'>Message display</h3>
      <Choices<Me['density']>
        label='Message display'
        value={mine.density}
        options={[
          { value: 'cozy', label: 'Default', text: 'Modern, beautiful, and easy on your eyes.' },
          { value: 'compact', label: 'Compact', text: 'Fit more messages on screen at one time.' }
        ]}
        onChange={(density) => setMe((m) => void (m.density = density))}
      />
    </div>
  );
}

function Voice(): React.JSX.Element {
  const { quietVoice } = useMe();
  const { microphone } = voiceSettings.use();
  return (
    <div className='max-w-[640px]'>
      <p className='text-[15px] text-(--d-subtle)'>
        In voice channels and calls you just talk, and everybody answers with a voice of their own. What they
        say is written down as live captions, too.
      </p>
      <SettingRow title='Voices' text='Hear people talk. Off: you only read the captions.'>
        <Toggle
          label='Voices'
          on={!quietVoice && canSpeak()}
          disabled={!canSpeak()}
          onChange={(on) => {
            setMe((m) => void (m.quietVoice = !on));
            if (!on) hush();
          }}
        />
      </SettingRow>
      <SettingRow title='Microphone' text={`${whereItGoes()} Off: you type what you want to say.`}>
        <Toggle
          label='Microphone'
          on={microphone && canListen()}
          disabled={!canListen()}
          onChange={(on) => (on ? retryEar() : switchEarOff())}
        />
      </SettingRow>
    </div>
  );
}

function Notifications(): React.JSX.Element {
  const mine = useMe();
  return (
    <div className='max-w-[640px]'>
      <SettingRow title='Do Not Disturb' text='No notifications at all. Shows as your status, too.'>
        <Toggle
          label='Do Not Disturb'
          on={mine.status === 'dnd'}
          onChange={(on) => setMe((m) => void (m.status = on ? 'dnd' : 'online'))}
        />
      </SettingRow>
      <SettingRow title='Direct messages' text='Notify about every direct message.'>
        <Toggle
          label='Direct messages'
          on={mine.notify['@me']?.level !== 'nothing'}
          onChange={(on) =>
            setMe((m) => void (m.notify['@me'] = { ...m.notify['@me'], level: on ? undefined : 'nothing' }))
          }
        />
      </SettingRow>
      <p className='text-[14px] text-(--d-muted)'>
        Every server has its own notification settings in its menu.
      </p>
    </div>
  );
}

function Advanced(): React.JSX.Element {
  const shell = useShell();
  const { developer } = useMe();
  return (
    <div className='max-w-[640px]'>
      <SettingRow title='Developer Mode' text='Adds "Copy Message ID" to the menu of messages.'>
        <Toggle
          label='Developer Mode'
          on={developer}
          onChange={(on) => setMe((m) => void (m.developer = on))}
        />
      </SettingRow>
      {developer && (
        <Button
          look='plain'
          size='sm'
          onClick={() => void copyText(myId()).then(() => shell.toast('User ID copied'))}
        >
          Copy User ID
        </Button>
      )}
    </div>
  );
}
