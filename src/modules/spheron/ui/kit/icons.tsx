import cn from 'clsx';
import { BrandLogo } from '@/ui/brand-logo';

/** Three stacked units, as Spheron draws a server. */
export const ServerIcon = ({
  size = 16,
  className
}: {
  size?: number;
  className?: string;
}): React.JSX.Element => (
  <svg aria-hidden viewBox='0 0 16 16' width={size} height={size} fill='currentColor' className={className}>
    {[1.6, 6.3, 11].map((y) => (
      <path
        key={y}
        fillRule='evenodd'
        d={`M1.6 ${y}h12.8q.6 0 .6.6v2.2q0 .6-.6.6H1.6q-.6 0-.6-.6v-2.2q0-.6.6-.6Zm8.9 1.1v1.2h1.2v-1.2Zm2.2 0v1.2h1.2v-1.2Z`}
      />
    ))}
  </svg>
);

/** The maker of the silicon. */
export const VendorMark = ({ gpu, className }: { gpu: string; className?: string }): React.JSX.Element =>
  /^MI\d/.test(gpu) ? (
    <span
      role='img'
      aria-label='AMD'
      className={cn('font-sans text-[10px] font-extrabold tracking-tight', className)}
    >
      AMD
    </span>
  ) : (
    <BrandLogo brand='nvidia' size={18} className={className} title='NVIDIA' />
  );
