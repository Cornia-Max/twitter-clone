/** Accounts: sign-up, sign-in, sign-out, forgotten password. */

export const AUTH = String.raw`import { NextResponse } from 'next/server';
import { digest, randomToken } from './crypto';
import { one, query } from './db';

export type User = { id: string; name: string; email: string; created_at: number };

const MONTH = 30 * 24 * 60 * 60;

const tokenOf = (request: Request) => /(?:^|;\s*)session=([\w-]+)/.exec(request.headers.get('cookie') ?? '')?.[1];

/** Who is asking, or undefined. Use it in every route that is not for everybody. */
export async function currentUser(request: Request): Promise<User | undefined> {
  const token = tokenOf(request);
  if (!token) return undefined;
  return one<User>(
    'SELECT u.id, u.name, u.email, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?',
    [digest(token), Date.now()]
  );
}

const cookie = (value: string, age: number) => 'session=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + age;

export async function signedIn(user: Pick<User, 'id' | 'name' | 'email'>) {
  const token = randomToken();
  await query('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', [
    digest(token),
    user.id,
    Date.now() + MONTH * 1000
  ]);
  const { id, name, email } = user;
  return NextResponse.json({ user: { id, name, email } }, { headers: { 'set-cookie': cookie(token, MONTH) } });
}

export async function signedOut(request: Request) {
  const token = tokenOf(request);
  if (token) await query('DELETE FROM sessions WHERE token = ?', [digest(token)]);
  return NextResponse.json({ user: null }, { headers: { 'set-cookie': cookie('', 0) } });
}
`;

export const AUTH_ROUTE = String.raw`import { NextResponse } from 'next/server';
import { currentUser, signedIn, signedOut } from '@/lib/auth';
import { checkPassword, digest, hashPassword, randomToken } from '@/lib/crypto';
import { newId, one, query } from '@/lib/db';
import { sendMail } from '@/lib/mail';
import { site } from '@/lib/site';

const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
const actionOf = (request: Request) => new URL(request.url).pathname.split('/').pop();
const problem = (error: unknown) => {
  console.error(error);
  return no(error instanceof Error && /not connected/.test(error.message) ? error.message : 'Something went wrong. Please try again.', 503);
};

type Row = { id: string; name: string; email: string; password: string };

export async function GET(request: Request) {
  try {
    return NextResponse.json({ user: (await currentUser(request)) ?? null });
  } catch (error) {
    return problem(error);
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  try {
    switch (actionOf(request)) {
      case 'sign-up': {
        const name = String(body.name ?? '').trim();
        if (!name) return no('Please tell us your name.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return no('Please check the email address.');
        if (password.length < 8) return no('The password needs at least 8 characters.');
        if (await one('SELECT id FROM users WHERE email = ?', [email]))
          return no('There is already an account with this email. Sign in instead.', 409);
        const user = { id: newId(), name, email };
        await query('INSERT INTO users (id, name, email, password, created_at) VALUES (?, ?, ?, ?, ?)', [
          user.id, name, email, hashPassword(password), Date.now()
        ]);
        return signedIn(user);
      }
      case 'sign-in': {
        const user = await one<Row>('SELECT * FROM users WHERE email = ?', [email]);
        if (!user || !checkPassword(password, user.password)) return no('The email or the password is not right.', 401);
        return signedIn(user);
      }
      case 'sign-out':
        return signedOut(request);
      case 'forgot': {
        const user = await one<Row>('SELECT * FROM users WHERE email = ?', [email]);
        if (user) {
          const token = randomToken();
          await query('INSERT INTO resets (token, user_id, expires_at) VALUES (?, ?, ?)', [
            digest(token), user.id, Date.now() + 60 * 60 * 1000
          ]);
          await sendMail({
            to: email,
            subject: 'Set a new password for ' + site.name,
            text: 'Hi ' + user.name + ',\n\nopen this link within an hour to choose a new password:\n\n' +
              new URL(request.url).origin + '/reset-password?token=' + token +
              '\n\nIf you did not ask for this, nothing has to be done.\n\n' + site.name
          });
        }
        // The same answer for every address: nobody learns who has an account.
        return NextResponse.json({ ok: true });
      }
      case 'reset': {
        const reset = await one<{ user_id: string }>('SELECT user_id FROM resets WHERE token = ? AND expires_at > ?', [
          digest(String(body.token ?? '')), Date.now()
        ]);
        if (!reset) return no('This link has expired. Ask for a new one.');
        if (password.length < 8) return no('The password needs at least 8 characters.');
        await query('UPDATE users SET password = ? WHERE id = ?', [hashPassword(password), reset.user_id]);
        await query('DELETE FROM resets WHERE user_id = ?', [reset.user_id]);
        await query('DELETE FROM sessions WHERE user_id = ?', [reset.user_id]);
        const user = await one<Row>('SELECT * FROM users WHERE id = ?', [reset.user_id]);
        return signedIn(user!);
      }
      default:
        return no('Not found', 404);
    }
  } catch (error) {
    return problem(error);
  }
}
`;

