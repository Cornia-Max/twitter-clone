import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { continueWithGoogle, openApp, openUrl } from '@/os/api';
import { createAccount, signIn } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { useCompany } from '@/world/company';
import { money, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { deadlineFor, firstPaydays, periodOf, PLANS, setUpPayroll } from '../../engine/payroll';
import { whenText } from '../../engine/situation';
import { payroll } from '../../engine/state';
import { dayText, parseDay } from '../../engine/worktime';
import { Btn, Card, Facts, Input, Note, Pick, Problem, useNav, Wordmark } from './kit';
import { SERVICE } from './app';

const Frame = ({
  children,
  mark = <Wordmark className='h-[32px]' />
}: {
  children: React.ReactNode;
  mark?: React.ReactNode;
}): React.JSX.Element => (
  <div className='flex h-full flex-col overflow-y-auto'>
    <header className='flex h-[72px] shrink-0 items-center px-5 @3xl:px-10'>{mark}</header>
    <main className='mx-auto w-full max-w-[460px] flex-1 px-5 pt-4 pb-10 @3xl:pt-10'>{children}</main>
  </div>
);
/** The door of a product: an account by email or with Google. */
export function SignIn({
  service = SERVICE,
  name = 'Gusto',
  mark = <Wordmark className='h-[32px]' />,
  known = !!payroll.get().setup,
  headline = 'Payroll and HR your team will love',
  text = 'Create an account to pay your people, file payroll taxes and offer benefits.'
}: {
  service?: string;
  name?: string;
  mark?: React.ReactNode;
  /** Somebody has been here before. */
  known?: boolean;
  headline?: string;
  text?: string;
}): React.JSX.Element {
  const mail = playerEmail()?.email ?? '';
  const [mode, setMode] = useState<'in' | 'up'>(known ? 'in' : 'up');
  const [email, setEmail] = useState(mail);
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (): Promise<void> => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setProblem('Enter a valid email address.');
    setBusy(true);
    try {
      if (mode === 'in') {
        const result = await signIn(service, email.trim(), password);
        if (!result.ok)
          setProblem(
            result.error === 'unknown'
              ? 'We don’t know this email address. Create an account instead.'
              : 'That email and password don’t match.'
          );
        return;
      }
      if (password.length < 8) return setProblem('The password needs at least 8 characters.');
      await createAccount({ service, displayName: playerName(), email: email.trim(), password });
    } finally {
      setBusy(false);
    }
  };
  const google = async (): Promise<void> => {
    const who = await continueWithGoogle({ service, appName: name });
    if (who)
      await createAccount({
        service,
        displayName: who.name,
        email: who.email,
        avatarUrl: who.avatarUrl
      });
  };
  return (
    <Frame mark={mark}>
      <h1 className='text-[30px] leading-9 font-semibold'>{mode === 'in' ? 'Sign in' : headline}</h1>
      <p className='mt-2 text-[15px] leading-6 text-(--g-soft)'>
        {mode === 'in' ? 'Good to have you back.' : text}
      </p>
      <form
        className='mt-6 space-y-4'
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Input
          label='Work email'
          type='email'
          autoComplete='off'
          value={email}
          onChange={({ target }) => (setEmail(target.value), setProblem(''))}
        />
        <Input
          label='Password'
          type='password'
          autoComplete='new-password'
          value={password}
          hint='Simulated sign-in. Don’t use a real password.'
          onChange={({ target }) => (setPassword(target.value), setProblem(''))}
        />
        <Problem>{problem}</Problem>
        <Btn type='submit' className='h-12 w-full' disabled={busy || !email || !password}>
          {mode === 'in' ? 'Sign in' : 'Create account'}
        </Btn>
        <Btn look='line' className='h-12 w-full' onClick={() => void google()}>
          <GoogleG /> Continue with Google
        </Btn>
      </form>
      <p className='mt-6 text-center text-[15px]'>
        {mode === 'in' ? `New to ${name}?` : 'Already have an account?'}{' '}
        <button
          type='button'
          className='font-semibold text-(--g-teal) underline underline-offset-3'
          onClick={() => (setMode(mode === 'in' ? 'up' : 'in'), setProblem(''))}
        >
          {mode === 'in' ? 'Create an account' : 'Sign in'}
        </button>
      </p>
    </Frame>
  );
}
const GoogleG = (): React.JSX.Element => (
  <svg viewBox='0 0 48 48' width={18} aria-hidden>
    <path
      fill='#EA4335'
      d='M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z'
    />
    <path
      fill='#4285F4'
      d='M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z'
    />
    <path
      fill='#FBBC05'
      d='M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z'
    />
    <path
      fill='#34A853'
      d='M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z'
    />
  </svg>
);

