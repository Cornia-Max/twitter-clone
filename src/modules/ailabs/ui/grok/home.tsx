import { AppWindow, Image, Presentation } from 'lucide-react';
import { openUrl } from '@/os/api';
import { startChat } from '../../engine/chat/send';
import { useApp } from '../chat/app';
import { LimitLine } from '../chat/limit-line';
import { TextLink } from '../chat/kit';
import { News } from '../chat/news';
import { GrokMark } from '../marks';
import { Composer } from './composer';

const Foot = ({ className }: { className: string }): React.JSX.Element => {
  const { product } = useApp();
  const link = 'text-(--ink)! underline underline-offset-2';
  return (
    <p className={`${className} px-3 text-center text-xs leading-4 text-balance text-(--faint)`}>
      By messaging Grok, you agree to our{' '}
      <TextLink className={link} onClick={() => openUrl('https://x.ai/legal/terms-of-service')}>
        Terms
      </TextLink>{' '}
      and{' '}
      <TextLink className={link} onClick={() => openUrl('https://x.ai/legal/privacy-policy')}>
        Privacy Policy
      </TextLink>
      . {product.disclaimer} {product.simulated}
    </p>
  );
};

export function Home(): React.JSX.Element {
  const { place, go, desk, product, welcome } = useApp();
  const temporary = place.page === 'home' && place.temporary;
  const ask = (text: string): void =>
    go('chat', startChat('grok', { text, files: [] }, { modelId: desk.prefs.modelId }));
  const ideas = [
    ...(product.drawsPictures ? [{ name: 'Create an image', Icon: Image, run: () => go('images') }] : []),
    {
      name: 'Make a website',
      Icon: AppWindow,
      run: () => ask('Make a website: a one-page site for a small coffee roastery.')
    },
    {
      name: 'Design a presentation',
      Icon: Presentation,
      run: () => ask('Design a presentation of six slides about how solar cells work, as one web page.')
    }
  ];
  return (
    <div className='flex min-h-0 flex-1 flex-col overflow-y-auto px-3 @3xl/app:px-6'>
      <div className='mx-auto flex w-full max-w-[764px] flex-1 flex-col @3xl/app:flex-none @3xl/app:pt-[17%]'>
        <div className='grid flex-1 content-center justify-items-center gap-3 pb-7 text-center'>
          <News />
          <span className='opacity-30 @3xl/app:hidden'>
            <GrokMark size={72} />
          </span>
          <h1 className='text-[28px] leading-8 font-medium @max-3xl/app:text-[22px]'>
            {temporary ? 'Private chat' : welcome || "What's on the agenda today?"}
          </h1>
          {temporary && (
            <p className='text-[14px] text-(--soft)'>This chat won&apos;t appear in your history.</p>
          )}
        </div>
        <LimitLine />
        <Composer autoFocus />
        {!temporary && (
          <ul className='mt-4 hidden @3xl/app:block'>
            {ideas.map(({ name, Icon, run }) => (
              <li key={name}>
                <button
                  type='button'
                  onClick={run}
                  className='flex h-12 w-full cursor-pointer items-center gap-3 rounded-2xl px-4 text-left text-[15px] text-(--soft) hover:bg-(--hover) hover:text-(--ink)'
                >
                  <Icon size={18} strokeWidth={1.6} /> {name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <Foot className='pt-2.5 pb-3 @3xl/app:hidden' />
      </div>
      <Foot className='mt-auto hidden pt-8 pb-4 @3xl/app:block' />
    </div>
  );
}
