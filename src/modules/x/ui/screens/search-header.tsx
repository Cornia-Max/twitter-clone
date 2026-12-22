import { useState } from 'react';
import { useMe } from '../../engine';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { AvatarImage } from '../parts/avatar';
import { IconButton } from '../parts/button';
import { Drawer } from '../shell/drawer';
import { SearchBox } from '../shell/search-box';
import type { ReactNode } from 'react';

/** Search field on top of Explore and of results. */
export function SearchHeader({
  query,
  children
}: {
  query?: string;
  children: ReactNode;
}): React.JSX.Element {
  const { layout, close, navigate } = useNav();
  const me = useMe();
  const [drawer, setDrawer] = useState(false);
  const narrow = layout === 'narrow';
  return (
    <header className='sticky top-0 z-20 border-b border-(--x-line) bg-(--x-glass) backdrop-blur-md'>
      <div className='flex h-[53px] items-center gap-2 px-2'>
        {query !== undefined ? (
          <IconButton label='Back' onClick={close}>
            <Icon name='back' />
          </IconButton>
        ) : (
          narrow &&
          me && (
            <button
              type='button'
              aria-label='Open account menu'
              className='mx-2'
              onClick={() => setDrawer(true)}
            >
              <AvatarImage account={me} size={32} />
            </button>
          )
        )}
        <SearchBox value={query} className='flex-1' />
        {me && (
          <IconButton label='Explore settings' onClick={() => navigate(to.settings)}>
            <Icon name='gear' />
          </IconButton>
        )}
      </div>
      {children}
      {narrow && <Drawer open={drawer} onClose={() => setDrawer(false)} />}
    </header>
  );
}
