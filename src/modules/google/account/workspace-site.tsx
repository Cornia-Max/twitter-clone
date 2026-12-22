import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  Check,
  CircleAlert,
  CircleCheck,
  Copy,
  CreditCard,
  Globe,
  House,
  Mail,
  Users
} from 'lucide-react';
import { clock, DAY, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, openUrl, toast } from '@/os/api';
import { copyText } from '@/os/share-sheet';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { bytes, shortDate } from '@/ui/format';
import { describeSource, PayWith } from '@/ui/pay-with';
import { accountsState, switchAccount } from '@/world/accounts';
import { actors } from '@/world/actors';
import { useEmployees } from '@/world/company';
import { money, usd } from '@/world/money';
import { usePlayer } from '@/world/player';
import { gmail, planOf, seatsOf, WORKSPACE_PLANS } from '../engine/state';
import {
  activateGmail,
  addAlias,
  addUser,
  cancelWorkspace,
  changePlan,
  companyUserProblem,
  dnsPage,
  eligibleDomains,
  monthlyCents,
  MX_RECORD,
  mxPointsToGoogle,
  payWorkspaceWith,
  removeAlias,
  removeUser,
  renewWorkspace,
  startWorkspace,
  subscriptionOf
} from '../engine/workspace';
import { StorageBar, useStorage } from '../ui/storage';
import { passwordProblem } from './names';
import {
  Field,
  GoogleWordmark,
  INK,
  LINK,
  PasswordFields,
  PrimaryButton,
  QUIET,
  SelectField,
  TextButton
} from './parts';
import type { ReactNode } from 'react';
import type { Id } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { SimAccount } from '@/contracts/identity';
import type { SurfaceProps } from '@/contracts/module';
import type { Workspace, WorkspacePlan } from '../engine/types';

const box = 'rounded-[24px] border border-[#c4c7c5] bg-white dark:border-[#444746] dark:bg-[#131314]';

/** `/` on workspace.google.com: what it costs and where to start. */
function Pricing({
  start,
  signIn
}: {
  start: (plan: WorkspacePlan['id']) => void;
  signIn?: () => void;
}): React.JSX.Element {
  const domains = eligibleDomains();
  return (
    <div className={cn('thin-scrollbar h-full overflow-y-auto bg-white font-google dark:bg-[#0e0e0e]', INK)}>
      <header className='sticky top-0 z-10 flex h-16 items-center gap-2 bg-white/95 px-4 @3xl:px-10 dark:bg-[#0e0e0e]/95'>
        <GoogleWordmark height={22} />
        <span className={cn('truncate text-[20px]', QUIET)}>Workspace</span>
        {signIn && (
          <TextButton className='ml-auto' onClick={signIn}>
            Admin console
          </TextButton>
        )}
      </header>
      <section className='mx-auto max-w-[820px] px-5 pt-10 pb-10 text-center @3xl:pt-16'>
        <h1 className='text-[36px] leading-[44px] tracking-[-0.5px] @3xl:text-[56px] @3xl:leading-[64px]'>
          Business email at your own domain
        </h1>
        <p className={cn('mx-auto mt-5 max-w-[620px] text-[18px] leading-7', QUIET)}>
          Gmail for your company, with addresses like you@{domains[0] ?? 'your-company.com'}. Try it free for
          14 days.
        </p>
        <div className='mt-8 flex justify-center'>
          <PrimaryButton onClick={() => start('standard')}>Start a trial</PrimaryButton>
        </div>
      </section>
      <section
        className='mx-auto grid max-w-[1200px] gap-4 px-4 pb-10 @2xl:grid-cols-3 @3xl:px-10'
        aria-label='Plans'
      >
        {WORKSPACE_PLANS.map((plan) => (
          <article
            key={plan.id}
            className={cn(
              box,
              'flex flex-col p-6',
              plan.id === 'standard' && 'border-2 border-[#0b57d0] dark:border-[#a8c7fa]'
            )}
          >
            <h2 className='text-[22px]'>{plan.name}</h2>
            <p className='mt-4 text-[32px] leading-10'>{usd(plan.monthlyCents)}</p>
            <p className={cn('text-[13px]', QUIET)}>per user / month, billed monthly</p>
            <ul className='mt-6 mb-8 space-y-3 text-[14px] leading-5'>
              {plan.perks.map((perk) => (
                <li key={perk} className='flex gap-3'>
                  <Check size={18} className={cn('mt-0.5 shrink-0', LINK)} aria-hidden />
                  {perk}
                </li>
              ))}
            </ul>
            <div className='mt-auto'>
              <PrimaryButton onClick={() => start(plan.id)}>Get started</PrimaryButton>
            </div>
          </article>
        ))}
      </section>
      <p className={cn('mx-auto max-w-[820px] px-5 pb-12 text-center text-[12px] leading-4', QUIET)}>
        Simulated store. Payments use your Mirrorworld money, and mail never leaves this browser.
      </p>
    </div>
  );
}

