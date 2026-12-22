import { useEffect, useRef, useState } from 'react';
import { service } from '@/kernel/services';
import type { DomainQuote } from '@/contracts/web';

/** Null: the question itself failed. */
export type Quotes = Record<string, DomainQuote | null>;

const mayBeFree = (quote: DomainQuote | null | undefined): boolean =>
  !quote || quote.available || !!quote.unknown;

/**
 * Good short names are nearly all registered in reality, so a list of the usual endings would be a list of refusals.
 * This goes on through `others` until `want` of them are free or still being asked, and keeps the taken ones apart.
 */
export function useFreeNames(
  first: string | undefined,
  others: string[],
  want: number,
  registrar: string
): { quotes: Quotes; free: string[]; taken: string[]; more: boolean } {
  const [quotes, setQuotes] = useState<Quotes>({});
  const asked = useRef(new Set<string>());

  const free: string[] = [];
  const taken: string[] = [];
  for (const name of others) {
    if (free.length >= want) break;
    (mayBeFree(quotes[name]) ? free : taken).push(name);
  }

  const key = [...(first ? [first] : []), ...free].join();
  useEffect(() => {
    for (const name of key.split(',').filter(Boolean)) {
      if (asked.current.has(name)) continue;
      asked.current.add(name);
      void service('web')
        .checkDomain(name, registrar)
        .then(
          (quote) => setQuotes((now) => ({ ...now, [name]: quote })),
          () => setQuotes((now) => ({ ...now, [name]: null }))
        );
    }
  }, [key, registrar]);

  return { quotes, free, taken, more: free.length + taken.length < others.length };
}

/** Two lists into one, `size` of the first and then one of the second. */
export function blend(first: string[], second: string[], size = 2): string[] {
  const rest = [...second];
  const mixed = first.flatMap((name, i) => ((i + 1) % size || !rest.length ? [name] : [name, rest.shift()!]));
  return [...mixed, ...rest];
}
