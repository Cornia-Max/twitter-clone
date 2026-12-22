import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  Bell,
  ChevronRight,
  CreditCard,
  Download,
  Fingerprint,
  House,
  IdCard,
  KeyRound,
  Link2,
  LogOut,
  Mail,
  Search,
  ShieldCheck,
  Smartphone,
  ToggleRight,
  Trash2
} from 'lucide-react';
import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { openApp, openUrl, toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { getBrand } from '@/ui/brands';
import { bytes, fullDate, shortDate } from '@/ui/format';
import { freePath } from '@/ui/phone-files';
import { pickFile } from '@/ui/file-picker';
import { describeSource, PayWith } from '@/ui/pay-with';
import { updateAccount } from '@/world/accounts';
import { mail } from '@/world/comms';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { cancelSubscription, money, usd } from '@/world/money';
import { isAddress, showAddress } from '../engine/addresses';
import { createAlert, mailings, unsubscribeFrom } from '../engine/alerts';
import { joinOne, membership, ONE_PLANS } from '../engine/one';
import { addressesOf, gmail, google, recentEvents, recordEvent } from '../engine/state';
import { belongsTo } from '../engine/threads';
import { StorageBar, useStorage } from '../ui/storage';
import {
  changePassword,
  DEVICE,
  passwordMatches,
  profileOf,
  revokeAccess,
  securityMail,
  setProfile,
  signOutOfGoogle
} from './engine';
import { passwordProblem } from './names';
import {
  Field,
  INK,
  LINK,
  PasswordFields,
  PrimaryButton,
  QUIET,
  RadioRow,
  SelectField,
  TextButton
} from './parts';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { SimAccount } from '@/contracts/identity';
import type { SurfaceProps } from '@/contracts/module';
import type { PaySource } from '@/contracts/money';
import type { OnePlan } from '../engine/one';

const TABS: [path: string, label: string, icon: LucideIcon][] = [
  ['/', 'Home', House],
  ['/personal-info', 'Personal info', IdCard],
  ['/data-and-privacy', 'Data & privacy', ToggleRight],
  ['/security', 'Security & sign-in', ShieldCheck],
  ['/connections', 'Third-party apps & services', Link2],
  ['/payments-and-subscriptions', 'Payments & subscriptions', CreditCard]
];
/** Pages below a tab, with what to call them; searched from the home screen. */
const PAGES: [path: string, label: string, tab: string][] = [
  ['/name', 'Name', '/personal-info'],
  ['/birthday', 'Birthday', '/personal-info'],
  ['/gender', 'Gender', '/personal-info'],
  ['/recovery-email', 'Recovery email', '/security'],
  ['/password', 'Password', '/security'],
  ['/two-step', '2-Step Verification', '/security'],
  ['/notifications', 'Recent security activity', '/security'],
  ['/device-activity', 'Your devices', '/security'],
  ['/storage', 'Storage', '/data-and-privacy'],
  ['/alerts', 'Google Alerts', '/data-and-privacy'],
  ['/download', 'Download your data', '/data-and-privacy']
];

type Go = SurfaceProps['navigate'];

function Section({
  title,
  text,
  children,
  action
}: {
  title: string;
  text?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}): React.JSX.Element {
  return (
    <section className='mt-4 overflow-hidden rounded-[24px] border border-[#c4c7c5] bg-white dark:border-[#444746] dark:bg-[#131314]'>
      <header className='px-5 pt-5 pb-2 @2xl:px-6'>
        <h2 className='text-[20px] leading-7'>{title}</h2>
        {text && <p className={cn('mt-1 text-[14px] leading-5', QUIET)}>{text}</p>}
      </header>
      {children}
      {action && <div className='border-t border-[#e1e3e1] p-2 dark:border-[#37393b]'>{action}</div>}
    </section>
  );
}
function Row({
  label,
  value,
  icon,
  onClick,
  end
}: {
  label: ReactNode;
  value?: ReactNode;
  icon?: ReactNode;
  onClick?: () => void;
  end?: ReactNode;
}): React.JSX.Element {
  const content = (
    <>
      {icon && <span className={cn('w-6 shrink-0', QUIET)}>{icon}</span>}
      <span className='min-w-0 flex-1 @2xl:flex @2xl:items-center'>
        <span className='block text-[14px] @2xl:w-56 @2xl:shrink-0'>{label}</span>
        {value && (
          <span className={cn('block min-w-0 text-[14px] break-words @2xl:flex-1', QUIET)}>{value}</span>
        )}
      </span>
      {end ?? (onClick && <ChevronRight size={20} className={cn('shrink-0', QUIET)} aria-hidden />)}
    </>
  );
  const look =
    'flex min-h-16 w-full items-center gap-4 border-t border-[#e1e3e1] px-5 py-3 text-left first:border-0 @2xl:px-6 dark:border-[#37393b]';
  return onClick ? (
    <button type='button' onClick={onClick} className={cn(look, 'hover:bg-black/4 dark:hover:bg-white/5')}>
      {content}
    </button>
  ) : (
    <div className={look}>{content}</div>
  );
}

/** A page with one form and "Cancel" / "Save". */
function Editor({
  title,
  text,
  children,
  onCancel,
  onSave,
  saveLabel = 'Save',
  busy
}: {
  title: string;
  text?: string;
  children: ReactNode;
  onCancel: () => void;
  onSave: () => void;
  saveLabel?: string;
  busy?: boolean;
}): React.JSX.Element {
  return (
    <form
      noValidate
      autoComplete='off'
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <button
        type='button'
        onClick={onCancel}
        className='-ml-2 flex items-center gap-3 rounded-full py-2 pr-4 pl-2 hover:bg-black/5 dark:hover:bg-white/8'
      >
        <ArrowLeft size={22} aria-hidden />
        <h1 className='text-[24px]'>{title}</h1>
      </button>
      {text && <p className={cn('mt-3 text-[14px] leading-5', QUIET)}>{text}</p>}
      <div className='mt-5 max-w-[560px] rounded-[24px] border border-[#c4c7c5] bg-white p-5 [--sheet:#131314] @2xl:p-6 dark:border-[#444746] dark:bg-[#131314]'>
        {children}
        <div className='mt-6 flex justify-end gap-2'>
          <TextButton onClick={onCancel}>Cancel</TextButton>
          <PrimaryButton type='submit' busy={busy}>
            {saveLabel}
          </PrimaryButton>
        </div>
      </div>
    </form>
  );
}

function Home({ account, go }: { account: SimAccount; go: Go }): React.JSX.Element {
  const [query, setQuery] = useState('');
  const { used, limit } = useStorage(account);
  const wanted = query.trim().toLowerCase();
  const found = wanted
    ? [...TABS.map(([path, label]) => [path, label]), ...PAGES].filter(([, label]) =>
        label.toLowerCase().includes(wanted)
      )
    : [];
  const { recoveryEmail } = profileOf(account);
  return (
    <>
      <div className='flex flex-col items-center pt-4 text-center @2xl:pt-8'>
        <Avatar name={account.displayName} src={account.avatarUrl} size={96} />
        <h1 className='mt-4 text-[28px] leading-9'>{account.displayName}</h1>
        <p className={cn('text-[14px]', QUIET)}>{account.email}</p>
        <div className='relative mt-6 w-full max-w-[640px] text-left'>
          <Search
            size={20}
            className={cn('pointer-events-none absolute top-3.5 left-4', QUIET)}
            aria-hidden
          />
          <input
            type='search'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && found[0] && go(found[0][0])}
            aria-label='Search Google Account'
            placeholder='Search Google Account'
            className='h-12 w-full rounded-full bg-[#e9eef6] pr-4 pl-12 text-[16px] outline-none placeholder:text-[#444746] focus-visible:ring-2 focus-visible:ring-[#0b57d0] dark:bg-[#282a2c] dark:placeholder:text-[#c4c7c5]'
          />
          {wanted && (
            <div className='absolute inset-x-0 top-14 z-10 overflow-hidden rounded-2xl border border-[#c4c7c5] bg-white shadow-lg dark:border-[#444746] dark:bg-[#1e1f20]'>
              {found.map(([path, label]) => (
                <button
                  key={path}
                  type='button'
                  onClick={() => go(path)}
                  className='block w-full px-5 py-3 text-left text-[14px] hover:bg-black/5 dark:hover:bg-white/8'
                >
                  {label}
                </button>
              ))}
              {!found.length && (
                <p className={cn('px-5 py-3 text-[14px]', QUIET)}>No settings match &ldquo;{query}&rdquo;</p>
              )}
            </div>
          )}
        </div>
        <div className='mt-4 flex flex-wrap justify-center gap-2'>
          {[
            ['/password', 'My password'],
            ['/device-activity', 'Devices'],
            ['/alerts', 'Alerts'],
            ['/two-step', '2-Step Verification']
          ].map(([path, label]) => (
            <button
              key={path}
              type='button'
              onClick={() => go(path)}
              className='h-8 rounded-lg border border-[#747775] px-3 text-[13px] font-medium hover:bg-black/4 dark:border-[#8e918f] dark:hover:bg-white/6'
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className='mt-8 grid gap-4 @2xl:grid-cols-2 [&>section]:mt-0'>
        <Section
          title={account.twoFactor && recoveryEmail ? 'Your account is protected' : 'You have security tips'}
          text={
            account.twoFactor
              ? recoveryEmail
                ? 'The Security Checkup found no recommended actions.'
                : 'Add a recovery email so you can get back in if you lose your phone.'
              : 'Turn on 2-Step Verification to add an extra layer of security.'
          }
          action={
            <TextButton
              onClick={() =>
                go(account.twoFactor ? (recoveryEmail ? '/security' : '/recovery-email') : '/two-step')
              }
            >
              {account.twoFactor && recoveryEmail ? 'See details' : 'Protect your account'}
            </TextButton>
          }
        />
        <Section
          title='Account storage'
          text='Your storage is shared across Drive, Gmail and Photos.'
          action={<TextButton onClick={() => go('/storage')}>Manage storage</TextButton>}
        >
          <div className='px-5 pt-2 pb-5 @2xl:px-6'>
            <StorageBar used={used} limit={limit} />
            <p className={cn('mt-3 text-[14px]', QUIET)}>
              {bytes(used)} of {bytes(limit)} used
            </p>
          </div>
        </Section>
      </div>
      <p className={cn('mt-6 text-center text-[12px] leading-4', QUIET)}>
        Only you can see your settings. This is a simulated Google Account that exists only in this browser.
      </p>
    </>
  );
}

async function saveArchive(account: SimAccount): Promise<string> {
  const owner = { id: account.id, addresses: addressesOf(account) };
  const mine = mail.get().items.filter((item) => belongsTo(item, owner));
  const box = mine
    .map((m) =>
      [
        `From ${m.from.email} ${new Date(m.at).toUTCString()}`,
        `X-Gmail-Labels: ${[m.folder, m.category, ...m.labels, !m.read && 'Unread', m.starred && 'Starred'].filter(Boolean).join(',')}`,
        `Message-ID: <${m.id}@mail.gmail.com>`,
        `Date: ${new Date(m.at).toUTCString()}`,
        `From: ${showAddress(m.from)}`,
        `To: ${m.to.map(showAddress).join(', ')}`,
        ...(m.cc?.length ? [`Cc: ${m.cc.map(showAddress).join(', ')}`] : []),
        `Subject: ${m.subject}`,
        'Content-Type: text/plain; charset="UTF-8"',
        '',
        m.text.replace(/^(>*From )/gm, '>$1'),
        ''
      ].join('\n')
    )
    .join('\n');
  const path = await freePath(
    'phone',
    `/Download/takeout-${new Date(clock.now()).toISOString().slice(0, 10)}.mbox`
  );
  await vfs.write('phone', path, box);
  recordEvent(account.id, 'Account data downloaded', clock.now());
  return path;
}

function Alerts({ account }: { account: SimAccount }): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [every, setEvery] = useState<'day' | 'week'>('day');
  const all = mailings.use((s) => Object.values(s.byId).filter(({ to }) => to === account.email));
  const alerts = all.filter(({ kind }) => kind === 'alert');
  const letters = all.filter(({ kind }) => kind === 'newsletter');
  const list = (entries: typeof all): ReactNode =>
    entries.map((entry) => (
      <Row
        key={entry.id}
        icon={entry.kind === 'alert' ? <Bell size={20} /> : <Mail size={20} />}
        label={entry.name}
        value={`${entry.every === 'day' ? 'At most once a day' : 'At most once a week'}${entry.lastAt ? `, last sent ${shortDate(entry.lastAt)}` : ''}`}
        end={
          <button
            type='button'
            aria-label={`Delete ${entry.name}`}
            onClick={() => (unsubscribeFrom(entry.id), toast('Unsubscribed'))}
            className='grid h-10 w-10 place-items-center rounded-full hover:bg-black/6 dark:hover:bg-white/8'
          >
            <Trash2 size={18} />
          </button>
        }
      />
    ));
  return (
    <>
      <h1 className='text-[28px]'>Alerts</h1>
      <p className={cn('mt-1 text-[14px]', QUIET)}>Monitor the web for interesting new content</p>
      <form
        className='mt-5 rounded-[24px] border border-[#c4c7c5] bg-white p-5 [--sheet:#131314] dark:border-[#444746] dark:bg-[#131314]'
        onSubmit={(event) => {
          event.preventDefault();
          if (!query.trim()) return;
          createAlert(query.trim(), every);
          setQuery('');
          toast('Alert created');
        }}
      >
        <div className='grid gap-4 @2xl:grid-cols-[1fr_200px]'>
          <Field label='Create an alert about' value={query} onChange={setQuery} />
          <SelectField
            label='How often'
            value={every}
            onChange={(value) => setEvery(value as 'day' | 'week')}
            options={[
              ['day', 'At most once a day'],
              ['week', 'At most once a week']
            ]}
          />
        </div>
        <p className={cn('mt-3 text-[12px]', QUIET)}>Sources: News. Deliver to: {account.email}</p>
        <div className='mt-4 flex justify-end'>
          <PrimaryButton type='submit' disabled={!query.trim()}>
            Create alert
          </PrimaryButton>
        </div>
      </form>
      <Section
        title={`My alerts (${alerts.length})`}
        text={alerts.length ? undefined : 'You don\u2019t have any Google Alerts yet.'}
      >
        {alerts.length ? list(alerts) : <div className='h-3' />}
      </Section>
      {letters.length > 0 && <Section title='Newsletters'>{list(letters)}</Section>}
    </>
  );
}

function TwoStep({ account, go }: { account: SimAccount; go: Go }): React.JSX.Element {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const on = account.twoFactor;
  return (
    <Editor
      title='2-Step Verification'
      text={
        on
          ? `Your account is protected with 2-Step Verification. After your password you confirm with a prompt or a code sent to ${account.phone}.`
          : 'Prevent hackers from accessing your account with an additional layer of security. After your password you confirm with a prompt on your phone or a code by text message.'
      }
      saveLabel={on ? 'Turn off' : 'Turn on'}
      onCancel={() => go('/security')}
      onSave={() =>
        void passwordMatches(account, password).then((right) => {
          if (!right) return setError(password ? 'Wrong password. Try again.' : 'Enter a password');
          updateAccount(account.id, { twoFactor: !on });
          google.set((s) => void (s.trusted = s.trusted.filter((id) => id !== account.id)));
          recordEvent(account.id, `2-Step Verification turned ${on ? 'off' : 'on'}`, clock.now());
          securityMail(
            account,
            `2-Step Verification turned ${on ? 'off' : 'on'}`,
            on
              ? 'Your Google Account is no longer protected by 2-Step Verification.'
              : 'From now on you confirm sign-ins with your phone after entering your password.'
          );
          toast(`2-Step Verification is ${on ? 'off' : 'on'}`);
          go('/security');
        })
      }
    >
      <p className='mb-5 text-[14px]'>To continue, first verify it&rsquo;s you</p>
      <PasswordFields
        label='Enter your password'
        value={password}
        onChange={(value) => (setPassword(value), setError(null))}
        error={error}
      />
    </Editor>
  );
}

function PasswordPage({ account, go }: { account: SimAccount; go: Go }): React.JSX.Element {
  const [verified, setVerified] = useState(false);
  const [old, setOld] = useState('');
  const [next, setNext] = useState({ password: '', confirm: '' });
  const [errors, setErrors] = useState<{ password?: string | null; confirm?: string | null }>({});
  if (!verified)
    return (
      <Editor
        key='old'
        title='Password'
        text='To continue, first verify it&rsquo;s you.'
        saveLabel='Next'
        onCancel={() => go('/security')}
        onSave={() =>
          void passwordMatches(account, old).then((right) =>
            right
              ? setVerified(true)
              : setErrors({ password: old ? 'Wrong password. Try again.' : 'Enter a password' })
          )
        }
      >
        <PasswordFields
          label='Enter your password'
          value={old}
          onChange={(value) => (setOld(value), setErrors({}))}
          error={errors.password}
        />
      </Editor>
    );
  return (
    <Editor
      key='new'
      title='Password'
      text='Choose a strong password and don&rsquo;t reuse it for other accounts. Changing your password will sign you out on your other devices.'
      saveLabel='Change password'
      onCancel={() => go('/security')}
      onSave={() => {
        const problem =
          passwordProblem(next.password, [account.displayName, account.email ?? '']) ??
          (next.password === old ? 'Please choose a password you haven\u2019t used before.' : null);
        if (problem) return setErrors({ password: problem });
        if (next.password !== next.confirm)
          return setErrors({ confirm: 'Those passwords didn\u2019t match. Try again.' });
        void changePassword(account, next.password).then(() => {
          toast('Password changed');
          go('/security');
        });
      }}
    >
      <PasswordFields
        isNew
        label='New password'
        value={next.password}
        confirm={next.confirm}
        onChange={(password) => (setNext({ ...next, password }), setErrors({}))}
        onConfirm={(confirm) => (setNext({ ...next, confirm }), setErrors({}))}
        error={errors.password}
        confirmError={errors.confirm}
      />
    </Editor>
  );
}

function EditProfile({
  page,
  account,
  go
}: {
  page: string;
  account: SimAccount;
  go: Go;
}): React.JSX.Element {
  const profile = profileOf(account);
  const [first, setFirst] = useState(profile.firstName ?? account.displayName.split(' ')[0]);
  const [last, setLast] = useState(profile.lastName ?? account.displayName.split(' ').slice(1).join(' '));
  const [text, setText] = useState(
    page === '/birthday'
      ? (profile.birthday ?? '')
      : page === '/recovery-email'
        ? (profile.recoveryEmail ?? '')
        : ''
  );
  const [gender, setGender] = useState(profile.gender ?? 'Rather not say');
  const [error, setError] = useState<string | null>(null);
  const parent = PAGES.find(([path]) => path === page)?.[2] ?? '/personal-info';
  const done = (what: string): void => {
    recordEvent(account.id, what, clock.now());
    toast('Saved');
    go(parent);
  };
  if (page === '/name')
    return (
      <Editor
        title='Name'
        text='Changes to your name will be reflected across your Google Account and in the mail you send.'
        onCancel={() => go(parent)}
        onSave={() => {
          if (!first.trim()) return setError('Enter first name');
          setProfile(account.id, { firstName: first.trim(), lastName: last.trim() });
          updateAccount(account.id, { displayName: `${first} ${last}`.replace(/\s+/g, ' ').trim() });
          done('Name changed');
        }}
      >
        <Field
          label='First name'
          value={first}
          onChange={(value) => (setFirst(value), setError(null))}
          error={error}
        />
        <Field className='mt-6' label='Last name' value={last} onChange={setLast} />
      </Editor>
    );
  if (page === '/birthday')
    return (
      <Editor
        title='Birthday'
        text='Your birthday may be used for account security and personalization across Google services.'
        onCancel={() => go(parent)}
        onSave={() => {
          if (!/^(19|20)\d\d-\d\d-\d\d$/.test(text) || new Date(text).getTime() > clock.now())
            return setError('Please enter a valid date');
          setProfile(account.id, { birthday: text });
          done('Birthday changed');
        }}
      >
        <Field
          type='date'
          label='Birthday'
          value={text}
          onChange={(value) => (setText(value), setError(null))}
          error={error}
        />
      </Editor>
    );
  if (page === '/gender')
    return (
      <Editor
        title='Gender'
        onCancel={() => go(parent)}
        onSave={() => (setProfile(account.id, { gender }), done('Gender changed'))}
      >
        {['Female', 'Male', 'Rather not say'].map((option) => (
          <RadioRow key={option} checked={gender === option} onChange={() => setGender(option)}>
            {option}
          </RadioRow>
        ))}
      </Editor>
    );
  return (
    <Editor
      title='Recovery email'
      text='Your recovery email is used to reach you in case we detect unusual activity in your Google Account or you accidentally get locked out.'
      onCancel={() => go(parent)}
      onSave={() => {
        const email = text.trim().toLowerCase();
        if (email && !isAddress(email)) return setError('Enter a valid email address');
        if (email === account.email) return setError('Your recovery email has to be a different address');
        setProfile(account.id, { recoveryEmail: email || undefined });
        securityMail(
          account,
          'Your recovery email was changed',
          'The recovery email for your Google Account was changed. If you didn\u2019t change it, check what happened.'
        );
        done('Recovery email changed');
      }}
    >
      <Field
        type='email'
        label='Recovery email'
        value={text}
        onChange={(value) => (setText(value), setError(null))}
        error={error}
      />
    </Editor>
  );
}

function Payments({ account }: { account: SimAccount }): React.JSX.Element {
  const source = useMethodOnFile('google');
  const [choosing, setChoosing] = useState(false);
  const [asking, setAsking] = useState<string>();
  const plans = money.use((s) =>
    Object.values(s.subscriptions).filter(
      (p) => p.status !== 'canceled' && /^(Google|YouTube)/.test(p.merchant)
    )
  );
  const shown = describeSource(source);
  return (
    <>
      <h1 className='text-[28px]'>Payments & subscriptions</h1>
      <p className={cn('mt-1 text-[14px]', QUIET)}>
        Your payment info, purchases, recurring payments and reservations
      </p>
      <Section
        title='Payment methods'
        text='Used for Google services that charge you, such as Google Workspace and Google Cloud.'
      >
        <Row
          icon={<CreditCard size={20} />}
          label={shown?.title ?? 'No payment method'}
          value={shown?.detail}
          end={
            <TextButton onClick={() => setChoosing(!choosing)}>
              {choosing ? 'Done' : shown ? 'Change' : 'Add'}
            </TextButton>
          }
        />
        {choosing && (
          <div className='px-5 pb-5 @2xl:px-6'>
            <PayWith value={source} onChange={(next) => next && setMethodOnFile('google', next)} />
          </div>
        )}
      </Section>
      <Section
        title='Subscriptions'
        text={plans.length ? undefined : 'Subscriptions you buy with this account appear here.'}
      >
        {plans.map((plan) => (
          <div key={plan.id}>
            <Row
              icon={<BrandLogo brand='google' size={20} />}
              label={plan.merchant}
              value={
                <>
                  {plan.plan}
                  <br />
                  {usd(plan.amountCents)}/{plan.interval},{' '}
                  {plan.status === 'past_due' ? 'payment declined' : 'next payment'} {shortDate(plan.nextAt)}
                </>
              }
              end={
                <TextButton onClick={() => setAsking(asking === plan.id ? undefined : plan.id)}>
                  Cancel
                </TextButton>
              }
            />
            {asking === plan.id && (
              <div className='mx-5 mb-4 rounded-xl bg-[#f9dedc] p-4 text-[14px] leading-5 text-[#410e0b] dark:bg-[#8c1d18] dark:text-[#f9dedc]'>
                <p>
                  Cancel now? Accounts and mailboxes that belong to this subscription stop working
                  immediately.
                </p>
                <button
                  type='button'
                  onClick={() => {
                    cancelSubscription(plan.id);
                    recordEvent(account.id, `${plan.merchant} canceled`, clock.now());
                    toast('Subscription canceled');
                  }}
                  className='mt-3 font-medium underline'
                >
                  Cancel subscription
                </button>
              </div>
            )}
          </div>
        ))}
        {!plans.length && <div className='h-3' />}
      </Section>
    </>
  );
}

/** /storage and one.google.com: what takes up space, and more of it. */
function Storage({ account }: { account: SimAccount }): React.JSX.Element {
  const { used, limit, mailBytes, driveBytes } = useStorage(account);
  const workspace = gmail.use((s) => Object.values(s.workspaces).find((w) => w.accountId === account.id));
  const saved = useMethodOnFile('google');
  const [plan, setPlan] = useState<OnePlan | null>(null);
  const [source, setSource] = useState<PaySource | null>(saved);
  const [error, setError] = useState('');
  const mine = membership();
  return (
    <>
      <h1 className='text-[28px]'>Storage</h1>
      <p className={cn('mt-1 text-[14px]', QUIET)}>Shared across Gmail, Google Drive and Google Photos</p>
      <Section title={`${bytes(used)} of ${bytes(limit)} used`}>
        <div className='px-5 pt-1 pb-4 @2xl:px-6'>
          <StorageBar used={used} limit={limit} />
        </div>
        <Row
          icon={<BrandLogo brand='gmail' size={20} />}
          label='Gmail'
          value={bytes(mailBytes)}
          onClick={() => openApp('gmail', '/search?q=larger%3A1M')}
        />
        <Row
          icon={<BrandLogo brand='drive' size={20} />}
          label='Google Drive'
          value={bytes(driveBytes)}
          onClick={() => openUrl('https://drive.google.com/', { preferApp: true })}
        />
      </Section>
      {workspace ? (
        <Section
          title='Get more storage'
          text={`${workspace.organisation} pays for this account. A larger plan or another user adds storage.`}
          action={
            <TextButton onClick={() => openUrl('https://admin.google.com/billing')}>Open billing</TextButton>
          }
        />
      ) : (
        <Section
          title='Google One'
          text={
            mine
              ? `You have ${mine.plan.name}. Cancel it under Payments & subscriptions.`
              : 'More room for your mail and files. Cancel anytime.'
          }
        >
          {ONE_PLANS.filter(({ storageGb }) => storageGb > (mine?.plan.storageGb ?? 0)).map((offer) => (
            <Row
              key={offer.name}
              label={
                <>
                  <span className='block text-[16px] font-medium'>
                    {offer.storageGb < 1000 ? `${offer.storageGb} GB` : `${offer.storageGb / 1000} TB`}
                  </span>
                  <span className={QUIET}>{offer.name}</span>
                </>
              }
              value={`${usd(offer.monthlyCents)} per month`}
              end={
                <TextButton
                  aria-label={offer.withGemini ? undefined : `Get Google One ${offer.name}`}
                  onClick={() => {
                    if (offer.withGemini) return openUrl('https://gemini.google.com/upgrade');
                    setError('');
                    setPlan(offer);
                  }}
                >
                  {offer.withGemini ? 'See in Gemini' : 'Get it'}
                </TextButton>
              }
            />
          ))}
          {plan && (
            <div className='border-t border-[#e1e3e1] p-5 @2xl:px-6 dark:border-[#37393b]'>
              <p className='mb-4 text-[16px]'>
                {plan.name}, {usd(plan.monthlyCents)} per month, charged today
              </p>
              <PayWith value={source} onChange={(next) => (setSource(next), setError(''))} autoSelect />
              {error && (
                <p role='alert' className='mt-3 text-[14px] text-[#b3261e] dark:text-[#f2b8b5]'>
                  {error}
                </p>
              )}
              <div className='mt-4 flex justify-end gap-2'>
                <TextButton onClick={() => setPlan(null)}>Cancel</TextButton>
                <PrimaryButton
                  disabled={!source}
                  onClick={() => {
                    const problem = joinOne(plan, source!);
                    if (problem) return setError(problem);
                    setPlan(null);
                    toast('Your storage has grown');
                  }}
                >
                  Subscribe
                </PrimaryButton>
              </div>
            </div>
          )}
        </Section>
      )}
    </>
  );
}

function Page({ page, account, go }: { page: string; account: SimAccount; go: Go }): React.JSX.Element {
  const profile = profileOf(account);
  const events = recentEvents(google.use((s) => s.events[account.id]) ?? [], clock.now());
  const grants = google.use((s) => s.grants[account.id]) ?? [];
  const trusted = google.use((s) => s.trusted.includes(account.id));
  const storage = useStorage(account);
  const [sure, setSure] = useState<string>();
  const [busy, setBusy] = useState(false);
  switch (page) {
    case '/':
      return <Home account={account} go={go} />;
    case '/name':
    case '/birthday':
    case '/gender':
    case '/recovery-email':
      return <EditProfile key={page} page={page} account={account} go={go} />;
    case '/password':
      return <PasswordPage account={account} go={go} />;
    case '/two-step':
      return <TwoStep account={account} go={go} />;
    case '/alerts':
      return <Alerts account={account} />;
    case '/storage':
      return <Storage account={account} />;
    case '/payments-and-subscriptions':
      return <Payments account={account} />;
    case '/personal-info':
      return (
        <>
          <h1 className='text-[28px]'>Personal info</h1>
          <p className={cn('mt-1 text-[14px]', QUIET)}>
            Info about you and your preferences across Google services
          </p>
          <Section title='Basic info' text='Some info may be visible to other people using Google services.'>
            <Row
              label='Profile picture'
              value='A profile picture helps personalize your account'
              onClick={() =>
                void pickFile({ accept: 'image/*', title: 'Choose a profile picture' }).then((file) => {
                  if (!file) return;
                  updateAccount(account.id, { avatarUrl: file.url });
                  toast('Profile picture updated');
                })
              }
              end={<Avatar name={account.displayName} src={account.avatarUrl} size={48} />}
            />
            <Row label='Name' value={account.displayName} onClick={() => go('/name')} />
            <Row
              label='Birthday'
              value={
                profile.birthday
                  ? new Date(`${profile.birthday}T12:00`).toLocaleDateString('en-US', { dateStyle: 'long' })
                  : 'Not set'
              }
              onClick={() => go('/birthday')}
            />
            <Row label='Gender' value={profile.gender ?? 'Rather not say'} onClick={() => go('/gender')} />
          </Section>
          <Section title='Contact info'>
            <Row label='Email' value={account.email} />
            <Row
              label='Recovery email'
              value={profile.recoveryEmail ?? 'Add an email address'}
              onClick={() => go('/recovery-email')}
            />
            <Row label='Phone' value={account.phone ?? 'Not set'} />
          </Section>
        </>
      );
    case '/security':
      return (
        <>
          <h1 className='text-[28px]'>Security & sign-in</h1>
          <p className={cn('mt-1 text-[14px]', QUIET)}>
            Settings and recommendations to help you keep your account secure
          </p>
          <Section
            title='Recent security activity'
            text={events.length ? undefined : 'No security activity or alerts in the last 28 days'}
            action={
              events.length > 3 && (
                <TextButton onClick={() => go('/notifications')}>
                  Review security activity ({events.length})
                </TextButton>
              )
            }
          >
            {events.slice(0, 3).map((event) => (
              <Row
                key={event.id}
                icon={<ShieldCheck size={20} />}
                label={event.what}
                value={fullDate(event.at)}
              />
            ))}
            {!events.length && <div className='h-3' />}
          </Section>
          <Section
            title='How you sign in to Google'
            text='Make sure you can always access your Google Account by keeping this information up to date'
          >
            <Row
              icon={<Fingerprint size={20} />}
              label='2-Step Verification'
              value={account.twoFactor ? 'On' : '2-Step Verification is off'}
              onClick={() => go('/two-step')}
            />
            <Row
              icon={<KeyRound size={20} />}
              label='Password'
              value={`Last changed ${shortDate(profile.passwordChangedAt ?? account.createdAt)}`}
              onClick={() => go('/password')}
            />
            <Row icon={<Smartphone size={20} />} label='Recovery phone' value={account.phone ?? 'Not set'} />
            <Row
              icon={<Mail size={20} />}
              label='Recovery email'
              value={profile.recoveryEmail ?? 'Add an email address'}
              onClick={() => go('/recovery-email')}
            />
          </Section>
          <Section
            title='Your devices'
            text='Where you&rsquo;re signed in'
            action={<TextButton onClick={() => go('/device-activity')}>Manage all devices</TextButton>}
          >
            <Row icon={<Smartphone size={20} />} label={DEVICE} value='This device' />
          </Section>
        </>
      );
    case '/notifications':
      return (
        <>
          <h1 className='text-[28px]'>Recent security activity</h1>
          <p className={cn('mt-1 text-[14px]', QUIET)}>Security activity and alerts from the last 28 days</p>
          <Section title={events.length ? 'Activity' : 'Nothing to report'}>
            {events.map((event) => (
              <Row
                key={event.id}
                icon={<ShieldCheck size={20} />}
                label={event.what}
                value={fullDate(event.at)}
              />
            ))}
            {!events.length && <div className='h-3' />}
          </Section>
        </>
      );
    case '/device-activity':
      return (
        <>
          <h1 className='text-[28px]'>Your devices</h1>
          <p className={cn('mt-1 text-[14px]', QUIET)}>
            You&rsquo;re currently signed in to your Google Account on this device
          </p>
          <Section
            title={DEVICE}
            text='Your current session'
            action={
              <TextButton onClick={() => signOutOfGoogle(account.id)}>
                <span className='flex items-center gap-2'>
                  <LogOut size={18} /> Sign out
                </span>
              </TextButton>
            }
          >
            <Row
              icon={<Smartphone size={20} />}
              label='Browser, Gmail and Google services'
              value={`Signed in since ${shortDate(events.find(({ what }) => /sign-in|created/.test(what))?.at ?? account.createdAt)}`}
            />
            {trusted && (
              <Row
                icon={<ShieldCheck size={20} />}
                label='Trusted device'
                value='Skips 2-Step Verification'
                end={
                  <TextButton
                    onClick={() =>
                      google.set((s) => void (s.trusted = s.trusted.filter((id) => id !== account.id)))
                    }
                  >
                    Revoke
                  </TextButton>
                }
              />
            )}
          </Section>
        </>
      );
    case '/connections':
      return (
        <>
          <h1 className='text-[28px]'>Third-party apps & services</h1>
          <p className={cn('mt-1 text-[14px]', QUIET)}>
            Keep track of the services you use Sign in with Google for
          </p>
          <Section
            title='Sign in with Google'
            text={grants.length ? undefined : 'Apps and sites you sign in to with Google appear here.'}
          >
            {grants.map((grant) => (
              <div key={grant.service}>
                <Row
                  icon={
                    getBrand(grant.service) ? (
                      <BrandLogo brand={grant.service} size={22} />
                    ) : (
                      <Link2 size={20} />
                    )
                  }
                  label={grant.appName}
                  value={`Name, email address and profile picture, since ${shortDate(grant.at)}`}
                  end={
                    <TextButton
                      onClick={() =>
                        sure === grant.service
                          ? revokeAccess(account.id, grant.service)
                          : setSure(grant.service)
                      }
                    >
                      {sure === grant.service ? 'Confirm' : 'Remove'}
                    </TextButton>
                  }
                />
              </div>
            ))}
            {!grants.length && <div className='h-3' />}
          </Section>
          {sure && grants.some(({ service }) => service === sure) && (
            <p className={cn('mt-3 px-2 text-[13px]', QUIET)}>
              If you remove a connection, the app asks for your permission again the next time you sign in
              there.
            </p>
          )}
        </>
      );
    case '/data-and-privacy':
      return (
        <>
          <h1 className='text-[28px]'>Data & privacy</h1>
          <p className={cn('mt-1 text-[14px]', QUIET)}>
            Key privacy options to help you choose the data saved in your account
          </p>
          <Section
            title='Account storage'
            text={`${bytes(storage.used)} of ${bytes(storage.limit)} used`}
            action={<TextButton onClick={() => go('/storage')}>Manage storage</TextButton>}
          >
            <div className='px-5 pt-1 pb-4 @2xl:px-6'>
              <StorageBar used={storage.used} limit={storage.limit} />
            </div>
          </Section>
          <Section title='Apps and services' text='Your Google services and what they send you'>
            <Row
              icon={<Bell size={20} />}
              label='Google Alerts and newsletters'
              value='Mailings you signed up for'
              onClick={() => go('/alerts')}
            />
          </Section>
          <Section
            title='Download or move your data'
            text='Your mail stays in this browser. You can keep a copy of it.'
          >
            <Row
              icon={<Download size={20} />}
              label='Download your data'
              value={busy ? 'Preparing your archive...' : 'All mail as one .mbox file in Downloads'}
              onClick={() => {
                if (busy) return;
                setBusy(true);
                void saveArchive(account).then((path) => {
                  setBusy(false);
                  toast(`Saved to ${path.slice(1)}`);
                });
              }}
            />
          </Section>
        </>
      );
    case '/download':
      return <Page page='/data-and-privacy' account={account} go={go} />;
    default:
      return (
        <div className='py-20 text-center'>
          <h1 className='text-[24px]'>This page isn&rsquo;t available</h1>
          <p className={cn('mt-2 text-[14px]', QUIET)}>The setting you are looking for may have moved.</p>
          <div className='mt-6'>
            <PrimaryButton onClick={() => go('/')}>Go to Google Account</PrimaryButton>
          </div>
        </div>
      );
  }
}

export function MyAccount({
  account,
  path,
  navigate,
  surface
}: { account: SimAccount } & Pick<
  SurfaceProps,
  'path' | 'navigate' | 'back' | 'surface'
>): React.JSX.Element {
  const page = path.split('?')[0].replace(/\/+$/, '') || '/';
  const tab = PAGES.find(([p]) => p === page)?.[2] ?? page;
  const switching = (): void =>
    surface === 'app'
      ? navigate('/chooser')
      : openUrl('https://accounts.google.com/chooser', { newTab: false });
  return (
    <div className={cn('flex h-full flex-col bg-white font-google dark:bg-[#0e0e0e]', INK)}>
      <header className='flex h-16 shrink-0 items-center gap-2 px-4 @3xl:px-6'>
        <button
          type='button'
          onClick={() => navigate('/')}
          className='flex min-w-0 items-center gap-2 text-[20px]'
          aria-label='Google Account home'
        >
          <BrandLogo brand='google' size={24} />
          <span className={cn('truncate', QUIET)}>Google Account</span>
        </button>
        <button
          type='button'
          onClick={switching}
          aria-label={`Google Account: ${account.displayName} (${account.email}). Switch account`}
          className='ml-auto rounded-full p-1 hover:bg-black/6 dark:hover:bg-white/10'
        >
          <Avatar name={account.displayName} src={account.avatarUrl} size={32} />
        </button>
      </header>
      <nav
        aria-label='Google Account'
        className='no-scrollbar relative flex shrink-0 gap-1 overflow-x-auto border-b border-[#e1e3e1] px-2 @3xl:hidden dark:border-[#37393b]'
      >
        {TABS.map(([to, label]) => (
          <button
            key={to}
            type='button'
            ref={(node) => {
              // Keeps the open section's tab in view.
              const row = tab === to && node?.parentElement;
              if (row) row.scrollLeft = node.offsetLeft - row.clientWidth / 2 + node.offsetWidth / 2;
            }}
            aria-current={tab === to ? 'page' : undefined}
            onClick={() => navigate(to)}
            className={cn('relative h-12 shrink-0 px-3 text-[14px] font-medium', tab === to ? LINK : QUIET)}
          >
            {label}
            {tab === to && <span className='absolute inset-x-3 bottom-0 h-[3px] rounded-t-full bg-current' />}
          </button>
        ))}
      </nav>
      <div className='flex min-h-0 flex-1'>
        <nav
          aria-label='Google Account'
          className='hidden w-[300px] shrink-0 flex-col gap-0.5 overflow-y-auto py-2 pr-4 @3xl:flex'
        >
          {TABS.map(([to, label, Icon]) => (
            <button
              key={to}
              type='button'
              aria-current={tab === to ? 'page' : undefined}
              onClick={() => navigate(to)}
              className={cn(
                'flex h-12 items-center gap-4 rounded-r-full pl-6 text-left text-[14px] font-medium',
                tab === to
                  ? 'bg-[#c2e7ff] text-[#001d35] dark:bg-[#004a77] dark:text-[#c2e7ff]'
                  : 'hover:bg-black/5 dark:hover:bg-white/6'
              )}
            >
              <Icon size={20} strokeWidth={1.8} aria-hidden />
              {label}
            </button>
          ))}
        </nav>
        <main key={page} className='thin-scrollbar min-w-0 flex-1 overflow-y-auto'>
          <div className='mx-auto max-w-[840px] px-4 pt-5 pb-12 @3xl:px-8'>
            <Page page={page} account={account} go={navigate} />
          </div>
        </main>
      </div>
    </div>
  );
}
