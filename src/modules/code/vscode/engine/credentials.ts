import { openApp } from '@/os/api';
import { playerName } from '@/world/player';
import { me, noreply } from '../../github/engine/account';
import { createToken, verifyToken } from '../../github/engine/tokens';
import { box, notice } from './ask';
import { quote, sh } from './sh';
import type { Folder } from './types';

/**
 * Makes sure git on the folder's machine can push: a token in ~/.git-credentials, made for the signed-in GitHub account
 * after asking. False when the player did not want that or has no account.
 */
export async function signedIn(folder: Folder): Promise<boolean> {
  const { out } = await sh(folder, 'cat ~/.git-credentials 2>/dev/null');
  const works = [...out.matchAll(/^https:\/\/[^:\n]+:([^@\n]+)@github\.com/gm)].some(([, token]) =>
    verifyToken(token)
  );
  if (works) return true;
  const account = me();
  if (!account) {
    const button = await box('The extension ‘GitHub’ wants to sign in using GitHub.', {
      detail: 'You are not signed in to GitHub on this phone.',
      severity: 'info',
      buttons: ['Sign in']
    });
    if (button) openApp('github', '/login');
    return false;
  }
  const button = await box('The extension ‘GitHub’ wants to sign in using GitHub.', {
    detail: `A personal access token of ${account.username} will be saved for git on ${folder.remote ?? 'this device'}.`,
    severity: 'info',
    buttons: ['Allow']
  });
  if (!button) return false;
  const token = createToken({
    owner: account.username,
    note: `Visual Studio Code (${folder.remote ?? 'this device'})`,
    scopes: ['repo', 'workflow']
  });
  const saved = await sh(
    folder,
    `echo ${quote(`https://${account.username}:${token}@github.com`)} >> ~/.git-credentials && chmod 600 ~/.git-credentials && git config --global credential.helper store`
  );
  if (saved.exit !== 0)
    notice(saved.err.trim() || 'The token could not be saved.', { severity: 'error', source: 'GitHub' });
  return saved.exit === 0;
}

/** git refuses to commit for nobody: the GitHub account, or else the player, unless a name is configured already. */
export async function identify(folder: Folder): Promise<void> {
  const known = await sh(folder, 'git config user.email');
  if (known.out.trim()) return;
  const account = me();
  const name = account?.displayName ?? playerName();
  const email = account ? (account.email ?? noreply(account.username)) : 'you@localhost';
  await sh(
    folder,
    `git config --global user.name ${quote(name)} && git config --global user.email ${quote(email)}`
  );
}
