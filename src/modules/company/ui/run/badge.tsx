import { hash } from '@/kernel/rng';
import { Avatar } from '@/ui/avatar';
import { CompanyLogo } from '@/ui/run-company/logo';
import { usePlayer } from '@/world/player';
import type { Seat } from '@/world/seats';

/** What the front desk hands over on the first morning. */
export function Badge({
  seat,
  logo,
  over
}: {
  seat: Seat;
  logo?: string;
  over?: boolean;
}): React.JSX.Element {
  const me = usePlayer();
  const name = `${me?.firstName ?? ''} ${me?.lastName ?? ''}`.trim();
  const number = String(100_000 + (hash(`${seat.companyId}:${seat.since}`) % 900_000));
  return (
    <div
      className={`flex flex-col items-center ${over ? 'opacity-55 grayscale' : ''}`}
      role='img'
      aria-label={`Badge of ${name}, ${seat.title} of ${seat.name}`}
    >
      {/* The strap comes from above the screen, so it starts at the edge. */}
      <span aria-hidden className='h-16 w-4 bg-(--co)' />
      <span aria-hidden className='z-10 -mt-px h-4 w-9 rounded-b-md bg-[#c4c9d2] dark:bg-[#7c8391]' />
      <div
        aria-hidden
        className='-mt-1.5 w-[232px] overflow-hidden rounded-[22px] bg-white text-[#15181d] shadow-[0_1px_2px_rgb(0_0_0/.16),0_18px_40px_-18px_rgb(0_0_0/.45)]'
      >
        <div className='flex justify-center pt-3'>
          <span className='h-2.5 w-14 rounded-full bg-[#e3e6eb] shadow-[inset_0_1px_2px_rgb(0_0_0/.25)]' />
        </div>
        <div className='flex items-center gap-2.5 px-5 pt-3.5'>
          <CompanyLogo name={seat.name} domain={seat.domain} src={logo} size={30} />
          <span className='truncate text-[16px] font-semibold tracking-[-0.01em]'>{seat.name}</span>
        </div>
        <div className='px-5 pt-4'>
          <Avatar src={me?.avatarUrl} name={name || 'You'} size={104} className='rounded-[18px]!' />
        </div>
        <div className='px-5 pt-3.5 pb-4'>
          <p className='text-[21px] leading-6 font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]'>
            {name}
          </p>
          <p className='mt-1 text-[14px] leading-[18px] text-[#4a515d]'>{seat.title}</p>
          <p className='mt-3 flex justify-between text-[12px] text-[#5a616d] tabular-nums'>
            <span>No. {number}</span>
            <span>
              {new Date(seat.since).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric'
              })}
            </span>
          </p>
        </div>
        <div className='h-2.5 bg-(--co)' />
      </div>
    </div>
  );
}
