import { useState } from 'react';
import cn from 'clsx';
import { BellRing, MessageSquareText } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { openSheet } from '@/os/api';
import {
  changePassword,
  DEVICE,
  enter,
  findGoogleAccount,
  needsSecondStep,
  passwordMatches,
  profileOf
} from './engine';
import { digitsOf, maskPhone, passwordProblem } from './names';
import {
  AccountChip,
  Card,
  CheckRow,
  Field,
  InlineLink,
  INK,
  PasswordFields,
  PrimaryButton,
  QUIET,
  TextButton
} from './parts';
import { CodeField, useCode } from './code-field';
import { closedAt } from '../engine/company-mail';
import { googleAccounts } from '../engine/state';
import { Avatar } from '@/ui/avatar';
import type { ReactNode } from 'react';
import type { SimAccount } from '@/contracts/identity';

export const SIGN_IN_STEPS = [
  'identifier',
  'password',
  'second',
  'ways',
  'find-contact',
  'find-name',
  'found',
  'recover',
  'recover-code',
  'new-password',
  'managed'
] as const;
export type SignInStep = (typeof SIGN_IN_STEPS)[number];

interface Props {
  step: SignInStep;
  go: (step: SignInStep) => void;
  /** Known already: chosen in the account chooser. */
  preset?: SimAccount;
  /** An address that came with the link. */
  hint?: string;
  /** 'to continue to Gmail'. */
  purpose?: string;
  onDone: (account: SimAccount) => void;
  onCreate: () => void;
  onChoose?: () => void;
}

/** The Google prompt on the phone itself: compare the number, then allow or refuse. */
async function googlePrompt(account: SimAccount, number: number): Promise<boolean | undefined> {
  return openSheet<boolean>((close) => (
    <div className={cn('px-6 pb-6 font-google', INK)}>
      <p className={cn('text-[14px]', QUIET)}>Google</p>
      <h2 className='mt-3 text-[26px] leading-8'>Are you trying to sign in?</h2>
      <div className='mt-4'>
        <AccountChip account={account} />
      </div>
      <dl className='mt-6 space-y-3 text-[15px]'>
        <div>
          <dt className={cn('text-[13px]', QUIET)}>Device</dt>
          <dd>{DEVICE}</dd>
        </div>
        <div>
          <dt className={cn('text-[13px]', QUIET)}>Number shown on the sign-in page</dt>
          <dd className='text-[22px] font-medium'>{number}</dd>
        </div>
      </dl>
      <div className='mt-8 flex justify-end gap-2'>
        <TextButton onClick={() => close(false)}>No, it&rsquo;s not me</TextButton>
        <PrimaryButton onClick={() => close(true)}>Yes, it&rsquo;s me</PrimaryButton>
      </div>
    </div>
  ));
}

function Way({
  icon,
  children,
  onClick
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      className='flex w-full items-center gap-4 border-b border-[#c4c7c5] px-1 py-4 text-left text-[15px] last:border-0 hover:bg-black/4 dark:border-[#444746] dark:hover:bg-white/6'
    >
      <span className={LINKISH}>{icon}</span>
      {children}
    </button>
  );
}
const LINKISH = 'shrink-0 text-[#0b57d0] dark:text-[#a8c7fa]';

