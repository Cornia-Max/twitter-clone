import { ICON_PATHS } from '@/ui/brand-icons';

export const Feather = ({
  size = 26,
  className
}: {
  size?: number;
  className?: string;
}): React.JSX.Element => (
  <svg viewBox='0 0 24 24' width={size} height={size} className={className} aria-hidden>
    <path fill='currentColor' d={ICON_PATHS.robinhood} />
  </svg>
);

export const Wordmark = (): React.JSX.Element => (
  <span className='flex items-center gap-1'>
    <Feather size={24} />
    <span className='text-[23px] leading-none font-normal tracking-[-0.9px]'>Robinhood</span>
  </span>
);
