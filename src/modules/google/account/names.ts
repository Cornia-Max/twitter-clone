import { hash, rng } from '@/kernel/rng';
import { FIRST_NAMES, LAST_NAMES } from '@/world/names';
import { actors } from '@/world/actors';
import { mailboxKey } from '../engine/addresses';
import { googleAccounts } from '../engine/state';

/** The commonest names, which the world's own list of invented people leaves out. */
const COMMON =
  'james john robert michael david william mary jennifer linda elizabeth susan sarah chris mike dave alex sam tom ' +
  'ben dan emma anna laura kevin brian mark paul daniel smith johnson williams brown jones garcia miller davis ' +
  'rodriguez martinez hernandez lopez gonzalez wilson anderson thomas taylor moore jackson martin lee thompson ' +
  'white harris clark lewis robinson walker young king wright scott green baker adams nelson hill hall';
const names = new Set(
  [...FIRST_NAMES, ...LAST_NAMES, ...COMMON.split(' ')].map((name) =>
    name.toLowerCase().replace(/[^a-z]/g, '')
  )
);

/** Google's rules for a new Gmail address, with its own wording. */
export function usernameProblem(input: string): string | null {
  const name = input
    .trim()
    .toLowerCase()
    .replace(/@gmail\.com$/, '');
  if (!name) return 'Enter a username';
  if (/[^a-z0-9.]/.test(name))
    return 'Sorry, only letters (a-z), numbers (0-9), and periods (.) are allowed.';
  if (name.startsWith('.'))
    return 'Sorry, the first character of your username must be an ascii letter (a-z) or number (0-9).';
  if (name.endsWith('.'))
    return 'Sorry, the last character of your username must be an ascii letter (a-z) or number (0-9).';
  if (name.includes('..')) return 'Sorry, your username must not have consecutive periods.';
  const plain = name.replace(/\./g, '');
  if (plain.length < 6 || plain.length > 30)
    return 'Sorry, your username must be between 6 and 30 characters long.';
  if (plain.length >= 8 && /^\d+$/.test(plain))
    return 'Sorry, usernames of 8 or more characters must include at least one alphabetical character (a-z)';
  if (/^(abuse|postmaster|google|gmail|support|admin|administrator|security|noreply)/.test(plain))
    return 'This username isn\u2019t allowed. Try again.';
  return null;
}

/** Two billion people were here first: short names, words and plain first and last names are gone. */
export function takenInReality(name: string): boolean {
  const plain = name.toLowerCase().replace(/\./g, '');
  const digits = plain.replace(/\D/g, '');
  const letters = plain.replace(/\d/g, '');
  if (plain.length <= 7 && digits.length < 3) return true;
  if (digits.length >= 4) return hash(`gmail:${plain}`) % 100 < 6;
  // 'mariagarcia', 'garciamaria', 'mgarcia'
  const isName = Array.from({ length: Math.max(0, letters.length - 1) }, (_, i) => i + 1).some(
    (i) => (i === 1 || names.has(letters.slice(0, i))) && names.has(letters.slice(i))
  );
  if (isName) return digits.length < 2 || hash(`gmail:${plain}`) % 100 < 55;
  return hash(`gmail:${plain}`) % 100 < (digits.length ? 8 : 30);
}

export function isTaken(name: string): boolean {
  const key = mailboxKey(
    `${name
      .trim()
      .toLowerCase()
      .replace(/@gmail\.com$/, '')}@gmail.com`
  );
  return (
    googleAccounts().some(({ email }) => email && mailboxKey(email) === key) ||
    Object.values(actors.get().byId).some(
      ({ handles }) => handles.email && mailboxKey(handles.email) === key
    ) ||
    takenInReality(key.split('@')[0])
  );
}

