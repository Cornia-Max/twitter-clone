import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp } from '@/kernel/rng';
import { currentAccount } from '@/world/accounts';
import { getPlayer, playerName } from '@/world/player';
import { stateCode } from './tax';
import { priceOf } from './pricing';
import { productById } from './products';
import { amazon } from './state';
import type { Id } from '@/contracts/common';
import type { Address, CartLine, Product } from './types';

export const MOST_PER_LINE = 99;

const sameLine = (line: CartLine, productId: Id, choice: number[]): boolean =>
  line.productId === productId && line.choice.join() === choice.join();

export function addToCart(
  product: Product,
  { quantity = 1, choice = [] as number[], gift = false } = {}
): void {
  const at = clock.now();
  const { cents } = priceOf(product, at, choice);
  amazon.set((s) => {
    const line = s.cart.find((l) => sameLine(l, product.id, choice) && !l.saved);
    if (line) line.quantity = clamp(line.quantity + quantity, 1, MOST_PER_LINE);
    else {
      s.cart = s.cart.filter((l) => !sameLine(l, product.id, choice));
      s.cart.unshift({
        productId: product.id,
        choice,
        quantity,
        cents,
        addedAt: at,
        selected: true,
        ...(gift && { gift })
      });
    }
  });
}

export function changeLine(line: CartLine, patch: Partial<CartLine> | null): void {
  amazon.set((s) => {
    const index = s.cart.findIndex(
      (l) => sameLine(l, line.productId, line.choice) && !!l.saved === !!line.saved
    );
    if (index < 0) return;
    if (!patch || patch.quantity === 0) s.cart.splice(index, 1);
    else Object.assign(s.cart[index], patch);
  });
}

export const cartCount = (cart: CartLine[]): number =>
  cart.reduce((sum, { quantity, saved }) => sum + (saved ? 0 : quantity), 0);

export const useCartCount = (): number => amazon.use((s) => cartCount(s.cart));

/** What the next checkout is about. */
export const selectedLines = (cart: CartLine[] = amazon.get().cart): CartLine[] =>
  cart.filter((line) => !line.saved && line.selected !== false && productById(line.productId));

/* ---------------------------------------------------- addresses --------------------------------------------------- */

/** A central ZIP code, for the large American cities people start in. */
const ZIP: Record<string, string> = {
  'san francisco': '94103',
  'new york': '10001',
  'los angeles': '90012',
  chicago: '60601',
  houston: '77002',
  austin: '78701',
  dallas: '75201',
  seattle: '98101',
  boston: '02108',
  miami: '33130',
  denver: '80202',
  atlanta: '30303',
  phoenix: '85004',
  philadelphia: '19103',
  'san diego': '92101',
  'san jose': '95113',
  portland: '97205',
  washington: '20001',
  detroit: '48226',
  'las vegas': '89101',
  brooklyn: '11201',
  oakland: '94607',
  sacramento: '95814',
  minneapolis: '55401',
  nashville: '37203',
  'salt lake city': '84101',
  pittsburgh: '15222',
  cleveland: '44113',
  columbus: '43215',
  charlotte: '28202',
  raleigh: '27601',
  orlando: '32801',
  tampa: '33602',
  'san antonio': '78205',
  'new orleans': '70112',
  'st. louis': '63101',
  'kansas city': '64105',
  baltimore: '21202',
  milwaukee: '53202',
  honolulu: '96813',
  'palo alto': '94301',
  'mountain view': '94041',
  berkeley: '94704',
  cambridge: '02139'
};
const STREETS = [
  'Maple Ave',
  'Oak St',
  'Valencia St',
  'Park Ave',
  'Cedar Ln',
  'Mission St',
  'Elm St',
  '2nd Ave'
];

/** The address of the player's home. Without a street the world invents a plausible one, the same every time. */
export function homeAddress(): Address | null {
  const me = getPlayer();
  if (!me) return null;
  const { home } = me;
  const seed = Math.abs(Math.round(home.lat * 1000) + Math.round(home.lon * 1000));
  return {
    id: 'home',
    name: playerName(),
    line1: `${100 + (seed % 880)} ${STREETS[seed % STREETS.length]}`,
    city: home.city,
    region: home.region,
    zip: home.countryCode === 'US' ? (ZIP[home.city.toLowerCase()] ?? '') : '',
    country: home.country,
    countryCode: home.countryCode,
    phone: me.phone
  };
}

export const allAddresses = (): Address[] => {
  const mine = amazon.get().addresses;
  const home = homeAddress();
  return home && !mine.some(({ id }) => id === 'home') ? [home, ...mine] : mine;
};

export const currentAddress = (): Address | null => {
  const all = allAddresses();
  return all.find(({ id }) => id === amazon.get().addressId) ?? all[0] ?? null;
};

export function useAddress(): Address | null {
  amazon.use((s) => ({ all: s.addresses, id: s.addressId }));
  return currentAddress();
}

export function saveAddress(address: Omit<Address, 'id'> & { id?: Id }): Id {
  const id = address.id ?? newId('addr');
  amazon.set((s) => {
    s.addresses = [...s.addresses.filter((a) => a.id !== id), { ...address, id }];
    s.addressId = id;
  });
  return id;
}

export const deliverTo = (id: Id): void => amazon.set((s) => void (s.addressId = id));

export function removeAddress(id: Id): void {
  amazon.set((s) => {
    s.addresses = s.addresses.filter((a) => a.id !== id);
    if (s.addressId === id) s.addressId = null;
  });
}

/** 'San Francisco 94110' */
export const placeText = ({ city, zip, region }: Address): string =>
  [city || region, zip].filter(Boolean).join(' ');

export const addressLines = ({ line1, line2, city, region, zip, country }: Address): string[] =>
  [
    line1,
    line2 ?? '',
    [city, [region === city ? '' : stateCode(region), zip].filter(Boolean).join(' ')]
      .filter(Boolean)
      .join(', '),
    country
  ].filter(Boolean);

/* ----------------------------------------------------- history ---------------------------------------------------- */

export function rememberSeen(productId: Id): void {
  const at = clock.now();
  amazon.set((s) => {
    s.seen = [{ productId, at }, ...s.seen.filter((entry) => entry.productId !== productId)].slice(0, 120);
  });
}

export function rememberSearch(text: string): void {
  const at = clock.now();
  amazon.set((s) => {
    const same = (entry: { text: string }): boolean => entry.text.toLowerCase() === text.toLowerCase();
    s.searches = [{ text, at }, ...s.searches.filter((entry) => !same(entry))].slice(0, 40);
  });
}

export const signedIn = (): boolean => currentAccount('amazon') !== null;
