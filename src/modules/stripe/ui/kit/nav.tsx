import { createContext, useContext } from 'react';
import cn from 'clsx';
import { openUrl } from '@/os/api';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';

interface Nav {
  path: string;
  host: string;
  app: boolean;
  /** Within the current site or app; absolute addresses leave it. */
  go: (to: string, options?: { replace?: boolean }) => void;
  back: () => void;
}

const NavContext = createContext<Nav>({ path: '/', host: '', app: false, go: () => {}, back: () => {} });
export const useNav = (): Nav => useContext(NavContext);

/** `at` replaces the host of addresses that this surface shows itself. */
export function NavProvider({
  surface,
  children
}: {
  surface: SurfaceProps;
  children: ReactNode;
}): React.JSX.Element {
  const { path, host, navigate, back } = surface;
  const app = surface.surface === 'app';
  const go: Nav['go'] = (to, options) => {
    const own = /^https:\/\/([^/]+)(\/.*)?$/.exec(to);
    if (own && (own[1] === host || (app && own[1] === 'dashboard.stripe.com')))
      return navigate(own[2] ?? '/', options);
    if (own && app) return openUrl(to);
    navigate(to, options);
  };
  return <NavContext value={{ path, host, app, go, back }}>{children}</NavContext>;
}

/** Path without its query, and the query. */
export function parsePath(path: string): { parts: string[]; query: URLSearchParams } {
  const [route, search = ''] = path.split('?');
  return {
    parts: route.split('/').filter(Boolean).map(decodeURIComponent),
    query: new URLSearchParams(search)
  };
}

export function A({
  to,
  className,
  children,
  title
}: {
  to: string;
  className?: string;
  children: ReactNode;
  title?: string;
}): React.JSX.Element {
  const { go } = useNav();
  return (
    <a
      href={to}
      title={title}
      className={cn(
        'cursor-pointer outline-offset-2',
        className ?? 'font-medium text-[#533afd] hover:text-[#353a44]'
      )}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        go(to);
      }}
    >
      {children}
    </a>
  );
}
