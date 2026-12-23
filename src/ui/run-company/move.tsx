import { useEffect, useState } from 'react';
import cn from 'clsx';
import { MapPinned } from 'lucide-react';
import { openApp, openUrl, toast } from '@/os/api';
import { answerMove, headOffice, moveTo, officeKnown, sameTown, townName, useMovedTo } from '@/world/offices';
import { usePlayer } from '@/world/player';
import { useSeats } from '@/world/seats';
import type { Id } from '@/contracts/common';
import type { OfficeNow } from '@/world/offices';

/** Where a company really is. Null while nobody has found out, or when nobody can. */
export function useHeadOffice(companyId: Id): OfficeNow | null {
  const [found, setFound] = useState<{ id: Id; office: OfficeNow | null }>();
  // Asked again as soon as it moves.
  const moved = useMovedTo(companyId);
  const known = officeKnown(companyId);
  useEffect(() => {
    let gone = false;
    void headOffice(companyId)
      .catch(() => null)
      .then((office) => gone || setFound({ id: companyId, office }));
    return () => void (gone = true);
  }, [companyId, moved]);
  return known ?? (found?.id === companyId ? found.office : null);
}

/** Asked once, of whoever runs a company from another town: will you live where it is? */
export function MoveCard({
  companyId,
  className
}: {
  companyId: Id;
  className?: string;
}): React.JSX.Element | null {
  const seat = useSeats().find((one) => one.companyId === companyId && one.status === 'active');
  const me = usePlayer();
  const office = useHeadOffice(companyId);
  if (!me || !office || !seat || seat.home || sameTown(me.home, office.place)) return null;
  const there = townName(office.place);
  const here = townName(me.home);
  const button =
    'h-12 min-w-0 flex-1 basis-52 cursor-pointer truncate rounded-full px-5 text-[15px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-current';
  return (
    <section
      aria-label='Where you live'
      className={cn(
        'rounded-[20px] border border-black/8 bg-white p-4 text-[#15181d] dark:border-white/10 dark:bg-[#1c1f24] dark:text-[#eceef2]',
        className
      )}
    >
      <div className='flex items-start gap-3.5'>
        <MapPinned size={24} strokeWidth={1.7} className='mt-0.5 shrink-0' />
        <div className='min-w-0'>
          <h2 className='text-[17px] leading-[22px] font-semibold tracking-[-0.01em]'>
            {seat.name} is in {there}. You live in {here}.
          </h2>
          <p className='mt-1.5 text-[14px] leading-5 text-[#5a616d] dark:text-[#a2a9b5]'>
            If you move, your home, clock, weather, bills, neighbours and local news are those of {there}, and
            the office is down the road. You can move again in Settings, Location.{' '}
            {office.url && (
              <button type='button' className='underline' onClick={() => openUrl(office.url)}>
                {office.since
                  ? `It moved there in this world. In reality: ${office.real ? townName(office.real.place) : 'see here'}`
                  : `Head office: ${office.from}`}
              </button>
            )}
          </p>
        </div>
      </div>
      <div className='mt-4 flex flex-wrap gap-2'>
        <button
          type='button'
          className={cn(button, 'bg-[#15181d] text-white dark:bg-[#eceef2] dark:text-[#15181d]')}
          onClick={() => {
            moveTo(office.place);
            answerMove(companyId, 'moved');
            toast(`You live in ${there} now`, {
              label: 'Look outside',
              run: () => openApp('outside')
            });
          }}
        >
          Move to {there}
        </button>
        <button
          type='button'
          className={cn(button, 'bg-black/6 dark:bg-white/10')}
          onClick={() => answerMove(companyId, 'stays')}
        >
          Stay in {here}
        </button>
      </div>
    </section>
  );
}
