import { Markdown } from '@/ui/markdown';
import { EXTENSIONS, enabled, setEnabled } from '../../engine/extensions';
import { code } from '../../engine/state';
import { FILE_ICONS } from '../file-icon-paths';
import { Button } from '../kit';
import { Icon } from '../icon';
import type { Extension } from '../../engine/extensions';

export function ExtensionMark({
  extension: { mark, colour },
  size
}: {
  extension: Extension;
  size: number;
}): React.JSX.Element {
  return (
    <span
      className='grid shrink-0 place-items-center rounded-[14%] text-white'
      style={{ width: size, height: size, background: colour }}
    >
      {'path' in mark ? (
        <svg viewBox='0 0 24 24' width={size * 0.58} height={size * 0.58} fill='currentColor' aria-hidden>
          <path d={FILE_ICONS[mark.path]} />
        </svg>
      ) : (
        <Icon name={mark.icon} size={size * 0.58} />
      )}
    </span>
  );
}

export function ExtensionPage({
  id,
  base
}: {
  id: string;
  base: 'dark' | 'light';
}): React.JSX.Element | null {
  const extension = EXTENSIONS.find((one) => one.id === id);
  const { disabled } = code.use((s) => ({ disabled: s.disabled }));
  if (!extension) return null;
  const on = enabled(id, disabled);
  return (
    <div className='thin-scrollbar h-full overflow-y-auto [container-type:inline-size]'>
      <header className='flex flex-col gap-5 border-b border-(--v-line) p-6 @lg:flex-row'>
        <ExtensionMark extension={extension} size={112} />
        <div className='min-w-0'>
          <h1 className='text-[26px] leading-tight font-semibold'>{extension.name}</h1>
          <p className='mt-1 text-[13px] text-(--v-dim)'>{extension.publisher} · built in</p>
          <p className='mt-2 text-sm'>{extension.about}</p>
          <div className='mt-3'>
            <Button quiet={on} onClick={() => setEnabled(id, !on)}>
              {on ? 'Disable' : 'Enable'}
            </Button>
          </div>
        </div>
      </header>
      <div className='max-w-3xl p-6 text-sm leading-relaxed'>
        <Markdown text={extension.details} codeTheme={base} />
      </div>
    </div>
  );
}
