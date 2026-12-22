import { useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { useNow } from '@/kernel/clock';
import { Avatar } from '@/ui/avatar';
import { openUrl } from '@/os/api';
import { usePlayer } from '@/world/player';
import { isAddress } from '../engine/addresses';
import { openGoogleAccount } from './engine';
import {
  ageAt,
  birthdayProblem,
  isTaken,
  passwordProblem,
  phoneProblem,
  suggestions,
  usernameProblem
} from './names';
import { AccountChip, Card, Field, InlineLink, PasswordFields, QUIET, RadioRow, SelectField } from './parts';
import { CodeField, useCode } from './code-field';
import type { SimAccount } from '@/contracts/identity';

export const SIGN_UP_STEPS = [
  'name',
  'basics',
  'username',
  'password',
  'phone',
  'code',
  'recovery',
  'review',
  'terms',
  'underage'
] as const;
export type SignUpStep = (typeof SIGN_UP_STEPS)[number];

const MONTHS = 'January February March April May June July August September October November December'
  .split(' ')
  .map((name, i): [string, string] => [String(i + 1), name]);
const GENDERS: [string, string][] = [
  ['Female', 'Female'],
  ['Male', 'Male'],
  ['Rather not say', 'Rather not say'],
  ['Custom', 'Custom']
];

interface Props {
  step: SignUpStep;
  go: (step: SignUpStep) => void;
  onDone: (account: SimAccount) => void;
  onSignIn: () => void;
}

export function SignUp({ step: wanted, go, onDone, onSignIn }: Props): React.JSX.Element {
  const player = usePlayer();
  // The phone knows who it belongs to and fills the form in, as Autofill does.
  const [born = '', bornMonth = '', bornDay = ''] = player?.birthday.split('-') ?? [];
  const [form, setForm] = useState({
    firstName: player?.firstName ?? '',
    lastName: player?.lastName ?? '',
    month: bornMonth && String(Number(bornMonth)),
    day: bornDay && String(Number(bornDay)),
    year: born,
    gender: '',
    customGender: '',
    choice: 0,
    username: '',
    password: '',
    confirm: '',
    phone: player?.phone ?? '',
    recovery: ''
  });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form, string | null>>>({});
  const [reached, setReached] = useState(0);
  const [busy, setBusy] = useState(false);
  const { code, setValue, request, check } = useCode(clock.now);
  useNow(60_000);

  // After a reload the answers are gone, and so are the steps that depended on them.
  const step = SIGN_UP_STEPS.indexOf(wanted) > reached && wanted !== 'underage' ? 'name' : wanted;
  const set = (key: keyof typeof form) => (value: string | number) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: null }));
  };
  const advance = (next: SignUpStep): void => {
    setReached((r) => Math.max(r, SIGN_UP_STEPS.indexOf(next)));
    setBusy(true);
    setTimeout(() => {
      setBusy(false);
      go(next);
    }, 350);
  };
  const fail = (problems: typeof errors): boolean => {
    const real = Object.fromEntries(Object.entries(problems).filter(([, problem]) => problem));
    setErrors(real);
    return Object.keys(real).length > 0;
  };

  const offers =
    step === 'username' ? suggestions(form.firstName, form.lastName, Number(form.year) || 1990) : [];
  const own = form.choice >= offers.length;
  const username = own
    ? form.username
        .trim()
        .toLowerCase()
        .replace(/@gmail\.com$/, '')
    : offers[form.choice];
  const email = `${form.username}@gmail.com`;
  const name = `${form.firstName} ${form.lastName}`.trim();

  switch (step) {
    case 'name':
      return (
        <Card
          step={step}
          title='Create a Google Account'
          subtitle='Enter your name'
          busy={busy}
          other={{ label: 'Sign in instead', run: onSignIn }}
          next={{
            label: 'Next',
            run: () => {
              const first = form.firstName.trim();
              const problem = !first
                ? 'Enter first name'
                : /[<>@#$%*{}|\\/\d]/.test(`${first}${form.lastName}`)
                  ? 'Are you sure you entered your name correctly?'
                  : null;
              if (!fail({ firstName: problem })) advance('basics');
            }
          }}
        >
          <div className='flex flex-col gap-6'>
            <Field
              label='First name'
              name='firstName'
              value={form.firstName}
              onChange={set('firstName')}
              error={errors.firstName}
            />
            <Field
              label='Last name (optional)'
              name='lastName'
              value={form.lastName}
              onChange={set('lastName')}
            />
          </div>
        </Card>
      );
    case 'basics':
      return (
        <Card
          step={step}
          title='Basic information'
          subtitle='Enter your birthday and gender'
          busy={busy}
          next={{
            label: 'Next',
            run: () => {
              const problem = birthdayProblem(form, clock.now());
              if (
                fail({
                  day: problem,
                  gender: !form.gender ? 'Please select your gender' : null,
                  customGender:
                    form.gender === 'Custom' && !form.customGender.trim() ? 'Please enter your gender' : null
                })
              )
                return;
              const age = ageAt({ year: +form.year, month: +form.month, day: +form.day }, clock.now());
              advance(age < 13 ? 'underage' : 'username');
            }
          }}
        >
          <div className='grid grid-cols-3 gap-3'>
            <SelectField
              label='Month'
              value={form.month}
              onChange={set('month')}
              options={MONTHS}
              error={!!errors.day}
            />
            <Field
              label='Day'
              name='day'
              inputMode='numeric'
              maxLength={2}
              value={form.day}
              onChange={(v) => set('day')(v.replace(/\D/g, ''))}
              error={!!errors.day}
            />
            <Field
              label='Year'
              name='year'
              inputMode='numeric'
              maxLength={4}
              value={form.year}
              onChange={(v) => (set('year')(v.replace(/\D/g, '')), setErrors((e) => ({ ...e, day: null })))}
              error={!!errors.day}
            />
          </div>
          {errors.day && (
            <p role='alert' className='mt-1 text-[12px] text-[#b3261e] dark:text-[#f2b8b5]'>
              {errors.day}
            </p>
          )}
          <SelectField
            className='mt-6'
            label='Gender'
            value={form.gender}
            onChange={set('gender')}
            options={GENDERS}
            error={errors.gender}
          />
          {form.gender === 'Custom' && (
            <Field
              className='mt-6'
              label='What&rsquo;s your gender?'
              value={form.customGender}
              onChange={set('customGender')}
              error={errors.customGender}
            />
          )}
          <p className='mt-4 text-[14px]'>
            <InlineLink onClick={() => openUrl('https://support.google.com/accounts/answer/1733224')}>
              Why we ask for birthday and gender
            </InlineLink>
          </p>
        </Card>
      );
    case 'underage':
      return (
        <Card
          step={step}
          title='Can&rsquo;t create account'
          subtitle='You do not meet certain age requirements, so Google could not create your account.'
          next={{ label: 'Back', run: () => go('basics') }}
        />
      );
    case 'username':
      return (
        <Card
          step={step}
          title='Choose your Gmail address'
          subtitle='Pick a Gmail address or create your own'
          busy={busy}
          next={{
            label: 'Next',
            run: () => {
              const problem = own
                ? (usernameProblem(form.username) ??
                  (isTaken(username) ? 'That username is taken. Try another.' : null))
                : null;
              if (fail({ username: problem })) return;
              setForm((f) => ({ ...f, username }));
              advance('password');
            }
          }}
        >
          <div role='radiogroup' aria-label='Gmail address'>
            {offers.map((offer, i) => (
              <RadioRow key={offer} checked={form.choice === i} onChange={() => set('choice')(i)}>
                {offer}@gmail.com
              </RadioRow>
            ))}
            <RadioRow checked={own} onChange={() => set('choice')(offers.length)}>
              Create your own Gmail address
            </RadioRow>
          </div>
          {own && (
            <Field
              className='mt-3'
              label='Create a Gmail address'
              name='username'
              autoCapitalize='none'
              spellCheck={false}
              value={form.username}
              onChange={set('username')}
              error={errors.username}
              suffix='@gmail.com'
              hint='You can use letters, numbers & periods'
            />
          )}
        </Card>
      );
    case 'password':
      return (
        <Card
          step={step}
          title='Create a strong password'
          subtitle='Create a strong password with a mix of letters, numbers and symbols'
          busy={busy}
          next={{
            label: 'Next',
            run: () => {
              const problem = passwordProblem(form.password, [form.firstName, form.lastName, form.username]);
              const mismatch =
                !problem && form.password !== form.confirm
                  ? form.confirm
                    ? 'Those passwords didn\u2019t match. Try again.'
                    : 'Confirm your password'
                  : null;
              if (!fail({ password: problem, confirm: mismatch })) advance('phone');
            }
          }}
        >
          <PasswordFields
            isNew
            value={form.password}
            onChange={set('password')}
            confirm={form.confirm}
            onConfirm={set('confirm')}
            error={errors.password}
            confirmError={errors.confirm}
          />
        </Card>
      );
    case 'phone':
      return (
        <Card
          step={step}
          title='Confirm you&rsquo;re not a robot'
          subtitle='Get a verification code sent to your phone'
          busy={busy}
          next={{
            label: 'Next',
            run: () => {
              if (fail({ phone: phoneProblem(form.phone, player?.phone) })) return;
              request();
              advance('code');
            }
          }}
        >
          <Field
            label='Phone number'
            type='tel'
            inputMode='tel'
            name='phone'
            value={form.phone}
            onChange={set('phone')}
            error={errors.phone}
          />
          <p className={cn('mt-4 text-[14px] leading-5', QUIET)}>
            Google will verify this number via SMS (charges may apply). To make sure this number is yours,
            Google will send you a text message with a 6-digit verification code.
          </p>
        </Card>
      );
    case 'code':
      return (
        <Card
          step={step}
          title='Enter the code'
          subtitle={`Enter the 6-digit verification code sent to ${form.phone} to confirm you got the text message`}
          busy={busy}
          next={{ label: 'Next', run: () => check() && advance('recovery') }}
        >
          <CodeField code={code} setValue={setValue} request={request} />
        </Card>
      );
    case 'recovery':
      return (
        <Card
          step={step}
          title='Add recovery email'
          subtitle='The address where Google can contact you if there&rsquo;s unusual activity in your account or if you get locked out.'
          busy={busy}
          other={{
            label: 'Skip',
            run: () => (setForm((f) => ({ ...f, recovery: '' })), setErrors({}), advance('review'))
          }}
          next={{
            label: 'Next',
            run: () => {
              const typed = form.recovery.trim().toLowerCase();
              const problem = !typed
                ? 'Enter an email address'
                : !isAddress(typed)
                  ? 'Enter a valid email address'
                  : typed === email
                    ? 'Your recovery email has to be a different address'
                    : null;
              if (!fail({ recovery: problem })) advance('review');
            }
          }}
        >
          <Field
            label='Recovery email'
            type='email'
            name='recovery'
            autoCapitalize='none'
            value={form.recovery}
            onChange={set('recovery')}
            error={errors.recovery}
          />
        </Card>
      );
    case 'review':
      return (
        <Card
          step={step}
          title='Review your account info'
          subtitle='You can use this email address to sign in later'
          busy={busy}
          next={{ label: 'Next', run: () => advance('terms') }}
        >
          <div className='flex items-center gap-4'>
            <Avatar name={name} src={player?.avatarUrl} size={48} />
            <div className='min-w-0'>
              <p className='truncate text-[16px] font-medium'>{name}</p>
              <p className={cn('truncate text-[14px]', QUIET)}>{email}</p>
            </div>
          </div>
          <p className='mt-6 text-[14px]'>{form.phone}</p>
          {form.recovery && <p className={cn('mt-1 text-[14px]', QUIET)}>Recovery email: {form.recovery}</p>}
        </Card>
      );
    case 'terms':
      return (
        <Card
          step={step}
          title='Privacy and Terms'
          chip={<AccountChip account={{ displayName: name, email, avatarUrl: player?.avatarUrl }} />}
          busy={busy}
          next={{
            label: 'I agree',
            run: () => {
              setBusy(true);
              void openGoogleAccount({
                firstName: form.firstName.trim(),
                lastName: form.lastName.trim(),
                birthday: `${form.year}-${form.month.padStart(2, '0')}-${form.day.padStart(2, '0')}`,
                gender: form.gender === 'Custom' ? form.customGender.trim() : form.gender,
                username: form.username,
                password: form.password,
                phone: form.phone,
                recoveryEmail: form.recovery.trim() || undefined
              }).then(onDone);
            }
          }}
        >
          <div className='space-y-4 text-[14px] leading-5'>
            <p>
              To create a Google Account, you&rsquo;ll need to agree to the{' '}
              <InlineLink onClick={() => openUrl('https://policies.google.com/terms')}>
                Terms of Service
              </InlineLink>{' '}
              below.
            </p>
            <p>
              In addition, when you create an account, Google processes your information as described in its{' '}
              <InlineLink onClick={() => openUrl('https://policies.google.com/privacy')}>
                Privacy Policy
              </InlineLink>
              , including these key points:
            </p>
            <p className='font-medium'>Data processed when you use Google</p>
            <ul className='list-disc space-y-2 pl-5'>
              <li>
                When you set up a Google Account, information you give is stored, like your name, email
                address, and telephone number.
              </li>
              <li>
                When you use Google services to do things like write a message in Gmail or comment on a
                YouTube video, the information you create is stored.
              </li>
            </ul>
            <p className='font-medium'>You&rsquo;re in control</p>
            <p>
              Depending on your account settings, some of this data may be associated with your Google
              Account. You can control how it is collected and used at any time in My Account
              (myaccount.google.com).
            </p>
            <p
              className={cn(
                'border-t border-[#c4c7c5] pt-4 text-[12px] leading-4 dark:border-[#444746]',
                QUIET
              )}
            >
              This account exists only in Mirrorworld. It is stored in this browser and is not a real Google
              Account.
            </p>
          </div>
        </Card>
      );
  }
}
