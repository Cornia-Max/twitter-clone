import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { PayWith } from '@/ui/pay-with';
import { hashPassword, signOut, updateAccount } from '@/world/accounts';
import { money, usd } from '@/world/money';
import { bytes } from '@/ui/format';
import {
  changeEmail,
  endPro,
  goPro,
  isConfirmed,
  passwordProblem,
  PRO_CENTS,
  sendConfirmation
} from '../../engine/account';
import { isPro, myOrgs, SERVICE, useMe } from '../../engine/me';
import { privateLimit, privateUsed } from '../../engine/repos';
import { createToken, refreshToken, revokeToken, tokensOf } from '../../engine/tokens';
import { hub, pathOf, typeOf } from '../../engine/state';
import { repoIdOf } from '../../engine/threads';
import {
  A,
  btn,
  btnBlack,
  btnDark,
  Drop,
  Empty,
  Face,
  Field,
  Icon,
  input,
  line,
  link,
  mono,
  Modal,
  Notice,
  soft,
  Switch,
  TextInput,
  Time,
  useNav,
  wrap
} from '../kit';
import { dateOf } from '../format';
import { NotFound } from '../frame';
import { ComputeBilling } from '../endpoints/billing';
import { Confirm } from '../repo/thread';
import { AvatarPicker, PASSWORD_NOTE } from './auth';
import { SignInFirst } from './new';
import type { ReactNode } from 'react';
import type { AccessToken } from '../../engine/types';
import type { IconName } from '../../data/icons';
import type { PaySource } from '@/contracts/money';

const TABS: { id: string; label: string; icon: IconName; view: () => React.JSX.Element | null }[] = [
  { id: 'profile', label: 'Profile', icon: 'org-card', view: ProfileTab },
  { id: 'account', label: 'Account', icon: 'settings', view: AccountTab },
  { id: 'tokens', label: 'Access Tokens', icon: 'attach', view: TokensTab },
  { id: 'billing', label: 'Billing', icon: 'pro', view: BillingTab },
  { id: 'organizations', label: 'Organizations', icon: 'orgs', view: OrgsTab },
  { id: 'gated-repos', label: 'Gated Repositories', icon: 'license', view: GatesTab },
  { id: 'notifications', label: 'Notifications', icon: 'comments', view: NoticesTab }
];

export function Settings({ tab, rest }: { tab: string; rest: string[] }): React.JSX.Element {
  const me = useMe();
  const { navigate, pathname, query } = useNav();
  const found = TABS.find(({ id }) => id === tab);
  if (!found || (rest.length > 0 && !(tab === 'tokens' && rest[0] === 'new'))) return <NotFound />;
  if (!me) return <SignInFirst to={query.size ? `${pathname}?${query}` : pathname} />;
  const View = found.view;
  return (
    <main className={cn(wrap, 'grid flex-1 grid-cols-1 gap-x-10 pt-8 pb-20 @5xl:grid-cols-[260px_1fr]')}>
      <aside>
        <div className='mb-5 flex items-center gap-3'>
          <Face src={me.avatarUrl} name={me.username} size={44} />
          <span className='min-w-0'>
            <span className='block truncate font-semibold'>{me.displayName}</span>
            <A to={`/${me.username}`} className='block truncate text-sm text-gray-500 hover:underline'>
              {me.username}
            </A>
          </span>
        </div>
        <label className='mb-6 block @5xl:hidden'>
          <span className='sr-only'>Settings page</span>
          <select
            className={input}
            value={tab}
            onChange={(event) => navigate(`/settings/${event.target.value}`)}
          >
            {TABS.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <nav className='space-y-1 @max-5xl:hidden'>
          {TABS.map(({ id, label, icon }) => (
            <A
              key={id}
              to={`/settings/${id}`}
              aria-current={id === tab ? 'page' : undefined}
              className={cn(
                'flex items-center rounded-lg px-3 py-1.5',
                id === tab
                  ? 'bg-gray-100 font-semibold dark:bg-gray-800'
                  : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-900'
              )}
            >
              <Icon name={icon} className='mr-2.5 text-gray-400' />
              {label}
            </A>
          ))}
          <button
            type='button'
            className='flex w-full cursor-pointer items-center rounded-lg px-3 py-1.5 text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-900'
            onClick={() => (signOut(SERVICE), navigate('/'))}
          >
            <Icon name='arrow' className='mr-2.5 text-gray-400' />
            Sign Out
          </button>
        </nav>
      </aside>
      <div className='max-w-3xl min-w-0'>
        <View />
      </div>
    </main>
  );
}

const H = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <h1 className='mb-5 text-2xl font-semibold'>{children}</h1>
);
const Box = ({ title, children }: { title: string; children: ReactNode }): React.JSX.Element => (
  <section className={cn('mb-6 rounded-xl border p-4 @3xl:p-5', line)}>
    <h2 className='mb-3 text-lg font-semibold'>{title}</h2>
    {children}
  </section>
);

