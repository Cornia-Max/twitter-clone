import { openUrl } from '@/os/api';
import { heldUp } from '@/world/levers';
import { internalPath } from '../core/routes';
import { useNav } from '../core/nav';
import { warnOfLink } from './link-warning';
import type { AnchorHTMLAttributes, ReactNode } from 'react';

/** A link inside X. Real anchors, so middle click, focus and screen readers behave. */
export function XLink({
  path,
  children,
  onNavigate,
  ...props
}: {
  path: string;
  children: ReactNode;
  onNavigate?: () => void;
} & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick'>): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <a
      href={`https://x.com${path}`}
      draggable={false}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onNavigate?.();
        navigate(path);
      }}
      {...props}
    >
      {children}
    </a>
  );
}

/** Follows any address: links to X stay here, the rest open in the browser. */
export function useOpenLink(): (url: string) => void {
  const { navigate } = useNav();
  return (url) => {
    const path = internalPath(url);
    if (path) return navigate(path);
    // X puts a page of its own in front of links it does not want people to follow.
    const held = heldUp('x_links', URL.parse(url)?.hostname ?? '');
    if (!held) return openUrl(url);
    void warnOfLink(url, held).then((go) => go && openUrl(url));
  };
}
