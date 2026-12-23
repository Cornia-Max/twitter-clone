import { useEffect, useState } from 'react';
import cn from 'clsx';
import { BrandLogo } from '@/ui/brand-logo';
import { useMediaUrl } from '@/ui/media';
import { pickFile } from '@/ui/file-picker';
import { signIn } from '@/world/accounts';
import {
  confirmEmail,
  emailProblem,
  freeName,
  nameProblem,
  passwordProblem,
  signUp,
  withGoogle
} from '../../engine/account';
import { SERVICE, useMe } from '../../engine/me';
import { A, btn, btnBlack, Busy, Face, Field, HubLogo, link, panel, TextInput, useNav } from '../kit';
import type { ReactNode } from 'react';

export const PASSWORD_NOTE = "Simulated sign-in. Don't use a real password.";

const Frame = ({
  title,
  sub,
  children
}: {
  title: string;
  sub?: ReactNode;
  children: ReactNode;
}): React.JSX.Element => (
  <main className='flex flex-1 flex-col items-center bg-linear-to-b from-gray-50 to-white px-4 py-12 @3xl:py-16 dark:from-[#101623] dark:to-[#0b0f19]'>
    <HubLogo size={56} />
    <h1 className='mt-4 text-center text-2xl font-bold'>{title}</h1>
    {sub && <p className='mt-1 text-center text-gray-500'>{sub}</p>}
    <div className={cn(panel, 'mt-8 w-full max-w-md p-6')}>{children}</div>
  </main>
);

const useNext = (): string => {
  const { query } = useNav();
  const next = query.get('next') ?? '/';
  return next.startsWith('/') && !next.startsWith('//') ? next : '/';
};

function Google({
  onNew,
  children
}: {
  onNew: (person: Known) => void;
  children: string;
}): React.JSX.Element {
  const { navigate } = useNav();
  const next = useNext();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type='button'
      disabled={busy}
      className={cn(btn, 'w-full py-2')}
      onClick={async () => {
        setBusy(true);
        const found = await withGoogle().catch(() => null);
        setBusy(false);
        if (!found) return;
        if ('signedIn' in found) navigate(next, { replace: true });
        else onNew(found);
      }}
    >
      <BrandLogo brand='google' size={16} className='mr-2' />
      {children}
    </button>
  );
}
const Or = (): React.JSX.Element => (
  <p className='my-4 flex items-center gap-3 text-sm text-gray-400'>
    <span className='flex-1 border-t border-gray-200 dark:border-gray-800' />
    or
    <span className='flex-1 border-t border-gray-200 dark:border-gray-800' />
  </p>
);

export function Login(): React.JSX.Element {
  const { navigate } = useNav();
  const next = useNext();
  const [who, setWho] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [person, setPerson] = useState<Known | null>(null);
  if (person) return <Profile known={person} />;
  return (
    <Frame
      title='Log In'
      sub={
        <>
          Don&apos;t have an account?{' '}
          <A to={`/join${next === '/' ? '' : `?next=${next}`}`} className={link}>
            Sign Up
          </A>
        </>
      }
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          const done = await signIn(SERVICE, who.trim(), password);
          setBusy(false);
          if (done.ok) navigate(next, { replace: true });
          else setError('Invalid username or password');
        }}
      >
        <Field label='Username or Email address'>
          <TextInput
            autoFocus
            autoComplete='off'
            value={who}
            onChange={(event) => (setWho(event.target.value), setError(null))}
          />
        </Field>
        <Field label='Password' hint={PASSWORD_NOTE} error={error}>
          <TextInput
            type='password'
            autoComplete='off'
            value={password}
            onChange={(event) => (setPassword(event.target.value), setError(null))}
          />
        </Field>
        <button type='submit' className={cn(btnBlack, 'w-full')} disabled={busy || !who.trim() || !password}>
          {busy ? <Busy /> : 'Login'}
        </button>
      </form>
      <Or />
      <Google onNew={setPerson}>Continue with Google</Google>
    </Frame>
  );
}

interface Known {
  email: string;
  name?: string;
  avatarUrl?: string;
  password?: string;
}

export function Join(): React.JSX.Element {
  const next = useNext();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string | null; password?: string | null }>({});
  const [person, setPerson] = useState<Known | null>(null);
  if (person) return <Profile known={person} />;
  return (
    <Frame
      title='Join Hugging Face'
      sub={
        <>
          Join the community of machine learners! Already have an account?{' '}
          <A to={`/login${next === '/' ? '' : `?next=${next}`}`} className={link}>
            Log in
          </A>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const found = { email: emailProblem(email.trim()), password: passwordProblem(password) };
          setErrors(found);
          if (!found.email && !found.password) setPerson({ email: email.trim(), password });
        }}
      >
        <Field
          label='Email Address'
          error={errors.email}
          hint='Hint: Use your organization email to easily find and join your company or team org.'
        >
          <TextInput
            type='email'
            autoFocus
            autoComplete='off'
            value={email}
            onChange={(event) => (setEmail(event.target.value), setErrors({}))}
          />
        </Field>
        <Field label='Password' error={errors.password} hint={PASSWORD_NOTE}>
          <TextInput
            type='password'
            autoComplete='new-password'
            value={password}
            onChange={(event) => (setPassword(event.target.value), setErrors({}))}
          />
        </Field>
        <button type='submit' className={cn(btnBlack, 'w-full')}>
          Next
        </button>
      </form>
      <Or />
      <Google onNew={setPerson}>Sign up with Google</Google>
    </Frame>
  );
}

