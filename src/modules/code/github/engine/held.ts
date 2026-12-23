import { layOver } from '@/mirror/layers';
import { restrictionOf } from '@/world/accounts';
import { heldUp } from '@/world/levers';
import { me } from './account';
import { domainOf } from './orgs';
import type { MirrorApi } from '@/contracts/mirror';
import type { Hold } from '@/world/levers';

/* An organisation GitHub has restricted: its pages, its API and its files say so in GitHub's own words. */

/** Whatever GitHub holds back of the organisation behind an account there. */
export const holdOn = (login: string): Hold | undefined => {
  const domain = domainOf(login);
  return domain ? heldUp('repo', `github.com/${domain}`) : undefined;
};

/** What git prints when GitHub does not let anybody at a repository. Null: it does. */
export function lockedFor(fullName: string): string | null {
  const [owner = ''] = fullName.split('/');
  const kind = restrictionOf('github')?.kind;
  if (kind && kind !== 'limited' && me()?.username?.toLowerCase() === owner.toLowerCase())
    return 'Your account is suspended. Please visit https://support.github.com for more information.';
  return holdOn(owner)
    ? `Repository '${fullName}' is disabled. Please ask the owner to check their account.`
    : null;
}

const OWNER =
  /^https:\/\/(?:api\.github\.com\/repos|raw\.githubusercontent\.com|codeload\.github\.com|github\.com)\/([\w.-]+)\/[\w.-]+/;

const raw =
  (real: MirrorApi['raw']): MirrorApi['raw'] =>
  async (url, options) =>
    holdOn(OWNER.exec(url)?.[1] ?? '')
      ? {
          status: 403,
          contentType: 'application/json; charset=utf-8',
          body: '{"message":"Repository access blocked","block":{"reason":"tos"}}'
        }
      : real(url, options);

export const startHeld = (): (() => void) =>
  layOver('github-held', {
    raw,
    githubRepo: (real) => async (full) => (holdOn(full.split('/')[0]) ? null : real(full)),
    githubTree: (real) => async (full, limit) => (holdOn(full.split('/')[0]) ? [] : real(full, limit))
  });
