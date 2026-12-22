import { handleKey, pay, REAL_NUMBER_WARNING, realNumbers } from '@/world/pay';
import { money } from '@/world/money';

/** Accounts, cards and codes of this world, which people may of course write to each other. */
const isOurs = (digits: string): boolean => {
  const { accounts, cards } = money.get();
  return (
    Object.values(accounts).some(({ routing, number }) => routing === digits || number === digits) ||
    Object.values(cards).some(({ pan }) => pan.replace(/\D/g, '') === digits) ||
    !!pay.get().handles[handleKey('bank', digits)]
  );
};

/** What to tell the player instead of sending a message that holds a number out of their real life. Null: it is fine. */
export function realNumberIn(text: string): string | null {
  const [hit] = realNumbers(text, isOurs);
  return hit ? REAL_NUMBER_WARNING[hit.kind] : null;
}
