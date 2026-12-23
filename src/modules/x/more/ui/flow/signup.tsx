import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { clock, HOUR } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { pickFile } from '@/ui/file-picker';
import { accountsOf, checkCode, createAccount, sendCode } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { getPlayer, playerName } from '@/world/player';
import {
  checkHandle,
  setHandle,
  suggestHandles,
  TOPICS,
  updateProfile,
  updateXSettings,
  useMe,
  useWhoToFollow
} from '../../../engine';
import {
  AvatarImage,
  chooseInterests,
  FAKE_PASSWORD,
  Field,
  Frame,
  GoogleButton,
  Icon,
  LabelledSelect,
  numbers,
  Or,
  Title,
  to,
  useActions,
  useNav,
  UserCell,
  XButton,
  topicName
} from '../../../ui';
import { CheckRow } from '../parts';
import type { MoreScreenProps } from '../../../ui';
import type { StoredAccount, Topic } from '../../../engine';
import type { Ms } from '@/contracts/common';

const YEAR = 365.25 * 86_400_000;
const MONTHS = Array.from({ length: 12 }, (_, value) => ({
  value,
  label: new Date(2000, value, 1).toLocaleString('en-US', { month: 'long' })
}));
const BEFORE = ['create', 'customize', 'code', 'password'] as const;
const AFTER = ['photo', 'bio', 'username', 'language', 'notifications', 'interests', 'follow'] as const;
type Step = (typeof BEFORE)[number] | (typeof AFTER)[number];
const ALL: Step[] = [...BEFORE, ...AFTER];

interface Draft {
  at: Ms;
  step: Step;
  name: string;
  by: 'phone' | 'email';
  phone: string;
  email: string;
  birth: { y: number; m: number; d: number };
  personal: boolean;
}
/** How far somebody got, for when the page is reloaded in the middle. Never the password. */
const unfinished = createSlice('x.signup', () => ({ draft: undefined as Draft | undefined }));
/** Only the first sign-up on this page can be one that was interrupted. */
let opened = false;
const forget = (): void => unfinished.set((s) => void (s.draft = undefined));

const LANGUAGES = [
  'English',
  'Spanish',
  'Japanese',
  'Portuguese',
  'German',
  'French',
  'Italian',
  'Hindi',
  'Arabic',
  'Korean'
];

