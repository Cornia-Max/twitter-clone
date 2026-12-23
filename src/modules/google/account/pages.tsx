import { useState } from 'react';
import cn from 'clsx';
import { ShieldAlert } from 'lucide-react';
import { closeTask, openApp, openUrl } from '@/os/api';
import { Markdown } from '@/ui/markdown';
import { closedAt } from '../engine/company-mail';
import { appeal, appealOf } from '../engine/desk';
import { currentGoogle, useGoogle, useGoogleAccounts } from '../engine/state';
import { AccountList } from './chooser';
import { isSignedIn, signOutOfGoogle } from './engine';
import { MyAccount } from './my-account';
import { AccountChip, Card, QUIET } from './parts';
import { SIGN_IN_STEPS, SignIn } from './sign-in';
import { SIGN_UP_STEPS, SignUp } from './sign-up';
import { switchAccount } from '@/world/accounts';
import type { SurfaceProps } from '@/contracts/module';
import type { SimAccount } from '@/contracts/identity';

/** 'to continue to Gmail', from where the player goes afterwards. */
function purposeOf(target: string | null): string | undefined {
  if (!target) return undefined;
  try {
    const { protocol, hostname } = new URL(target);
    if (protocol === 'app:') return hostname === 'gmail' ? 'to continue to Gmail' : undefined;
    if (/^mail\.google\.com$/.test(hostname)) return 'to continue to Gmail';
    if (/(^|\.)google\.com$/.test(hostname)) return 'with your Google Account';
    return `to continue to ${hostname.replace(/^www\./, '')}`;
  } catch {
    return undefined;
  }
}

