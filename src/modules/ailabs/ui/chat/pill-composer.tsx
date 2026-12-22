import cn from 'clsx';
import { ArrowUp, AudioLines, Mic, MicOff, Plus, Square } from 'lucide-react';
import { canListen } from '@/world/voice';
import { ModesOn, useAddedModes } from './added';
import { useApp } from './app';
import { Field, Files, useDraft } from './draft';
import { AppMenu, IconButton } from './kit';
import { drawingOf } from './lists';
import { startVoice, useVoice, VoiceBar } from './voice';
import type { ReactNode } from 'react';
import type { MenuEntry } from '@/ui/menu';
import type { ComposerProps } from './app';
import type { Draft } from './draft';

export const DictateButton = ({
  draft,
  className
}: {
  draft: Draft;
  className?: string;
}): React.JSX.Element | null => {
  const { supported, listening, toggle } = draft.dictation;
  if (!supported) return null;
  return (
    <IconButton
      label={listening ? 'Stop dictating' : 'Dictate'}
      aria-pressed={listening}
      onClick={toggle}
      className={cn('text-(--ink)', className, listening && 'bg-(--danger)/12! text-(--danger)!')}
    >
      {listening ? <MicOff size={19} strokeWidth={1.7} /> : <Mic size={19} strokeWidth={1.7} />}
    </IconButton>
  );
};

/** Sends, or stops the answer that is being written. With nothing to send it starts voice mode. */
export function SendButton({
  draft,
  className,
  talk = false,
  word
}: {
  draft: Draft;
  className?: string;
  talk?: boolean;
  /** Stands next to the sound bars. */
  word?: string;
}): React.JSX.Element {
  const { product } = useApp();
  if (talk && !draft.busy && !draft.ready && canListen())
    return (
      <button
        type='button'
        aria-label='Use voice mode'
        title='Use voice mode'
        onClick={() => startVoice(product.id)}
        className={cn(
          'flex size-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full',
          className,
          word && 'w-auto! px-3.5 text-[15px] font-semibold',
          product.id === 'claude' ? 'bg-(--hover) text-(--ink)' : 'bg-(--accent) text-(--accent-ink)'
        )}
      >
        <AudioLines size={19} strokeWidth={1.8} /> {word}
      </button>
    );
  return draft.busy ? (
    <button
      type='button'
      aria-label='Stop'
      onClick={draft.stop}
      className={cn(
        'grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-(--button) text-(--button-ink)',
        className
      )}
    >
      <Square size={13} fill='currentColor' />
    </button>
  ) : (
    <button
      type='button'
      aria-label='Send'
      disabled={!draft.ready}
      onClick={() => draft.send()}
      className={cn(
        'grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-(--accent) text-(--accent-ink) transition-opacity disabled:cursor-default disabled:opacity-35',
        className
      )}
    >
      <ArrowUp size={19} strokeWidth={2.2} />
    </button>
  );
}

export const DropHint = ({ draft }: { draft: Draft }): React.JSX.Element | null =>
  draft.dropping ? (
    <div className='pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-[inherit] border-2 border-dashed border-(--link) bg-(--box)/92 text-[15px] font-medium text-(--link)'>
      Drop files here
    </div>
  ) : null;

/** A pill of one line that grows into a box: ChatGPT, Gemini and Grok. */
export function PillComposer({
  projectId,
  placeholder,
  autoFocus,
  drawing,
  hint,
  plus,
  right,
  className,
  temporary,
  sendClass,
  plusClass,
  left,
  roomy = false,
  word
}: ComposerProps & {
  hint: string;
  plus: (draft: Draft) => MenuEntry[];
  right?: ReactNode;
  className: string;
  temporary?: boolean;
  sendClass?: string;
  plusClass?: string;
  /** Next to the plus, for a box that has a line of its own for the buttons. */
  left?: ReactNode;
  /** Two lines from the start. */
  roomy?: boolean;
  word?: string;
}): React.JSX.Element {
  const { chat } = useApp();
  const added = useAddedModes();
  const draft = useDraft({ projectId, temporary, before: drawing ? drawingOf : undefined });
  const talking = useVoice();
  const tall = roomy || draft.text.length > 52 || draft.text.includes('\n') || draft.files.length > 0;
  if (talking) return <VoiceBar model={right || left} />;
  return (
    <div
      {...draft.dropArea}
      className={cn('relative bg-(--box) text-left', className, tall && 'rounded-[28px]!')}
    >
      <DropHint draft={draft} />
      <Files draft={draft} className='px-3 pt-3' />
      {!drawing && <ModesOn />}
      <div className={cn('grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1.5 p-2.5')}>
        <div
          className={cn(
            'flex items-center gap-1.5',
            tall ? 'col-start-1 row-start-2' : 'col-start-1 row-start-1'
          )}
        >
          <AppMenu
            label='Add'
            align='start'
            side='top'
            trigger={
              <IconButton
                label='Add files and more'
                className={cn('size-9! rounded-full! text-(--ink)!', plusClass)}
              >
                <Plus size={21} strokeWidth={1.7} />
              </IconButton>
            }
            items={[...plus(draft), ...added]}
          />
          {left}
        </div>
        <Field
          key={chat?.id ?? 'new'}
          draft={draft}
          placeholder={placeholder ?? hint}
          autoFocus={autoFocus}
          className={tall ? 'col-span-3 row-start-1 px-2.5 pt-1.5 pb-2.5' : 'col-start-2 row-start-1'}
        />
        <div
          className={cn(
            'flex items-center gap-1 justify-self-end',
            tall ? 'col-start-3 row-start-2' : 'col-start-3 row-start-1'
          )}
        >
          {right}
          <DictateButton draft={draft} className='size-9! rounded-full!' />
          <SendButton draft={draft} className={sendClass} talk={!drawing} word={word} />
        </div>
      </div>
    </div>
  );
}