/** Second step: who you are on the Hub. */
function Profile({ known }: { known: Known }): React.JSX.Element {
  const { navigate } = useNav();
  const next = useNext();
  const [username, setUsername] = useState('');
  /** Instead of a name that is taken. */
  const [offer, setOffer] = useState('');
  const [fullName, setFullName] = useState(known.name ?? '');
  const [avatarUrl, setAvatar] = useState(known.avatarUrl);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let open = true;
    // What was typed in the meantime stays.
    if (known.name) void freeName(known.name).then((name) => open && setUsername((typed) => typed || name));
    return () => void (open = false);
  }, [known.name]);
  return (
    <Frame title='Complete your profile' sub='One last step to join the community'>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          const problem = await nameProblem(username.trim());
          if (problem) {
            setBusy(false);
            setError(problem);
            return void freeName(username.trim()).then(setOffer);
          }
          await signUp({
            email: known.email,
            password: known.password,
            username: username.trim(),
            fullName: fullName.trim(),
            avatarUrl,
            via: known.password ? undefined : 'google'
          });
          navigate(next, { replace: true });
        }}
      >
        <Field
          label='Username'
          error={error}
          hint={username.trim() ? `huggingface.co/${username.trim()}` : undefined}
        >
          <TextInput
            autoFocus
            autoComplete='off'
            value={username}
            onChange={(event) => (setUsername(event.target.value), setError(null), setOffer(''))}
          />
        </Field>
        {offer && (
          <button
            type='button'
            className='-mt-3 mb-4 block cursor-pointer text-sm text-blue-600 underline dark:text-blue-400'
            onClick={() => (setUsername(offer), setError(null), setOffer(''))}
          >
            Use {offer}
          </button>
        )}
        <Field label='Full name'>
          <TextInput
            autoComplete='off'
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
          />
        </Field>
        <AvatarPicker name={username || 'you'} value={avatarUrl} onChange={setAvatar} />
        <label className='mb-5 flex items-start gap-2 text-sm'>
          <input
            type='checkbox'
            className='mt-1'
            checked={agreed}
            onChange={(event) => setAgreed(event.target.checked)}
          />
          <span>
            I have read and agree with the{' '}
            <A to='/terms-of-service' className={link}>
              Terms of Service
            </A>{' '}
            and the{' '}
            <A to='/code-of-conduct' className={link}>
              Code of Conduct
            </A>
          </span>
        </label>
        <button
          type='submit'
          className={cn(btnBlack, 'w-full')}
          disabled={busy || !agreed || !username.trim()}
        >
          {busy ? <Busy /> : 'Create Account'}
        </button>
      </form>
    </Frame>
  );
}

export function AvatarPicker({
  name,
  value,
  onChange,
  org
}: {
  name: string;
  value?: string;
  onChange: (url: string | undefined) => void;
  org?: boolean;
}): React.JSX.Element {
  const url = useMediaUrl(value);
  return (
    <div className='mb-5 flex items-center gap-4'>
      <Face src={url ?? undefined} name={name} org={org} size={56} />
      <div>
        <button
          type='button'
          className={cn(btn, 'text-sm')}
          onClick={() =>
            void pickFile({ accept: 'image/*', title: 'Choose a picture' }).then(
              (file) => file && onChange(file.url)
            )
          }
        >
          {value ? 'Change picture' : 'Upload file'}
        </button>
        {value && (
          <button
            type='button'
            className='ml-2 cursor-pointer text-sm text-gray-500 hover:underline'
            onClick={() => onChange(undefined)}
          >
            Remove
          </button>
        )}
        <p className='mt-1 text-xs text-gray-400'>{org ? 'Organization logo' : 'Avatar'} (optional)</p>
      </div>
    </div>
  );
}

export function Confirmed({ token }: { token: string }): React.JSX.Element {
  const me = useMe();
  // The link works once; looking at the page again must not turn the good news into an error.
  const [result] = useState(() => confirmEmail(token));
  return (
    <Frame
      title={result === 'ok' ? 'Your email address has been confirmed' : 'This link is not valid anymore'}
    >
      <p className='mb-5 text-center text-gray-500'>
        {result === 'ok'
          ? 'You can now create repositories and take part in discussions.'
          : 'It was used already, or a newer confirmation mail replaced it. You can ask for another one in your account settings.'}
      </p>
      <A
        to={result === 'ok' ? (me ? '/' : '/login') : '/settings/account'}
        className={cn(btnBlack, 'w-full')}
      >
        {result === 'ok' ? 'Continue' : 'Account settings'}
      </A>
    </Frame>
  );
}
