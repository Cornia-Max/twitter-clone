import { useEffect, useState } from 'react';
import { COMMANDS, command, keysOf } from '../../engine/commands';
import { box } from '../../engine/ask';
import { keyCaps, keyText, pressOf } from '../../engine/keys';
import { code } from '../../engine/state';
import { Button, Field, KeyCaps, Tool } from '../kit';

/** Waits for one or two key presses, Enter takes them. */
function Recorder({ id, onDone }: { id: string; onDone: () => void }): React.JSX.Element {
  const [presses, setPresses] = useState<string[]>([]);
  const keys = presses.join(' ');
  const taken = COMMANDS.find((one) => one.id !== id && keys && keysOf(one.id) === keys);
  useEffect(() => {
    const save = (): void => {
      if (keys)
        code.set((s) => {
          // The shortcut moves here when another command had it.
          if (taken) s.keys[taken.id] = '';
          s.keys[id] = keys;
        });
      onDone();
    };
    const listen = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Escape') return onDone();
      if (event.key === 'Enter' && !event.ctrlKey && !event.altKey) return save();
      const press = pressOf(event);
      if (press) setPresses((old) => (old.length >= 2 ? [press] : [...old, press]));
    };
    addEventListener('keydown', listen, true);
    return () => removeEventListener('keydown', listen, true);
  }, [keys, id, taken, onDone]);
  return (
    <div className='absolute inset-0 z-10 grid place-items-center bg-black/40 p-4' onClick={onDone}>
      <div
        className='w-full max-w-md rounded-lg border border-(--v-widget-line) bg-(--v-widget) p-4 text-center text-[13px] shadow-2xl'
        onClick={(event) => event.stopPropagation()}
      >
        <p>Press desired key combination and then press ENTER.</p>
        <p className='my-3 min-h-7 rounded border border-(--v-accent) bg-(--v-input) py-1'>
          {keys ? keyText(keys) : ''}
        </p>
        <p className='min-h-5 text-(--v-dim)'>
          {taken ? `${taken.title} has this shortcut. It will move here.` : (command(id)?.title ?? '')}
        </p>
      </div>
    </div>
  );
}

export function ShortcutsEditor(): React.JSX.Element {
  const [text, setText] = useState('');
  const [recording, setRecording] = useState<string | null>(null);
  const { keys } = code.use((s) => ({ keys: s.keys }));
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = COMMANDS.filter((one) => {
    const all = `${one.category ?? ''} ${one.title} ${one.id} ${keyText(keysOf(one.id, keys))}`.toLowerCase();
    return words.every((word) => all.includes(word));
  });
  const reset = async (): Promise<void> => {
    if (await box('Reset all keyboard shortcuts?', { severity: 'info', buttons: ['Reset'] }))
      code.set((s) => void (s.keys = {}));
  };
  return (
    <div className='relative flex h-full flex-col'>
      <div className='flex shrink-0 gap-2 px-4 py-3'>
        <Field
          value={text}
          onChange={setText}
          placeholder='Type to search in keybindings'
          aria-label='Search keybindings'
          boxClassName='flex-1'
        />
        {Object.keys(keys).length > 0 && (
          <Button quiet onClick={() => void reset()}>
            Reset All
          </Button>
        )}
      </div>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto text-[13px]'>
        <div className='sticky top-0 flex bg-(--v-editor) px-4 py-1.5 font-semibold'>
          <span className='w-8' />
          <span className='flex-1'>Command</span>
          <span className='w-40'>Keybinding</span>
        </div>
        {rows.map((one, i) => {
          const own = one.id in keys;
          return (
            <div
              key={one.id}
              className={`group flex min-h-6 items-center px-4 ${i % 2 ? '' : 'bg-(--v-hover)'} pointer-coarse:min-h-10`}
              onDoubleClick={() => setRecording(one.id)}
            >
              <Tool
                icon='edit'
                label={`Change the shortcut of ${one.title}`}
                size={14}
                className='mr-2 opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100'
                onClick={() => setRecording(one.id)}
              />
              <span className='min-w-0 flex-1 truncate'>
                {one.category && `${one.category}: `}
                {one.title}
              </span>
              <span className='flex w-40 items-center gap-2'>
                <KeyCaps caps={keyCaps(keysOf(one.id, keys))} />
                {own && (
                  <Tool
                    icon='discard'
                    label='Reset this shortcut'
                    size={14}
                    onClick={() => code.set((s) => void delete s.keys[one.id])}
                  />
                )}
              </span>
            </div>
          );
        })}
        {!rows.length && <p className='p-8 text-center'>No commands found.</p>}
      </div>
      {recording && <Recorder id={recording} onDone={() => setRecording(null)} />}
    </div>
  );
}