function Stage({
  title,
  text,
  back,
  children
}: {
  title: string;
  text?: ReactNode;
  back: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className={cn('thin-scrollbar h-full overflow-y-auto bg-white font-google dark:bg-[#0e0e0e]', INK)}>
      <header className='flex h-16 items-center gap-2 px-2 @3xl:px-6'>
        <button
          type='button'
          aria-label='Back'
          onClick={back}
          className='grid h-10 w-10 place-items-center rounded-full hover:bg-black/6 dark:hover:bg-white/8'
        >
          <ArrowLeft size={22} />
        </button>
        <GoogleWordmark height={20} />
        <span className={cn('text-[18px]', QUIET)}>Workspace</span>
      </header>
      <div className='mx-auto max-w-[520px] px-5 pt-6 pb-12 @3xl:pt-12'>
        <h1 className='text-[28px] leading-9'>{title}</h1>
        {text && <p className={cn('mt-3 text-[14px] leading-5', QUIET)}>{text}</p>}
        <div className='mt-8 flex flex-col gap-6'>{children}</div>
      </div>
    </div>
  );
}

function SignUp({
  plan: wanted,
  onDone,
  onBack
}: {
  plan: string | null;
  onDone: () => void;
  onBack: () => void;
}): React.JSX.Element {
  const player = usePlayer();
  const domains = eligibleDomains();
  const [plan, setPlan] = useState<WorkspacePlan['id']>(
    WORKSPACE_PLANS.find(({ id }) => id === wanted)?.id ?? 'starter'
  );
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    organisation: '',
    domain: domains[0] ?? '',
    firstName: player?.firstName ?? '',
    lastName: player?.lastName ?? '',
    username: player?.firstName.toLowerCase().replace(/[^a-z]/g, '') ?? '',
    password: '',
    confirm: ''
  });
  const [error, setError] = useState<{ field: string; text: string } | null>(null);
  const [source, setSource] = useState<PaySource | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const set = (key: keyof typeof form) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setError(null);
  };
  const problem = (field: string): string | null => (error?.field === field ? error.text : null);
  const back = (): void => (step ? setStep(step - 1) : onBack());
  const chosen = WORKSPACE_PLANS.find(({ id }) => id === plan)!;

  if (done)
    return (
      <Stage
        title='Your account is ready'
        text={`${form.username}@${form.domain} can sign in now. The Admin console shows the DNS record that brings mail to it.`}
        back={onBack}
      >
        <div>
          <PrimaryButton onClick={onDone}>Go to the Admin console</PrimaryButton>
        </div>
      </Stage>
    );
  if (!domains.length)
    return (
      <Stage
        title='You&rsquo;ll need a domain first'
        text='Business email uses your own web address. Register one, then come back and set up Gmail for it.'
        back={onBack}
      >
        <div className='flex flex-wrap gap-2'>
          <PrimaryButton onClick={() => openUrl('https://www.namecheap.com/')}>Find a domain</PrimaryButton>
          <TextButton onClick={onBack}>See plans</TextButton>
        </div>
      </Stage>
    );
  if (step === 0)
    return (
      <Stage title='Let&rsquo;s get started' text='Tell us about your business.' back={back}>
        <Field
          label='Business name'
          value={form.organisation}
          onChange={set('organisation')}
          error={problem('organisation')}
        />
        <SelectField
          label='Domain'
          value={form.domain}
          onChange={set('domain')}
          options={domains.map((d) => [d, d])}
        />
        <SelectField
          label='Plan'
          value={plan}
          onChange={(id) => setPlan(id as WorkspacePlan['id'])}
          options={WORKSPACE_PLANS.map(({ id, name, monthlyCents }) => [
            id,
            `${name}, ${usd(monthlyCents)} per user / month`
          ])}
        />
        <div className='flex justify-end'>
          <PrimaryButton
            onClick={() =>
              form.organisation.trim()
                ? setStep(1)
                : setError({ field: 'organisation', text: 'Enter your business name' })
            }
          >
            Next
          </PrimaryButton>
        </div>
      </Stage>
    );
  if (step === 1)
    return (
      <Stage
        title='How you&rsquo;ll sign in'
        text='You&rsquo;ll use this username to sign in to your Google Workspace account and to create your business email address.'
        back={back}
      >
        <div className='grid gap-6 @lg:grid-cols-2'>
          <Field
            label='First name'
            value={form.firstName}
            onChange={set('firstName')}
            error={problem('firstName')}
          />
          <Field label='Last name' value={form.lastName} onChange={set('lastName')} />
        </div>
        <Field
          label='Username'
          value={form.username}
          onChange={set('username')}
          error={problem('username')}
          hint={`${form.username.trim().toLowerCase() || 'you'}@${form.domain}`}
        />
        <PasswordFields
          isNew
          value={form.password}
          onChange={set('password')}
          confirm={form.confirm}
          onConfirm={set('confirm')}
          error={problem('password')}
          confirmError={problem('confirm')}
        />
        <div className='flex justify-end'>
          <PrimaryButton
            onClick={() => {
              const user = companyUserProblem(form.username, form.domain);
              const secret = passwordProblem(form.password, [
                form.firstName,
                form.lastName,
                form.organisation
              ]);
              if (!form.firstName.trim()) setError({ field: 'firstName', text: 'Enter first name' });
              else if (user) setError({ field: 'username', text: user });
              else if (secret) setError({ field: 'password', text: secret });
              else if (form.password !== form.confirm)
                setError({ field: 'confirm', text: 'Those passwords didn\u2019t match. Try again.' });
              else setStep(2);
            }}
          >
            Agree and continue
          </PrimaryButton>
        </div>
      </Stage>
    );
  return (
    <Stage title='Review and check out' back={back}>
      <div className={cn(box, 'p-5 text-[14px]')}>
        <div className='flex justify-between gap-4'>
          <span>
            {chosen.name}
            <span className={cn('block', QUIET)}>1 user, {form.domain}</span>
          </span>
          <span className='shrink-0'>{usd(chosen.monthlyCents)}/month</span>
        </div>
        <div className='mt-4 flex justify-between border-t border-[#e1e3e1] pt-4 font-medium dark:border-[#37393b]'>
          <span>Due today</span>
          <span>{usd(0)}</span>
        </div>
        <p className={cn('mt-2 text-[13px] leading-5', QUIET)}>
          Free until {new Date(clock.now() + 14 * DAY).toLocaleDateString('en-US', { dateStyle: 'long' })},
          then {usd(chosen.monthlyCents)} every month until you cancel.
        </p>
      </div>
      <PayWith value={source} onChange={(next) => (setSource(next), setError(null))} autoSelect />
      {error && (
        <p role='alert' className='text-[14px] text-[#b3261e] dark:text-[#f2b8b5]'>
          {error.text}
        </p>
      )}
      <div className='flex justify-end'>
        <PrimaryButton
          busy={busy}
          disabled={!source}
          onClick={() => {
            setBusy(true);
            void startWorkspace({
              ...form,
              organisation: form.organisation.trim(),
              plan,
              source: source!
            }).then((result) => {
              setBusy(false);
              if (result.ok) {
                setDone(true);
                onDone();
              } else setError({ field: 'pay', text: result.error });
            });
          }}
        >
          Start free trial
        </PrimaryButton>
      </div>
    </Stage>
  );
}