function ProfileTab(): React.JSX.Element | null {
  const me = useMe();
  const saved = hub.use((s) => ({ profile: me ? s.profile[me.username.toLowerCase()] : undefined })).profile;
  const [name, setName] = useState(me?.displayName ?? '');
  const [avatarUrl, setAvatar] = useState(me?.avatarUrl);
  const [form, setForm] = useState({ bio: '', website: '', github: '', x: '', ...saved });
  if (!me) return null;
  const field = (key: keyof typeof form, label: string, placeholder?: string): React.JSX.Element => (
    <Field label={label}>
      <TextInput
        value={form[key]}
        placeholder={placeholder}
        onChange={(event) => setForm({ ...form, [key]: event.target.value })}
      />
    </Field>
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        updateAccount(me.id, { displayName: name.trim() || me.username, avatarUrl });
        hub.set(
          (s) =>
            void (s.profile[me.username.toLowerCase()] = Object.fromEntries(
              Object.entries(form).filter(([, value]) => value.trim())
            ))
        );
        toast('Profile saved');
      }}
    >
      <H>Profile Settings</H>
      <AvatarPicker name={me.username} value={avatarUrl} onChange={setAvatar} />
      <Field label='Full name'>
        <TextInput value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      {field('website', 'Homepage', 'https://')}
      {field('bio', 'AI & ML interests')}
      {field('github', 'GitHub username')}
      {field('x', 'X username')}
      <button type='submit' className={btnBlack}>
        Save changes
      </button>
    </form>
  );
}

function AccountTab(): React.JSX.Element | null {
  const me = useMe();
  const [email, setEmail] = useState(me?.email ?? '');
  const [password, setNew] = useState('');
  const [errors, setErrors] = useState<{ email?: string | null; password?: string | null }>({});
  if (!me) return null;
  return (
    <>
      <H>Account Settings</H>
      <Box title='Email address'>
        {!isConfirmed(me) && (
          <Notice tone='yellow' className='mb-4'>
            {me.email} is not confirmed yet.{' '}
            <button
              type='button'
              className={cn(link, 'cursor-pointer')}
              onClick={() => (sendConfirmation(), toast('Confirmation email sent'))}
            >
              Send the confirmation email again
            </button>
          </Notice>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const problem = changeEmail(email.trim());
            setErrors({ email: problem });
            if (!problem) toast('Check your inbox to confirm the new address');
          }}
        >
          <Field label='Email' error={errors.email} hint={isConfirmed(me) ? 'Confirmed' : undefined}>
            <TextInput
              type='email'
              value={email}
              onChange={(event) => (setEmail(event.target.value), setErrors({}))}
            />
          </Field>
          <button type='submit' className={btn} disabled={email.trim() === me.email}>
            Change email
          </button>
        </form>
      </Box>
      <Box title='Password'>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const problem = passwordProblem(password);
            setErrors({ password: problem });
            if (problem) return;
            updateAccount(me.id, { passwordHash: await hashPassword(password, me.id), via: 'password' });
            setNew('');
            toast('Password changed');
          }}
        >
          <Field label='New password' error={errors.password} hint={PASSWORD_NOTE}>
            <TextInput
              type='password'
              autoComplete='new-password'
              value={password}
              onChange={(event) => (setNew(event.target.value), setErrors({}))}
            />
          </Field>
          <button type='submit' className={btn} disabled={!password}>
            Change password
          </button>
        </form>
      </Box>
    </>
  );
}

/* ---------------------------------------------------------- tokens ------------------------------------------------- */

