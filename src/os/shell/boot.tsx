import cn from 'clsx';

/** Shown until the world is loaded: a mark, a wordmark and a thin line, like a phone starting. */
export function BootScreen({
  note,
  children
}: {
  note?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className='absolute inset-0 flex flex-col items-center justify-center bg-black font-google text-white'>
      <svg viewBox='0 0 96 48' width='112' height='56' aria-hidden className='overflow-visible'>
        <circle
          cx='34'
          cy='24'
          r='17'
          fill='#fff'
          className='motion-safe:animate-[mw-left_1.8s_ease-in-out_infinite]'
        />
        <circle
          cx='62'
          cy='24'
          r='16'
          fill='none'
          stroke='#fff'
          strokeWidth='2'
          className='motion-safe:animate-[mw-right_1.8s_ease-in-out_infinite]'
        />
      </svg>
      <p className='mt-7 text-[26px] leading-none tracking-[-0.01em]'>mirrorworld</p>
      <div
        className={cn('mt-9 h-[3px] w-32 overflow-hidden rounded-full bg-white/15', children && 'invisible')}
      >
        <div className='h-full w-1/3 rounded-full bg-white motion-safe:animate-[mw-line_1.3s_ease-in-out_infinite]' />
      </div>
      {note && (
        <p className='mt-4 max-w-[280px] text-center text-[15px] leading-5 text-neutral-300'>{note}</p>
      )}
      {children}
      <p className='absolute bottom-10 text-[12px] text-neutral-500'>Simulated phone</p>
      <style>{`
        @keyframes mw-left { 0%, 100% { transform: translateX(0) } 50% { transform: translateX(10px) } }
        @keyframes mw-right { 0%, 100% { transform: translateX(0) } 50% { transform: translateX(-10px) } }
        @keyframes mw-line { from { transform: translateX(-110%) } to { transform: translateX(310%) } }
      `}</style>
    </div>
  );
}
