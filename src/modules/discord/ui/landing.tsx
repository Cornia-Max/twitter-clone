import { openApp } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Backdrop } from './auth';

/** discord.com for whoever is not signed in. */
export function Landing({ go }: { go: (path: string) => void }): React.JSX.Element {
  const pill =
    'flex h-14 items-center justify-center gap-2 rounded-2xl px-8 text-[18px] font-medium transition-shadow hover:shadow-[0_8px_24px_rgb(0_0_0/.3)]';
  return (
    <Backdrop>
      <button
        type='button'
        className='absolute -top-[58px] right-5 h-10 rounded-xl bg-white px-4 text-[14px] font-medium text-[#28282d]'
        onClick={() => go('/login')}
      >
        Log In
      </button>
      <div className='mx-auto flex max-w-[860px] flex-col justify-center px-6 py-12 text-center text-white'>
        <h1 className='text-[clamp(38px,9cqw,84px)] leading-[.92] font-black tracking-[-.03em] uppercase'>
          Group chat that&apos;s all fun &amp; games
        </h1>
        <p className='mx-auto mt-6 max-w-[620px] text-[18px] leading-7'>
          Discord is great for playing games and chilling with friends, or even building a worldwide
          community. Customize your own space to talk, play, and hang out.
        </p>
        <div className='mt-8 flex flex-wrap justify-center gap-4'>
          <button
            type='button'
            className={`${pill} bg-white text-[#28282d]`}
            onClick={() => openApp('discord')}
          >
            <BrandLogo brand='discord' size={22} /> Get the app
          </button>
          <button type='button' className={`${pill} bg-[#5865f2]`} onClick={() => go('/register')}>
            Open Discord in your browser
          </button>
        </div>
      </div>
    </Backdrop>
  );
}
