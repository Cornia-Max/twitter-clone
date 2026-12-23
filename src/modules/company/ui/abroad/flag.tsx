import cn from 'clsx';

/** Real flags, the size of a stamp. Behind them stands the code, for as long as there is no picture. */
export const Flag = ({ code, className }: { code: string; className?: string }): React.JSX.Element => (
  <span
    aria-hidden
    className={cn(
      'relative grid h-[21px] w-7 shrink-0 place-items-center overflow-hidden rounded-[5px] bg-black/8 text-[10px] font-semibold dark:bg-white/12',
      className
    )}
  >
    {code.toUpperCase()}
    <img
      key={code}
      src={`https://cdn.jsdelivr.net/npm/flag-icons@7.5.0/flags/4x3/${code.toLowerCase()}.svg`}
      alt=''
      loading='lazy'
      onError={({ currentTarget }) => void (currentTarget.style.display = 'none')}
      className='absolute inset-0 size-full object-cover'
    />
    <span className='absolute inset-0 rounded-[5px] ring-1 ring-black/10 ring-inset dark:ring-white/15' />
  </span>
);
