import { copyText } from '@/os/share-sheet';
import { openApp, openUrl, toast } from '@/os/api';
import { ownAccount, ownHandle, rememberPlace } from '@/world/pay';
import type { PayAsk, Payable } from '@/contracts/pay';
import type { Place } from '@/contracts/hands';

const query = (values: Record<string, string | number | undefined>): string =>
  Object.entries(values)
    .flatMap(([key, value]) => (value ? [`${key}=${encodeURIComponent(value)}`] : []))
    .join('&');

export const payUrl = ({ way, handle }: Pick<Payable, 'way' | 'handle'>): string =>
  way === 'paypal'
    ? `paypal.me/${handle}`
    : way === 'link'
      ? `buy.stripe.com/${handle}`
      : way === 'invoice'
        ? `invoice.stripe.com/i/acct_${handle.slice(-16)}/${handle}`
        : handle;

/** The app that sends money this way, with everything that stands on the card filled in. Nothing is sent by the tap. */
export function openPayment(item: Payable, place?: Place): void {
  const { actorId, way, handle, name, bank } = item;
  if (actorId) {
    // Whoever wrote an address of their own down has it from now on.
    if (bank) ownAccount(bank, actorId);
    else if (way === 'zelle' || way === 'paypal') ownHandle(way, handle, actorId);
    if (place) rememberPlace(actorId, place.app, place.ref);
  }
  const amount = item.amountCents ? (item.amountCents / 100).toFixed(2) : undefined;
  const memo = item.what?.slice(0, 60);
  if (way === 'zelle')
    openApp('bank', `/transfer/zelle?${query({ to: actorId, handle, name, amount, memo, ask: item.ask })}`);
  else if (bank)
    openApp(
      'bank',
      `/transfer/wire?${query({ name: bank.name, bank: bank.bank, country: bank.country, code: bank.code, number: bank.account, amount, memo, ask: item.ask })}`
    );
  else if (way === 'paypal' && actorId)
    openApp(
      'paypal',
      `/send${amount ? '/who' : ''}?${query({ to: actorId, amount, handle: payUrl(item), note: memo, ask: item.ask })}`
    );
  else openUrl(`https://${payUrl(item)}`);
}

/** What became of the money for a request: the payment as the app that sent it shows it. */
export function openReceipt(ask: PayAsk): void {
  const [rail, id] = (ask.sent?.id ?? ask.paid?.id ?? '').split(/:(.+)/);
  if (ask.way === 'link' || ask.way === 'invoice') openUrl(`https://${payUrl({ ...ask, handle: ask.key })}`);
  else if (rail === 'payment') openApp('bank', `/transfer/activity/${id}`);
  else if (rail === 'paypal') openApp('paypal', `/activity/${id}`);
  else
    openApp(
      ask.way === 'paypal' ? 'paypal' : 'bank',
      ask.way === 'paypal' ? '/activity' : '/transfer/activity'
    );
}

export async function copyPayment(item: Payable): Promise<void> {
  const text = item.bank
    ? [item.bank.name, item.bank.bank, ...item.bank.lines.map(([label, value]) => `${label}: ${value}`)].join(
        '\n'
      )
    : item.way === 'zelle'
      ? item.handle
      : `https://${payUrl(item)}`;
  toast((await copyText(text)) ? 'Copied' : 'Your browser did not allow copying');
}
