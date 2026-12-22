import cn from 'clsx';
import { ChevronDown } from 'lucide-react';
import { useApp } from '../chat/app';
import { AppMenu, RING } from '../chat/kit';
import { modelItems, useModels } from '../chat/models';
import { PillComposer } from '../chat/pill-composer';
import { addFiles, picture, think, webSearch } from '../chat/plus';
import type { ComposerProps } from '../chat/app';

export function ModelButton({
  className,
  side = 'top'
}: {
  className?: string;
  side?: 'top' | 'bottom';
}): React.JSX.Element {
  const models = useModels();
  return (
    <AppMenu
      label='Model'
      side={side}
      className='w-76'
      trigger={
        <button
          type='button'
          className={cn(
            'flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-full px-2.5 text-[15px] hover:bg-(--hover)',
            RING,
            className
          )}
        >
          <span className='truncate'>{models.current ? models.name(models.current) : 'Model'}</span>
          <ChevronDown size={16} className='shrink-0' />
        </button>
      }
      items={modelItems(models)}
    />
  );
}

export function Composer(props: ComposerProps): React.JSX.Element {
  const app = useApp();
  return (
    <PillComposer
      {...props}
      hint='Ask Gemini'
      temporary={app.place.page === 'home' && app.place.temporary}
      className='rounded-[32px] px-1.5 py-1 shadow-[0_0_20px_rgb(0_0_0/0.06)]'
      plus={(draft) => [
        addFiles(draft, 'Upload files'),
        'divider',
        picture(app),
        think(app, 'Deep Think'),
        webSearch(app, 'Google Search')
      ]}
      right={!props.drawing && <ModelButton className='hidden max-w-40 @3xl/app:flex' />}
    />
  );
}
