import { accountsOf, createAccount, currentAccount, switchAccount } from '@/world/accounts';
import { continueWithGoogle } from '@/os/api';
import type { SimAccount } from '@/contracts/identity';

/** Signs in with an identity of another service; the first time that opens an account, as "Continue with ..." does. */
async function enter(
  service: string,
  who: { name: string; email?: string; avatarUrl?: string },
  via: SimAccount['via']
): Promise<SimAccount> {
  const known = accountsOf(service).find((a) => a.email && a.email === who.email);
  if (known) {
    switchAccount(known.id);
    return known;
  }
  return createAccount({ service, displayName: who.name, email: who.email, avatarUrl: who.avatarUrl, via });
}

export async function enterWithGoogle(service: string, appName: string): Promise<SimAccount | null> {
  const chosen = await continueWithGoogle({ service, appName });
  return chosen && enter(service, chosen, 'google');
}

/** Null when nobody is signed in to GitHub in this browser. */
export async function enterWithGitHub(service: string): Promise<SimAccount | null> {
  const github = currentAccount('github');
  if (!github) return null;
  return enter(
    service,
    { name: github.displayName, email: github.email, avatarUrl: github.avatarUrl },
    'system'
  );
}
