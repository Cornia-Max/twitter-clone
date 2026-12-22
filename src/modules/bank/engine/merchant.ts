import { BRANDS, getBrand } from '@/ui/brands';
import type { Txn } from '@/contracts/money';

/** Shops people pay that have no brand entry of their own: their logo is the icon of their site. */
const SHOPS: Record<string, string> = {
  'whole foods': 'wholefoodsmarket.com',
  'trader joe': 'traderjoes.com',
  netflix: 'netflix.com',
  spotify: 'spotify.com',
  doordash: 'doordash.com',
  'uber eats': 'ubereats.com',
  ebay: 'ebay.com',
  etsy: 'etsy.com',
  steam: 'steampowered.com',
  bandcamp: 'bandcamp.com',
  uber: 'uber.com',
  lyft: 'lyft.com',
  'best buy': 'bestbuy.com',
  target: 'target.com',
  walmart: 'walmart.com',
  costco: 'costco.com',
  starbucks: 'starbucks.com',
  airbnb: 'airbnb.com',
  'delta air': 'delta.com',
  'united airlines': 'united.com',
  comcast: 'xfinity.com',
  xfinity: 'xfinity.com',
  verizon: 'verizon.com',
  't-mobile': 't-mobile.com'
};

const words = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, ' ')
    .trim();
const NAMES = [
  ...Object.entries(BRANDS).map(([key, brand]) => ({ key, name: words(brand.name) })),
  ...Object.entries(SHOPS).map(([name, domain]) => ({ key: domain, name: words(name) }))
]
  .filter(({ name }) => name.length > 1)
  .sort((a, b) => b.name.length - a.name.length);
const found = new Map<string, string | null>();

/** Brand key or domain of a shop, for its logo; null for people, small shops and the bank's own bookings. */
export function brandOf(merchant: string): string | null {
  const known = found.get(merchant);
  if (known !== undefined) return known;
  const text = ` ${words(merchant)} `;
  const hit =
    NAMES.find(({ name }) => text.includes(` ${name} `))?.key ??
    /\b[a-z0-9-]+\.(com|ai|io|dev|app|net|org)\b/.exec(text)?.[0];
  found.set(merchant, hit ?? null);
  return hit ?? null;
}
export function merchantDomain(txn: Pick<Txn, 'merchant'>): string | undefined {
  const key = brandOf(txn.merchant);
  return key?.includes('.') ? key : getBrand(key ?? undefined)?.domain;
}
