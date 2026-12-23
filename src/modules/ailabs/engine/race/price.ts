/** The same without the sign, for a field. */
export function priceField(value: number): string {
  const places = String(Number(value.toFixed(4))).split('.')[1]?.length ?? 0;
  return value.toFixed(Math.max(2, places));
}

/** A price for a million tokens as price lists print it: $0.10, $15.00. A fraction of a cent stays visible: $0.075. */
export const dollars = (value: number): string => `$${priceField(value)}`;
