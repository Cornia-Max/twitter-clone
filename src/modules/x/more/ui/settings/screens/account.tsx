import { useState } from 'react';
import { fullDate } from '@/ui/format';
import { openApp } from '@/os/api';
import {
  accountsOf,
  checkCode,
  hashPassword,
  sendCode,
  setPassword as storePassword,
  signOut,
  switchAccount,
  updateAccount,
  useAccount
} from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { usePlayer } from '@/world/player';
import { setHandle, suggestHandles, useMe, useMyAccounts } from '../../../../engine';
import {
  AvatarImage,
  FAKE_PASSWORD,
  Field,
  Icon,
  NameBadges,
  to,
  useActions,
  useLogOut,
  useNav,
  XButton
} from '../../../../ui';
import { deactivate, downloadArchive } from '../../../engine/privacy';
import { useMembership } from '../../../engine/premium';
import { LinkRow, Section } from '../../parts';

export const AccountHome = (): React.JSX.Element => (
  <>
    <LinkRow
      icon='user'
      title='Account information'
      text='See your account information like your phone number and email address.'
      path='/settings/account/information'
    />
    <LinkRow
      icon='lock'
      title='Change your password'
      text='Change your password at any time.'
      path='/settings/account/password'
    />
    <LinkRow
      icon='article'
      title='Download an archive of your data'
      text='Get insights into the type of information stored for your account.'
      path='/settings/account/archive'
    />
    <LinkRow
      icon='sad'
      title='Deactivate your account'
      text='Find out how you can deactivate your account.'
      path='/settings/account/deactivate'
    />
  </>
);

export function AccountInformation(): React.JSX.Element | null {
  const { navigate } = useNav();
  const me = useMe();
  const login = useAccount('x');
  const player = usePlayer();
  if (!me || !login) return null;
  const birthday = typeof login.data?.birthday === 'string' ? login.data.birthday : player?.birthday;
  const born = birthday?.split('-').map(Number);
  return (
    <>
      <Section>
        <LinkRow title='Username' value={`@${me.handle}`} path='/settings/account/username' />
        <LinkRow title='Phone' value={login.phone ?? 'Add'} path='/settings/account/phone' />
        <LinkRow title='Email' value={login.email ?? 'Add'} path='/settings/account/email' />
        <LinkRow
          title='Verified'
          value={me.verified === 'none' ? 'No. Learn more' : 'Yes'}
          onClick={() => navigate('/settings/premium')}
        />
        <LinkRow
          title='Protected posts'
          value={me.protected ? 'Yes' : 'No'}
          path='/settings/privacy_and_safety/audience'
        />
        <LinkRow
          title='Account status'
          value={me.suspended ? 'Suspended' : me.locked ? 'Locked' : 'Good standing'}
          path='/account/access'
        />
      </Section>
      <Section>
        <Fact label='Account creation' value={fullDate(me.joinedAt)} />
        {player && <Fact label='Country' value={player.home.country} />}
        {born?.length === 3 && (
          <Fact
            label='Birth date'
            value={new Date(born[0], born[1] - 1, born[2]).toLocaleDateString('en-US', { dateStyle: 'long' })}
          />
        )}
      </Section>
    </>
  );
}
const Fact = ({ label, value }: { label: string; value: string }): React.JSX.Element => (
  <div className='px-4 py-3'>
    <p>{label}</p>
    <p className='text-[13px] text-(--x-dim)'>{value}</p>
  </div>
);

export function Username(): React.JSX.Element | null {
  const { close } = useNav();
  const { toast } = useActions();
  const me = useMe();
  const [handle, setText] = useState(me?.handle ?? '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  if (!me) return null;
  const same = handle.trim().replace(/^@/, '') === me.handle;
  return (
    <form
      className='flex flex-col gap-4 p-4'
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void setHandle(handle)
          .catch(
            () =>
              ({ ok: false, message: 'X can’t be asked right now. Try again when you’re online.' }) as const
          )
          .then((result) => {
            setBusy(false);
            if (!result.ok) return setError(result.message);
            toast(`You’re @${handle.trim().replace(/^@/, '')} now.`);
            close();
          });
      }}
    >
      <Field
        label='Username'
        value={handle}
        onText={(text) => {
          setText(text.replace(/\s/g, ''));
          setError(undefined);
        }}
        autoCapitalize='none'
        autoComplete='off'
        error={error}
      />
      <div>
        <p className='mb-1 font-bold'>Suggestions</p>
        {suggestHandles(me.name, 4).map((option) => (
          <button
            key={option}
            type='button'
            className='mr-3 text-(--x-accent) hover:underline'
            onClick={() => setText(option)}
          >
            {option}
          </button>
        ))}
      </div>
      <p className='text-[13px] text-(--x-dim)'>
        Names that exist on the real X are taken here too. A review of your checkmark starts again when you
        change it.
      </p>
      <XButton type='submit' className='w-fit self-end' disabled={same || busy || !handle.trim()}>
        {busy ? 'Checking…' : 'Save'}
      </XButton>
    </form>
  );
}

