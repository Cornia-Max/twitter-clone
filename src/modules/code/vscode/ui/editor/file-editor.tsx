import { useEffect, useMemo, useState } from 'react';
import { conflictLens } from './conflicts';
import { indentationMarkers } from './indent';
import { CodeEditor, languageOf } from '@/ui/code-editor';
import { mimeOf } from '@/ui/mime';
import { HUGE, edit, keyFor, save, useDisk } from '../../engine/docs';
import { enabled } from '../../engine/extensions';
import { goToDefinition } from '../../engine/commands';
import { check } from '../../engine/problems';
import { code, DEFAULTS, live } from '../../engine/state';
import { focusGroup, keep } from '../../engine/tabs';
import { views } from '../../engine/views';
import { Button } from '../kit';
import { Icon } from '../icon';
import { useNarrow } from '../use';
import { ghostText } from './ghost';
import { Minimap } from './minimap';
import { TouchBar } from './touch-bar';
import { Media } from './media';
import type { EditorView } from '@codemirror/view';
import type { Folder, Tab } from '../../engine/types';
import type { Look } from '../theme';

function Notice({ title, children }: { title: string; children?: React.ReactNode }): React.JSX.Element {
  return (
    <div className='grid h-full place-items-center p-6 text-center text-[13px]'>
      <div className='flex max-w-sm flex-col items-center gap-3'>
        <Icon name='warning' size={40} className='text-(--v-warning)' />
        <p>{title}</p>
        {children}
      </div>
    </div>
  );
}

/** One file. Stays mounted while other tabs are in front, so undo, selection and scrolling survive. */
export function FileEditor({
  folder,
  tab,
  group,
  visible,
  look
}: {
  folder: Folder;
  tab: Tab & { kind: 'file' };
  group: number;
  visible: boolean;
  look: Look;
}): React.JSX.Element {
  const { path } = tab;
  const key = keyFor(folder.volume, path);
  const file = useDisk(folder.volume, path);
  const {
    settings: saved,
    draft,
    off,
    copilot
  } = code.use((s) => ({
    settings: s.settings,
    draft: s.drafts[key],
    off: s.disabled,
    copilot: s.copilot.on
  }));
  const settings = { ...DEFAULTS, ...saved };
  const { problems } = live.use((s) => ({ problems: s.problems[key] }));
  const [view, setView] = useState<EditorView | null>(null);
  const [anyway, setAnyway] = useState(false);
  const [focused, setFocused] = useState(false);
  const narrow = useNarrow();
  const text = draft?.text ?? file?.text ?? '';
  const ready = !!file || !!draft;
  const checks = enabled('python', off) || languageOf(path) === 'json';

  useEffect(() => (view ? views.add(path, view) : undefined), [view, path]);
  useEffect(() => {
    if (view && visible && ready) views.shown(path, view);
  });
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const timer = setTimeout(() => {
      void (checks ? check(path, text) : Promise.resolve([])).then(
        (found) => alive && live.set((s) => void (s.problems[key] = found))
      );
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [text, path, key, ready, checks]);
  useEffect(() => () => live.set((s) => void delete s.problems[key]), [key]);

  const suggest = copilot && settings.inlineSuggest && enabled('copilot', off);
  const extensions = useMemo(
    () => [indentationMarkers, conflictLens, ...(suggest ? [ghostText(path)] : [])],
    [suggest, path]
  );

  if (!ready) return <div className='h-full' />;
  if (file?.missing && !draft)
    return (
      <Notice title='The editor could not be opened because the file was not found.'>
        <Button onClick={() => edit(folder, path, '\n')}>Create File</Button>
      </Notice>
    );
  if (/^(image|video|audio)\//.test(mimeOf(path)) && !path.endsWith('.svg') && !path.endsWith('.ts'))
    return <Media folder={folder} path={path} size={file?.size ?? 0} />;
  if (file && !anyway && !draft && (file.binary || file.size > HUGE))
    return (
      <Notice
        title={
          file.binary
            ? 'The file is not displayed in the text editor because it is either binary or uses an unsupported text encoding.'
            : `The file is not displayed in the text editor because it is very large (${(file.size / 1e6).toFixed(1)} MB).`
        }
      >
        {file.size > HUGE ? null : <Button onClick={() => setAnyway(true)}>Open Anyway</Button>}
      </Notice>
    );
  return (
    <div
      className='flex h-full flex-col'
      onPointerDownCapture={() => focusGroup(group)}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey) void goToDefinition(folder, path);
      }}
    >
      <div className='@container flex min-h-0 flex-1'>
        <CodeEditor
          className='min-w-0 flex-1'
          value={text}
          language={languageOf(path)}
          theme={look.base}
          fontSize={settings.fontSize}
          tabSize={settings.tabSize}
          wrap={settings.wordWrap}
          lineNumbers={settings.lineNumbers}
          diagnostics={problems}
          extensions={extensions}
          label={path}
          onReady={setView}
          onChange={(next) => {
            edit(folder, path, next);
            if (tab.preview) keep(tab.id);
          }}
          onSave={() => void save(folder, path)}
          onCursor={(cursor) => live.set((s) => void (s.cursor = cursor))}
          onFocusChange={(on) => {
            setFocused(on);
            if (on && view) {
              views.focused(view);
              focusGroup(group);
            }
            if (!on && settings.autoSave === 'onFocusChange') void save(folder, path);
          }}
        />
        {view && settings.minimap && !narrow && (
          <Minimap view={view} path={path} text={text} look={look.name} />
        )}
      </div>
      {narrow && focused && view && <TouchBar view={view} />}
    </div>
  );
}
