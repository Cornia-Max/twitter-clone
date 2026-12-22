import { hostOf } from '../../engine/address';
import { currentEntry, library } from '../../engine/browser';
import { Icon } from '../icon';
import { LANGUAGES } from './reader';
import { patchPage } from './page-state';
import { Menu } from '@/ui/menu';
import type { Tab } from '../../engine/browser';

const home = (): string => {
  const language = navigator.language.slice(0, 2);
  return language in LANGUAGES ? language : 'en';
};

/** "Translate page?", offered for a page in another language or asked for in the menu. */
export function TranslateBar({
  tab,
  from,
  onClose
}: {
  tab: Tab;
  from?: string;
  onClose: () => void;
}): React.JSX.Element {
  const { url } = currentEntry(tab);
  const to = home() === from ? 'en' : home();
  const start = (language: string): void => {
    patchPage(tab.id, { reader: true, translateTo: language, blocked: undefined });
    onClose();
  };
  return (
    <div
      role='status'
      className='z-10 flex h-14 shrink-0 items-center gap-2 border-t border-black/8 bg-white px-3 font-google text-sm text-[#1f1f1f] dark:border-white/10 dark:bg-[#282a2d] dark:text-[#e3e3e3]'
    >
      <Icon name='translate' size={22} className='mx-1 text-[#0b57d0] dark:text-[#a8c7fa]' />
      <span className='min-w-0 flex-1 truncate'>
        <span className='block truncate'>Translate page?</span>
        <span className='block truncate text-[12.5px] text-[#5f6368] dark:text-[#9aa0a6]'>
          {from ? `${LANGUAGES[from] ?? from} to ${LANGUAGES[to]}` : `To ${LANGUAGES[to]}`} · opens in reading
          mode
        </span>
      </span>
      <button
        className='h-10 rounded-full px-4 font-medium text-[#0b57d0] dark:text-[#a8c7fa]'
        onClick={() => start(to)}
      >
        Translate
      </button>
      <Menu
        align='end'
        label='Translation options'
        className='max-h-80 w-56 overflow-y-auto rounded-xl bg-white py-2 font-google text-[#1f1f1f] shadow-[0_6px_24px_rgb(0_0_0/0.28)] dark:bg-[#35363a] dark:text-[#e3e3e3]'
        trigger={
          <button aria-label='Translation options' className='grid size-10 place-items-center rounded-full'>
            <Icon name='more_vert' size={20} />
          </button>
        }
        items={[
          {
            label: `Never translate ${hostOf(url)}`,
            onSelect: () => {
              library.set((s) => void s.neverTranslate.push(hostOf(url)));
              onClose();
            }
          },
          'divider',
          ...Object.entries(LANGUAGES).map(([key, name]) => ({ label: name, onSelect: () => start(key) }))
        ]}
      />
      <button aria-label='Close' className='grid size-10 place-items-center rounded-full' onClick={onClose}>
        <Icon name='close' size={20} />
      </button>
    </div>
  );
}