function ContactForm({ kind }: { kind: 'phone' | 'email' }): React.JSX.Element | null {
  const { close } = useNav();
  const { toast } = useActions();
  const login = useAccount('x');
  const player = usePlayer();
  const mine = kind === 'phone' ? player?.phone : playerEmail()?.email;
  const [value, setValue] = useState(login?.[kind] ?? mine ?? '');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string>();
  if (!login) return null;
  const reaches =
    kind === 'phone'
      ? !!mine && value.replace(/\D/g, '').slice(-10) === mine.replace(/\D/g, '').slice(-10)
      : accountsOf('google').some(({ email }) => email?.toLowerCase() === value.trim().toLowerCase()) ||
        value.trim().toLowerCase() === mine?.toLowerCase();
  return (
    <form
      className='flex flex-col gap-4 p-4'
      onSubmit={(event) => {
        event.preventDefault();
        if (!sent) {
          if (!reaches)
            return setError(
              mine
                ? `We can’t reach you there. Yours in this world is ${mine}.`
                : `You have no ${kind === 'email' ? 'mailbox' : 'phone number'} yet.`
            );
          sendCode('x', { label: 'X', channel: kind === 'phone' ? 'sms' : 'email' });
          setError(undefined);
          return setSent(true);
        }
        const result = checkCode('x', code);
        if (result !== 'ok')
          return setError(result === 'wrong' ? 'That code is incorrect.' : 'This code has expired.');
        updateAccount(login.id, { [kind]: value.trim() });
        toast(kind === 'phone' ? 'Your phone number was updated.' : 'Your email was updated.');
        close();
      }}
    >
      <p>
        <span className='block text-[13px] text-(--x-dim)'>Current</span>
        {login[kind] ?? 'None'}
      </p>
      {sent ? (
        <Field
          label='Verification code'
          value={code}
          onText={(text) => setCode(text.replace(/\D/g, '').slice(0, 6))}
          inputMode='numeric'
          error={error}
          hint={`Sent to ${value}. It arrives in ${kind === 'phone' ? 'Messages' : 'Gmail'}.`}
        />
      ) : (
        <Field
          label={kind === 'phone' ? 'Phone number' : 'Email address'}
          type={kind === 'phone' ? 'tel' : 'email'}
          value={value}
          onText={setValue}
          error={error}
        />
      )}
      <XButton type='submit' className='w-fit self-end' disabled={sent ? code.length < 6 : !value.trim()}>
        {sent ? 'Verify' : 'Next'}
      </XButton>
    </form>
  );
}
export const Contact = {
  Phone: (): React.JSX.Element => <ContactForm kind='phone' />,
  Email: (): React.JSX.Element => <ContactForm kind='email' />
};

export function ChangePassword(): React.JSX.Element | null {
  const { toast } = useActions();
  const login = useAccount('x');
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string>();
  if (!login) return null;
  const save = async (): Promise<void> => {
    if (login.passwordHash && (await hashPassword(old, login.id)) !== login.passwordHash)
      return setError('The password you entered was incorrect.');
    if (next.length < 8) return setError('Your new password needs at least 8 characters.');
    if (next !== again) return setError('Passwords do not match.');
    await storePassword(login.id, next);
    setOld('');
    setNext('');
    setAgain('');
    setError(undefined);
    toast('Your password was changed.');
  };
  return (
    <form
      className='flex flex-col gap-4 p-4'
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {login.passwordHash ? (
        <Field
          label='Current password'
          type='password'
          autoComplete='current-password'
          value={old}
          onText={setOld}
        />
      ) : (
        <p className='text-(--x-dim)'>
          You sign in with Google and have no password yet. You can add one here.
        </p>
      )}
      <Field label='New password' type='password' autoComplete='new-password' value={next} onText={setNext} />
      <Field
        label='Confirm password'
        type='password'
        autoComplete='new-password'
        value={again}
        onText={setAgain}
      />
      {error && (
        <p role='alert' className='text-(--x-danger)'>
          {error}
        </p>
      )}
      <p className='text-[13px] text-(--x-dim)'>{FAKE_PASSWORD}</p>
      <XButton
        type='submit'
        className='w-fit self-end'
        disabled={!next || !again || (!!login.passwordHash && !old)}
      >
        Save
      </XButton>
    </form>
  );
}

