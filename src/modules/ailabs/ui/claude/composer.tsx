import { useEffect, useRef } from 'react';
import { ChevronDown, Plus, PenTool } from 'lucide-react';
import cn from 'clsx';
import { ModesOn, useAddedModes } from '../chat/added';
import { useApp } from '../chat/app';
import { Field, Files, useDraft } from '../chat/draft';
import { AppMenu, IconButton, RING } from '../chat/kit';
import { modelItems, useModels } from '../chat/models';
import { DictateButton, DropHint, SendButton } from '../chat/pill-composer';
import { addFiles, styles, think, toProjects, webSearch } from '../chat/plus';
import { useVoice, VoiceBar } from '../chat/voice';
import type { ComposerProps } from '../chat/app';

export function ModelButton({ className }: { className?: string }): React.JSX.Element {
  const models = useModels();
  const { go } = useApp();
  return (
    <AppMenu
      label='Select model'
      side='top'
      className='w-72'
      trigger={
        <button
          type='button'
          className={cn(
            'flex h-8 min-w-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-[14px] hover:bg-(--hover)',
            RING,
            className
          )}
        >
          <span className='truncate'>{models.current ? models.name(models.current) : 'Model'}</span>
          <ChevronDown size={15} strokeWidth={1.6} className='shrink-0 text-(--soft)' />
        </button>
      }
      items={[
        ...modelItems(models),
        ...(models.more
          ? (['divider', { label: 'See all plans', onSelect: () => go('upgrade') }] as const)
          : [])
      ]}
    />
  );
}

export function Composer({ projectId, placeholder, autoFocus }: ComposerProps): React.JSX.Element {
  const app = useApp();
  const { place, chat, desk } = app;
  const draft = useDraft({ projectId, temporary: place.page === 'home' && place.temporary });
  const added = useAddedModes();
  const { setText } = draft;
  const query = place.page === 'home' ? place.query : undefined;
  const written = useRef('');
  useEffect(() => {
    if (!query || written.current === query) return;
    written.current = query;
    setText(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per question in the address
  }, [query]);
  const talking = useVoice();
  if (talking) return <VoiceBar model={<ModelButton className='h-11 rounded-full! px-4' />} />;
  const hint = chat ? 'Reply to Claude…' : 'How can I help you today?';
  return (
    <div
      {...draft.dropArea}
      className='relative rounded-[20px] border border-(--box-line) bg-(--box) text-left shadow-[0_2px_12px_rgb(0_0_0/0.04)] focus-within:border-(--faint)/70 @max-3xl/app:rounded-[24px] @max-3xl/app:border-transparent @max-3xl/app:shadow-[0_2px_18px_rgb(0_0_0/0.10)]'
    >
      <DropHint draft={draft} />
      <Files draft={draft} className='px-3.5 pt-3.5' />
      <ModesOn />
      <Field
        key={chat?.id ?? 'new'}
        draft={draft}
        placeholder={placeholder ?? hint}
        autoFocus={autoFocus}
        className={cn('px-4.5 pt-4', !chat && '@3xl/app:min-h-14')}
      />
      <div className='flex items-center gap-1 px-3 pt-2 pb-3'>
        <AppMenu
          label='Add'
          align='start'
          side={chat ? 'top' : 'bottom'}
          className='w-60'
          trigger={
            <IconButton label='Add files, styles and more' className='text-(--ink)!'>
              <Plus size={20} strokeWidth={1.6} />
            </IconButton>
          }
          items={[
            addFiles(draft, 'Add files or photos'),
            toProjects(app),
            'divider',
            webSearch(app),
            think(app, 'Extended thinking'),
            ...added
          ]}
        />
        <AppMenu
          label='Style'
          align='start'
          side={chat ? 'top' : 'bottom'}
          trigger={
            <IconButton
              label='Use style'
              className={cn(
                'w-auto! grid-flow-col gap-1.5 px-2 text-(--ink)!',
                desk.prefs.style !== 'normal' && 'text-(--link)!'
              )}
            >
              <PenTool size={17} strokeWidth={1.6} />
              {desk.prefs.style !== 'normal' && (
                <span className='text-[13px] capitalize'>{desk.prefs.style}</span>
              )}
            </IconButton>
          }
          items={styles(app)}
        />
        <span className='flex-1' />
        <ModelButton />
        <DictateButton draft={draft} />
        <SendButton
          draft={draft}
          talk
          className={cn('ml-1 size-8!', !draft.busy && 'rounded-lg! @max-3xl/app:rounded-full!')}
        />
      </div>
    </div>
  );
}
