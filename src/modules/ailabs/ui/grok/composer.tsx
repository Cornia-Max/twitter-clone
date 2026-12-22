import { useRef } from 'react';
import cn from 'clsx';
import { ChevronDown, Rocket } from 'lucide-react';
import { useSize } from '@/ui/gestures';
import { useApp } from '../chat/app';
import { AppMenu, RING } from '../chat/kit';
import { modelItems, useModels } from '../chat/models';
import { PillComposer } from '../chat/pill-composer';
import { addFiles, picture, think, toProjects, webSearch } from '../chat/plus';
import type { ComposerProps } from '../chat/app';

function ModelButton({ className }: { className?: string }): React.JSX.Element {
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
            RING,
            className
          )}
        >
          <Rocket
            size={16}
            strokeWidth={1.6}
            className={cn('shrink-0', !className && '@max-md/app:hidden')}
          />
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
  const phone = surface === 'app' && !props.drawing;
  const box = useRef<HTMLDivElement>(null);
  const { width } = useSize(box);
  const short = chat || surface === 'app' || width < 560;
  return (
    <div ref={box}>
      <PillComposer
        {...props}
        hint={short ? 'Ask anything...' : 'Ask, create images, or build anything...'}
        temporary={place.page === 'home' && place.temporary}
        className={cn('border border-(--box-line)', phone ? 'rounded-[22px]!' : 'rounded-[29px]')}
        roomy={phone}
        word={phone ? 'Speak' : undefined}
        left={phone && <ModelButton className='bg-(--hover) font-semibold' />}
        plusClass='bg-(--hover)'
        plus={(draft) => [
          addFiles(draft, 'Upload a file'),
          'divider',
          picture(app),
          think(app, 'Think harder'),
          webSearch(app),
          toProjects(app)
        ]}
        right={!props.drawing && !phone && <ModelButton />}
      />
    </div>
  );
}