const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/** Two free addresses made from the name, as Google offers them. */
export function suggestions(first: string, last: string, birthYear: number, count = 2): string[] {
  const f = plain(first) || 'user';
  const l = plain(last);
  const r = rng(`suggest:${f}:${l}:${birthYear}`);
  const found: string[] = [];
  for (let i = 0; i < 60 && found.length < count; i++) {
    const n = r.pick([
      String(r.int(10, 999)),
      String(r.int(1000, 9999)),
      String(birthYear % 100).padStart(2, '0') + r.int(1, 99)
    ]);
    const base = l
      ? r.pick([`${l}${f}${n}`, `${f}${l}${n}`, `${f}.${l}.${n}`, `${f[0]}${l}${n}`, `${l}.${f}.${n}`])
      : r.pick([`${f}${n}`, `${f}.${n}`, `${f}.mail.${n}`]);
    const name = base.slice(0, 30);
    if (!usernameProblem(name) && !isTaken(name) && !found.includes(name)) found.push(name);
  }
  return found;
}

const WEAK =
  /^(password|passw0rd|qwerty|12345|11111|abc123|letmein|iloveyou|welcome|admin|monkey|dragon|football|sunshine)/i;
/** Google's own checks, in its own words. */
export function passwordProblem(password: string, about: string[] = []): string | null {
  if (!password) return 'Enter a password';
  if (password.length < 8) return 'Use 8 characters or more for your password';
  if (password.length > 100) return 'Must have at most 100 characters';
  if (/^\s|\s$/.test(password)) return "Your password can't start or end with a blank space";
  if (/[^\x20-\x7e]/.test(password))
    return 'Please use only letters, numbers, and common punctuation characters';
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z0-9]/].filter((kind) => kind.test(password)).length;
  const variety = new Set(password.toLowerCase()).size;
  const personal = about.some(
    (word) =>
      word.length > 3 &&
      password.toLowerCase().replace(/[^a-z]/g, '') === word.toLowerCase().replace(/[^a-z]/g, '')
  );
  if (WEAK.test(password) || personal || variety < 5 || (kinds < 2 && password.length < 14))
    return 'Please choose a stronger password. Try a mix of letters, numbers, and symbols.';
  return null;
}

export function ageAt(birthday: { year: number; month: number; day: number }, now: number): number {
  const date = new Date(now);
  const before =
    date.getMonth() + 1 < birthday.month ||
    (date.getMonth() + 1 === birthday.month && date.getDate() < birthday.day);
  return date.getFullYear() - birthday.year - (before ? 1 : 0);
}
export function birthdayProblem(
  input: { year: string; month: string; day: string },
  now: number
): string | null {
  const [year, month, day] = [Number(input.year), Number(input.month), Number(input.day)];
  if (!input.year || !input.month || !input.day) return 'Please fill in a complete birthday';
  const date = new Date(year, month - 1, day);
  if (!/^\d{4}$/.test(input.year) || date.getMonth() !== month - 1 || date.getDate() !== day)
    return 'Please enter a valid date';
  const age = ageAt({ year, month, day }, now);
  return age < 0 || age > 130
    ? 'Looks like you\u2019ve entered an incorrect birth date. Please use the date you were born.'
    : null;
}

export const digitsOf = (phone: string): string => phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
/** Only the player's own simulated number can receive a code; every other number gets Google's refusal. */
export function phoneProblem(input: string, own: string | undefined): string | null {
  const digits = digitsOf(input);
  if (!digits) return 'Enter a phone number';
  if (digits.length !== 10)
    return 'This phone number format is not recognized. Please check the country and number.';
  return own && digitsOf(own) === digits ? null : 'This phone number cannot be used for verification.';
}
export const maskPhone = (phone: string): string =>
  `(\u2022\u2022\u2022) \u2022\u2022\u2022-\u2022\u2022${digitsOf(phone).slice(-2)}`;
export const maskEmail = (email: string): string => {
  const [local, domain] = email.split('@');
  return `${local.slice(0, 2)}${'\u2022'.repeat(Math.max(3, local.length - 3))}${local.slice(-1)}@${domain}`;
};
