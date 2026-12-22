import { SECOND } from '@/kernel/clock';
import { handleKey } from './accounts';
import { pay } from './state';
import type { Ms } from '@/contracts/common';
import type { PayAsk, Payable, PayWay } from '@/contracts/pay';

/** Every request of theirs through one address, the newest first. */
export const asksThrough = (way: PayWay, handle: string, asks = pay.get().asks): PayAsk[] => {
  const key = handleKey(way, handle);
  return Object.values(asks)
    .filter((ask) => ask.key === key || ask.key.startsWith(`${key}#`))
    .sort((a, b) => b.at - a.at);
};
export const isSettled = ({ paid, amountCents }: PayAsk): boolean =>
  !!paid && paid.cents >= (amountCents ?? 1);

/** Which request a card in a message stands for. `at`: when the message was written. */
export function askOnCard(item: Payable, at?: Ms, asks = pay.get().asks): PayAsk | undefined {
  if (item.way === 'link' || item.way === 'invoice') return asks[item.handle];
  const same = asksThrough(item.way, item.handle, asks).filter(
    ({ amountCents }) => amountCents === item.amountCents
  );
  return (at !== undefined && same.find((ask) => ask.at <= at + SECOND)) || same[0];
}