export function Archive(): React.JSX.Element {
  const { toast } = useActions();
  const [path, setPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className='flex flex-col gap-4 p-4'>
      <p>
        Your archive holds your profile, posts, followers, blocked and muted accounts, and messages. It is
        saved to the Downloads of your phone and never leaves your browser.
      </p>
      <XButton
        className='w-fit'
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void downloadArchive()
            .then((saved) => {
              setPath(saved);
              toast('Your archive is ready.');
            })
            .catch(() => toast('Your archive couldn’t be saved. Free some space and try again.'))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? 'Collecting…' : 'Request archive'}
      </XButton>
      {path && (
        <button
          type='button'
          className='w-fit text-(--x-accent) hover:underline'
          onClick={() => openApp('files')}
        >
          {path.split('/').pop()}
        </button>
      )}
    </div>
  );
}

export function Deactivate(): React.JSX.Element | null {
  const { navigate } = useNav();
  const { confirm } = useActions();
  const me = useMe();
  const login = useAccount('x');
  const membership = useMembership();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  if (!me || !login) return null;
  return (
    <>
      <div className='flex items-center gap-3 border-b border-(--x-line) p-4'>
        <AvatarImage account={me} size={48} />
        <span>
          <span className='flex items-center gap-0.5 font-bold'>
            {me.name} <NameBadges account={me} />
          </span>
          <span className='text-(--x-dim)'>@{me.handle}</span>
        </span>
      </div>
      <Section title='This will deactivate your account'>
        <p className='px-4 pb-3 text-[14px] leading-5 text-(--x-dim)'>
          You’re about to start the process of deactivating your X account. Your display name, @username, and
          public profile will no longer be viewable on X.
        </p>
      </Section>
      <Section title='What else you should know'>
        <p className='px-4 pb-3 text-[14px] leading-5 text-(--x-dim)'>
          You can restore your account if it was accidentally or wrongfully deactivated for up to 30 days
          after deactivation. Log in again to do that. After 30 days your posts are deleted for good.
          {membership && !membership.until && ' Your Premium subscription is canceled too.'}
        </p>
      </Section>
      <form
        className='flex flex-col gap-4 p-4'
        onSubmit={(event) => {
          event.preventDefault();
          void (async () => {
            if (login.passwordHash && (await hashPassword(password, login.id)) !== login.passwordHash)
              return setError('The password you entered was incorrect.');
            confirm({
              title: `Deactivate @${me.handle}?`,
              text: 'Your account disappears from X now. You have 30 days to change your mind.',
              confirm: 'Deactivate',
              danger: true,
              run: () => {
                deactivate();
                navigate('/', { replace: true });
              }
            });
          })();
        }}
      >
        {login.passwordHash && (
          <Field
            label='Password'
            type='password'
            autoComplete='current-password'
            value={password}
            onText={setPassword}
            error={error}
          />
        )}
        <XButton type='submit' look='outline-danger' size='lg' disabled={!!login.passwordHash && !password}>
          Deactivate
        </XButton>
      </form>
    </>
  );
}

/** The logins on this phone. */
export function Sessions(): React.JSX.Element {
  const { navigate } = useNav();
  const accounts = useMyAccounts();
  const current = useMe();
  const logOut = useLogOut();
  return (
    <>
      <Section title='Accounts on this phone'>
        {accounts.map((account) => (
          <button
            key={account.id}
            type='button'
            className='flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-(--x-hover)'
            onClick={() => switchAccount(account.id)}
          >
            <AvatarImage account={account} />
            <span className='min-w-0 flex-1'>
              <span className='flex items-center gap-0.5 font-bold'>
                <span className='truncate'>{account.name}</span> <NameBadges account={account} />
              </span>
              <span className='block truncate text-(--x-dim)'>
                @{account.handle}
                {account.deactivatedAt ? ' · deactivated' : ''}
              </span>
            </span>
            {account.id === current?.id && (
              <Icon name='check' className='text-(--x-accent)' aria-label='In use' />
            )}
          </button>
        ))}
      </Section>
      <LinkRow icon='plus' title='Create a new account' path={to.signup} />
      <LinkRow icon='user' title='Add an existing account' path={to.login} />
      <LinkRow icon='close' danger title={`Log out @${current?.handle ?? ''}`} onClick={logOut} />
      {accounts.length > 1 && (
        <LinkRow
          icon='close'
          danger
          title='Log out of all accounts'
          onClick={() => {
            signOut('x');
            navigate('/', { replace: true });
          }}
        />
      )}
    </>
  );
}