function MailSetup({ workspace, paused }: { workspace: Workspace; paused: boolean }): React.JSX.Element {
  const [checked, setChecked] = useState<'no' | 'missing'>('no');
  useNow(5000);
  const records = tryService('web')?.dig(workspace.domain, 'MX') ?? [];
  if (paused)
    return (
      <div className={cn(box, 'flex items-center gap-4 p-5 text-[14px]')}>
        <CircleAlert size={24} className='shrink-0 text-[#b3261e] dark:text-[#f2b8b5]' aria-hidden />
        <p>
          <span className='block font-medium'>Gmail is off for {workspace.domain}</span>
          <span className={QUIET}>
            The subscription has ended. Mail to this domain is not delivered until you pay for a plan.
          </span>
        </p>
      </div>
    );
  if (workspace.gmailActiveAt)
    return (
      <div className={cn(box, 'flex items-center gap-4 p-5')}>
        <CircleCheck size={24} className='shrink-0 text-[#146c2e] dark:text-[#6dd58c]' aria-hidden />
        <div className='min-w-0 flex-1 text-[14px]'>
          <p className='font-medium'>Gmail is active for {workspace.domain}</p>
          <p className={QUIET}>
            {mxPointsToGoogle(workspace.domain)
              ? `Since ${shortDate(workspace.gmailActiveAt)}`
              : 'The MX records have changed: new mail no longer reaches Gmail.'}
          </p>
        </div>
        <TextButton
          onClick={() => {
            switchAccount(workspace.accountId);
            openApp('gmail', '/');
          }}
        >
          Open Gmail
        </TextButton>
      </div>
    );
  const cell = 'border-t border-[#e1e3e1] py-3 pr-3 whitespace-nowrap dark:border-[#37393b]';
  const zone = dnsPage(workspace.domain);
  return (
    <div className={cn(box, 'p-5')}>
      <h2 className='flex items-center gap-3 text-[18px]'>
        <Mail size={20} className={LINK} aria-hidden /> Activate Gmail for {workspace.domain}
      </h2>
      <p className={cn('mt-2 text-[14px] leading-5', QUIET)}>
        Add this MX record where your domain&rsquo;s DNS is managed and remove other MX records. Mail for{' '}
        {workspace.domain} then goes to Gmail.
      </p>
      <div className='mt-4 overflow-x-auto'>
        <table className='w-full text-left text-[13px]'>
          <thead>
            <tr className={QUIET}>
              {['Type', 'Host', 'Priority', 'Value'].map((title) => (
                <th key={title} className='py-2 pr-3 font-medium'>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className={cell}>{MX_RECORD.type}</td>
              <td className={cell}>{MX_RECORD.name}</td>
              <td className={cell}>{MX_RECORD.priority}</td>
              <td className={cell}>
                <span className='font-mono'>{MX_RECORD.value}</span>
                <button
                  type='button'
                  aria-label='Copy value'
                  onClick={() => void copyText(MX_RECORD.value).then((ok) => ok && toast('Copied'))}
                  className='-my-2 ml-1 inline-grid h-9 w-9 place-items-center rounded-full align-middle hover:bg-black/6 dark:hover:bg-white/8'
                >
                  <Copy size={16} />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {checked === 'missing' && (
        <p role='alert' className='mt-4 flex gap-2 text-[14px] leading-5 text-[#b3261e] dark:text-[#f2b8b5]'>
          <CircleAlert size={18} className='mt-0.5 shrink-0' aria-hidden />
          {records.length
            ? `We found other MX records: ${records.map(({ value }) => value).join(', ')}. Replace them with the one above.`
            : 'We couldn\u2019t find the MX record yet. DNS changes can take a while to spread.'}
        </p>
      )}
      <div className='mt-4 flex flex-wrap items-center justify-end gap-2'>
        {zone && <TextButton onClick={() => openUrl(zone.url)}>Edit DNS at {zone.registrar}</TextButton>}
        <PrimaryButton onClick={() => setChecked(activateGmail(workspace.id) ? 'no' : 'missing')}>
          Activate Gmail
        </PrimaryButton>
      </div>
    </div>
  );
}

function UserStorage({ account }: { account: SimAccount }): React.JSX.Element {
  const { used, limit } = useStorage(account);
  return (
    <div className='w-full @2xl:w-56'>
      <StorageBar used={used} limit={limit} />
      <p className={cn('mt-1.5 text-[12px]', QUIET)}>
        {bytes(used)} of {bytes(limit)}
      </p>
    </div>
  );
}

function Billing({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const subscription = money.use((s) => s.subscriptions[workspace.subscriptionId]);
  const [source, setSource] = useState<PaySource | null>(subscription?.source ?? null);
  const [asking, setAsking] = useState(false);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState('');
  const plan = planOf(workspace);
  const ended = !subscription || subscription.status === 'canceled';
  const trial =
    subscription &&
    subscription.nextAt - workspace.createdAt <= 15 * DAY &&
    clock.now() < subscription.nextAt &&
    subscription.startedAt === workspace.createdAt;
  return (
    <div className={cn(box, 'p-5')}>
      <h2 className='flex items-center gap-3 text-[18px]'>
        <CreditCard size={20} className={LINK} aria-hidden /> Google Workspace {plan.name}
      </h2>
      <p className={cn('mt-2 text-[14px] leading-5', QUIET)}>
        {ended
          ? 'This subscription has ended. The mailbox is kept and opens again when you pay for a plan.'
          : subscription.status === 'past_due'
            ? `Your last payment was declined. We try again on ${shortDate(subscription.nextAt)}.`
            : `${trial ? 'Free trial until' : 'Next payment'} ${shortDate(subscription.nextAt)}, ${usd(subscription.amountCents)} for ${seatsOf(workspace)} ${seatsOf(workspace) === 1 ? 'user' : 'users'}, ${describeSource(subscription.source)?.title ?? 'no payment method'}.`}
      </p>
      {ended ? (
        <div className='mt-4'>
          <PayWith value={source} onChange={(next) => (setSource(next), setError(''))} autoSelect />
          {error && (
            <p role='alert' className='mt-3 text-[14px] text-[#b3261e] dark:text-[#f2b8b5]'>
              {error}
            </p>
          )}
          <div className='mt-4 flex justify-end'>
            <PrimaryButton
              disabled={!source}
              onClick={() => {
                const result = renewWorkspace(workspace.id, source!);
                if (result.ok) toast('Subscription renewed');
                else setError(result.error);
              }}
            >
              Pay {usd(monthlyCents(workspace))}
            </PrimaryButton>
          </div>
        </div>
      ) : paying ? (
        <div className='mt-4'>
          <PayWith value={source} onChange={setSource} autoSelect />
          <div className='mt-4 flex justify-end gap-2'>
            <TextButton onClick={() => setPaying(false)}>Cancel</TextButton>
            <PrimaryButton
              disabled={!source}
              onClick={() => {
                payWorkspaceWith(workspace.id, source!);
                setPaying(false);
              }}
            >
              {subscription.status === 'past_due' ? `Pay ${usd(subscription.amountCents)}` : 'Save'}
            </PrimaryButton>
          </div>
        </div>
      ) : asking ? (
        <div className='mt-4 rounded-xl bg-[#f9dedc] p-4 text-[14px] leading-5 text-[#410e0b] dark:bg-[#8c1d18] dark:text-[#f9dedc]'>
          <p>
            {workspace.adminEmail} stops working immediately, and mail to {workspace.domain} is no longer
            delivered.
          </p>
          <div className='mt-3 flex gap-5 font-medium underline'>
            <button type='button' onClick={() => (cancelWorkspace(workspace.id), setAsking(false))}>
              Cancel subscription
            </button>
            <button type='button' onClick={() => setAsking(false)}>
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className='mt-5'>
            <SelectField
              label='Plan'
              value={workspace.plan}
              onChange={(id) => changePlan(workspace.id, id as WorkspacePlan['id'])}
              options={WORKSPACE_PLANS.map(({ id, name, monthlyCents }) => [
                id,
                `${name}, ${usd(monthlyCents)} per user / month`
              ])}
            />
          </div>
          <div className='mt-3 flex flex-wrap justify-end gap-2'>
            <TextButton onClick={() => setAsking(true)}>Cancel subscription</TextButton>
            <TextButton onClick={() => setPaying(true)}>
              {subscription.status === 'past_due' ? 'Fix payment' : 'Change payment method'}
            </TextButton>
          </div>
        </>
      )}
    </div>
  );
}

/** /users: who has a mailbox at the domain, and which other addresses lead to the administrator. */
function People({ workspace, admin }: { workspace: Workspace; admin: ReactNode }): React.JSX.Element {
  const employees = useEmployees();
  const people = actors.use((s) => s.byId);
  const staff = workspace.staff ?? [];
  const without = employees.filter(({ actorId }) => !staff.includes(actorId));
  const [who, setWho] = useState('');
  const [username, setUsername] = useState('');
  const [alias, setAlias] = useState('');
  const [error, setError] = useState<{ field: 'user' | 'alias'; text: string } | null>(null);
  const chosen = without.find(({ actorId }) => actorId === who) ?? without[0];
  const suggestion = (actorId: Id | undefined): string =>
    (people[actorId ?? '']?.name ?? '')
      .split(' ')[0]
      .normalize('NFD')
      .toLowerCase()
      .replace(/[^a-z]/g, '');
  const name = username || suggestion(chosen?.actorId);
  const remove = 'ml-auto shrink-0 text-[14px]';
  return (
    <>
      {admin}
      {staff.map((actorId) => {
        const actor = people[actorId];
        const job = employees.find((employee) => employee.actorId === actorId);
        return (
          <div key={actorId} className={cn(box, 'flex items-center gap-4 p-5')}>
            <Avatar name={actor?.name ?? '?'} src={actor?.avatarUrl} size={40} />
            <div className='min-w-0 flex-1 text-[14px]'>
              <p className='truncate font-medium'>{actor?.name}</p>
              <p className={cn('truncate', QUIET)}>{actor?.handles.email}</p>
              <p className={QUIET}>{job?.title ?? 'No longer with the company'}</p>
            </div>
            <TextButton className={remove} onClick={() => removeUser(workspace.id, actorId)}>
              Delete user
            </TextButton>
          </div>
        );
      })}
      <form
        className={cn(box, 'flex flex-col gap-5 p-5')}
        onSubmit={(event) => {
          event.preventDefault();
          const problem = chosen && addUser(workspace.id, chosen.actorId, name);
          setError(problem ? { field: 'user', text: problem } : null);
          if (!problem) setUsername('');
        }}
      >
        <div>
          <h2 className='text-[18px]'>Add a user</h2>
          <p className={cn('mt-1 text-[14px] leading-5', QUIET)}>
            {without.length
              ? `Gives an employee a mailbox for ${usd(planOf(workspace).monthlyCents)} per month.`
              : employees.length
                ? 'Everyone who works for you has a mailbox.'
                : 'Nobody works for you yet. People you hire can get a mailbox here.'}
          </p>
        </div>
        {chosen && (
          <>
            <SelectField
              label='Employee'
              value={chosen.actorId}
              onChange={(id) => (setWho(id), setUsername(''), setError(null))}
              options={without.map(({ actorId, title }) => [
                actorId,
                `${people[actorId]?.name ?? 'Employee'}, ${title}`
              ])}
            />
            <Field
              label='Username'
              value={name}
              onChange={(value) => (setUsername(value), setError(null))}
              hint={`${name || 'name'}@${workspace.domain}`}
              error={error?.field === 'user' ? error.text : null}
            />
            <div className='flex justify-end'>
              <PrimaryButton type='submit'>Add user</PrimaryButton>
            </div>
          </>
        )}
      </form>
      <form
        className={cn(box, 'flex flex-col gap-4 p-5')}
        onSubmit={(event) => {
          event.preventDefault();
          const problem = addAlias(workspace.id, alias);
          setError(problem ? { field: 'alias', text: problem } : null);
          if (!problem) setAlias('');
        }}
      >
        <div>
          <h2 className='text-[18px]'>Alternate email addresses</h2>
          <p className={cn('mt-1 text-[14px] leading-5', QUIET)}>
            Mail to these addresses arrives in {workspace.adminEmail}, which can also send from them. They
            cost nothing extra.
          </p>
        </div>
        {workspace.aliases?.map((email) => (
          <p key={email} className='flex items-center gap-3 text-[14px]'>
            <span className='min-w-0 truncate'>{email}</span>
            <TextButton className={remove} onClick={() => removeAlias(workspace.id, email)}>
              Remove
            </TextButton>
          </p>
        ))}
        <Field
          label='Address'
          value={alias}
          onChange={(value) => (setAlias(value), setError(null))}
          hint={`${alias.trim().toLowerCase() || 'hello'}@${workspace.domain}`}
          error={error?.field === 'alias' ? error.text : null}
        />
        <div className='flex justify-end'>
          <PrimaryButton type='submit' disabled={!alias.trim()}>
            Add address
          </PrimaryButton>
        </div>
      </form>
    </>
  );
}

const ADMIN: [path: string, label: string, icon: typeof House][] = [
  ['/', 'Home', House],
  ['/users', 'Users', Users],
  ['/domains', 'Domains', Globe],
  ['/billing', 'Billing', CreditCard]
];

function Admin({
  workspaces,
  page,
  navigate,
  add
}: {
  workspaces: Workspace[];
  page: string;
  navigate: SurfaceProps['navigate'];
  add: () => void;
}): React.JSX.Element {
  const accounts = accountsState.use((s) => s.accounts);
  const [id, setId] = useState(workspaces.at(-1)!.id);
  const workspace = workspaces.find((w) => w.id === id) ?? workspaces[0];
  const account = accounts[workspace.accountId];
  const paused = !!account?.restriction && subscriptionOf(workspace)?.status === 'canceled';
  const user = account && (
    <div className={cn(box, 'flex flex-wrap items-center gap-4 p-5')}>
      <Avatar name={account.displayName} src={account.avatarUrl} size={40} />
      <div className='min-w-0 flex-1 text-[14px]'>
        <p className='truncate font-medium'>{account.displayName}</p>
        <p className={cn('truncate', QUIET)}>{account.email}, Super Admin</p>
        <p
          className={cn(
            account.restriction ? 'text-[#b3261e] dark:text-[#f2b8b5]' : 'text-[#146c2e] dark:text-[#6dd58c]'
          )}
        >
          {account.restriction ? 'Suspended' : 'Active'}
        </p>
      </div>
      <UserStorage account={account} />
    </div>
  );
  return (
    <div className={cn('flex h-full flex-col bg-[#f0f4f9] font-google dark:bg-[#0e0e0e]', INK)}>
      <header className='flex h-16 shrink-0 items-center gap-2 px-4 @3xl:px-6'>
        <BrandLogo brand='google' size={24} />
        <span className='text-[20px]'>Admin</span>
        {workspaces.length > 1 ? (
          <select
            value={workspace.id}
            onChange={(event) => setId(event.target.value)}
            aria-label='Organization'
            className='ml-auto h-10 max-w-[55%] rounded-lg bg-transparent px-2 text-[14px] [&>option]:text-black'
          >
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.organisation}
              </option>
            ))}
          </select>
        ) : (
          <span className={cn('ml-auto truncate text-[14px]', QUIET)}>{workspace.organisation}</span>
        )}
      </header>
      <div className='flex min-h-0 flex-1 flex-col @3xl:flex-row'>
        <nav
          aria-label='Admin console'
          className='no-scrollbar flex shrink-0 gap-1 overflow-x-auto px-3 pb-2 @3xl:w-60 @3xl:flex-col @3xl:px-0 @3xl:pr-4'
        >
          {ADMIN.map(([to, label, Icon]) => (
            <button
              key={to}
              type='button'
              aria-current={page === to ? 'page' : undefined}
              onClick={() => navigate(to)}
              className={cn(
                'flex h-10 shrink-0 items-center gap-3 rounded-full px-4 text-[14px] font-medium @3xl:h-12 @3xl:rounded-l-none @3xl:pl-6',
                page === to
                  ? 'bg-[#d3e3fd] text-[#041e49] dark:bg-[#0842a0] dark:text-[#d3e3fd]'
                  : 'hover:bg-black/5 dark:hover:bg-white/6'
              )}
            >
              <Icon size={18} aria-hidden />
              {label}
            </button>
          ))}
        </nav>
        <main className='thin-scrollbar min-w-0 flex-1 overflow-y-auto px-4 pt-2 pb-10 @3xl:px-8'>
          <div className='flex max-w-[860px] flex-col gap-4'>
            <h1 className='text-[24px]'>
              {page === '/' ? `Welcome to ${workspace.organisation}` : ADMIN.find(([to]) => to === page)?.[1]}
            </h1>
            {page === '/' && (
              <>
                <MailSetup workspace={workspace} paused={paused} />
                {user}
                <Billing key={workspace.id} workspace={workspace} />
              </>
            )}
            {page === '/users' && <People key={workspace.id} workspace={workspace} admin={user} />}
            {page === '/domains' && (
              <>
                <MailSetup workspace={workspace} paused={paused} />
                <div>
                  <TextButton onClick={add}>Add another domain</TextButton>
                </div>
              </>
            )}
            {page === '/billing' && <Billing key={workspace.id} workspace={workspace} />}
          </div>
        </main>
      </div>
    </div>
  );
}

/** workspace.google.com (plans, sign-up) and admin.google.com (setup, users, billing). */
export default function WorkspaceSite({ path, host, navigate }: SurfaceProps): React.JSX.Element {
  const workspaces = gmail.use((s) => Object.values(s.workspaces));
  const url = new URL(path, `https://${host || 'admin.google.com'}`);
  const page = url.pathname.replace(/\/+$/, '') || '/';
  const admin = (): void =>
    host === 'admin.google.com' ? navigate('/') : openUrl('https://admin.google.com/', { newTab: false });
  if (page === '/signup')
    return (
      <SignUp
        plan={url.searchParams.get('plan')}
        onDone={host === 'admin.google.com' ? () => navigate('/', { replace: true }) : admin}
        onBack={() => navigate('/')}
      />
    );
  if (host === 'admin.google.com' && workspaces.length)
    return (
      <Admin
        workspaces={workspaces}
        page={ADMIN.some(([to]) => to === page) ? page : '/'}
        navigate={navigate}
        add={() => navigate('/signup')}
      />
    );
  return (
    <Pricing
      start={(plan) => navigate(`/signup?plan=${plan}`)}
      signIn={workspaces.length ? admin : undefined}
    />
  );
}
