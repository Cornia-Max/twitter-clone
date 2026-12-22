/** Stripe's request encoding: 'items[0][price]=price_1&expand[]=customer' to nested values. */
export type Params = { [key: string]: Value };
export type Value = string | Value[] | Params;

const isObject = (value: Value | undefined): value is Params =>
  typeof value === 'object' && !Array.isArray(value);

export function decodeForm(text: string): Params {
  const root: Params = {};
  for (const [name, value] of new URLSearchParams(text)) {
    const path = [name.split('[')[0], ...[...name.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1])];
    if (path.length > 8 || path.some((key) => key === '__proto__' || key === 'constructor')) continue;
    let at: Params = root;
    path.forEach((raw, i) => {
      const key = raw === '' ? String(Object.keys(at).length) : raw;
      if (i === path.length - 1) at[key] = value;
      else {
        if (!isObject(at[key])) at[key] = {};
        at = at[key] as Params;
      }
    });
  }
  return arrays(root) as Params;
}

/** Objects whose keys are 0, 1, 2... are lists. */
function arrays(value: Value): Value {
  if (!isObject(value)) return value;
  const keys = Object.keys(value);
  const mapped = keys.map((key) => arrays(value[key]));
  if (keys.length && keys.every((key) => /^\d+$/.test(key))) return mapped;
  return Object.fromEntries(keys.map((key, i) => [key, mapped[i]]));
}

/* Reading typed values out of parameters. */
export const str = (params: Params, key: string): string | undefined => {
  const value = params[key];
  return typeof value === 'string' ? value : undefined;
};
export const obj = (params: Params, key: string): Params => {
  const value = params[key];
  return isObject(value) ? value : {};
};
export const list = (params: Params, key: string): Value[] => {
  const value = params[key];
  return Array.isArray(value) ? value : [];
};
export const strings = (params: Params, key: string): string[] =>
  list(params, key).filter((v): v is string => typeof v === 'string');
export const objects = (params: Params, key: string): Params[] => list(params, key).filter(isObject);
export const bool = (params: Params, key: string): boolean | undefined =>
  params[key] === undefined ? undefined : params[key] === 'true';
export const metadataOf = (params: Params, known: Record<string, string> = {}): Record<string, string> => {
  const out = { ...known };
  for (const [key, value] of Object.entries(obj(params, 'metadata')))
    if (value === '') delete out[key];
    else if (typeof value === 'string') out[key.slice(0, 40)] = value.slice(0, 500);
  return out;
};
