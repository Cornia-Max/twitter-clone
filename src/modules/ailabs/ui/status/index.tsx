import cn from 'clsx';
import { openUrl, os } from '@/os/api';
import { PAGES } from '../../engine/status';
import { ClaudeMark, GrokMark, OpenAiMark } from '../marks';
import { StatusBoard } from './board';
import '../chat/look.module.css';

const LOOK = {
  'status.claude.com': {
    Mark: ClaudeMark,
    name: 'Claude',
    home: 'https://claude.ai/',
    light: 'bg-[#fdfdfc] text-[#0b0b0b]',
    dark: 'bg-[#1f1e1d] text-[#faf9f5]',
    font: "font-['ai-grotesk','Inter_Variable',sans-serif]"
  },
  'status.openai.com': {
    Mark: OpenAiMark,
    name: 'OpenAI',
    home: 'https://chatgpt.com/',
    light: 'bg-white text-[#0d0d0d]',
    dark: 'bg-[#0d0d0d] text-[#f0f0f0]',
    font: "font-['Inter_Variable',sans-serif]"
  },
  'status.x.ai': {
    Mark: GrokMark,
    name: 'xAI',
    home: 'https://grok.com/',
    light: 'bg-white text-[#0a0a0a]',
    dark: 'bg-[#0a0a0a] text-[#f2f2f2]',
    font: "font-['Inter_Variable',sans-serif]"
  }
};

export function StatusPage({ host }: { host: keyof typeof LOOK }): React.JSX.Element {
  const dark = os.use((s) => s.theme === 'dark');
  const { Mark, name, home, light, dark: night, font } = LOOK[host];
  return (
    <div className='@container/app h-full'>
      <div
        className={cn(
          'thin-scrollbar h-full overflow-y-auto px-4 text-[15px] leading-6',
          font,
          dark ? `dark ${night}` : `light ${light}`
        )}
      >
        <div className='mx-auto max-w-[860px] pt-10 pb-16'>
          <header className='mb-10 flex items-center justify-between'>
            <h1>
              <button
                type='button'
                className='flex cursor-pointer items-center gap-2.5 text-[24px] font-semibold tracking-[-0.01em]'
                onClick={() => openUrl(home)}
              >
                <Mark size={28} /> {name} <span className='font-normal opacity-60'>Status</span>
              </button>
            </h1>
          </header>
          <StatusBoard host={PAGES.find((page) => page.host === host)?.host ?? host} />
        </div>
      </div>
    </div>
  );
}