const ROLES: { id: AccessToken['role']; label: string; hint: string }[] = [
  { id: 'fine-grained', label: 'Fine-grained', hint: 'Choose exactly what this token can do.' },
  {
    id: 'read',
    label: 'Read',
    hint: 'Read-only access to all your and your orgs resources. Recommended for downloading private and gated repos.'
  },
  {
    id: 'write',
    label: 'Write',
    hint: 'Read and write access to all your and your orgs resources. Needed to create repos and push files.'
  }
];
const SCOPES: [string, string][] = [
  ['repo.content.read', 'Read access to contents of all repos under your personal namespace'],
  ['gated.read', 'Read access to contents of all public gated repos you can access'],
  ['repo.write', 'Write access to contents/settings of all repos under your personal namespace'],
  ['discussion.write', 'Interact with discussions / Open pull requests on your behalf']
];

function TokensTab(): React.JSX.Element | null {
  const me = useMe();
  const { pathname, navigate } = useNav();
  hub.use();
  const [shown, setShown] = useState<string | null>(null);
  if (!me) return null;
  if (!isConfirmed(me)) return <Confirm />;
  const done = (
    <Modal open={!!shown} onClose={() => setShown(null)} title='Save your Access Token'>
      <p className='mb-4 text-gray-600 dark:text-gray-400'>
        Save your token value somewhere safe.{' '}
        <b>You will not be able to see it again after you close this modal.</b> If you lose it, you&apos;ll
        have to create a new one.
      </p>
      <div className='flex gap-2'>
        <TextInput
          readOnly
          aria-label='Token'
          value={shown ?? ''}
          className={cn(mono, 'text-sm')}
          onFocus={(event) => event.target.select()}
        />
        <button
          type='button'
          className={btn}
          onClick={() => void copyText(shown ?? '').then((done) => done && toast('Token copied'))}
        >
          <Icon name='copy' className='mr-1.5' />
          Copy
        </button>
      </div>
      <div className='mt-5 flex justify-end'>
        <button type='button' className={btnDark} onClick={() => setShown(null)}>
          Done
        </button>
      </div>
    </Modal>
  );
  if (pathname.endsWith('/new'))
    return (
      <NewToken
        owner={me.username}
        onDone={(token) => {
          setShown(token);
          navigate('/settings/tokens', { replace: true });
        }}
      />
    );
  const list = tokensOf(me.username);
  return (
    <>
      <div className='mb-2 flex flex-wrap items-center justify-between gap-2'>
        <h1 className='text-2xl font-semibold'>Access Tokens</h1>
        <A to='/settings/tokens/new' className={btn}>
          <Icon name='new' className='mr-1.5' />
          Create new token
        </A>
      </div>
      <p className='mb-6 text-gray-600 dark:text-gray-400'>
        Access tokens authenticate your identity to the Hugging Face Hub and allow applications to perform
        actions based on token permissions. <b>Do not share your Access Tokens with anyone</b>; the Hub checks
        for leaked tokens in public repositories and makes them useless.
      </p>
      {list.length ? (
        <div className={cn('overflow-x-auto rounded-lg border', line)}>
          <table className='w-full min-w-[560px] text-left text-sm'>
            <thead className='bg-gray-50 text-gray-500 dark:bg-gray-900'>
              <tr>
                {['Name', 'Value', 'Last used', 'Permissions', ''].map((label) => (
                  <th key={label} className='px-3 py-2 font-normal'>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((token) => (
                <tr key={token.id} className={cn('border-t', soft)}>
                  <td className='px-3 py-2.5 font-semibold'>
                    {token.name}
                    <span className='block text-xs font-normal text-gray-400'>
                      Created {dateOf(token.createdAt)}
                    </span>
                  </td>
                  <td className={cn('px-3 text-gray-500', mono)}>hf_...{token.tail}</td>
                  <td className='px-3 text-gray-500'>
                    {token.lastUsedAt ? <Time at={token.lastUsedAt} /> : '-'}
                  </td>
                  <td className='px-3'>
                    {token.revoked ? (
                      <span className='rounded-md bg-red-100 px-1.5 py-0.5 text-xs text-red-700 dark:bg-red-950 dark:text-red-300'>
                        invalidated: leaked
                      </span>
                    ) : (
                      <span className={cn('rounded-md border px-1.5 py-0.5 text-xs uppercase', line)}>
                        {token.role === 'fine-grained' ? 'finegrained' : token.role}
                      </span>
                    )}
                  </td>
                  <td className='px-2 text-right'>
                    <Drop
                      label={`Manage ${token.name}`}
                      align='end'
                      items={[
                        !token.revoked && {
                          label: 'Invalidate and refresh',
                          onSelect: () => setShown(refreshToken(token.id))
                        },
                        {
                          label: 'Delete',
                          danger: true,
                          onSelect: () => (revokeToken(token.id, 'player'), toast(`${token.name} deleted`))
                        }
                      ]}
                      trigger={
                        <button
                          type='button'
                          aria-label={`Manage ${token.name}`}
                          className='cursor-pointer p-1.5 text-gray-500'
                        >
                          <Icon name='dots' />
                        </button>
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>You have no access tokens yet.</Empty>
      )}
      {done}
    </>
  );
}

function NewToken({ owner, onDone }: { owner: string; onDone: (token: string) => void }): React.JSX.Element {
  const { query } = useNav();
  // The links of the Hub's own docs and tools name the type: /settings/tokens/new?tokenType=write
  const [role, setRole] = useState<AccessToken['role']>(
    () =>
      ROLES.find(({ id }) => id.toLowerCase() === query.get('tokenType')?.toLowerCase())?.id ?? 'fine-grained'
  );
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>([]);
  const chosen = ROLES.find(({ id }) => id === role);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onDone(
          createToken({ owner, name, role, scopes: role === 'fine-grained' ? scopes : undefined }).token
        );
      }}
    >
      <H>Create new Access Token</H>
      <div className={cn('mb-5 flex flex-wrap border-b', line)} role='tablist'>
        {ROLES.map(({ id, label }) => (
          <button
            key={id}
            type='button'
            role='tab'
            aria-selected={role === id}
            onClick={() => setRole(id)}
            className={cn(
              '-mb-px cursor-pointer border-b-2 px-4 py-2',
              role === id
                ? 'border-gray-700 font-semibold dark:border-gray-300'
                : 'border-transparent text-gray-500'
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <p className='mb-5 text-gray-500'>{chosen?.hint} The token type cannot be changed later.</p>
      <Field label='Token name'>
        <TextInput
          autoFocus
          value={name}
          maxLength={60}
          placeholder='Token name'
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      {role === 'fine-grained' && (
        <fieldset className={cn('mb-5 rounded-lg border p-4', line)}>
          <legend className='px-1 font-semibold'>User permissions ({owner})</legend>
          {SCOPES.map(([id, label]) => (
            <label key={id} className='mt-2 flex items-start gap-2 text-sm'>
              <input
                type='checkbox'
                className='mt-1'
                checked={scopes.includes(id)}
                onChange={(event) =>
                  setScopes(event.target.checked ? [...scopes, id] : scopes.filter((scope) => scope !== id))
                }
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      <button
        type='submit'
        className={btnBlack}
        disabled={!name.trim() || (role === 'fine-grained' && !scopes.length)}
      >
        Create token
      </button>
    </form>
  );
}

/* ---------------------------------------------------------- billing ------------------------------------------------ */

function BillingTab(): React.JSX.Element {
  const me = useMe();
  const state = hub.use();
  const pro = isPro(state);
  const { subscription, txns } = money.use((s) => ({
    subscription: state.proId ? s.subscriptions[state.proId] : undefined,
    txns: s.txns
  }));
  const paid = txns.filter(({ merchant }) => merchant === 'Hugging Face');
  const used = privateUsed();
  const limit = privateLimit();
  return (
    <>
      <H>Billing</H>
      <Box title='Current plan'>
        <p className='flex flex-wrap items-center gap-2'>
          <span className='text-xl font-semibold'>{pro ? 'PRO' : 'Free'}</span>
          {pro && <span className='text-gray-500'>{usd(PRO_CENTS)} per month</span>}
        </p>
        {subscription && pro && (
          <p className='mt-1 text-gray-500'>
            {subscription.status === 'canceled' ? 'Ends on ' : 'Renews on '}
            {dateOf(state.proUntil ?? subscription.nextAt)}
          </p>
        )}
        {subscription?.status === 'past_due' && (
          <Notice tone='red' className='mt-3'>
            The last payment was declined. Choose another way to pay on the PRO page before the subscription
            ends.
          </Notice>
        )}
        <p className='mt-4 flex gap-2'>
          {!pro || subscription?.status === 'canceled' ? (
            <A to='/pro' className={btnDark}>
              Subscribe to PRO
            </A>
          ) : (
            <button type='button' className={btn} onClick={() => (endPro(), toast('Subscription cancelled'))}>
              Cancel subscription
            </button>
          )}
        </p>
      </Box>
      {me && <ComputeBilling username={me.username} />}
      <Box title='Private storage'>
        <div className='h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800'>
          <div
            className='h-full rounded-full bg-indigo-500'
            style={{ width: `${Math.min(100, (used / limit) * 100)}%` }}
          />
        </div>
        <p className='mt-2 text-sm text-gray-500'>
          {bytes(used)} of {bytes(limit)} used by your private repositories. Public ones are free.
        </p>
      </Box>
      <Box title='Payments'>
        {paid.length ? (
          <ul>
            {paid.slice(0, 24).map((txn) => (
              <li
                key={txn.id}
                className={cn('flex items-center gap-3 border-t py-2 text-sm first:border-t-0', soft)}
              >
                <span className='text-gray-500'>{dateOf(txn.at)}</span>
                <span className='min-w-0 flex-1 truncate'>{txn.memo ?? 'Hugging Face PRO'}</span>
                {txn.status !== 'posted' && (
                  <span className='text-xs text-gray-400 uppercase'>{txn.status}</span>
                )}
                <span className={mono}>{usd(Math.abs(txn.amountCents))}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-gray-500'>Nothing has been paid yet.</p>
        )}
      </Box>
    </>
  );
}

const PERKS: [string, string][] = [
  ['10× private storage', '1 TB for private repositories instead of 100 GB'],
  ['20× inference credits', '$2 a month for Inference Providers instead of $0.10'],
  ['Show your support', 'Get a Pro badge on your profile'],
  ['Better chances', 'The support desk answers subscribers first']
];

export function Pro(): React.JSX.Element {
  const me = useMe();
  const state = hub.use();
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!me) return <SignInFirst to='/pro' />;
  const active = isPro(state) && state.proUntil === null;
  return (
    <main className={cn(wrap, 'max-w-4xl! flex-1 py-12')}>
      <header className='mb-10 text-center'>
        <span className='inline-block rounded-lg bg-linear-to-br from-pink-500 via-green-500 to-yellow-500 px-3 py-0.5 text-lg font-bold text-white'>
          PRO
        </span>
        <h1 className='mt-3 text-3xl font-bold'>Boost your personal HF experience</h1>
        <p className='mt-1 text-lg text-gray-500'>{usd(PRO_CENTS)} / month</p>
      </header>
      <div className='grid gap-8 *:min-w-0 @3xl:grid-cols-2'>
        <ul className='space-y-5'>
          {PERKS.map(([title, text]) => (
            <li key={title} className='flex gap-3'>
              <Icon name='verified' className='mt-1 text-green-600' />
              <span>
                <span className='font-semibold'>{title}</span>
                <span className='block text-gray-500'>{text}</span>
              </span>
            </li>
          ))}
          <li className='text-sm text-gray-400'>
            The real plan also has ZeroGPU quota. This world has none, so it is not sold here.
          </li>
        </ul>
        <div className={cn('rounded-xl border p-5', line)}>
          {active ? (
            <div className='text-center'>
              <p className='text-lg font-semibold'>You are subscribed to PRO</p>
              <A to='/settings/billing' className={cn(btn, 'mt-4')}>
                Manage subscription
              </A>
            </div>
          ) : (
            <>
              <PayWith
                value={source}
                onChange={(next) => (setSource(next), setError(null))}
                autoSelect
                label='Pay with'
              />
              {error && (
                <p role='alert' className='mt-3 text-sm text-red-600 dark:text-red-400'>
                  {error}
                </p>
              )}
              <button
                type='button'
                className={cn(btnBlack, 'mt-5 w-full')}
                disabled={!source}
                onClick={() => {
                  if (!source) return;
                  const done = goPro(source);
                  setError(done.ok ? null : done.error);
                  if (done.ok) toast('Welcome to PRO');
                }}
              >
                Subscribe for {usd(PRO_CENTS)} / month
              </button>
              <p className='mt-2 text-center text-xs text-gray-400'>Renews every month until you cancel.</p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

/* ---------------------------------------------------------- the rest ----------------------------------------------- */

function OrgsTab(): React.JSX.Element {
  hub.use();
  const orgs = myOrgs();
  return (
    <>
      <div className='mb-5 flex items-center justify-between'>
        <h1 className='text-2xl font-semibold'>Organizations</h1>
        <A to='/organizations/new' className={btn}>
          <Icon name='new' className='mr-1.5' />
          Create new organization
        </A>
      </div>
      {orgs.length ? (
        <ul className={cn('rounded-lg border', line)}>
          {orgs.map((org) => (
            <li
              key={org.name}
              className={cn('flex items-center gap-3 border-t px-4 py-3 first:border-t-0', line)}
            >
              <Face org src={org.avatarUrl} name={org.name} size={36} />
              <span className='min-w-0 flex-1'>
                <A to={`/${org.name}`} className='font-semibold hover:underline'>
                  {org.fullName}
                </A>
                <span className='block text-sm text-gray-500'>
                  {org.name} · {org.kind}
                </span>
              </span>
              <span className={cn('rounded-md border px-1.5 text-xs text-gray-500', line)}>admin</span>
              <A to={`/organizations/${org.name}/members`} className={cn(btn, 'h-10 text-sm')}>
                Members
              </A>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>You are not in any organization.</Empty>
      )}
    </>
  );
}

function GatesTab(): React.JSX.Element {
  const mine = hub.use((s) => ({ gates: s.gates })).gates.filter(({ actorId }) => !actorId);
  return (
    <>
      <H>Gated Repositories</H>
      {mine.length ? (
        <ul className={cn('rounded-lg border', line)}>
          {mine.map((gate) => (
            <li
              key={`${gate.key}${gate.at}`}
              className={cn('flex items-center gap-3 border-t px-4 py-2.5 first:border-t-0', line)}
            >
              <A
                to={pathOf(typeOf(gate.key), repoIdOf(gate.key))}
                className={cn('min-w-0 flex-1 truncate hover:underline', mono)}
              >
                {repoIdOf(gate.key)}
              </A>
              <Time at={gate.at} style='date' className='text-sm text-gray-400' />
              <span
                className={cn(
                  'rounded-md px-1.5 text-xs uppercase',
                  gate.status === 'accepted'
                    ? 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300'
                    : gate.status === 'rejected'
                      ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                      : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
                )}
              >
                {gate.status}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>You have not asked for access to a gated repository yet.</Empty>
      )}
    </>
  );
}

function NoticesTab(): React.JSX.Element {
  const on = hub.use((s) => ({ on: s.watchMails })).on;
  return (
    <>
      <H>Notification Settings</H>
      <Box title='Email'>
        <Switch on={on} onChange={(next) => hub.set((s) => void (s.watchMails = next))}>
          Send me an email about new discussions, pull requests and comments on my repositories
        </Switch>
      </Box>
      <A to='/notifications' className={btn}>
        Open notifications
      </A>
    </>
  );
}

export function Inbox(): React.JSX.Element {
  const me = useMe();
  const list = hub.use((s) => ({ list: s.unread })).list;
  const [all, setAll] = useState(false);
  if (!me) return <SignInFirst to='/notifications' />;
  const shown = all ? list : list.filter(({ read }) => !read);
  const markRead = (ids: string[]): void =>
    hub.set((s) => {
      for (const notice of s.unread) if (ids.includes(notice.id)) notice.read = true;
    });
  return (
    <main className={cn(wrap, 'max-w-4xl! flex-1 pt-8 pb-20')}>
      <div className='mb-5 flex flex-wrap items-center gap-4'>
        <h1 className='mr-auto text-2xl font-semibold'>Notifications</h1>
        <Switch on={all} onChange={setAll}>
          Show read
        </Switch>
        <button
          type='button'
          className={cn(btn, 'text-sm')}
          disabled={!list.some(({ read }) => !read)}
          onClick={() => markRead(list.map(({ id }) => id))}
        >
          Mark all as read
        </button>
      </div>
      {shown.length ? (
        <ul className={cn('rounded-lg border', line)}>
          {shown.map((notice) => (
            <li key={notice.id} className={cn('border-t first:border-t-0', line)}>
              <A
                to={notice.path}
                onClick={() => markRead([notice.id])}
                className='flex items-start gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-900'
              >
                <span
                  className={cn(
                    'mt-2 size-2 shrink-0 rounded-full',
                    notice.read ? 'bg-transparent' : 'bg-blue-500'
                  )}
                />
                <span className='min-w-0 flex-1'>
                  <span className='block font-semibold break-words'>{notice.title}</span>
                  <span className='line-clamp-2 text-sm text-gray-500'>{notice.text}</span>
                </span>
                <Time at={notice.at} className='shrink-0 text-sm text-gray-400' />
              </A>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>
          {list.length
            ? 'You have read everything.'
            : 'Nothing yet. Discussions, pull requests and access requests on your repositories show up here.'}
        </Empty>
      )}
    </main>
  );
}
