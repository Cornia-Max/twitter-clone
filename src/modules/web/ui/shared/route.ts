export interface Route {
  /** 'settings', 'domains' of '/settings/domains?x=1#y'. */
  segments: string[];
  query: URLSearchParams;
}

const decode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

export function readRoute(path: string): Route {
  const [address, search = ''] = path.split('#')[0].split('?');
  return { segments: address.split('/').filter(Boolean).map(decode), query: new URLSearchParams(search) };
}

/** Only addresses of the same product may be returned to after signing in. */
export const safeNext = (next: string | null, fallback: string): string =>
  next && /^\/(?![/\\])/.test(next) ? next : fallback;
