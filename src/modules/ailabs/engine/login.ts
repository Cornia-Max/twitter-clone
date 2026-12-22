import { accountsOf, checkCode, createAccount, sendCode, switchAccount } from '@/world/accounts';
import { playerEmail } from '@/world/comms';

type Result = { ok: true } | { ok: false; message: string };
export interface Person {
  name: string;
  email: string;
  avatarUrl?: string;
  via: 'google' | 'password';
}

/** Lets somebody in whose address is proven. The account is made on the first visit. */
export async function enter(service: string, { name, email, avatarUrl, via }: Person): Promise<Result> {
  const address = email.trim().toLowerCase();
  const known = accountsOf(service).find((account) => account.email?.toLowerCase() === address);
  if (known) switchAccount(known.id);
  else await createAccount({ service, displayName: name, email: address, avatarUrl, via });
  return { ok: true };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
/** Mails a code when the address is one the player can read. */
export function mailCode(service: string, label: string, email: string): Result {
  const wanted = email.trim().toLowerCase();
  if (!EMAIL.test(wanted)) return { ok: false, message: 'Enter a valid email address.' };
  const own = playerEmail()?.email.toLowerCase();
  if (!own)
    return {
      ok: false,
      message: 'You have no mailbox yet. Create a Google account first, or continue with Google.'
    };
  if (own !== wanted) return { ok: false, message: `You cannot read mail at this address. Yours is ${own}.` };
  sendCode(service, { label, channel: 'email' });
  return { ok: true };
}

export const isNew = (service: string, email: string): boolean =>
  !accountsOf(service).some((account) => account.email?.toLowerCase() === email.trim().toLowerCase());

/** What is wrong with a code, or null. */
export const problemWith = (service: string, code: string): string | null =>
  ({
    ok: null,
    wrong: 'That code is not right. Check the newest email.',
    expired: 'This code has expired. Request a new one.'
  })[checkCode(service, code)];
