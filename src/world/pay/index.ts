import { startReactions } from './arrive';
import { grantPayPowers } from './powers';

export { pay } from './state';
export {
  canBePaid,
  handleKey,
  isEnrolled,
  isKnownAccount,
  isKnownCode,
  legalName,
  ownAccount,
  ownerOf,
  ownHandle,
  payDetails,
  waysOf
} from './accounts';
export { askForMoney, gaveBefore, WAY_NAMES, waysFor, withoutCommand } from './asks';
export { BANKING_COUNTRIES } from './countries';
export type { PayRoom } from './arrive';
export { openPayRoom, paid, rememberPlace, returned, sent, unsent } from './arrive';
export { meansOf } from './means';
export { askOnCard, asksThrough, isSettled } from './requests';
export { showBalance, shownAccount } from './shown';
export { harmless, passesAba, passesIban, REAL_NUMBER_WARNING, realNumbers } from './numbers';
export { findPayables, saysOnly } from './text';
export { accountScreen, bankName, cashAccounts, cashOf, reportTransit } from './total';
export type { Cash, Transit } from './total';
export {
  accountLabel,
  endWallet,
  noticeWallets,
  onlyWallet,
  readable,
  shareWallet,
  walletAccounts,
  walletCents,
  walletHolder,
  walletsFor,
  walletsIn,
  walletUrl
} from './wallets';

/** People can hand out accounts, be paid, and answer to it. */
export const startPay = (): (() => void)[] => [grantPayPowers(), startReactions()];
