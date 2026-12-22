import cn from 'clsx';

/** Creeps forward while a page loads: quick at first, then ever slower, as nobody knows how long it takes. */
export const LoadingBar = ({
  loading,
  className
}: {
  loading: boolean;
  className?: string;
}): React.JSX.Element | null =>
  loading ? (
    <div
      role='progressbar'
      aria-label='Loading'
      className={cn('pointer-events-none absolute inset-x-0 z-10 h-[3px] overflow-hidden', className)}
    >
      <style>
        {
          '@keyframes chrome-load{0%{transform:translateX(-100%)}30%{transform:translateX(-45%)}60%{transform:translateX(-22%)}100%{transform:translateX(-6%)}}'
        }
      </style>
      <div className='h-full w-full origin-left animate-[chrome-load_9s_cubic-bezier(0.1,0.7,0.3,1)_forwards] bg-[#0b57d0] dark:bg-[#a8c7fa]' />
    </div>
  ) : null;