/** X's sign-up: the account exists after the password; the rest fills in the profile and can be skipped. */
export default function Signup({ path }: MoreScreenProps): React.JSX.Element {
  const { navigate, close, scroller } = useNav();
  const { toast } = useActions();
  const me = useMe();
  const wanted = new URLSearchParams(path.split('?')[1]).get('step');
  const player = getPlayer();
  const [born] = useState(() => new Date(`${player?.birthday ?? '2000-01-01'}T12:00:00`));
  const [before] = useState(() => {
    const { draft } = unfinished.get();
    const isAfter = AFTER.some((s) => s === draft?.step);
    return !opened && draft && clock.now() - draft.at < HOUR && (!isAfter || me) ? draft : undefined;
  });
  const [step, setStep] = useState<Step>(
    me && AFTER.some((s) => s === wanted) ? (wanted as Step) : (before?.step ?? 'create')
  );
  /** Another one, for a company perhaps: X takes an address only once. */
  const [second] = useState(() => accountsOf('x').length > 0);
  const [name, setName] = useState(before?.name ?? (player && !second ? playerName() : ''));
  const [by, setBy] = useState(before?.by ?? (playerEmail() && !second ? 'email' : 'phone'));
  const [phone, setPhone] = useState(before?.phone ?? player?.phone ?? '');
  const [email, setEmail] = useState(before?.email ?? playerEmail()?.email ?? '');
  const [birth, setBirth] = useState(
    before?.birth ?? { y: born.getFullYear(), m: born.getMonth(), d: born.getDate() }
  );
  const [personal, setPersonal] = useState(before?.personal ?? true);
  useEffect(() => {
    opened = true;
  }, []);
  useEffect(
    () =>
      unfinished.set((s) => {
        s.draft = { at: clock.now(), step, name, by, phone, email, birth, personal };
      }),
    [step, name, by, phone, email, birth, personal]
  );
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [bio, setBio] = useState('');
  const [handle, setHandleText] = useState('');
  const [languages, setLanguages] = useState(['English']);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const thisYear = new Date(clock.now()).getFullYear();
  const options = useMemo(() => suggestHandles(name || me?.name || 'user', 4), [name, me?.name]);
  const contact = by === 'phone' ? phone.trim() : email.trim();

  const go = (next: Step): void => {
    setError(undefined);
    setStep(next);
    scroller?.scrollTo(0, 0);
  };
  const skip = (): void => {
    if (step === 'interests') chooseInterests([]);
    forward();
  };
  const forward = (): void => {
    const next = ALL[ALL.indexOf(step) + 1];
    if (next) go(next);
    else leave();
  };
  const leave = (): void => {
    forget();
    navigate(to.home, { replace: true });
  };

  const checks = (): string | undefined => {
    if (!name.trim()) return 'What’s your name?';
    if (by === 'phone') {
      const digits = phone.replace(/\D/g, '');
      if (digits.length < 10) return 'Please enter a valid phone number.';
      if (digits.slice(-10) !== player?.phone.replace(/\D/g, '').slice(-10))
        return `The code has to reach your phone. Your number here is ${player?.phone ?? 'not set yet'}.`;
    } else {
      if (!/^\S+@\S+\.\w{2,}$/.test(email.trim())) return 'Please enter a valid email.';
      const mailbox = playerEmail()?.email;
      if (!mailbox)
        return 'You have no mailbox yet. Use your phone number, or create a Google account first.';
      const known = accountsOf('google').some((a) => a.email?.toLowerCase() === email.trim().toLowerCase());
      if (!known && mailbox.toLowerCase() !== email.trim().toLowerCase())
        return `The code has to reach you. Your address here is ${mailbox}.`;
      if (accountsOf('x').some((a) => a.email?.toLowerCase() === email.trim().toLowerCase()))
        return 'Email has already been taken.';
    }
    if (clock.now() - new Date(birth.y, birth.m, birth.d).getTime() < 13 * YEAR)
      return 'You must be at least 13 years old to use X.';
    return undefined;
  };
  const send = (): void => sendCode('x', { label: 'X', channel: by === 'phone' ? 'sms' : 'email' });

  const next = async (): Promise<void> => {
    if (step === 'create') {
      const wrong = checks();
      return wrong ? setError(wrong) : forward();
    }
    if (step === 'customize') {
      send();
      return forward();
    }
    if (step === 'code') {
      const result = checkCode('x', code);
      if (result === 'ok') return forward();
      return setError(
        result === 'wrong'
          ? 'The code you entered is incorrect. Please try again.'
          : 'This code has expired. Request a new one.'
      );
    }
    if (step === 'password') {
      if (password.length < 8)
        return setError('Your password needs to be at least 8 characters. Please enter a longer one.');
      setBusy(true);
      await createAccount({
        service: 'x',
        displayName: name.trim(),
        username: options[0],
        password,
        ...(by === 'phone' ? { phone: contact } : { email: contact }),
        data: { birthday: `${birth.y}-${birth.m + 1}-${birth.d}`, personalized: personal }
      });
      setPassword('');
      setBusy(false);
      return forward();
    }
    if (step === 'bio') {
      if (bio.trim()) updateProfile({ bio: bio.trim() });
      return forward();
    }
    if (step === 'username') {
      const picked = handle.trim().replace(/^@/, '');
      if (picked && picked.toLowerCase() !== me?.handle.toLowerCase()) {
        setBusy(true);
        // Offline the real X can't be asked; free in this world is enough then.
        const free = await checkHandle(picked).catch(() => ({ ok: true }) as const);
        if (free.ok) await setHandle(picked).catch(() => null);
        setBusy(false);
        if (!free.ok) return setError(free.message);
      }
      return forward();
    }
    if (step === 'interests') chooseInterests(topics);
    if (step === 'follow') toast(`Welcome to X, ${(me?.name ?? name).split(' ')[0]}!`);
    forward();
  };

  const optional = step === 'photo' ? !me?.avatarUrl : step === 'bio' ? !bio.trim() : false;
  const ready: Partial<Record<Step, boolean>> = {
    create: !!name.trim() && !!contact,
    code: code.replace(/\D/g, '').length === 6,
    password: !!password,
    language: languages.length > 0,
    interests: topics.length >= 3,
    follow: (me?.following ?? 0) > 0
  };
  const button = (
    <>
      {step === 'notifications' ? (
        <div className='flex flex-col gap-3'>
          <XButton size='xl' type='submit' className='w-full'>
            Allow notifications
          </XButton>
          <XButton
            size='xl'
            look='outline'
            className='w-full'
            onClick={() => {
              // "For now" is not "never": the phone still says when somebody writes to the player, but no more.
              updateXSettings({
                push: { likes: false, reposts: false, replies: true, follows: false, messages: true }
              });
              forward();
            }}
          >
            Skip for now
          </XButton>
        </div>
      ) : (
        <XButton
          size='xl'
          type='submit'
          look={optional ? 'outline' : 'solid'}
          className='w-full'
          disabled={busy || ready[step] === false}
        >
          {optional
            ? 'Skip for now'
            : step === 'create' || step === 'customize'
              ? 'Next'
              : step === 'password'
                ? 'Sign up'
                : 'Next'}
        </XButton>
      )}
      {(step === 'interests' || step === 'follow') && (
        <button
          type='button'
          className='mt-4 w-full text-center text-(--x-dim) hover:underline'
          onClick={skip}
        >
          Skip for now
        </button>
      )}
    </>
  );
  const undo = BEFORE.indexOf(step as 'create') > 0;
  return (
    <Frame
      back={undo}
      onBack={() => {
        if (undo) go(ALL[ALL.indexOf(step) - 1]);
        else if (step === 'create') {
          forget();
          close();
        } else leave();
      }}
      onSubmit={() => void next()}
      footer={button}
    >
      <p className='mb-4 text-[17px] font-bold'>
        {BEFORE.includes(step as 'create') &&
          `Step ${BEFORE.indexOf(step as 'create') + 1} of ${BEFORE.length}`}
      </p>
      {step === 'create' && (
        <>
          <Title>Create your account</Title>
          <div className='mt-5 flex flex-col gap-4'>
            <GoogleButton label='Continue with Google' />
            <Or />
            <Field
              label='Name'
              value={name}
              onText={setName}
              counter={50}
              autoComplete='off'
              data-autofocus
            />
            {by === 'phone' ? (
              <Field
                label='Phone'
                type='tel'
                value={phone}
                onText={setPhone}
                autoComplete='off'
                error={error}
              />
            ) : (
              <Field
                label='Email'
                type='email'
                value={email}
                onText={setEmail}
                autoComplete='off'
                error={error}
              />
            )}
            <button
              type='button'
              className='w-fit self-end text-(--x-accent) hover:underline'
              onClick={() => {
                setBy(by === 'phone' ? 'email' : 'phone');
                setError(undefined);
              }}
            >
              Use {by === 'phone' ? 'email' : 'phone'} instead
            </button>
            <div>
              <h2 className='font-bold'>Date of birth</h2>
              <p className='mb-3 text-[14px] text-(--x-dim)'>
                This will not be shown publicly. Confirm your own age, even if this account is for a business,
                a pet, or something else.
              </p>
              <div className='flex gap-3'>
                <LabelledSelect
                  label='Month'
                  value={birth.m}
                  options={MONTHS}
                  onChange={(m) => setBirth({ ...birth, m })}
                  className='flex-2'
                />
                <LabelledSelect
                  label='Day'
                  value={birth.d}
                  options={numbers(1, 31)}
                  onChange={(d) => setBirth({ ...birth, d })}
                  className='flex-1'
                />
                <LabelledSelect
                  label='Year'
                  value={birth.y}
                  options={numbers(thisYear - 110, thisYear).reverse()}
                  onChange={(y) => setBirth({ ...birth, y })}
                  className='flex-1'
                />
              </div>
            </div>
          </div>
        </>
      )}
      {step === 'customize' && (
        <>
          <Title>Customize your experience</Title>
          <h2 className='mt-6 text-xl font-bold'>Track where you see X content across the web</h2>
          <div className='-mx-4 mt-1'>
            <CheckRow
              title='X uses this data to personalize your experience. This web browsing history will never be stored with your name, email, or phone number.'
              checked={personal}
              onChange={setPersonal}
            />
          </div>
          <p className='mt-4 text-(--x-dim)'>
            By signing up, you agree to the Terms, Privacy Policy, and Cookie Use of this simulated X. The
            account exists only in your browser; nothing is registered on the real X.
          </p>
        </>
      )}
      {step === 'code' && (
        <>
          <Title
            text={`Enter it below to verify ${contact}. It arrives in ${by === 'phone' ? 'Messages' : 'Gmail'} on your phone.`}
          >
            We sent you a code
          </Title>
          <Field
            label='Verification code'
            value={code}
            onText={(text) => setCode(text.replace(/[^\d]/g, '').slice(0, 6))}
            inputMode='numeric'
            autoComplete='one-time-code'
            error={error}
            className='mt-7'
            data-autofocus
          />
          <button
            type='button'
            className='mt-2 text-[14px] text-(--x-accent) hover:underline'
            onClick={() => {
              send();
              setCode('');
              setError(undefined);
              toast('We sent you a new code.');
            }}
          >
            Didn’t receive {by === 'phone' ? 'SMS' : 'email'}?
          </button>
        </>
      )}
      {step === 'password' && (
        <>
          <Title text='Make sure it’s 8 characters or more.'>You’ll need a password</Title>
          <Field
            label='Password'
            type='password'
            value={password}
            onText={setPassword}
            autoComplete='new-password'
            error={error}
            className='mt-8'
            data-autofocus
          />
          <p className='mt-3 rounded-lg bg-(--x-card) px-3 py-2 text-[13px] text-(--x-dim)'>
            {FAKE_PASSWORD}
          </p>
        </>
      )}
      {step === 'photo' && (
        <>
          <Title text='Have a favorite selfie? Upload it now.'>Pick a profile picture</Title>
          <button
            type='button'
            aria-label='Add photo'
            className='relative mx-auto mt-14 block overflow-hidden rounded-full'
            onClick={() =>
              void pickFile({ accept: 'image/*', title: 'Choose a profile picture' }).then(
                (file) => file && updateProfile({ avatarUrl: file.url })
              )
            }
          >
            <AvatarImage account={{ avatarUrl: me?.avatarUrl ?? '', verified: 'none' }} size={186} />
            <span className='absolute inset-0 grid place-items-center bg-black/35 text-white'>
              <Icon name='image' size={28} />
            </span>
          </button>
        </>
      )}
      {step === 'bio' && (
        <>
          <Title text='What makes you special? Don’t think too hard, just have fun with it.'>
            Describe yourself
          </Title>
          <Field label='Your bio' value={bio} onText={setBio} counter={160} rows={4} className='mt-8' />
        </>
      )}
      {step === 'username' && (
        <>
          <Title text='Your @username is unique. You can always change it later.'>
            What should we call you?
          </Title>
          <Field
            label='Username'
            value={handle}
            onText={(text) => {
              setHandleText(text.replace(/\s/g, ''));
              setError(undefined);
            }}
            autoComplete='off'
            autoCapitalize='none'
            error={error}
            hint={`Leave it empty to keep @${me?.handle}.`}
            className='mt-8'
          />
          <p className='mt-4 flex flex-wrap gap-x-3 gap-y-1 text-(--x-accent)'>
            {options.map((option) => (
              <button
                key={option}
                type='button'
                className='hover:underline'
                onClick={() => setHandleText(option)}
              >
                @{option}
              </button>
            ))}
          </p>
        </>
      )}
      {step === 'language' && (
        <>
          <Title text='Grok answers you in the first one. You can change this in settings.'>
            Which languages do you speak?
          </Title>
          <div className='-mx-4 mt-4'>
            {LANGUAGES.map((language) => (
              <CheckRow
                key={language}
                title={language}
                checked={languages.includes(language)}
                onChange={(on) => {
                  const chosen = on ? [...languages, language] : languages.filter((l) => l !== language);
                  setLanguages(chosen);
                  updateXSettings({ languages: chosen });
                }}
              />
            ))}
          </div>
        </>
      )}
      {step === 'notifications' && (
        <Title text='Get the most out of X by staying up to date with what’s happening. They appear in the notification shade of your phone.'>
          Turn on notifications
        </Title>
      )}
      {step === 'interests' && (
        <>
          <Title text='Select at least 3 interests to personalize your X experience. They will be visible to nobody.'>
            What do you want to see on X?
          </Title>
          <div className='mt-6 grid grid-cols-2 gap-3'>
            {TOPICS.map((topic) => {
              const on = topics.includes(topic);
              return (
                <button
                  key={topic}
                  type='button'
                  aria-pressed={on}
                  onClick={() => setTopics(on ? topics.filter((t) => t !== topic) : [...topics, topic])}
                  className={cn(
                    'flex h-[72px] items-end justify-between rounded-2xl border p-3 text-left font-bold transition-colors',
                    on
                      ? 'border-(--x-accent) bg-(--x-accent) text-(--x-on-accent)'
                      : 'border-(--x-line) hover:bg-(--x-hover)'
                  )}
                >
                  {topicName(topic)}
                  {on && <Icon name='check' size={18} />}
                </button>
              );
            })}
          </div>
          <p className='mt-4 text-(--x-dim)'>
            {topics.length < 3 ? `${topics.length} of 3 selected` : 'Great work'}
          </p>
        </>
      )}
      {step === 'follow' && <Suggestions />}
    </Frame>
  );
}

function Suggestions(): React.JSX.Element {
  const people = useWhoToFollow(15);
  // Following somebody takes them off the suggestions; here they stay, to be seen as followed.
  const [kept, setKept] = useState<StoredAccount[]>(people);
  const list = [...kept, ...people.filter(({ id }) => !kept.some((k) => k.id === id))].slice(0, 15);
  if (list.length > kept.length) setKept(list);
  return (
    <>
      <Title text='When you follow someone, you’ll see their posts in your Timeline. You’ll also get more relevant recommendations.'>
        Don’t miss out
      </Title>
      <h2 className='mt-6 mb-1 font-bold'>Follow 1 or more accounts</h2>
      <div className='-mx-4'>
        {list.map((account) => (
          <UserCell key={account.id} account={account} bio onOpen={() => undefined} />
        ))}
      </div>
      {!list.length && (
        <p className='py-6 text-(--x-dim)'>Nobody to suggest while you’re offline. Look around on Explore.</p>
      )}
    </>
  );
}
