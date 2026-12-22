import { newId } from '@/kernel/ids';
import { clock } from '@/kernel/clock';
import { selectedLines } from './cart';
import { amazon } from './state';
import type { CartLine, Product } from './types';

/** Everything that is selected in the cart. */
export const beginCheckout = (): void => amazon.set((s) => void (s.checkout = { token: newId('checkout') }));

/** This one thing, right away. The cart stays as it is. */
export const buyNow = (product: Product, choice: number[], quantity: number): void =>
  amazon.set(
    (s) => void (s.checkout = { token: newId('checkout'), productId: product.id, choice, quantity })
  );

export function checkoutLines(state = amazon.get()): CartLine[] {
  const { checkout, cart } = state;
  if (!checkout?.productId) return selectedLines(cart);
  const { productId, choice = [], quantity = 1 } = checkout;
  return [{ productId, choice, quantity, cents: 0, addedAt: clock.now() }];
}
