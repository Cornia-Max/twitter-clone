import { command, keysOf, run } from '../../engine/commands';
import { cloneRepo, forgetFolder, openFolder, shellPath } from '../../engine/folders';
import { keyCaps } from '../../engine/keys';
import { code, DEFAULTS } from '../../engine/state';
import { Icon } from '../icon';
import { KeyCaps, Tool } from '../kit';
import type { CodiconName } from '../icon';

const START: [CodiconName, string, string][] = [
  ['new-file', 'New File...', 'file.new'],
  ['folder-opened', 'Open Folder...', 'file.openFolder'],
  ['source-control', 'Clone Git Repository...', 'file.clone'],
  ['remote', 'Connect to...', 'remote.connect']
];
const WALKS: { icon: CodiconName; title: string; text: string; run: () => void; done: () => boolean }[] = [
  {
    icon: 'color-mode',
    title: 'Choose your theme',
    text: 'Five color themes, or follow the device.',
    run: () => run('prefs.theme'),
    done: () => (code.get().settings.theme ?? 'auto') !== 'auto'
  },
  {
    icon: 'terminal',
    title: 'Run something',
    text: 'A real shell with Python, Node, git and npm.',
    run: () => run('terminal.toggle'),
    done: () => false
  },
  {
    icon: 'copilot',
    title: 'Turn on Copilot',
    text: 'Chat and suggestions, answered by Claude with your key.',
    run: () => run('chat.open'),
    done: () => code.get().copilot.on
  }
];

/** The first thing in an empty window. */
export function Welcome(): React.JSX.Element {
  const { recent, settings } = code.use((s) => ({
    recent: s.recent,
    settings: s.settings,
    theme: s.settings.theme,
    copilot: s.copilot.on
  }));
  const welcome = { ...DEFAULTS, ...settings }.welcome;
  const link =
    'flex min-h-[31px] items-center gap-2.5 text-left text-[13px] text-(--v-link) hover:underline pointer-coarse:min-h-10';
  return (
    <div className='thin-scrollbar h-full overflow-y-auto [container-type:inline-size]'>
      <div className='mx-auto flex min-h-full max-w-[1000px] flex-col px-6 pt-10 pb-4 @3xl:px-20 @3xl:pt-[min(110px,12vh)]'>
        <h1 className='text-[26px] leading-tight font-semibold'>Visual Studio Code</h1>
        <p className='mt-1 text-lg leading-tight font-semibold text-(--v-dim)'>Editing evolved</p>
        <div className='mt-7 grid flex-1 content-start gap-x-16 gap-y-8 @3xl:grid-cols-2'>
          <div className='space-y-8'>
            <section>
              <h2 className='mb-1.5 text-lg font-semibold'>Start</h2>
              {START.map(([icon, label, id]) => (
                <button key={id} type='button' className={link} onClick={() => run(id)}>
                  <Icon name={icon} size={20} />
                  {label}
                </button>
              ))}
            </section>
            <section>
              <h2 className='mb-1.5 text-lg font-semibold'>Recent</h2>
              {!recent.length && (
                <p className='text-[13px] text-(--v-dim)'>
                  You have no recent folders,{' '}
                  <button
                    type='button'
                    className='text-(--v-link) hover:underline'
                    onClick={() => run('file.openFolder')}
                  >
                    open a folder
                  </button>{' '}
                  to start.
                </p>
              )}
              {recent.slice(0, 7).map((folder) => (
                <div key={folder.id} className='group flex items-center gap-2'>
                  <button type='button' className={`${link} min-w-0`} onClick={() => openFolder(folder)}>
                    <span className='truncate'>
                      {folder.name}
                      {folder.remote && ` [SSH: ${folder.remote}]`}
                    </span>
                    <span className='truncate text-(--v-dim)'>
                      {shellPath(folder).replace(/\/[^/]*$/, '') || '/'}
                    </span>
                  </button>
                  <Tool
                    icon='close'
                    label={`Remove ${folder.name} from the list`}
                    className='opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100'
                    onClick={() => forgetFolder(folder.id)}
                  />
                </div>
              ))}
            </section>
          </div>
          <section>
            <h2 className='mb-1.5 text-lg font-semibold'>Walkthroughs</h2>
            <div className='space-y-4'>
              {WALKS.map(({ icon, title, text, run: go, done }) => (
                <button
                  key={title}
                  type='button'
                  onClick={go}
                  className='flex w-full items-start gap-3 rounded-md bg-(--v-card) px-3 py-2.5 text-left hover:brightness-110'
                >
                  <Icon name={done() ? 'pass-filled' : icon} size={20} className='mt-0.5 text-(--v-link)' />
                  <span className='min-w-0'>
                    <span className='block text-[13px] font-semibold'>{title}</span>
                    <span className='block text-xs text-(--v-dim)'>{text}</span>
                  </span>
                </button>
              ))}
              <button
                type='button'
                onClick={() => void cloneRepo('karpathy/nanoGPT')}
                className='flex w-full items-start gap-3 rounded-md bg-(--v-card) px-3 py-2.5 text-left hover:brightness-110'
              >
                <Icon name='repo-clone' size={20} className='mt-0.5 text-(--v-link)' />
                <span className='min-w-0'>
                  <span className='block text-[13px] font-semibold'>Read real code</span>
                  <span className='block text-xs text-(--v-dim)'>
                    Clones karpathy/nanoGPT, a small and famous repository.
                  </span>
                </span>
              </button>
            </div>
          </section>
        </div>
        <label className='mt-8 flex items-center justify-center gap-2 text-[13px]'>
          <input
            type='checkbox'
            checked={welcome}
            onChange={() =>
              code.set((s) => void (s.settings = { ...DEFAULTS, ...s.settings, welcome: !welcome }))
            }
            className='size-4 accent-(--v-accent)'
          />
          Show welcome page on startup
        </label>
      </div>
    </div>
  );
}

/** What an editor group without tabs shows. */
export function Watermark(): React.JSX.Element {
  const { keys } = code.use((s) => ({ keys: s.keys }));
  return (
    <div className='flex h-full flex-col items-center justify-center gap-8 overflow-hidden p-6'>
      <Icon name='vscode' size={180} className='text-(--v-fg) opacity-[0.07]' />
      <div className='space-y-2.5'>
        {['palette', 'go.file', 'terminal.toggle', 'prefs.settings'].map((id) => (
          <button
            key={id}
            type='button'
            onClick={() => run(id)}
            className='flex w-full items-center justify-end gap-3 text-[13px] text-(--v-dim) hover:text-(--v-fg) pointer-coarse:min-h-9'
          >
            {command(id)?.title.replace('…', '')}
            <KeyCaps caps={keyCaps(keysOf(id, keys))} className='w-32' />
          </button>
        ))}
      </div>
    </div>
  );
}
