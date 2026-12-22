import { useState } from 'react';
import cn from 'clsx';
import { CircleUserRound, UserRoundMinus } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { getBrand } from '@/ui/brands';
import { switchAccount } from '@/world/accounts';
import { google, useGoogleAccounts } from '../engine/state';
import { Blocked, blockedAt } from './blocked';
import { grantAccess, isSignedIn, removeFromPhone } from './engine';
import { AccountChip, Card, InlineLink, InSheet, QUIET } from './parts';
import { SignIn } from './sign-in';
import { SignUp } from './sign-up';
import type { ReactNode } from 'react';
import type { SimAccount } from '@/contracts/identity';
import type { Hold } from '@/world/levers';
import type { SignInStep } from './sign-in';
import type { SignUpStep } from './sign-up';

/** "Choose an account": the same list on the web page and in the sheet. */
export function AccountList({
  accounts,
  onPick,
  onOther,
  removable
}: {
  accounts: SimAccount[];
  onPick: (account: SimAccount) => void;
  onOther: () => void;
  removable?: boolean;
}): React.JSX.Element {
  const [removing, setRemoving] = useState(false);
  google.use((s) => s.signedOut);
  const row =
    'flex w-full items-center gap-3 border-b border-[#c4c7c5] px-1 py-3.5 text-left hover:bg-black/4 dark:border-[#444746] dark:hover:bg-white/6';
  return (
    <ul>
      {accounts.map((account) => (
        <li key={account.id}>
          <button
            type='button'
            className={row}
            onClick={() => (removing ? removeFromPhone(account.id) : onPick(account))}
          >
            <Avatar name={account.displayName} src={account.avatarUrl} size={32} />
            <span className='min-w-0 flex-1'>
              <span className='block truncate text-[14px] font-medium'>{account.displayName}</span>
              <span className={cn('block truncate text-[12px]', QUIET)}>{account.email}</span>
            </span>
            {removing ? (
              <UserRoundMinus size={20} className='text-[#b3261e] dark:text-[#f2b8b5]' aria-label='Remove' />
            ) : (
              !isSignedIn(account) && <span className={cn('text-[12px]', QUIET)}>Signed out</span>
            )}
          </button>
        </li>
      ))}
      {!removing && (
        <li>
          <button type='button' className={row} onClick={onOther}>
            <span className='grid h-8 w-8 place-items-center'>
              <CircleUserRound size={22} strokeWidth={1.7} aria-hidden />
            </span>
            <span className='text-[14px] font-medium'>Use another account</span>
          </button>
        </li>
      )}
      {removable && accounts.length > 0 && (
        <li>
          <button type='button' className={cn(row, 'border-0')} onClick={() => setRemoving(!removing)}>
            <span className='grid h-8 w-8 place-items-center'>
              <UserRoundMinus size={20} strokeWidth={1.7} aria-hidden />
            </span>
            <span className='text-[14px] font-medium'>{removing ? 'Done' : 'Remove an account'}</span>
          </button>
        </li>
      )}
    </ul>
  );
}

type Screen =
  | { at: 'choose' }
  | { at: 'signup'; step: SignUpStep }
  | { at: 'signin'; step: SignInStep; account?: SimAccount }
  | { at: 'consent'; account: SimAccount }
  | { at: 'blocked'; account: SimAccount; hold: Hold };