/** What Gusto needs to know before it can pay anybody. */
export function Setup(): React.JSX.Element {
  const { navigate } = useNav();
  const company = useCompany();
  const accounts = money.use((s) =>
    Object.values(s.accounts).filter(
      (a) => a.owner === 'business' && a.kind === 'checking' && a.status === 'active'
    )
  );
  const [paydays] = useState(() => firstPaydays());
  const [accountId, setAccount] = useState('');
  const [plan, setPlan] = useState<keyof typeof PLANS>('simple');
  const [firstPayday, setFirst] = useState(paydays[0]);
  const [problem, setProblem] = useState('');
  const chosen = accountId || accounts[0]?.id;
  const registered = company?.status === 'active';
  const ein = !!company?.ein || company?.type === 'Sole Proprietorship';
  const day = parseDay(firstPayday)!;
  const period = periodOf(day);
  const missing = !registered
    ? {
        title: 'Your company comes first',
        text: company
          ? `${company.name} is not active yet. Payroll can start as soon as the state has approved it.`
          : 'Only a registered company can run payroll. The Company app founds one in a minute.',
        label: company ? 'Check the status' : 'Start a company',
        url: company ? 'https://stripe.com/atlas' : undefined
      }
    : !ein
      ? {
          title: 'You need an EIN',
          text: 'The IRS gives every employer a number for payroll taxes. It is free.',
          label: 'Get an EIN',
          url: 'https://www.irs.gov/ein'
        }
      : !accounts.length
        ? {
            title: 'Connect a business bank account',
            text: 'Wages and taxes are taken from a checking account in the name of the company, not from your own.',
            label: 'Open one with Mercury',
            url: 'https://mercury.com'
          }
        : null;
  return (
    <Frame>
      <h1 className='text-[28px] leading-9 font-semibold'>Let’s set up payroll</h1>
      <p className='mt-2 text-[15px] leading-6 text-(--g-soft)'>
        After this, every payday takes a few minutes.
      </p>
      {missing ? (
        <Card className='mt-6 p-5'>
          <h2 className='text-[18px] font-semibold'>{missing.title}</h2>
          <p className='mt-1.5 text-[15px] leading-6 text-(--g-soft)'>{missing.text}</p>
          <Btn
            className='mt-4'
            onClick={() => (missing.url ? openUrl(missing.url, { preferApp: true }) : openApp('company'))}
          >
            {missing.label} <ChevronRight size={18} />
          </Btn>
        </Card>
      ) : (
        <div className='mt-6 space-y-5'>
          <Card className='px-4'>
            <Facts
              rows={[
                ['Company', company!.legalName],
                ['EIN', company!.ein ?? 'Your Social Security number is used'],
                ['Registered in', company!.state]
              ]}
            />
          </Card>
          <Pick label='Pay from' value={chosen} onChange={({ target }) => setAccount(target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ··{a.number.slice(-4)} ({usd(a.balanceCents)})
              </option>
            ))}
          </Pick>
          <fieldset>
            <legend className='mb-1.5 text-[14px] font-semibold'>Plan</legend>
            <div className='grid gap-2'>
              {(Object.keys(PLANS) as (keyof typeof PLANS)[]).map((key) => (
                <label
                  key={key}
                  className='flex cursor-pointer items-start gap-3 rounded-md border border-(--g-edge) p-4 has-checked:border-(--g-teal) has-checked:bg-(--g-tint)'
                >
                  <input
                    type='radio'
                    name='plan'
                    checked={plan === key}
                    className='shrink-0 mt-1 size-4 accent-(--g-teal)'
                    onChange={() => setPlan(key)}
                  />
                  <span className='text-[15px] leading-6'>
                    <b className='font-semibold'>{PLANS[key].name}</b>
                    <span className='block text-(--g-soft)'>
                      {usd(PLANS[key].baseCents)} a month plus {usd(PLANS[key].personCents)} per person
                    </span>
                    <span className='block text-[14px] text-(--g-soft)'>
                      {key === 'simple'
                        ? 'Payroll, payroll taxes, health insurance and 401(k)'
                        : 'Everything in Simple, plus the org chart and performance reviews'}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <Pick
            label='First payday'
            value={firstPayday}
            hint={`Pays for ${dayText(period.from)} to ${dayText(period.to)}. Run it before ${whenText(deadlineFor(day))}. After that, every two weeks.`}
            onChange={({ target }) => setFirst(target.value)}
          >
            {paydays.map((key) => (
              <option key={key} value={key}>
                {dayText(parseDay(key)!, { weekday: true, year: true })}
              </option>
            ))}
          </Pick>
          {!!problem && <Note tone='bad'>{problem}</Note>}
          <Btn
            className='h-12 w-full'
            onClick={() => {
              const result = setUpPayroll({ accountId: chosen, plan, firstPayday });
              if (result.ok) navigate('/home', { replace: true });
              else setProblem(result.message);
            }}
          >
            Finish setup
          </Btn>
        </div>
      )}
    </Frame>
  );
}
