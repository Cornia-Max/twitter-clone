/** '/details/x?tab=1' as its parts. `segments` are decoded. */
export interface Route {
  pathname: string;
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

export function parseRoute(path: string): Route {
  const [pathname, search = ''] = path.split(/\?(.*)/s);
  return {
    pathname,
    segments: pathname.split('/').filter(Boolean).map(decode),
    query: new URLSearchParams(search.split('#')[0])
  };
}

/** A route with a query; empty values are left out. */
export function routeTo(pathname: string, query: Record<string, string | undefined> = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  const text = params.toString().replace(/\+/g, '%20');
  return text ? `${pathname}?${text}` : pathname;
}