export const USE_USER = String.raw`'use client';

import { useSyncExternalStore } from 'react';

export type User = { id: string; name: string; email: string };
type State = { user: User | null; loading: boolean };

const start: State = { user: null, loading: true };
let state = start;
let asked = false;
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((tell) => tell());
};

function subscribe(tell: () => void) {
  listeners.add(tell);
  if (!asked) {
    asked = true;
    fetch('/api/auth/me')
      .then((response) => response.json())
      .then(({ user }) => set({ user: user ?? null, loading: false }))
      .catch(() => set({ user: null, loading: false }));
  }
  return () => void listeners.delete(tell);
}

/** Who is signed in. The same answer everywhere on the page. */
export const useUser = (): State => useSyncExternalStore(subscribe, () => state, () => start);

async function ask(action: string, body: Record<string, string> = {}): Promise<string | null> {
  const response = await fetch('/api/auth/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  }).catch(() => null);
  const answer = await response?.json().catch(() => null);
  if (!response?.ok) return answer?.error ?? 'No answer. Check your connection and try again.';
  if ('user' in answer) set({ user: answer.user, loading: false });
  return null;
}

/** Each gives back what went wrong as a sentence, or null. */
export const signUp = (body: { name: string; email: string; password: string }) => ask('sign-up', body);
export const signIn = (body: { email: string; password: string }) => ask('sign-in', body);
export const signOut = () => ask('sign-out');
export const forgotPassword = (email: string) => ask('forgot', { email });
export const resetPassword = (body: { token: string; password: string }) => ask('reset', body);
`;

export const FORM = String.raw`'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

export type FormField = { name: string; label: string; type?: string; autoComplete?: string; hint?: string };

/** The card around signing in, signing up and passwords. */
export function AuthForm({ title, text, fields, button, onSend, children }: {
  title: string;
  text?: string;
  fields: FormField[];
  button: string;
  /** Gives back what went wrong, or null. */
  onSend: (values: Record<string, string>) => Promise<string | null>;
  children?: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const problem = await onSend(values);
    setError(problem);
    setBusy(false);
  };
  return (
    <main className="mx-auto flex w-full max-w-md flex-col px-5 py-16 sm:py-24">
      <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
      {text && <p className="mt-2 text-muted-foreground">{text}</p>}
      <form onSubmit={send} className="mt-8 grid gap-5">
        {fields.map(({ name, label, type = 'text', autoComplete, hint }) => (
          <label key={name} className="grid gap-1.5 text-sm font-medium">
            {label}
            <input
              name={name}
              type={type}
              required
              autoComplete={autoComplete}
              minLength={type === 'password' ? 8 : undefined}
              className="h-12 rounded-lg border border-border bg-card px-3.5 text-base font-normal outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
            />
            {hint && <span className="font-normal text-muted-foreground">{hint}</span>}
          </label>
        ))}
        {error && (
          <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm">
            {error}
          </p>
        )}
        <button
          disabled={busy}
          className="h-12 rounded-lg bg-primary px-5 font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
        >
          {busy ? 'One moment…' : button}
        </button>
      </form>
      {children && <div className="mt-6 text-sm text-muted-foreground">{children}</div>}
    </main>
  );
}
`;

