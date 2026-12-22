import { share } from '@/os/api';
import { openShareWallet } from './share-wallet';
import type { Id } from '@/contracts/common';

/** From a banking app: which accounts first, then where it goes. */
export async function shareAccount(accountId?: Id): Promise<void> {
  const url = await openShareWallet({ audience: 'Whoever you send it to will see it', accountId });
  if (url) await share({ title: 'My account', url });
}
