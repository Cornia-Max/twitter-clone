import { clock } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import {
  accountsOf,
  checkCode,
  createAccount,
  currentAccount,
  sendCode,
  setPassword,
  switchAccount,
  updateAccount,
  useAccount
} from '@/world/accounts';
import { deliverEmail } from '@/world/comms';
import { continueWithGoogle } from '@/os/api';
import { getApi } from '../data/client';
import type { SimAccount } from '@/contracts/identity';
import type { Person as GitPerson } from '../../git/store';
import type { Person } from './types';

export const SERVICE = 'github';
export type Me = SimAccount & { username: string };

const verified = (account: SimAccount | null): Me | null =>
  account?.username && account.data?.verified !== false ? (account as Me) : null;
/** The signed-in player, once their email address is confirmed. */
export const me = (): Me | null => verified(currentAccount(SERVICE));
export const useMe = (): Me | null => verified(useAccount(SERVICE));
/** Signed up, but the code from the email has not been entered yet. */
export const useUnverified = (): SimAccount | null => {
  const account = useAccount(SERVICE);
  return account && !verified(account) ? account : null;
};

export const isMe = (login: string, account = me()): boolean =>
  !!account && account.username.toLowerCase() === login.toLowerCase();

export const asPerson = (account = me()): Person => ({
  login: account?.username ?? 'ghost',
  name: account?.displayName,
  avatarUrl: account?.avatarUrl,
  provenance: 'player'
});

export const noreply = (login: string): string => `${login}@users.noreply.github.com`;
/** How the player signs commits made on the website. */
export const signature = (account: Me, at = clock.now()): GitPerson => ({
  name: account.displayName || account.username,
  email: account.data?.hideEmail === false && account.email ? account.email : noreply(account.username),
  at: Math.floor(at / 1000),
  zone: '+0000'
});
/** Whether a commit counts as the player's: any of their addresses does, as on GitHub. */
export const isMyEmail = (email: string, account = me()): boolean => {
  const address = email.toLowerCase();
  return (
    !!account &&
    (address === account.email?.toLowerCase() ||
      address === noreply(account.username).toLowerCase() ||
      ((account.data?.emails as string[] | undefined) ?? []).includes(address))
  );
};

