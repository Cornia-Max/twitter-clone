import { visit } from './route';
import type { ReactNode } from 'react';

/** A link of a mirrored site. Without a scheme it stays on the same site. */
export function Go({
  to,
  navigate,
  className,
  children
}: {
  to: string;
  navigate?: (to: string) => void;
  className?: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <a
      href={to}
      className={className}
      onClick={(event) => {
        event.preventDefault();
        if (to.startsWith('/') && navigate) navigate(to);
        else visit(to);
      }}
    >
      {children}
    </a>
  );
}
