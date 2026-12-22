import { useState } from 'react';
import cn from 'clsx';
import { openApp, isInstalled } from '@/os/api';
import { Icon } from '../icon';
import { Button, Copy, Dropdown, MENU_ITEM } from '../kit';
import { downloadZip } from './download';
import { useRepo } from './context';
import type { TreeFile } from '../../data/source';

const WAYS = {
  https: {
    label: 'HTTPS',
    hint: 'Clone using the web URL.',
    url: (name: string) => `https://github.com/${name}.git`
  },
  cli: {
    label: 'GitHub CLI',
    hint: 'Work fast with our official CLI.',
    url: (name: string) => `gh repo clone ${name}`
  }
};
type Way = keyof typeof WAYS;

/** The green "Code" button. */
export function CodeButton({ ref_, files }: { ref_: string; files: TreeFile[] }): React.JSX.Element {
  const { repo } = useRepo();
  const [way, setWay] = useState<Way>('https');
  return (
    <Dropdown
      label='Code'
      className='w-[400px] max-w-[94cqw] p-0!'
      trigger={
        <Button look='primary' caret>
          <Icon name='code' /> Code
        </Button>
      }
    >
      {(close) => (
        <div>
          <div className='p-4'>
            <p className='flex items-center gap-2 font-semibold'>
              <Icon name='terminal' /> Clone
            </p>
            <div className='mt-3 flex gap-4 border-b border-(--c-line) text-xs'>
              {(Object.keys(WAYS) as Way[]).map((id) => (
                <button
                  key={id}
                  type='button'
                  onClick={() => setWay(id)}
                  className={cn(
                    '-mb-px cursor-pointer border-b-2 border-transparent pb-2',
                    id === way && 'border-(--c-tab)! font-semibold'
                  )}
                >
                  {WAYS[id].label}
                </button>
              ))}
            </div>
            <div className='mt-3 flex items-center gap-1 rounded-md border border-(--c-line) bg-(--c-muted) pl-3'>
              <input
                readOnly
                aria-label='Clone URL'
                value={WAYS[way].url(repo.fullName)}
                onFocus={(event) => event.target.select()}
                className='h-8 min-w-0 flex-1 bg-transparent font-mono text-xs outline-none'
              />
              <Copy text={WAYS[way].url(repo.fullName)} label='Copy url to clipboard' />
            </div>
            <p className='mt-2 text-xs text-(--c-fg2)'>{WAYS[way].hint}</p>
          </div>
          <div className='border-t border-(--c-line-soft) p-2'>
            {isInstalled('vscode') && (
              <button
                type='button'
                className={MENU_ITEM}
                onClick={() => {
                  close();
                  openApp('vscode', `/?clone=${encodeURIComponent(repo.fullName)}`);
                }}
              >
                <Icon name='code-square' /> Open with VS Code
              </button>
            )}
            <button
              type='button'
              className={MENU_ITEM}
              onClick={() => {
                close();
                void downloadZip(repo, ref_, files);
              }}
            >
              <Icon name='file-zip' /> Download ZIP
            </button>
          </div>
        </div>
      )}
    </Dropdown>
  );
}