export function SignIn({
  step: wanted,
  go,
  preset,
  hint = '',
  purpose,
  onDone,
  onCreate,
  onChoose
}: Props): React.JSX.Element {
  const [account, setAccount] = useState(preset);
  const [identifier, setIdentifier] = useState(preset?.email ?? hint);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [name, setName] = useState({ first: '', last: '' });
  const [error, setError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [trust, setTrust] = useState(true);
  const [passed, setPassed] = useState(false);
  const { code, setValue, request, check } = useCode(clock.now);
  const step =
    !account && !['identifier', 'find-contact', 'find-name', 'found'].includes(wanted)
      ? 'identifier'
      : (wanted === 'second' || wanted === 'ways' || wanted === 'managed') && !passed
        ? 'password'
        : wanted;

  const wait = (then: () => void): void => {
    setBusy(true);
    setTimeout(() => {
      setBusy(false);
      then();
    }, 450);
  };
  const move = (next: SignInStep): void => {
    setError(null);
    go(next);
  };
  const type = (apply: (value: string) => void) => (value: string) => {
    apply(value);
    setError(null);
    setConfirmError(null);
  };
  const finish = (signedIn: SimAccount): void => {
    enter(signedIn, { trust: trust && passed });
    onDone(signedIn);
  };
  const chip = account && <AccountChip account={account} onClick={onChoose ?? (() => move('identifier'))} />;

  switch (step) {
    case 'identifier':
      return (
        <Card
          step={step}
          title='Sign in'
          subtitle={purpose ?? 'with your Google Account'}
          busy={busy}
          other={{ label: 'Create account', run: onCreate }}
          next={{
            label: 'Next',
            run: () => {
              const typed = identifier.trim();
              if (!typed) return setError('Enter an email or phone number');
              if (
                /[^\w@.+()\s-]/.test(typed) ||
                (typed.includes('@') && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(typed))
              )
                return setError('Enter a valid email or phone number');
              wait(() => {
                const found = findGoogleAccount(typed);
                const gone = closedAt(typed);
                if (!found && gone)
                  return setError(
                    `This account was deleted. ${gone.organisation} managed it: ask its administrator.`
                  );
                if (!found) return setError('Couldn\u2019t find your Google Account');
                setAccount(found);
                setPassword('');
                move('password');
              });
            }
          }}
        >
          <Field
            label='Email or phone'
            name='identifier'
            autoCapitalize='none'
            spellCheck={false}
            value={identifier}
            onChange={type(setIdentifier)}
            error={error}
          />
          <p className='mt-2 text-[14px]'>
            <InlineLink onClick={() => move('find-contact')}>Forgot email?</InlineLink>
          </p>
          <p className={cn('mt-10 text-[14px] leading-5', QUIET)}>
            Accounts here belong to Mirrorworld and live in this browser. Your real Google Account does not
            work.
          </p>
        </Card>
      );
    case 'password':
      return (
        <Card
          step={step}
          title={account!.displayName.split(' ')[0] ? `Hi ${account!.displayName.split(' ')[0]}` : 'Welcome'}
          chip={chip}
          busy={busy}
          other={{
            label: 'Forgot password?',
            run: () => move('recover')
          }}
          next={{
            label: 'Next',
            run: () => {
              if (!password) return setError('Enter a password');
              setBusy(true);
              void passwordMatches(account!, password).then((right) =>
                wait(() => {
                  if (!right) {
                    const { passwordChangedAt } = profileOf(account!);
                    setPassword('');
                    return setError(
                      passwordChangedAt && clock.now() - passwordChangedAt < 30 * 86_400_000
                        ? 'Wrong password. Your password was changed recently. Try again or click Forgot password to reset it.'
                        : 'Wrong password. Try again or click Forgot password to reset it.'
                    );
                  }
                  // An account of an organisation: whose it is comes first, then a password only its user knows.
                  if (profileOf(account!).firstPassword) {
                    setPassed(true);
                    setPassword('');
                    return move('managed');
                  }
                  if (!needsSecondStep(account!)) return finish(account!);
                  setPassed(true);
                  request();
                  move('second');
                })
              );
            }
          }}
        >
          <p className='mb-6 text-[14px]'>To continue, first verify it&rsquo;s you</p>
          <PasswordFields
            label='Enter your password'
            value={password}
            onChange={type(setPassword)}
            error={error}
          />
        </Card>
      );
    case 'second':
      return (
        <Card
          step={step}
          title='2-Step Verification'
          subtitle='To help keep your account safe, Google wants to make sure it&rsquo;s really you trying to sign in'
          chip={chip}
          busy={busy}
          other={{ label: 'Try another way', run: () => move('ways') }}
          next={{ label: 'Next', run: () => check() && wait(() => finish(account!)) }}
        >
          <p className='mb-6 text-[14px] leading-5'>
            A text message with a 6-digit verification code was just sent to{' '}
            <span className='font-medium'>{maskPhone(account!.phone ?? '')}</span>
          </p>
          <CodeField code={code} setValue={setValue} request={request} />
          <CheckRow checked={trust} onChange={setTrust} className='mt-5'>
            Don&rsquo;t ask again on this device
          </CheckRow>
        </Card>
      );
    case 'ways':
      return (
        <Card
          step={step}
          title='2-Step Verification'
          subtitle='Choose how you want to sign in'
          chip={chip}
          busy={busy}
        >
          {error && (
            <p role='alert' className='mb-3 text-[14px] text-[#b3261e] dark:text-[#f2b8b5]'>
              {error}
            </p>
          )}
          <Way
            icon={<BellRing size={22} />}
            onClick={() => {
              const number = rng(`prompt:${clock.now()}`).int(10, 99);
              setBusy(true);
              void googlePrompt(account!, number).then((allowed) => {
                setBusy(false);
                if (allowed) finish(account!);
                else
                  setError(
                    allowed === false
                      ? 'Sign-in was denied. Your account is safe.'
                      : 'The request timed out. Try another way.'
                  );
              });
            }}
          >
            Tap <b className='mx-1 font-medium'>Yes</b> on your phone
          </Way>
          <Way
            icon={<MessageSquareText size={22} />}
            onClick={() => {
              request();
              move('second');
            }}
          >
            Get a verification code at {maskPhone(account!.phone ?? '')}
          </Way>
        </Card>
      );
    case 'find-contact':
      return (
        <Card
          step={step}
          title='Find your email'
          subtitle='Enter your phone number or recovery email'
          busy={busy}
          next={{
            label: 'Next',
            run: () => {
              if (!identifier.trim()) return setError('Enter an email or phone number');
              move('find-name');
            }
          }}
        >
          <Field
            label='Phone number or email'
            value={identifier}
            onChange={type(setIdentifier)}
            error={error}
          />
        </Card>
      );
    case 'find-name':
      return (
        <Card
          step={step}
          title='What&rsquo;s your name?'
          subtitle='Enter the name on your Google Account'
          busy={busy}
          next={{
            label: 'Next',
            run: () => (name.first.trim() ? wait(() => move('found')) : setError('Enter first name'))
          }}
        >
          <Field
            label='First name'
            value={name.first}
            onChange={type((first) => setName((n) => ({ ...n, first })))}
            error={error}
          />
          <Field
            className='mt-6'
            label='Last name (optional)'
            value={name.last}
            onChange={type((last) => setName((n) => ({ ...n, last })))}
          />
        </Card>
      );
    case 'found': {
      const wantedContact = identifier.trim().toLowerCase();
      const wantedName = `${name.first} ${name.last}`.trim().toLowerCase();
      const found = googleAccounts().filter(
        (a) =>
          a.displayName.toLowerCase() === wantedName &&
          (profileOf(a).recoveryEmail?.toLowerCase() === wantedContact ||
            (!!a.phone && digitsOf(a.phone) === digitsOf(wantedContact)))
      );
      return found.length ? (
        <Card step={step} title='Choose an account' subtitle='These accounts match your information'>
          <ul>
            {found.map((a) => (
              <li key={a.id}>
                <button
                  type='button'
                  className='flex w-full items-center gap-3 border-b border-[#c4c7c5] px-1 py-3.5 text-left hover:bg-black/4 dark:border-[#444746] dark:hover:bg-white/6'
                  onClick={() => {
                    setAccount(a);
                    setIdentifier(a.email ?? '');
                    move('password');
                  }}
                >
                  <Avatar name={a.displayName} src={a.avatarUrl} size={32} />
                  <span className='min-w-0'>
                    <span className='block truncate text-[14px] font-medium'>{a.displayName}</span>
                    <span className={cn('block truncate text-[12px]', QUIET)}>{a.email}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Card
          step={step}
          title='No account found'
          subtitle={`There\u2019s no Google Account with the info you provided`}
          other={{ label: 'Create account', run: onCreate }}
          next={{ label: 'Try again', run: () => move('find-contact') }}
        />
      );
    }
    case 'recover':
      return (
        <Card
          step={step}
          title='Account recovery'
          subtitle='To help keep your account safe, Google wants to make sure it&rsquo;s really you trying to sign in'
          chip={chip}
          busy={busy}
          next={account!.phone ? { label: 'Send', run: () => (request(), move('recover-code')) } : undefined}
          other={{ label: 'Back', run: () => move('password') }}
        >
          <p className='text-[14px] leading-5'>
            {account!.phone ? (
              <>
                Google will send a verification code to{' '}
                <span className='font-medium'>{maskPhone(account!.phone)}</span>. Standard rates apply.
              </>
            ) : (
              'There is no recovery phone on this account. An administrator has to reset the password.'
            )}
          </p>
        </Card>
      );
    case 'recover-code':
      return (
        <Card
          step={step}
          title='Account recovery'
          chip={chip}
          busy={busy}
          next={{
            label: 'Next',
            run: () => {
              if (!check()) return;
              setPassed(true);
              setPassword('');
              move('new-password');
            }
          }}
        >
          <p className='mb-6 text-[14px]'>
            A text message with a 6-digit verification code was just sent to {maskPhone(account!.phone ?? '')}
          </p>
          <CodeField code={code} setValue={setValue} request={request} />
        </Card>
      );
    case 'managed': {
      const [, domain] = (account!.email ?? '').split('@');
      return (
        <Card
          step={step}
          title='Welcome to your new account'
          chip={chip}
          busy={busy}
          next={{ label: 'I understand', run: () => wait(() => move('new-password')) }}
        >
          <div className={cn('space-y-4 text-[14px] leading-5', QUIET)}>
            <p>
              Your new account <span className={cn('font-medium break-all', INK)}>{account!.email}</span>{' '}
              gives you access to {domain} services like Gmail, Calendar and Drive.
            </p>
            <p>
              This account is managed by <span className={cn('font-medium', INK)}>{domain}</span>. Its
              administrator has access to everything in it, decides which services you can use with it, and
              can change or delete it at any time.
            </p>
            <p>
              Your organization may ask you to keep private things in another account. You can switch between
              your accounts whenever you want.
            </p>
          </div>
        </Card>
      );
    }
    case 'new-password':
      if (!passed)
        return <SignIn {...{ go, preset: account, purpose, onDone, onCreate, onChoose }} step='recover' />;
      return (
        <Card
          step={step}
          title={profileOf(account!).firstPassword ? 'Create a strong password' : 'Change password'}
          subtitle={
            profileOf(account!).firstPassword
              ? 'Create a new, strong password that you don\u2019t use for other websites. Your administrator will not see it.'
              : 'Create a new, strong password that you don\u2019t use for other websites'
          }
          chip={chip}
          busy={busy}
          next={{
            label: 'Save password',
            run: () => {
              const problem = passwordProblem(password, [account!.displayName, account!.email ?? '']);
              if (problem) return setError(problem);
              if (password !== confirm)
                return setConfirmError('Those passwords didn\u2019t match. Try again.');
              setBusy(true);
              void passwordMatches(account!, password).then(async (same) => {
                // The first one is known to whoever set the account up.
                if (same && profileOf(account!).firstPassword) {
                  setBusy(false);
                  return setError('Choose a password that is not the one you were given.');
                }
                await changePassword(account!, password);
                finish(account!);
              });
            }
          }}
        >
          <PasswordFields
            isNew
            label='Create password'
            value={password}
            onChange={type(setPassword)}
            confirm={confirm}
            onConfirm={type(setConfirm)}
            error={error}
            confirmError={confirmError}
          />
        </Card>
      );
  }
}
