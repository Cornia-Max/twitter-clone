import { openUrl } from '@/os/api';
import { useApp } from '../chat/app';
import { LimitLine } from '../chat/limit-line';
import { News } from '../chat/news';
import css from '../chat/look.module.css';
import { Composer } from './composer';

const LINK = 'cursor-pointer text-(--ink) underline decoration-dotted underline-offset-3';

const Foot = ({ className }: { className: string }): React.JSX.Element => {
  const { product } = useApp();
  return (
    <p className={`${className} px-3 text-center text-[13px] leading-5 text-balance text-(--faint)`}>
      <button type='button' className={LINK} onClick={() => openUrl('https://policies.google.com/terms')}>
        Google Terms
      </button>{' '}
      and the{' '}
      <button type='button' className={LINK} onClick={() => openUrl('https://policies.google.com/privacy')}>
        Google Privacy Policy
      </button>{' '}
      apply. {product.disclaimer} {product.simulated}
    </p>
  );
};

export function Home(): React.JSX.Element {
  const { desk, account, place, welcome } = useApp();
  const temporary = place.page === 'home' && place.temporary;
  const name = desk.prefs.nickname || account?.displayName.split(' ')[0];
  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      <div aria-hidden className={`${css.glow} pointer-events-none absolute inset-0`} />
      <div className='relative mx-auto flex min-h-0 w-full max-w-[660px] flex-1 flex-col overflow-y-auto px-4 @3xl/app:justify-center @3xl/app:overflow-visible @3xl/app:px-0 @3xl/app:pb-16'>
        <div className='grid flex-1 content-center justify-items-center gap-3 pb-9 text-center @3xl/app:flex-none'>
          <News />
          <h1 className='text-[30px] leading-9 font-[320] text-balance @3xl/app:text-[36px] @3xl/app:leading-11'>
            {temporary
              ? 'Temporary chat'
              : welcome ||
                (name ? `Hi ${name}. Where should we start?` : "Hi, I'm Gemini. Where should we start?")}
          </h1>
          {temporary && (
            <p className='text-[15px] text-(--soft)'>
              It is not in your recent chats and is gone when you leave it.
            </p>
          )}
        </div>
        <LimitLine />
        <Composer autoFocus />
        <Foot className='pt-3 pb-3 @3xl/app:hidden' />
      </div>
      <Foot className='absolute inset-x-0 bottom-4 hidden @3xl/app:block' />
    </div>
  );
}
