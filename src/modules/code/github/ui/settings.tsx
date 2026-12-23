import { useState } from 'react';
import cn from 'clsx';
import { DAY, clock } from '@/kernel/clock';
import { hashPassword, setPassword, signOut, updateAccount } from '@/world/accounts';
import { fullDate } from '@/ui/format';
import { pickFile } from '@/ui/file-picker';
import { vfsUrl } from '@/ui/media-url';
import { toast } from '@/os/api';
import { asPerson, identicon, passwordProblem, SERVICE, useMe } from '../engine/account';
import { github } from '../engine/state';
import { createToken, deleteToken, isExpired, regenerateToken } from '../engine/tokens';
import { A, usePage } from './context';
import { Icon } from './icon';
import { areaClass, Button, Check, Copy, Face, Field, Flash, inputClass, Modal, Pill, When } from './kit';
import { useChosenInView } from './use';
import type { TokenScope } from '../engine/types';
import type { IconName } from './icon';
import type { About } from './profile';

const SECTIONS: { id: string; icon: IconName; label: string }[] = [
  { id: 'profile', icon: 'person', label: 'Public profile' },
  { id: 'appearance', icon: 'sun', label: 'Appearance' },
  { id: 'security', icon: 'shield-lock', label: 'Password and authentication' },
  { id: 'tokens', icon: 'key', label: 'Personal access tokens' }
];

export function SettingsScreen({ section, rest }: { section: string; rest: string[] }): React.JSX.Element {
  const account = useMe();
  const shown = SECTIONS.some(({ id }) => id === section) ? section : 'profile';
  const row = useChosenInView<HTMLElement>(shown);
  return (
    <div className='mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 py-6 @3xl:flex-row @3xl:px-8'>
      <aside className='shrink-0 @3xl:w-64'>
        <div className='mb-4 flex items-center gap-3 text-sm'>
          <Face person={asPerson(account)} size={48} />
          <span className='min-w-0'>
            <b className='block truncate text-base font-semibold'>
              {account?.displayName} ({account?.username})
            </b>
            <span className='text-(--c-fg2)'>Your personal account</span>
          </span>
        </div>
        <nav
          ref={row}
          aria-label='Settings'
          className='no-scrollbar relative flex gap-1 overflow-x-auto @3xl:flex-col'
        >
          {SECTIONS.map(({ id, icon, label }) => (
            <A
              key={id}
              to={`/settings/${id}`}
              aria-current={id === shown ? 'page' : undefined}
              className={cn(
                'flex h-8 shrink-0 items-center gap-2 rounded-md px-3 text-sm hover:bg-(--c-hover)',
                id === shown && 'bg-(--c-hover) font-semibold'
              )}
            >
              <Icon name={icon} className='text-(--c-fg2)' /> {label}
            </A>
          ))}
        </nav>
      </aside>
      <main className='min-w-0 flex-1'>
        {shown === 'profile' && <Profile />}
        {shown === 'appearance' && <Appearance />}
        {shown === 'security' && <Security />}
        {shown === 'tokens' && (rest[0] === 'new' ? <NewToken /> : <Tokens />)}
      </main>
    </div>
  );
}

const Heading = ({ children, action }: { children: string; action?: React.ReactNode }): React.JSX.Element => (
  <div className='mb-4 flex items-center justify-between gap-2 border-b border-(--c-line-soft) pb-2'>
    <h2 className='text-2xl'>{children}</h2>
    {action}
  </div>
);

