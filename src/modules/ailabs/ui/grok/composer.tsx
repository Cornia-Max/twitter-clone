import cn from 'clsx';
import { ChevronDown, Rocket } from 'lucide-react';
import { useApp } from '../chat/app';
import { AppMenu, RING } from '../chat/kit';
import { modelItems, useModels } from '../chat/models';
import { PillComposer } from '../chat/pill-composer';
import { addFiles, picture, think, toProjects, webSearch } from '../chat/plus';
import type { ComposerProps } from '../chat/app';

function ModelButton(): React.JSX.Element {
  const models = useModels();
  return (
    <AppMenu
      label='Model'
      side='top'
      className='w-72'
      trigger={
        <button
          type='button'
          className={cn(
            'flex h-9 max-w-40 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[14px] hover:bg-(--hover)',
            RING
          )}
        >
          <Rocket size={16} strokeWidth={1.6} className='shrink-0 @max-md/app:hidden' />
          <span className='truncate'>{models.current ? models.name(models.current) : 'Model'}</span>
          <ChevronDown size={14} className='shrink-0' />
        </button>
      }
      items={modelItems(models)}
    />
  );
}

export function Composer(props: ComposerProps): React.JSX.Element {
  const app = useApp();
  const { place, chat, surface } = app;
  return (
    <PillComposer
      {...props}
      hint={chat || surface === 'app' ? 'Ask anything...' : 'Ask, create images, or build anything...'}
      temporary={place.page === 'home' && place.temporary}
      className='rounded-[29px] border border-(--box-line)'
      plusClass='bg-(--hover)'
      plus={(draft) => [
        addFiles(draft, 'Upload a file'),
        'divider',
        picture(app),
        think(app, 'Think harder'),
        webSearch(app),
        toProjects(app)
      ]}
      right={!props.drawing && <ModelButton />}
    />
  );
}
