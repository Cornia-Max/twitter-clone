import { hosted, editAccount } from '../../../engine/hosted/state';
import { clock } from '@/kernel/clock';
import type { HostingAccount } from '../../../engine/hosted/state';
import type { Go } from '../shop/frame';

export const cpanelHome = (account: HostingAccount): string =>
  `https://${account.server}:2083/frontend/jupiter/index.html`;

/** "Go to cPanel": the account panel vouches for its customer, no password needed. */
export function openCpanel(account: HostingAccount, go: Go, page = ''): void {
  hosted.set((s) => void (s.session = account.id));
  editAccount(account.id, (a) => void (a.lastLogin = { at: clock.now() }));
  go(page ? `https://${account.server}:2083/frontend/jupiter/${page}` : cpanelHome(account));
}