/** The "Sign in with Google" sheet other apps open. */
export default function Chooser({
  service,
  appName,
  close
}: {
  service: string;
  appName: string;
  close: (account?: SimAccount) => void;
}): React.JSX.Element {
  // Mailboxes of another provider are in Gmail, but they are no Google accounts one could sign in elsewhere with.
  const accounts = useGoogleAccounts().filter((a) => !a.data?.provider);
  const [stack, setStack] = useState<Screen[]>([
    accounts.length ? { at: 'choose' } : { at: 'signup', step: 'name' }
  ]);
  const screen = stack.at(-1)!;
  const go = (next: Screen): void => setStack((s) => [...s, next]);
  useNow(60_000);

  const chosen = (account: SimAccount): void => {
    if (account.restriction && account.restriction.kind !== 'limited')
      return go({ at: 'signin', step: 'identifier' });
    const hold = blockedAt(service, account);
    if (hold) return go({ at: 'blocked', account, hold });
    // The phone itself is no app that has to be allowed to see the account.
    const known =
      service === 'android' || google.get().grants[account.id]?.some((g) => g.service === service);
    if (known) {
      switchAccount(account.id);
      close(account);
    } else go({ at: 'consent', account });
  };
  const pick = (account: SimAccount): void =>
    isSignedIn(account) ? chosen(account) : go({ at: 'signin', step: 'password', account });

  const logo = (
    <div className='flex items-center gap-2.5 border-b border-[#c4c7c5] pb-3 text-[14px] dark:border-[#444746]'>
      <BrandLogo brand='google' size={18} />
      Sign in with Google
    </div>
  );
  let content: ReactNode;
  if (screen.at === 'choose')
    content = (
      <Card
        step='choose'
        logo={logo}
        title='Choose an account'
        subtitle={
          <>
            to continue to <span className='font-medium text-[#0b57d0] dark:text-[#a8c7fa]'>{appName}</span>
          </>
        }
      >
        <AccountList
          accounts={accounts}
          onPick={pick}
          onOther={() => go({ at: 'signin', step: 'identifier' })}
        />
      </Card>
    );
  else if (screen.at === 'signup')
    content = (
      <SignUp
        step={screen.step}
        go={(step) => go({ at: 'signup', step })}
        onDone={chosen}
        onSignIn={() => go({ at: 'signin', step: 'identifier' })}
      />
    );
  else if (screen.at === 'signin')
    content = (
      <SignIn
        key={screen.account?.id}
        step={screen.step}
        preset={screen.account}
        purpose={`to continue to ${appName}`}
        go={(step) => go({ at: 'signin', step, account: screen.account })}
        onDone={chosen}
        onCreate={() => go({ at: 'signup', step: 'name' })}
        onChoose={accounts.length ? () => go({ at: 'choose' }) : undefined}
      />
    );
  else if (screen.at === 'blocked')
    content = (
      <Blocked
        hold={screen.hold}
        appName={appName}
        account={screen.account}
        logo={logo}
        onOther={() => go({ at: 'choose' })}
        onClose={() => close()}
      />
    );
  else {
    const { account } = screen;
    content = (
      <Card
        step='consent'
        logo={logo}
        title={`Sign in to ${appName}`}
        chip={<AccountChip account={account} onClick={() => go({ at: 'choose' })} />}
        other={{ label: 'Cancel', run: () => close() }}
        next={{
          label: 'Continue',
          run: () => {
            grantAccess(account.id, appName, service);
            switchAccount(account.id);
            close(account);
          }
        }}
      >
        <div className='flex items-start gap-4 text-[14px] leading-5'>
          {getBrand(service) && (
            <BrandLogo brand={service} size={32} variant='tile' className='rounded-full!' />
          )}
          <div className='space-y-3'>
            <p>
              Google will allow <span className='font-medium'>{appName}</span> to access this info about you:
            </p>
            <div>
              <p className='font-medium'>{account.displayName}</p>
              <p className={QUIET}>Name and profile picture</p>
            </div>
            <div>
              <p className='font-medium break-all'>{account.email}</p>
              <p className={QUIET}>Email address</p>
            </div>
            <p className={QUIET}>
              You can always change this in your{' '}
              <InlineLink
                onClick={() => {
                  close();
                  openUrl('https://myaccount.google.com/connections');
                }}
              >
                Google Account
              </InlineLink>
              .
            </p>
          </div>
        </div>
      </Card>
    );
  }
  return (
    <InSheet.Provider value={true}>
      <div className='@container [--sheet:#1e1f24]'>{content}</div>
    </InSheet.Provider>
  );
}