export const SIGN_UP = String.raw`'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthForm } from '@/components/auth-form';
import { site } from '@/lib/site';
import { signUp } from '@/lib/use-user';

export default function SignUpPage() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const to = next?.startsWith('/') && !next.startsWith('//') ? next : '/account';
  return (
    <AuthForm
      title={'Join ' + site.name}
      text="Create your account. It takes less than a minute."
      button="Create account"
      fields={[
        { name: 'name', label: 'Your name', autoComplete: 'name' },
        { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
        { name: 'password', label: 'Password', type: 'password', autoComplete: 'new-password', hint: 'At least 8 characters.' }
      ]}
      onSend={async ({ name, email, password }) => {
        const problem = await signUp({ name, email, password });
        if (!problem) router.push(to);
        return problem;
      }}
    >
      Already have an account?{' '}
      <Link href={'/sign-in' + (next ? '?next=' + encodeURIComponent(next) : '')} className="font-medium text-foreground underline underline-offset-4">
        Sign in
      </Link>
    </AuthForm>
  );
}
`;

export const SIGN_IN = String.raw`'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthForm } from '@/components/auth-form';
import { signIn } from '@/lib/use-user';

export default function SignInPage() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const to = next?.startsWith('/') && !next.startsWith('//') ? next : '/account';
  return (
    <AuthForm
      title="Welcome back"
      button="Sign in"
      fields={[
        { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
        { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' }
      ]}
      onSend={async ({ email, password }) => {
        const problem = await signIn({ email, password });
        if (!problem) router.push(to);
        return problem;
      }}
    >
      <div className="flex justify-between gap-4">
        <Link href="/forgot-password" className="underline underline-offset-4">Forgot your password?</Link>
        <Link href={'/sign-up' + (next ? '?next=' + encodeURIComponent(next) : '')} className="font-medium text-foreground underline underline-offset-4">
          Create account
        </Link>
      </div>
    </AuthForm>
  );
}
`;

export const FORGOT = String.raw`'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AuthForm } from '@/components/auth-form';
import { forgotPassword } from '@/lib/use-user';

export default function ForgotPage() {
  const [sent, setSent] = useState('');
  if (sent)
    return (
      <main className="mx-auto w-full max-w-md px-5 py-24">
        <h1 className="font-display text-3xl font-semibold tracking-tight">Check your mail</h1>
        <p className="mt-3 text-muted-foreground">
          If {sent} has an account here, a link to choose a new password is on its way.
        </p>
      </main>
    );
  return (
    <AuthForm
      title="Forgot your password?"
      text="We send you a link to choose a new one."
      button="Send the link"
      fields={[{ name: 'email', label: 'Email', type: 'email', autoComplete: 'email' }]}
      onSend={async ({ email }) => {
        const problem = await forgotPassword(email);
        if (!problem) setSent(email);
        return problem;
      }}
    >
      <Link href="/sign-in" className="underline underline-offset-4">Back to sign in</Link>
    </AuthForm>
  );
}
`;

export const RESET = String.raw`'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { AuthForm } from '@/components/auth-form';
import { resetPassword } from '@/lib/use-user';

export default function ResetPage() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  return (
    <AuthForm
      title="Choose a new password"
      button="Save and sign in"
      fields={[{ name: 'password', label: 'New password', type: 'password', autoComplete: 'new-password', hint: 'At least 8 characters.' }]}
      onSend={async ({ password }) => {
        const problem = await resetPassword({ token, password });
        if (!problem) router.push('/account');
        return problem;
      }}
    />
  );
}
`;

export const account = (billing: boolean): string => String.raw`'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
${billing ? "import { BillingPanel } from '@/components/billing-panel';\n" : ''}import { signOut, useUser } from '@/lib/use-user';

export default function AccountPage() {
  const router = useRouter();
  const { user, loading } = useUser();
  useEffect(() => {
    if (!loading && !user) router.replace('/sign-in?next=/account');
  }, [loading, user, router]);
  if (!user) return <main className="min-h-[60vh]" />;
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-16">
      <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">Hello, {user.name.split(' ')[0]}</h1>
      <p className="mt-2 text-muted-foreground">Signed in as {user.email}</p>
      <div className="mt-10 grid gap-6">
${billing ? '        <BillingPanel />\n' : ''}        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-6">
          <div>
            <h2 className="font-semibold">Security</h2>
            <p className="mt-1 text-sm text-muted-foreground">Change your password or sign out on this device.</p>
          </div>
          <div className="flex gap-3">
            <Link href="/forgot-password" className="flex h-11 items-center rounded-lg border border-border px-4 text-sm font-medium">
              New password
            </Link>
            <button onClick={() => void signOut().then(() => router.push('/'))} className="h-11 rounded-lg border border-border px-4 text-sm font-medium">
              Sign out
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
`;
