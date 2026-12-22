import { useState } from 'react';
import { useLongPress } from '@/ui/gestures';
import { ContextMenu } from '@/ui/menu';
import type { ReactNode } from 'react';
import type { MenuEntry } from '@/ui/menu';

/** A menu on press-and-hold or right-click. */
export function HoldMenu({
  items,
  label,
  children,
  className
}: {
  items: MenuEntry[];
  label: string;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const hold = useLongPress(({ x, y }) => setAt({ x, y }));
  return (
    <div {...hold} className={className}>
      {children}
      <ContextMenu at={at} onClose={() => setAt(null)} items={items} label={label} />
    </div>
  );
}
