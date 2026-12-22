import { createContext, useContext } from 'react';
import { openUrl } from '@/os/api';
import type { ReactNode } from 'react';

export interface Page {
  /** Route inside github.com: '/cli/cli/issues?q=…'. */
  path: string;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
  back: () => void;
  surface: 'app' | 'web';
  theme: 'light' | 'dark';
}
const Context = createContext<Page | null>(null);
export const PageProvider = Context.Provider;
export function usePage(): Page {
  const page = useContext(Context);
  if (!page) throw new Error('Outside of GitHub');
  return page;
}

const INTERNAL = /^https?:\/\/(?:www\.)?github\.com(?=\/|$)/;

/** A link: inside GitHub it changes the page, everything else opens in the browser. */
export function A({
  to,
  children,
  className,
  title,
  onClick,
  ...rest
}: {
  to: string;
  children: ReactNode;
  className?: string;
  title?: string;
  onClick?: () => void;
  'aria-label'?: string;
  'aria-current'?: 'page' | undefined;
}): React.JSX.Element {
  const { navigate } = usePage();
  const inside = to.startsWith('/') ? to : INTERNAL.test(to) ? to.replace(INTERNAL, '') || '/' : null;
  return (
    <a
      href={inside === null ? to : `https://github.com${inside}`}
      title={title}
      className={className}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick?.();
        if (inside !== null) navigate(inside);
        else openUrl(to);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}
