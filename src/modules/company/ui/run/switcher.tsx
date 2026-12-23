import cn from 'clsx';
import { Building2, Check, Plus } from 'lucide-react';
import { CompanyLogo } from '@/ui/run-company/logo';
import { insideOf, sheetFor } from '@/world/companies';
import { companies } from '@/world/company';
import { getActor } from '@/world/actors';
import { useSeats } from '@/world/seats';
import { actFor } from '../../engine';
import { desk } from '../../engine/state';
import { faceOf } from '../face';
import { FILL } from '../look';
import { Mark } from '../mark';
import { Row, Sheet } from '../parts';
import type { CompanyStatus } from '@/contracts/company';
import type { Id } from '@/contracts/common';

export const STATUS: Record<CompanyStatus, string> = {
  filing: 'Being filed',
  active: 'Active',
  delinquent: 'Behind with its filings',
  chapter11: 'In Chapter 11',
  chapter7: 'In Chapter 7',
  dissolved: 'Closed'
};

/** Everything the player runs: what is theirs, and the chairs others gave them. */
export function Switcher({
  at,
  go,
  onClose
}: {
  at: Id;
  go: (to: string, options?: { replace?: boolean }) => void;
  onClose: () => void;
}): React.JSX.Element {
  const { items, currentId } = companies.use((s) => ({ items: s.items, currentId: s.currentId }));
  const { logos } = desk.use((s) => ({ logos: s.logos }));
  const seats = useSeats();
  const shown = <Check size={20} aria-label='Shown' className='text-(--co-text)' />;
  return (
    <Sheet title='Your companies' onClose={onClose}>
      {Object.values(items).map((other) => (
        <Row
          key={other.id}
          icon={
            <Mark
              logo={faceOf(other, logos[other.id]).logo}
              src={other.logoUrl}
              name={other.name}
              size={44}
              className={cn('rounded-[13px]', other.status === 'dissolved' && 'opacity-50 grayscale')}
            />
          }
          title={other.name}
          detail={
            other.id === currentId && other.status !== 'dissolved'
              ? 'Other apps act for this one'
              : `${STATUS[other.status]}, ${sheetFor(other) ? insideOf(sheetFor(other)!) : 'Delaware'}`
          }
          end={other.id === at ? shown : undefined}
          onClick={() => {
            onClose();
            if (other.status === 'active') actFor(other.id);
            go(`/c/${other.id}`, { replace: true });
          }}
        />
      ))}
      {seats
        .filter(({ endedAt }) => endedAt !== 0)
        .map((seat) => (
          <Row
            key={seat.companyId}
            icon={
              <CompanyLogo
                name={seat.name}
                domain={seat.domain}
                src={getActor(seat.companyId)?.avatarUrl}
                size={44}
                className={cn(seat.status !== 'active' && 'opacity-50 grayscale')}
              />
            }
            title={seat.name}
            detail={seat.status === 'active' ? seat.title : seat.endReason}
            end={seat.companyId === at ? shown : undefined}
            onClick={() => {
              onClose();
              go(`/seat/${encodeURIComponent(seat.companyId)}`, { replace: true });
            }}
          />
        ))}
      <Row
        icon={
          <span className={cn('grid size-11 shrink-0 place-items-center rounded-[13px]', FILL)}>
            <Building2 size={21} aria-hidden />
          </span>
        }
        title='Run a company that exists'
        detail='Any one, from Anthropic to the shop next door'
        onClick={() => {
          onClose();
          go('/run');
        }}
      />
      <Row
        icon={
          <span className={cn('grid size-11 shrink-0 place-items-center rounded-[13px]', FILL)}>
            <Plus size={22} aria-hidden />
          </span>
        }
        title='New company'
        detail='Your own, from nothing'
        onClick={() => {
          onClose();
          go('/new');
        }}
      />
    </Sheet>
  );
}
