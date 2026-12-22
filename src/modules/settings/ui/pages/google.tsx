import { useState } from 'react';
import { CircleUserRound, ExternalLink, LogOut, Plus, UserRound } from 'lucide-react';
import { continueWithGoogle, openUrl } from '@/os/api';
import { tryService } from '@/kernel/services';
import { accountsState, signOut, switchAccount } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { getBrand } from '@/ui/brands';
import { shortDate } from '@/ui/format';
import { Button, MaterialDialog } from '../../shared/controls';
import { Empty, Group, Line, Page, RadioRow, Row } from '../kit';
import type { SimAccount } from '@/contracts/identity';

const addGoogle = (): void => {
  if (tryService('googleSignIn')) void continueWithGoogle({ service: 'android', appName: 'your phone' });
  else openUrl('https://accounts.google.com/signup', { preferApp: true });
};

export function GooglePage(): React.JSX.Element {
  const { accounts, current } = accountsState.use((s) => ({
    accounts: s.accounts,
    current: s.current.google
  }));
  const list = Object.values(accounts).filter((a) => a.service === 'google');
  const active = accounts[current ?? ''];
  if (!active && !list.length)
    return (
      <Page title='Google'>
        <Empty icon={<CircleUserRound />} title='No Google Account on this phone'>
          You need one for Gmail, Drive and Colab, and to sign in to other apps with one tap.
        </Empty>
        <div className='flex justify-center'>
          <Button onClick={addGoogle}>Sign in</Button>
        </div>
      </Page>
    );
  return (
    <Page title='Google'>
      {active && (
        <div className='flex flex-col items-center gap-3 rounded-[28px] bg-(--m-card) px-6 py-7 text-center'>
          <Avatar src={active.avatarUrl} name={active.displayName} size={80} />
          <div className='min-w-0 max-w-full'>
            <p className='truncate text-[22px] leading-7'>{active.displayName}</p>
            <p className='truncate text-[14px] text-(--m-sub)'>{active.email}</p>
          </div>
          <Button
            look='outlined'
            size='s'
            className='mt-1'
            onClick={() => openUrl('https://myaccount.google.com/', { preferApp: true })}
          >
            Manage your Google Account
          </Button>
        </div>
      )}
      {(list.length > 1 || !active) && (
        <Group title='Choose an account' role='radiogroup' label='Google Account'>
          {list.map((account) => (
            <RadioRow
              key={account.id}
              title={account.displayName}
              detail={account.email}
              end={<Avatar src={account.avatarUrl} name={account.displayName} size={32} />}
              on={account.id === current}
              onSelect={() => switchAccount(account.id)}
            />
          ))}
        </Group>
      )}
      <Group>
        <Row icon={<Line>{<Plus />}</Line>} title='Add another account' onClick={addGoogle} />
        {active && (
          <Row
            icon={<Line>{<LogOut />}</Line>}
            title='Sign out'
            detail='Mail and files stay, and wait for your next sign-in'
            onClick={() => signOut('google')}
          />
        )}
      </Group>
    </Page>
  );
}

const STATE = { limited: 'Limited', suspended: 'Suspended', banned: 'Closed for good' };

export function AccountsPage(): React.JSX.Element {
  const { accounts, current } = accountsState.use((s) => ({ accounts: s.accounts, current: s.current }));
  const [leaving, setLeaving] = useState<SimAccount | null>(null);
  const list = Object.values(accounts).sort((a, b) =>
    (getBrand(a.service)?.name ?? a.service).localeCompare(getBrand(b.service)?.name ?? b.service)
  );
  const nameOf = (service: string): string => getBrand(service)?.name ?? service;
  return (
    <Page title='Passwords & accounts'>
      {list.length ? (
        <Group note='Passwords are stored as fingerprints only, so not even this phone can show them. Never use a real one.'>
          {list.map((account) => {
            const signedIn = current[account.service] === account.id;
            const who = account.email ?? (account.username ? `@${account.username}` : account.displayName);
            return (
              <Row
                key={account.id}
                icon={
                  <BrandLogo brand={account.service} size={40} variant='tile' className='rounded-full!' />
                }
                title={nameOf(account.service)}
                detail={
                  <>
                    <span className='block'>{who}</span>
                    {account.restriction ? (
                      <span className='block text-(--m-error)'>
                        {STATE[account.restriction.kind]}: {account.restriction.reason}
                      </span>
                    ) : (
                      <span className='block'>
                        {signedIn ? 'Signed in' : 'Signed out'} · since {shortDate(account.createdAt)}
                        {account.twoFactor && ' · 2-step verification'}
                      </span>
                    )}
                  </>
                }
                end={signedIn ? <LogOut size={20} aria-hidden /> : undefined}
                onClick={signedIn ? () => setLeaving(account) : undefined}
              />
            );
          })}
        </Group>
      ) : (
        <Empty icon={<UserRound />} title='No accounts yet'>
          Sign-ups you make in apps and on websites are listed here.
        </Empty>
      )}
      <Group>
        <Row icon={<Line>{<ExternalLink />}</Line>} title='Add a Google Account' onClick={addGoogle} />
      </Group>
      <MaterialDialog
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        title={leaving ? `Sign out of ${nameOf(leaving.service)}?` : ''}
        actions={
          <>
            <Button look='text' size='s' onClick={() => setLeaving(null)}>
              Cancel
            </Button>
            <Button
              size='s'
              data-autofocus
              onClick={() => {
                if (leaving) signOut(leaving.service);
                setLeaving(null);
              }}
            >
              Sign out
            </Button>
          </>
        }
      >
        The account and everything in it stay. Sign in again whenever you like.
      </MaterialDialog>
    </Page>
  );
}
