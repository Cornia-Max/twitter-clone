import { useApp } from '../chat/app';
import { Disclaimer } from '../chat/conversation';
import { LimitLine } from '../chat/limit-line';
import { News } from '../chat/news';
import { Composer } from './composer';

export function Home(): React.JSX.Element {
  const { place, desk, account, welcome } = useApp();
  const temporary = place.page === 'home' && place.temporary;
  const name = desk.prefs.nickname || account?.displayName.split(' ')[0];
  return (
    <div className='flex min-h-0 flex-1 flex-col overflow-y-auto px-3 @3xl/app:justify-center @3xl/app:px-6'>
      <div className='mx-auto flex w-full max-w-[768px] flex-1 flex-col @3xl/app:flex-none @3xl/app:pb-24'>
        <div className='grid flex-1 content-center justify-items-center gap-2 pt-20 pb-7 text-center @3xl/app:pt-0'>
          <News />
          <h1 className='text-[28px] leading-[34px] font-normal tracking-[-0.01em] text-balance'>
            {temporary
              ? 'Temporary chat'
              : welcome || (name ? `What can I help with, ${name}?` : 'What can I help with?')}
          </h1>
          {temporary && (
            <p className='max-w-sm leading-6 text-(--soft)'>
              This chat won’t appear in your history, and it is gone when you leave it.
            </p>
          )}
        </div>
        <LimitLine />
        <Composer autoFocus />
        <Disclaimer className='pb-2 @3xl/app:hidden' />
      </div>
      <Disclaimer className='absolute inset-x-0 bottom-2 hidden @3xl/app:block' />
    </div>
  );
}
