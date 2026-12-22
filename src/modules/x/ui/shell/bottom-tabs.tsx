import cn from 'clsx';
import { useMe } from '../../engine';
import { useNav } from '../core/nav';
import { NavIcon, Badge } from './side-nav';
import { sectionOf, useMainItems } from './nav-items';

/** The phone's tabs. Tapping the one you are on scrolls up and refreshes. */
export function BottomTabs({
  path,
  faded,
  onAgain
}: {
  path: string;
  /** While reading downwards they step back. */
  faded: boolean;
  onAgain: () => void;
}): React.JSX.Element {
  const me = useMe();
  const items = useMainItems(me);
  const { navigate } = useNav();
  const section = sectionOf(path, me?.handle);
  return (
    <nav
      aria-label='Primary'
      className={cn(
        'relative z-20 flex h-[53px] shrink-0 border-t border-(--x-line) bg-(--x-bg) transition-opacity duration-300',
        faded && 'opacity-60'
      )}
    >
      {[items.home, items.explore, items.grok, items.notifications, items.messages].map((item) => (
        <button
          key={item.id}
          type='button'
          aria-label={item.badge ? `${item.label} (${item.badge} unread)` : item.label}
          aria-current={section === item.id ? 'page' : undefined}
          className='grid flex-1 place-items-center focus-visible:-outline-offset-2'
          onClick={() =>
            path.split('?')[0] === item.path || (item.id === 'home' && path === '/')
              ? onAgain()
              : navigate(item.path)
          }
        >
          <span className='relative'>
            <NavIcon item={item} on={section === item.id} />
            <Badge count={item.badge} />
          </span>
        </button>
      ))}
    </nav>
  );
}