/** A suspended account sees only this until the review is over. */
function Disabled({ account, onSwitch }: { account: SimAccount; onSwitch: () => void }): React.JSX.Element {
  const [text, setText] = useState('');
  const [writing, setWriting] = useState(false);
  const state = appealOf(account.id);
  const { reason, since, kind } = account.restriction!;
  const billing = /subscription/.test(reason);
  const waiting = state?.status === 'review';
  const next = billing
    ? {
        label: 'Go to Admin console',
        run: () => openUrl('https://admin.google.com/billing', { newTab: false })
      }
    : waiting || kind === 'banned'
      ? undefined
      : writing
        ? {
            label: 'Submit',
            run: () => (appeal(account.id, text.trim()), setWriting(false), setText('')),
            disabled: text.trim().length < 20
          }
        : { label: 'Start appeal', run: () => setWriting(true) };
  return (
    <Card
      step={`disabled:${writing}`}
      title={writing ? 'Tell us what happened' : 'Your account has been disabled'}
      chip={<AccountChip account={account} onClick={onSwitch} />}
      other={{
        label: writing ? 'Back' : 'Use another account',
        run: writing ? () => setWriting(false) : onSwitch
      }}
      next={next}
    >
      {writing ? (
        <label className='block text-[14px]'>
          <span className={QUIET}>
            Explain why you think this was a mistake, or what has changed. Reviews usually take up to two
            business days.
          </span>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value.slice(0, 1000))}
            rows={6}
            className='mt-4 w-full resize-none rounded-[4px] border border-[#747775] bg-transparent p-3 text-[16px] outline-none focus:border-2 focus:border-[#0b57d0] focus:p-[11px] dark:border-[#8e918f] dark:focus:border-[#a8c7fa]'
          />
          <span className={cn('block text-right text-[12px]', QUIET)}>{text.length}/1000</span>
        </label>
      ) : (
        <div className='space-y-4 text-[14px] leading-5'>
          <p className='flex gap-3'>
            <ShieldAlert size={22} className='shrink-0 text-[#b3261e] dark:text-[#f2b8b5]' aria-hidden />
            <span>{reason}</span>
          </p>
          <p className={QUIET}>
            Disabled on {new Date(since).toLocaleDateString('en-US', { dateStyle: 'long' })}. While it is
            disabled you can&rsquo;t sign in or use Google services with it.
          </p>
          {waiting && (
            <p className='rounded-lg bg-[#d3e3fd] p-4 text-[#041e49] dark:bg-[#0842a0] dark:text-[#d3e3fd]'>
              We&rsquo;re reviewing your appeal from{' '}
              {new Date(state.at).toLocaleDateString('en-US', { dateStyle: 'medium' })}. The decision will
              appear here.
            </p>
          )}
          {state?.status === 'answered' && state.answer && (
            <div className='rounded-lg border border-[#c4c7c5] p-4 dark:border-[#444746]'>
              <p className='mb-2 font-medium'>Decision on your appeal</p>
              <Markdown text={state.answer} />
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/** An organisation took its account back. There is nothing in it any more and nobody at Google to ask. */
function Closed({ email, onSwitch }: { email: string; onSwitch: () => void }): React.JSX.Element {
  const closed = closedAt(email);
  const organisation = closed?.organisation ?? 'Your organization';
  return (
    <Card
      step='closed'
      title='This account was deleted'
      subtitle={email}
      next={{ label: 'Use another account', run: onSwitch }}
    >
      <div className='space-y-4 text-[14px] leading-5'>
        <p className='flex gap-3'>
          <ShieldAlert size={22} className='shrink-0 text-[#b3261e] dark:text-[#f2b8b5]' aria-hidden />
          <span>
            {organisation} managed this account and deleted it
            {closed && ` on ${new Date(closed.at).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' })}`}
            . You were signed out on all devices.
          </span>
        </p>
        <p className={QUIET}>
          The mail and files in it belong to {organisation}. Google can&rsquo;t restore them for you. If you
          think this is a mistake, contact the administrator of {email.split('@')[1] || 'your organization'}.
        </p>
      </div>
    </Card>
  );
}

/** accounts.google.com and myaccount.google.com, and both of them inside the hidden Google app. */
export default function GooglePages({
  path,
  host,
  surface,
  navigate,
  back
}: SurfaceProps): React.JSX.Element {
  const account = useGoogle();
  const accounts = useGoogleAccounts();
  const [picked, setPicked] = useState<SimAccount>();
  const url = new URL(path, 'https://accounts.google.com');
  const [first = '', second = ''] = url.pathname.toLowerCase().split('/').filter(Boolean);
  const target = url.searchParams.get('continue');
  const go = (to: string, replace?: boolean): void => navigate(to + url.search, { replace });

  const home = (): void => {
    if (surface === 'app' || host === 'myaccount.google.com') navigate('/', { replace: true });
    else openUrl('https://myaccount.google.com/', { newTab: false });
  };
  const finish = (): void => {
    if (!target) return home();
    const app = /^app:\/\/([^/]+)(\/.*)?$/.exec(target);
    if (app) {
      closeTask('google');
      return openApp(app[1], app[2] ?? '/');
    }
    if (!/^https?:\/\//.test(target)) return home();
    if (surface === 'app') closeTask('google');
    openUrl(target, { newTab: false, preferApp: surface === 'app' });
  };

  const choose = (): React.JSX.Element => (
    <Card step='choose' title='Choose an account' subtitle={purposeOf(target)}>
      <AccountList
        accounts={accounts}
        removable
        onOther={() => {
          setPicked(undefined);
          go('/signin/identifier');
        }}
        onPick={(next) => {
          if (!isSignedIn(next)) {
            setPicked(next);
            return go('/signin/password');
          }
          switchAccount(next.id);
          finish();
        }}
      />
    </Card>
  );
  const signIn = (step?: string): React.JSX.Element => (
    <SignIn
      key={picked?.id ?? 'any'}
      step={SIGN_IN_STEPS.find((s) => s === step) ?? 'identifier'}
      go={(next) => go(`/signin/${next}`)}
      preset={picked}
      hint={url.searchParams.get('login_hint') ?? undefined}
      purpose={purposeOf(target)}
      onDone={finish}
      onCreate={() => go('/signup')}
      onChoose={accounts.length ? () => go('/chooser') : undefined}
    />
  );

  switch (first) {
    case 'signup':
      return (
        <SignUp
          step={SIGN_UP_STEPS.find((s) => s === second) ?? 'name'}
          go={(step) => go(`/signup/${step}`)}
          onDone={finish}
          onSignIn={() => go('/signin/identifier')}
        />
      );
    case 'signin':
    case 'v3':
    case 'servicelogin':
      return signIn(second);
    case 'closed':
      return (
        <Closed
          email={url.searchParams.get('account') ?? ''}
          onSwitch={() => navigate('/chooser', { replace: true })}
        />
      );
    case 'chooser':
    case 'accountchooser':
      return accounts.length ? choose() : signIn();
    case 'logout': {
      const signedIn = currentGoogle();
      return (
        <Card
          step='logout'
          title={signedIn ? 'Sign out of your Google Account?' : 'Signed out'}
          subtitle={signedIn?.email ?? 'You are not signed in on this device.'}
          other={signedIn ? { label: 'Cancel', run: back } : undefined}
          next={
            signedIn
              ? {
                  label: 'Sign out',
                  run: () => (signOutOfGoogle(signedIn.id), navigate('/chooser', { replace: true }))
                }
              : { label: 'Sign in', run: () => go('/chooser') }
          }
        />
      );
    }
  }
  if (account?.restriction && account.restriction.kind !== 'limited')
    return <Disabled account={account} onSwitch={() => navigate('/chooser')} />;
  if (!account) return accounts.length ? choose() : signIn();
  return (
    <MyAccount
      key={account.id}
      account={account}
      path={host === 'one.google.com' ? '/storage' : path}
      navigate={
        host === 'one.google.com'
          ? (to) => openUrl(`https://myaccount.google.com${to}`, { newTab: false })
          : navigate
      }
      back={back}
      surface={surface}
    />
  );
}
