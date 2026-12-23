import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import { deleteToken, findToken, isExpired } from './tokens';
import type { Unsubscribe } from '@/contracts/common';

/** A personal access token somebody found in public can be recognised, and taken back for its owner. */
export function startIssuer(): Unsubscribe[] {
  let withdraw: Unsubscribe | undefined;
  const register = (): void => {
    withdraw ??= tryService('security')?.issuer({
      id: 'github',
      name: 'GitHub',
      looksLike: /^(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,})$/,
      check: async (secret) => {
        const token = findToken(secret);
        // Without the scope for repositories it opens nothing that is not public anyway.
        return token && !token.revoked && !isExpired(token) && token.scopes.includes('repo')
          ? { label: `the GitHub token "${token.note}" of ${token.owner}`, can: ['read', 'write'] }
          : null;
      },
      revoke(secret) {
        const token = findToken(secret);
        if (token) deleteToken(token.id);
        return !!token;
      }
    });
  };
  // The service that looks for them starts after this module.
  register();
  return [bus.on('world.booted', register), () => withdraw?.()];
}
