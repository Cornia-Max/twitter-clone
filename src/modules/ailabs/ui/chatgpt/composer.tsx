import cn from 'clsx';
import { Brain, ChevronDown } from 'lucide-react';
import { useApp } from '../chat/app';
import { AppMenu, RING } from '../chat/kit';
import { modelItems, useModels } from '../chat/models';
import { PillComposer } from '../chat/pill-composer';
import { addFiles, picture, think, toProjects, webSearch } from '../chat/plus';
import { setPrefs } from '../../engine/chat/store';
import type { ComposerProps } from '../chat/app';

const LEVELS = [
  ['instant', 'Instant', 'Answers right away'],
  ['medium', 'Medium', 'Thinks when it helps'],
  ['high', 'High', 'Thinks longer about hard questions']
] as const;

export function ModelButton(): React.JSX.Element {
  const models = useModels();
  const { desk } = useApp();
  return (
    <AppMenu
      label='Model and thinking'
      side='top'
      className='w-72'
      trigger={
        <button
          type='button'
          className={cn(
            'flex h-9 max-w-36 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[14px] text-(--soft) hover:bg-(--hover)',
            RING
          )}
        >
          <span className='truncate'>{models.current ? models.name(models.current) : 'Model'}</span>
          <ChevronDown size={14} className='shrink-0' />
        </button>
      }
      items={[
        ...LEVELS.map(([thinking, label, description]) => ({
          label,
          description,
          checked: desk.prefs.thinking === thinking,
          onSelect: () => setPrefs(desk.key, { thinking })
        })),
        'divider',
        ...modelItems(models)
      ]}
    />
  );
}

export function Composer(props: ComposerProps): React.JSX.Element {
  const app = useApp();
  const { desk, place, chat } = app;
  const deep = desk.prefs.thinking === 'high';
  return (
    <PillComposer
      {...props}
      hint='Ask ChatGPT'
      temporary={place.page === 'home' && place.temporary}
      className={cn(
        'rounded-[28px] border border-(--box-line) shadow-[0_2px_16px_rgb(0_0_0/0.06)]',
        chat && 'shadow-[0_2px_10px_rgb(0_0_0/0.04)]'
      )}
      plus={(draft) => [
        addFiles(draft, 'Add photos & files'),
        'divider',
        picture(app),
        think(app, 'Think longer'),
        webSearch(app),
        toProjects(app)
      ]}
      right={
        !props.drawing && (
          <>
            <button
              type='button'
              aria-pressed={deep}
              onClick={() => setPrefs(desk.key, { thinking: deep ? 'medium' : 'high' })}
              className={cn(
                'hidden h-9 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[15px] @2xl/app:flex',
                RING,
                deep ? 'bg-(--accent)/12 text-(--link)' : 'text-(--soft) hover:bg-(--hover)'
              )}
            >
              <Brain size={18} strokeWidth={1.6} /> Think
            </button>
            <ModelButton />
          </>
        )
      }
    />
  );
}
