import { useState } from 'react';
import { SECOND, useNow } from '@/kernel/clock';
import { continueWithGoogle } from '@/os/api';
import {
  accountsOf,
  checkCode,
  createAccount,
  currentAccount,
  sendCode,
  switchAccount
} from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import type { SimAccount } from '@/contracts/identity';

export const PASSWORD_NOTE = "Simulated sign-in. Don't use a real password.";

export const isEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(text.trim());

export const userName = (text: string): string =>
  text
    .split('@')[0]
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'user';

export interface Person {
  name: string;
  email: string;
  avatarUrl?: string;
  /** The name they go by where they come from. */
  username?: string;
}

/** Signs in to the account with this address, or opens one. */
export async function enterAs(service: string, person: Person, via: SimAccount['via']): Promise<SimAccount> {
  const known = accountsOf(service).find((a) => a.email?.toLowerCase() === person.email.toLowerCase());
  if (known) {
    switchAccount(known.id);
    return known;
  }
  return createAccount({
    service,
    displayName: person.name,
    email: person.email,
    avatarUrl: person.avatarUrl,
    username: person.username ?? userName(person.email),
    via
  });
}

export const hasAccount = (service: string, email: string): boolean =>
  accountsOf(service).some((a) => a.email?.toLowerCase() === email.trim().toLowerCase());

/** Why no letter could ever arrive at this address, or null. */
export function mailProblem(email: string): string | null {
  if (!isEmail(email)) return 'Please enter a valid email address.';
  const own = playerEmail()?.email;
  if (!own) return 'You have no mailbox yet. Create a Google account first, or continue with Google.';
  return own.toLowerCase() === email.trim().toLowerCase()
    ? null
    : `You cannot read mail at this address. Yours is ${own}.`;
}

type Busy = 'google' | 'github' | 'email' | null;

export interface SignIn {
  busy: Busy;
  error: string | null;
  setError: (error: string | null) => void;
  google: () => Promise<void>;
  github: () => Promise<void>;
  /** Mails a code. False when it could not. */
  sendTo: (email: string) => boolean;
  confirm: (code: string, person: Person) => Promise<void>;
  /** Seconds until another code may be sent. */
  waitSeconds: number;
}

/** Everything a sign-in page does besides looking like its product. */
export function useSignIn({
  service,
  label,
  onDone
}: {
  service: string;
  label: string;
  onDone: (account: SimAccount) => void;
}): SignIn {
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState(0);
  const now = useNow(SECOND);

  const enter = async (person: Person, via: SimAccount['via']): Promise<void> =>
    onDone(await enterAs(service, person, via));

  return {
    busy,
    error,
    setError,
    waitSeconds: Math.max(0, Math.ceil((sentAt + 30 * SECOND - now) / SECOND)),
    async google() {
      setError(null);
      setBusy('google');
      const person = await continueWithGoogle({ service, appName: label });
      if (person) await enter(person, 'google');
      setBusy(null);
    },
    async github() {
      setError(null);
      const account = currentAccount('github');
      if (!account?.email)
        return setError(
          'You are not signed in to GitHub in this browser. Sign in at github.com, then try again.'
        );
      await enter(
        {
          name: account.displayName,
          email: account.email,
          avatarUrl: account.avatarUrl,
          username: account.username
        },
        'password'
      );
    },
    sendTo(email) {
      const problem = mailProblem(email);
      setError(problem);
      if (problem) return false;
      sendCode(service, { label, channel: 'email', digits: 6 });
      setSentAt(now);
      return true;
    },
    async confirm(code, person) {
      const answer = checkCode(service, code);
      if (answer !== 'ok')
        return setError(
          answer === 'wrong' ? 'This code is incorrect.' : 'This code has expired. Request a new one.'
        );
      setError(null);
      setBusy('email');
      await enter(person, 'password');
      setBusy(null);
    }
  };
}
