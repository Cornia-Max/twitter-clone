import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { provide } from '@/kernel/services';
import { apiKeys, createApiKey, isActive } from './keys';
import { startIssuer } from './issuer';
import type { SecurityService } from '@/contracts/security';

it('recognises a key somebody left in public and withdraws it', async () => {
  let issuer: Parameters<SecurityService['issuer']>[0] | undefined;
  provide('security', {
    issuer: (one: NonNullable<typeof issuer>) => ((issuer = one), () => undefined)
  } as unknown as SecurityService);
  startIssuer();
  const made = await createApiKey('ci', null);
  const secret = 'secret' in made ? made.secret : '';
  expect(issuer?.looksLike.test(secret)).toBe(true);
  expect(await issuer?.check(secret)).toMatchObject({ label: 'a Spheron API key' });
  await issuer?.revoke?.(secret);
  expect(await issuer?.check(secret)).toBeNull();
  expect(apiKeys.get().items.some((key) => isActive(key))).toBe(false);
});
