import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import { canWrite, findToken, revokeToken, verify } from './tokens';
import type { Unsubscribe } from '@/contracts/common';

/** A token somebody found in public can be recognised, and withdrawn for its owner. */
export function startIssuer(): Unsubscribe[] {
  let withdraw: Unsubscribe | undefined;
  const register = (): void => {
    withdraw ??= tryService('security')?.issuer({
      id: 'huggingface',
      name: 'Hugging Face',
      looksLike: /^hf_[A-Za-z]{34}$/,
      check: async (secret) => {
        const token = verify(secret);
        return (
          token && {
            label: `the Hugging Face token "${token.name}" of ${token.owner}`,
            can: canWrite(token) ? ['read', 'write'] : ['read']
          }
        );
      },
      revoke(secret) {
        const token = findToken(secret);
        if (token && !token.revoked) revokeToken(token.id, 'leaked');
        return !!token;
      }
    });
  };
  // The service that looks for them starts after this module.
  register();
  return [bus.on('world.booted', register), () => withdraw?.()];
}