/** The mirrored 5x5 pattern everybody starts with. */
export function identicon(login: string): string {
  const r = rng(`identicon:${login.toLowerCase()}`);
  const color = `hsl(${hash(login.toLowerCase()) % 360} ${r.int(45, 65)}% ${r.int(55, 70)}%)`;
  let cells = '';
  for (let column = 0; column < 3; column++)
    for (let row = 0; row < 5; row++)
      if (r.chance(0.5))
        for (const x of new Set([column, 4 - column]))
          cells += `<rect x='${35 + x * 70}' y='${35 + row * 70}' width='70' height='70'/>`;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 420 420'><rect width='420' height='420' fill='#f0f0f0'/><g fill='${color}' shape-rendering='crispEdges'>${cells}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/* ------------------------------------------------------- sign-up --------------------------------------------------- */

/** GitHub's own routes cannot be user names. */
const RESERVED =
  /^(about|account|admin|api|apps|blog|collections|contact|dashboard|explore|features|gist|gists|github|help|issues|join|login|logout|marketplace|new|notifications|orgs|organizations|pricing|pulls|search|security|sessions|settings|signup|site|sponsors|stars|topics|trending|users)$/i;

export function usernameShape(name: string): string | null {
  if (!name) return 'Username cannot be blank';
  if (!/^[a-z\d](?:[a-z\d]|-(?=[a-z\d]))*$/i.test(name))
    return 'Username may only contain alphanumeric characters or single hyphens, and cannot begin or end with a hyphen.';
  if (name.length > 39) return 'Username is too long (maximum is 39 characters).';
  return RESERVED.test(name) ? `Username ${name} is not available.` : null;
}
/** Free here and, as far as it can be reached, on the real GitHub. */
export async function usernameProblem(name: string): Promise<string | null> {
  const shape = usernameShape(name);
  if (shape) return shape;
  const taken = `Username ${name} is not available.`;
  if (accountsOf(SERVICE).some(({ username }) => username?.toLowerCase() === name.toLowerCase()))
    return taken;
  return (await getApi(`/users/${name}`)).data ? taken : null;
}

export const emailProblem = (email: string): string | null =>
  !email
    ? 'Email cannot be blank'
    : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
      ? 'Email is invalid or already taken'
      : accountsOf(SERVICE).some((account) => account.email?.toLowerCase() === email.toLowerCase())
        ? 'The email you have provided is already associated with an account.'
        : null;

export function passwordProblem(password: string): string | null {
  if (!password) return 'Password cannot be blank';
  if (password.length >= 15 || (password.length >= 8 && /\d/.test(password) && /[a-z]/.test(password)))
    return null;
  return password.length < 8 ? 'Password is too short' : 'Password needs a number and lowercase letter';
}

export async function signUp(input: {
  email: string;
  password: string;
  username: string;
  country: string;
}): Promise<void> {
  await createAccount({
    service: SERVICE,
    displayName: input.username,
    username: input.username,
    email: input.email,
    password: input.password,
    avatarUrl: identicon(input.username),
    data: { verified: false, country: input.country }
  });
  sendLaunchCode();
}

export const sendLaunchCode = (): void => sendCode(SERVICE, { label: 'GitHub', channel: 'email', digits: 8 });

export function confirmLaunchCode(code: string): string | null {
  const account = currentAccount(SERVICE);
  if (!account) return 'Your session has expired. Sign up again.';
  const result = checkCode(SERVICE, code);
  if (result === 'expired') return 'This code has expired. Resend the code and try again.';
  if (result === 'wrong') return 'The code you entered is incorrect. Please try again.';
  updateAccount(account.id, { data: { ...account.data, verified: true } });
  welcome(account.username ?? '');
  return null;
}

function welcome(username: string): void {
  deliverEmail({
    from: { name: 'GitHub', email: 'noreply@github.com' },
    brand: 'github',
    subject: `Welcome to GitHub, @${username}!`,
    text: `Hi @${username},\n\nYou're all set. A good way to start is a repository of your own:\n\nhttps://github.com/new\n\nTo push from the command line you need a personal access token instead of your password. Create one here:\n\nhttps://github.com/settings/tokens/new\n\nThanks,\nThe GitHub Team`,
    category: 'updates'
  });
}

/** Somebody Google vouches for, who only has to choose a user name. Forgotten when the page is closed. */
let vouched: { name: string; email: string } | null = null;
export const vouchedFor = (): typeof vouched => vouched;

export async function signUpWithGoogle(username: string): Promise<void> {
  if (!vouched) return;
  const { email } = vouched;
  vouched = null;
  await createAccount({
    service: SERVICE,
    displayName: username,
    username,
    email,
    via: 'google',
    avatarUrl: identicon(username),
    data: { verified: true, country: '' }
  });
  welcome(username);
}

/** Null when it worked or was closed; 'new' when no account has this address. */
export async function withGoogle(): Promise<'new' | 'signed-in' | null> {
  const google = await continueWithGoogle({ service: SERVICE, appName: 'GitHub' });
  if (!google) return null;
  const known = accountsOf(SERVICE).find(({ email }) => email?.toLowerCase() === google.email.toLowerCase());
  if (known) {
    switchAccount(known.id);
    return 'signed-in';
  }
  vouched = { name: google.name, email: google.email };
  return 'new';
}

/* ----------------------------------------------------- lost password ----------------------------------------------- */

const RESET = 'github-reset';
export function askReset(email: string): void {
  // GitHub never says whether an address is known.
  if (accountsOf(SERVICE).some((account) => account.email?.toLowerCase() === email.trim().toLowerCase()))
    sendCode(RESET, { label: 'GitHub', channel: 'email', digits: 6 });
}
export async function finishReset(email: string, code: string, password: string): Promise<string | null> {
  const problem = passwordProblem(password);
  if (problem) return problem;
  const account = accountsOf(SERVICE).find((one) => one.email?.toLowerCase() === email.trim().toLowerCase());
  const result = checkCode(RESET, code);
  if (!account || result !== 'ok')
    return result === 'expired' ? 'This code has expired. Request a new one.' : 'That code is not right.';
  await setPassword(account.id, password);
  switchAccount(account.id);
  return null;
}