function Profile(): React.JSX.Element | null {
  const account = useMe();
  const [name, setName] = useState(account?.displayName ?? '');
  const [about, setAbout] = useState<About>((account?.data?.about ?? {}) as About);
  if (!account) return null;
  const picture = async (): Promise<void> => {
    const file = await pickFile({ accept: 'image/*' });
    if (file) updateAccount(account.id, { avatarUrl: vfsUrl(file.volume, file.path) });
  };
  const field = (key: keyof About, label: string): React.JSX.Element => (
    <Field
      label={label}
      value={about[key] ?? ''}
      onChange={(e) => setAbout({ ...about, [key]: e.target.value })}
    />
  );
  return (
    <section>
      <Heading>Public profile</Heading>
      <div className='flex flex-col-reverse gap-8 @4xl:flex-row'>
        <form
          className='grid min-w-0 flex-1 gap-4'
          onSubmit={(e) => {
            e.preventDefault();
            updateAccount(account.id, {
              displayName: name.trim() || account.username,
              data: { ...account.data, about }
            });
            toast('Profile updated successfully');
          }}
        >
          <Field
            label='Name'
            value={name}
            hint='Your name appears around GitHub where you contribute or are mentioned.'
            onChange={(e) => setName(e.target.value)}
          />
          <Field label='Bio'>
            {(id) => (
              <textarea
                id={id}
                rows={3}
                maxLength={160}
                value={about.bio ?? ''}
                placeholder='Tell us a little bit about yourself'
                onChange={(e) => setAbout({ ...about, bio: e.target.value })}
                className={areaClass}
              />
            )}
          </Field>
          {field('website', 'URL')}
          {field('company', 'Company')}
          {field('location', 'Location')}
          <div>
            <Button type='submit' look='primary'>
              Update profile
            </Button>
          </div>
        </form>
        <div className='shrink-0'>
          <p className='mb-2 text-sm font-semibold'>Profile picture</p>
          <Face person={asPerson(account)} size={200} />
          <div className='mt-3 flex gap-2'>
            <Button size='sm' icon='pencil' onClick={() => void picture()}>
              Upload a photo…
            </Button>
            <Button
              size='sm'
              onClick={() => updateAccount(account.id, { avatarUrl: identicon(account.username) })}
            >
              Remove photo
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

function Appearance(): React.JSX.Element {
  const { appearance } = github.use((s) => ({ appearance: s.appearance }));
  const themes = [
    { id: 'device', label: 'Sync with system', hint: 'GitHub theme will match your phone’s settings' },
    { id: 'light', label: 'Light default', hint: 'Always light' },
    { id: 'dark', label: 'Dark default', hint: 'Always dark' }
  ] as const;
  return (
    <section>
      <Heading>Theme preferences</Heading>
      <p className='mb-4 text-sm text-(--c-fg2)'>
        Choose how GitHub looks to you. Select a single theme, or sync with your system.
      </p>
      <div className='grid gap-4 @2xl:grid-cols-3'>
        {themes.map(({ id, label, hint }) => (
          <button
            key={id}
            type='button'
            role='radio'
            aria-checked={appearance === id}
            onClick={() => github.set((s) => void (s.appearance = id))}
            className={cn(
              'cursor-pointer overflow-hidden rounded-md border text-left',
              appearance === id ? 'border-(--c-link) ring-1 ring-(--c-link)' : 'border-(--c-line)'
            )}
          >
            <span aria-hidden className='flex h-24'>
              {(id === 'device' ? ['light', 'dark'] : [id]).map((one) => (
                <span key={one} className={cn('flex-1 p-3', one === 'dark' ? 'bg-[#0d1117]' : 'bg-white')}>
                  <span
                    className={cn('block h-2 w-10 rounded', one === 'dark' ? 'bg-[#3d444d]' : 'bg-[#d1d9e0]')}
                  />
                  <span className='mt-3 block h-2 w-14 rounded bg-[#238636]' />
                  <span
                    className={cn(
                      'mt-3 block h-2 w-full rounded',
                      one === 'dark' ? 'bg-[#212830]' : 'bg-[#eff2f5]'
                    )}
                  />
                </span>
              ))}
            </span>
            <span className='block border-t border-(--c-line-soft) p-3 text-sm'>
              <b className='block font-semibold'>{label}</b>
              <span className='text-xs text-(--c-fg2)'>{hint}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function Security(): React.JSX.Element | null {
  const account = useMe();
  const { navigate } = usePage();
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  if (!account) return null;
  const save = async (): Promise<void> => {
    const problem = passwordProblem(next);
    if (account.passwordHash && (await hashPassword(old, account.id)) !== account.passwordHash)
      return setError('Old password isn’t valid.');
    if (problem) return setError(problem);
    if (next !== again) return setError('Password confirmation doesn’t match the password.');
    await setPassword(account.id, next);
    setOld('');
    setNext('');
    setAgain('');
    setError('');
    toast('Password changed');
  };
  return (
    <section>
      <Heading>Change password</Heading>
      <form
        className='grid max-w-md gap-4'
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {error && (
          <Flash tone='danger' icon='alert'>
            {error}
          </Flash>
        )}
        <Field
          label='Old password'
          type='password'
          autoComplete='off'
          value={old}
          onChange={(e) => setOld(e.target.value)}
        />
        <Field
          label='New password'
          type='password'
          autoComplete='off'
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
        <Field
          label='Confirm new password'
          type='password'
          autoComplete='off'
          value={again}
          onChange={(e) => setAgain(e.target.value)}
        />
        <p className='text-xs text-(--c-fg2)'>Simulated sign-in. Don’t use a real password.</p>
        <div className='flex flex-wrap items-center gap-3'>
          <Button type='submit' disabled={!next}>
            Update password
          </Button>
          <A to='/password_reset' className='text-sm text-(--c-link) hover:underline'>
            I forgot my password
          </A>
        </div>
      </form>
      <div className='mt-10'>
        <Heading>Sessions</Heading>
        <div className='flex flex-wrap items-center gap-3 rounded-md border border-(--c-line) p-4 text-sm'>
          <Icon name='device-desktop' size={24} className='text-(--c-fg2)' />
          <span className='min-w-0 flex-1'>
            <b className='font-semibold'>This phone</b>
            <span className='block text-xs text-(--c-fg2)'>Your current session · {account.email}</span>
          </span>
          <Button
            look='danger'
            size='sm'
            onClick={() => {
              signOut(SERVICE);
              navigate('/');
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
    </section>
  );
}

/** Between making it and leaving the page is the only time a token is shown. */
let justMade: string | null = null;

function Tokens(): React.JSX.Element {
  const account = useMe();
  const { navigate } = usePage();
  const { tokens } = github.use((s) => ({ tokens: s.tokens }));
  const [made, setMade] = useState(() => {
    const token = justMade;
    justMade = null;
    return token;
  });
  const [removing, setRemoving] = useState('');
  const mine = tokens.filter(({ owner }) => owner.toLowerCase() === account?.username.toLowerCase());
  return (
    <section>
      <Heading action={<Button onClick={() => navigate('/settings/tokens/new')}>Generate new token</Button>}>
        Personal access tokens (classic)
      </Heading>
      <p className='mb-4 text-sm text-(--c-fg2)'>
        Tokens you have generated that can be used instead of a password for Git over HTTPS.
      </p>
      {made && (
        <>
          <Flash icon='info' className='mb-4'>
            Make sure to copy your personal access token now. You won’t be able to see it again!
          </Flash>
          <div className='mb-4 flex items-center gap-2 rounded-md border border-[#4ac26b66] bg-(--c-diff-add) px-4 py-3'>
            <Icon name='check' className='text-(--c-open)' />
            <code className='min-w-0 flex-1 font-mono text-sm break-all'>{made}</code>
            <Copy text={made} label='Copy token' />
          </div>
        </>
      )}
      {mine.length ? (
        <ul className='rounded-md border border-(--c-line) text-sm'>
          {mine.map((token) => (
            <li
              key={token.id}
              className='flex flex-wrap items-center gap-3 border-t border-(--c-line-soft) p-4 first:border-t-0'
            >
              <span className='min-w-0 flex-1 basis-52'>
                <b className='font-semibold'>{token.note}</b>{' '}
                <span className='text-xs text-(--c-fg2)'>— {token.scopes.join(', ') || 'public access'}</span>
                <span className='mt-0.5 block text-xs text-(--c-fg2)'>
                  {isExpired(token) ? (
                    <span className='text-(--c-danger)'>Expired</span>
                  ) : token.expiresAt ? (
                    `Expires on ${fullDate(token.expiresAt)}`
                  ) : (
                    'This token has no expiration date.'
                  )}
                </span>
              </span>
              <span className='text-xs text-(--c-fg2)'>
                {token.lastUsedAt ? (
                  <>
                    Last used <When at={token.lastUsedAt} />
                  </>
                ) : (
                  'Never used'
                )}
              </span>
              <span className='flex gap-2'>
                <Button size='sm' onClick={() => setMade(regenerateToken(token.id))}>
                  Regenerate
                </Button>
                <Button size='sm' look='danger' onClick={() => setRemoving(token.id)}>
                  Delete
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className='rounded-md border border-(--c-line) p-8 text-center text-sm text-(--c-fg2)'>
          No personal access tokens created.
        </p>
      )}
      <Modal
        open={!!removing}
        onClose={() => setRemoving('')}
        title='Are you sure you want to delete this token?'
      >
        <Flash tone='warning' icon='alert'>
          Any applications or scripts using this token will no longer be able to access GitHub. You cannot
          undo this action.
        </Flash>
        <Button
          look='danger'
          className='mt-4 w-full'
          onClick={() => {
            deleteToken(removing);
            setRemoving('');
          }}
        >
          I understand, delete this token
        </Button>
      </Modal>
    </section>
  );
}

const SCOPES: { id: TokenScope; hint: string }[] = [
  { id: 'repo', hint: 'Full control of private repositories. Needed to push.' },
  { id: 'workflow', hint: 'Update GitHub Action workflows' },
  { id: 'gist', hint: 'Create gists' },
  { id: 'read:org', hint: 'Read org and team membership' },
  { id: 'delete_repo', hint: 'Delete repositories' }
];

function NewToken(): React.JSX.Element | null {
  const account = useMe();
  const { navigate } = usePage();
  const [note, setNote] = useState('');
  const [days, setDays] = useState('30');
  const [scopes, setScopes] = useState<TokenScope[]>([]);
  const [error, setError] = useState('');
  if (!account) return null;
  const make = (): void => {
    if (!note.trim()) return setError('Note can’t be blank');
    if (github.get().tokens.some((token) => token.note === note.trim() && token.owner === account.username))
      return setError('Note has already been taken');
    justMade = createToken({
      owner: account.username,
      note,
      scopes,
      expiresAt: days === 'none' ? undefined : clock.now() + Number(days) * DAY
    });
    navigate('/settings/tokens', { replace: true });
  };
  return (
    <section>
      <Heading>New personal access token (classic)</Heading>
      <form
        className='grid gap-5'
        onSubmit={(e) => {
          e.preventDefault();
          make();
        }}
      >
        <div className='max-w-md'>
          <Field
            label='Note'
            value={note}
            error={error}
            autoFocus
            hint='What’s this token for?'
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <Field label='Expiration'>
          {(id) => (
            <select
              id={id}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className={cn(inputClass, 'max-w-60')}
            >
              {['7', '30', '60', '90', '365'].map((n) => (
                <option key={n} value={n}>
                  {n} days
                </option>
              ))}
              <option value='none'>No expiration</option>
            </select>
          )}
        </Field>
        <fieldset>
          <legend className='text-sm font-semibold'>Select scopes</legend>
          <p className='mb-3 text-xs text-(--c-fg2)'>Scopes define the access for personal tokens.</p>
          <div className='grid gap-3 rounded-md border border-(--c-line) p-4'>
            {SCOPES.map(({ id, hint }) => (
              <Check
                key={id}
                checked={scopes.includes(id)}
                onChange={(on) => setScopes((old) => (on ? [...old, id] : old.filter((s) => s !== id)))}
                label={id}
                hint={hint}
              />
            ))}
          </div>
        </fieldset>
        {!scopes.includes('repo') && (
          <p className='flex items-center gap-2 text-sm text-(--c-fg2)'>
            <Pill>Note</Pill> Without the repo scope this token cannot push.
          </p>
        )}
        <div className='flex gap-2'>
          <Button type='submit' look='primary'>
            Generate token
          </Button>
          <Button onClick={() => navigate('/settings/tokens')}>Cancel</Button>
        </div>
      </form>
    </section>
  );
}
