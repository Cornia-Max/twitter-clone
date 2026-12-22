import { useState } from 'react';
import { clock, SECOND, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { setPassword, signOut, updateAccount, useAccount } from '@/world/accounts';
import { linkedin } from '../../engine/state';
import { SERVICE } from './auth';
import { Block, Button, Field, Select, Sheet, Small, SubBar, useNav } from './kit';

/** Settings & Privacy: what has an effect here. */
export function SettingsPage(): React.JSX.Element {
  const { navigate } = useNav();
  const account = useAccount(SERVICE);
  const settings = linkedin.use((s) => s.settings);
  const premium = linkedin.use((s) => s.premium);
  const [password, setSecret] = useState<string>();
  const [closing, setClosing] = useState(false);
  const change = (patch: Partial<typeof settings>): void =>
    linkedin.set((s) => void Object.assign(s.settings, patch));
  const row =
    'flex items-center justify-between gap-4 border-t border-(--li-line) py-3 text-[14px] leading-5 first:border-0';
  return (
    <div className='flex h-full flex-col'>
      <SubBar title='Settings' />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[780px] space-y-2 pb-8 @3xl:px-4 @3xl:py-6'>
          <Block title='Account preferences'>
            <div className={row}>
              <span>Dark mode</span>
              <Select
                label=''
                aria-label='Dark mode'
                boxClass='w-44'
                value={settings.theme}
                onChange={({ target }) => change({ theme: target.value as typeof settings.theme })}
              >
                <option value='device'>Device settings</option>
                <option value='dark'>Always on</option>
                <option value='light'>Always off</option>
              </Select>
            </div>
            <div className={row}>
              <span>Premium</span>
              <Button look='link' onClick={() => navigate('/premium')}>
                {premium ? 'Manage subscription' : 'Explore plans'}
              </Button>
            </div>
          </Block>
          <Block title='Sign in & security'>
            <p className={row}>
              <span>Email address</span>
              <span className='truncate text-(--li-soft)'>{account?.email ?? 'None'}</span>
            </p>
            <div className={row}>
              <span>{account?.passwordHash ? 'Change password' : 'Set a password'}</span>
              <Button look='link' onClick={() => setSecret('')}>
                {account?.passwordHash ? 'Change' : 'Set'}
              </Button>
            </div>
            <label className={row}>
              <span>
                Two-step verification
                <Small>Sends a code to your email every time you sign in with your password.</Small>
              </span>
              <input
                type='checkbox'
                className='size-5 accent-[#057642]'
                disabled={!account?.passwordHash}
                checked={!!account?.twoFactor}
                onChange={({ target }) => account && updateAccount(account.id, { twoFactor: target.checked })}
              />
            </label>
          </Block>
          <Block title='Communications'>
            <label className={row}>
              <span>
                Email me when an invitation is accepted
                <Small>Everything else arrives as a notification.</Small>
              </span>
              <input
                type='checkbox'
                className='size-5 accent-[#057642]'
                checked={settings.inviteMail}
                onChange={({ target }) => change({ inviteMail: target.checked })}
              />
            </label>
          </Block>
          <Block title='Leave'>
            <div className={row}>
              <Button look='grey' onClick={() => signOut(SERVICE)}>
                Sign out
              </Button>
              <Button look='text' onClick={() => setClosing(true)}>
                Close account
              </Button>
            </div>
          </Block>
        </div>
      </div>
      <Sheet
        open={password !== undefined}
        onClose={() => setSecret(undefined)}
        title='Password'
        width='w-[420px]'
        small
        footer={
          <Button
            disabled={(password?.length ?? 0) < 6}
            onClick={() => {
              if (account)
                void setPassword(account.id, password ?? '').then(() => toast('Your password was changed.'));
              setSecret(undefined);
            }}
          >
            Save password
          </Button>
        }
      >
        <Field
          label='New password'
          type='password'
          autoFocus
          value={password ?? ''}
          hint='At least 6 characters'
          onChange={({ target }) => setSecret(target.value)}
        />
        <Small className='mt-3'>Simulated sign-in. Don&apos;t use a real password.</Small>
      </Sheet>
      <CloseAccount open={closing} onClose={() => setClosing(false)} />
    </div>
  );
}

/** Closing takes a breath: the button wakes up after five seconds. */
function CloseAccount({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  return (
    <Sheet open={open} onClose={onClose} title='Close account' width='w-[480px]' small>
      {open && <Closing onClose={onClose} />}
    </Sheet>
  );
}
function Closing({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [opened] = useState(() => clock.now());
  const wait = Math.ceil((opened + 5 * SECOND - useNow(SECOND)) / SECOND);
  return (
    <>
      <p className='text-[14px] leading-5'>
        You lose your profile, your connections, your messages and your posts. Running job posts and staff are
        not affected. This cannot be undone.
      </p>
      <div className='mt-5 flex justify-end gap-2'>
        <Button look='grey' onClick={onClose}>
          Keep my account
        </Button>
        <Button
          disabled={wait > 0}
          onClick={() => {
            linkedin.set((s) => {
              s.me = null;
              s.connections = {};
              s.invites = [];
              s.following = {};
              s.notices = [];
            });
            signOut(SERVICE);
          }}
        >
          {wait > 0 ? `Close account (${wait})` : 'Close account'}
        </Button>
      </div>
    </>
  );
}
