import cn from 'clsx';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { XButton } from '../parts/button';

/** Follows visitors around until they join. */
export function GuestBar(): React.JSX.Element {
  const { navigate, layout } = useNav();
  const wide = layout !== 'narrow';
  return (
    <div className='relative z-20 shrink-0 bg-(--x-accent) px-4 py-3 text-(--x-on-accent)'>
      <div
        className={cn(
          'mx-auto flex max-w-[1230px] items-center gap-4',
          wide ? 'justify-between' : 'justify-stretch'
        )}
      >
        {wide && (
          <p>
            <b className='block text-[23px] leading-7'>Don’t miss what’s happening</b>
            People on X are the first to know.
          </p>
        )}
        <div className={cn('flex gap-3', !wide && 'w-full')}>
          <XButton
            look='outline'
            size='sm'
            className={cn('border-white/40! text-(--x-on-accent)!', !wide && 'h-9 flex-1')}
            onClick={() => navigate(to.login)}
          >
            Log in
          </XButton>
          <XButton
            look='solid'
            size='sm'
            className={cn('bg-white! text-[#0f1419]!', !wide && 'h-9 flex-1')}
            onClick={() => navigate(to.signup)}
          >
            Sign up
          </XButton>
        </div>
      </div>
    </div>
  );
}
