import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import { activeKey, revokeApiKey } from './keys';
import type { Unsubscribe } from '@/contracts/common';

/** Found somewhere in public, a key is recognised by its shape and can be withdrawn for its owner. */
export function startIssuer(): Unsubscribe[] {
  let withdraw: Unsubscribe | undefined;
  const register = (): void => {
    withdraw ??= tryService('security')?.issuer({
      id: 'spheron',
      name: 'Spheron',
      looksLike: /^sai_pk_[a-f0-9]{64}$/,
      check: async (secret) =>
        (await activeKey(secret)) ? { label: 'a Spheron API key', can: ['read', 'write', 'spend'] } : null,
      async revoke(secret) {
        const key = await activeKey(secret);
        if (key) revokeApiKey(key.id);
        return true;
      }
    });
  };
  // The service that looks for them starts after this module.
  register();
  return [bus.on('world.booted', register), () => withdraw?.()];
}
