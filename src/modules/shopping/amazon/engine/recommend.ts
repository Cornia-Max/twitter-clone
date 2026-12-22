import { clock, DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { CATALOGUE } from './catalogue';
import { priceOf, stockOf } from './pricing';
import { allProducts, productById } from './products';
import { findLocally } from './search';
import { amazon } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Department, Product } from './types';

const unique = (products: Product[]): Product[] => [...new Map(products.map((p) => [p.id, p])).values()];

/** Looked at lately, newest first. */
export const seenLately = (count = 20): Product[] =>
  amazon
    .get()
    .seen.slice(0, count)
    .flatMap(({ productId }) => productById(productId) ?? []);

/** Things that go with this one: the same shelf first, then what the same people need next to it. */
export function similarTo(product: Product, count = 12): Product[] {
  const shelf = product.crumbs.at(-1);
  return allProducts()
    .filter(({ id, renewed }) => id !== product.id && !renewed)
    .map((other) => {
      const same = other.crumbs.at(-1) === shelf ? 3 : other.crumbs[0] === product.crumbs[0] ? 1.2 : 0;
      const dept = other.dept === product.dept ? 1 : 0;
      const near = 1 - Math.min(1, Math.abs(Math.log(other.cents / product.cents)) / 3);
      return { other, score: same + dept + near };
    })
    .filter(({ score }) => score > 1.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ other }) => other);
}

const NEEDS: [RegExp, RegExp][] = [
  [/Graphics Cards/, /Power Supplies|Fans & Cooling|Cables|Computer Cases|Memory/],
  [/Servers$/, /Server Racks|Uninterruptible|Electrical|Switches|Cables|Memory/],
  [/Laptops/, /Chargers|External Solid|Keyboards|Monitors/],
  [/CPU|Motherboards/, /Memory|Fans & Cooling|Power Supplies|Internal Solid/],
  [/Desks|Chairs/, /Chairs|Desks|Monitors|Keyboards/],
  [/Monitors/, /Keyboards|Desks|Cables/],
  [/Machine Learning/, /Machine Learning/]
];

/** What people buy together with it: small parts that make it work. */
export function goesWith(product: Product, count = 2): Product[] {
  const shelf = product.crumbs.at(-1) ?? '';
  const wanted = NEEDS.find(([from]) => from.test(shelf))?.[1];
  if (!wanted) return [];
  const random = rng(`with:${product.id}`);
  return random
    .sample(
      CATALOGUE.filter(
        ({ id, crumbs, cents }) =>
          id !== product.id && wanted.test(crumbs.join('>')) && cents < Math.max(product.cents, 100_00)
      ),
      count
    )
    .slice(0, count);
}

/** The home page for this customer: from what was searched, seen and bought; for a new one, what sells. */
export function forYou(at: Ms = clock.now(), count = 24): Product[] {
  const { searches, orders } = amazon.get();
  const random = rng(`home:${Math.floor(at / DAY)}`);
  const bought = new Set<Id>(orders.flatMap(({ lines }) => lines.map(({ productId }) => productId)));
  const fromSearches = searches.slice(0, 4).flatMap(({ text }) => findLocally(text).slice(0, 5));
  const fromSeen = seenLately(4).flatMap((product) => similarTo(product, 4));
  const fromOrders = orders
    .slice(0, 3)
    .flatMap(({ lines }) => lines.flatMap(({ productId }) => productById(productId) ?? []))
    .flatMap((product) => [...goesWith(product, 2), ...similarTo(product, 2)]);
  const popular = random.sample(
    CATALOGUE.filter(({ cents, renewed }) => cents < 1_500_00 && !renewed),
    count
  );
  return unique([...fromSearches, ...fromSeen, ...fromOrders, ...popular])
    .filter(({ id }) => !bought.has(id))
    .slice(0, count);
}

/** Everything that is cheaper today, the biggest reductions of the known goods first. */
export function deals(at: Ms = clock.now(), dept?: Department): Product[] {
  return allProducts()
    .filter((product) => !dept || product.dept === dept)
    .map((product) => ({ product, price: priceOf(product, at) }))
    .filter(({ product, price }) => price.deal && stockOf(product, at).left > 0)
    .sort((a, b) => (b.price.off ?? 0) - (a.price.off ?? 0))
    .map(({ product }) => product);
}
