import cn from 'clsx';
import { ShipWheel } from 'lucide-react';
import { AutopilotPage, AutopilotSwitch, useAutopilotLine } from '@/ui/autopilot';
import { pathOf, usePilot } from '@/world/autopilot';
import { companies } from '@/world/company';
import { useSeats } from '@/world/seats';
import { desk } from '../engine/state';
import { faceOf } from './face';
import { useCompanyColour } from './run/colour';
import { FILL, SURFACE, useLook } from './look';
import { Row } from './parts';

/** The company's own colour, by the names the page knows. */
export function Autopilot({
  companyId,
  name,
  ask,
  back
}: {
  companyId: string;
  name: string;
  ask: string | null;
  back: () => void;
}): React.JSX.Element {
  const { own } = companies.use((s) => ({ own: s.items[companyId] }));
  const { logo } = desk.use((s) => ({ logo: s.logos[companyId] }));
  const known = useCompanyColour(companyId);
  const look = useLook(name, own ? faceOf(own, logo).colour : known);
  return (
    <AutopilotPage
      companyId={companyId}
      name={name}
      ask={ask}
      back={back}
      style={look}
      theme='[--ap:var(--go)] [--ap-on:var(--go-on)]'
      className='bg-(--desk)!'
    />
  );
}

export function AutopilotPart({
  companyId,
  open
}: {
  companyId: string;
  open: (to: string) => void;
}): React.JSX.Element {
  const line = useAutopilotLine(companyId);
  const { own } = companies.use((s) => ({ own: s.items[companyId]?.name }));
  const seat = useSeats().find((s) => s.companyId === companyId);
  const name = own ?? seat?.name ?? 'your company';
  const on = !!usePilot(companyId)?.on;
  return (
    <section
      className={cn(
        'mx-3 flex items-center overflow-hidden rounded-[28px] py-1.5 [--ap:var(--go)] [--ap-on:var(--go-on)]',
        SURFACE
      )}
    >
      <div className='min-w-0 flex-1'>
        <Row
          icon={
            <span
              className={cn(
                'grid size-11 shrink-0 place-items-center rounded-full',
                on ? 'bg-(--go) text-(--go-on)' : FILL
              )}
            >
              <ShipWheel size={23} strokeWidth={1.9} aria-hidden />
            </span>
          }
          title='Autopilot'
          detail={line}
          onClick={() => open(pathOf(companyId))}
          end={<span />}
        />
      </div>
      <AutopilotSwitch companyId={companyId} name={name} className='mr-3' />
    </section>
  );
}
