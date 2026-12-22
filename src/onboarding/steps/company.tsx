import { useState } from 'react';
import cn from 'clsx';
import { Building2 } from 'lucide-react';
import { RadioMark } from '@/modules/settings/shared/controls';
import { CompanyAbout } from '@/ui/run-company/about';
import { useHeadOffice } from '@/ui/run-company/move';
import { CompanyPicker } from '@/ui/run-company/picker';
import { useActor } from '@/world/actors';
import { sameTown, townName } from '@/world/head-office';
import { Frame } from '../frame';
import { setup } from '../state';
import type { GeoPlace, Id } from '@/contracts/common';
import type { StepProps } from '../frame';

/** Where the head of a company lives: in the town where it really is, or where they are now. */
function Town({ companyId, name }: { companyId: Id; name: string }): React.JSX.Element | null {
  const { place, from, stays } = setup.use((s) => ({ place: s.place, from: s.from, stays: s.stays }));
  const office = useHeadOffice(companyId);
  const home = from ?? place;
  if (!office || !home || sameTown(home, office.place)) return null;
  const there = townName(office.place);
  const choices = [
    {
      id: 'move',
      on: !stays,
      title: `Move to ${there}`,
      text: `${name} is there. So are your home, clock, weather, bills and neighbours.`
    },
    { id: 'stay', on: stays, title: `Stay in ${townName(home)}`, text: 'You run it from where you are.' }
  ];
  return (
    <fieldset className='mt-7'>
      <legend className='px-1 text-[18px] font-semibold tracking-[-0.01em]'>Where will you live?</legend>
      <div className='mt-3 flex flex-col gap-0.5'>
        {choices.map(({ id, on, title, text }) => (
          <label
            key={id}
            className={cn(
              'flex cursor-pointer items-start gap-4 rounded-[4px] bg-(--m-card) px-4 py-3.5 outline-(--m-accent) first:rounded-t-[20px] last:rounded-b-[20px] has-focus-visible:outline-2',
              on && 'bg-(--m-tonal)! text-(--m-on-tonal)'
            )}
          >
            <input
              type='radio'
              name='town'
              className='sr-only'
              checked={on}
              onChange={() => setup.set((s) => void (s.stays = id === 'stay'))}
            />
            <span className='mt-0.5'>
              <RadioMark on={on} />
            </span>
            <span className='min-w-0'>
              <span className='block text-[17px] leading-6'>{title}</span>
              <span className='block text-[14px] leading-5 opacity-85'>{text}</span>
            </span>
          </label>
        ))}
      </div>
      <p className='mt-2 px-1 text-[12.5px] leading-[18px] text-(--m-sub)'>
        Head office: {office.from}. You can move again in Settings, Location.
      </p>
    </fieldset>
  );
}

/** Which one: first the wall and the search, then one page about it. */
export function Company({ next, back }: StepProps): React.JSX.Element {
  const { companyId } = setup.use((s) => ({ companyId: s.companyId }));
  const [open, setOpen] = useState(!!companyId);
  const actor = useActor(companyId ?? undefined);
  const office = useHeadOffice(companyId ?? '');
  /** The town goes with the answer; whoever comes back and thinks again lives where they said at first. */
  const settle = (to: GeoPlace | undefined): void =>
    setup.set((s) => {
      const home = s.from ?? s.place;
      const goes = !!to && !!home && !s.stays && !sameTown(home, to);
      s.place = goes ? to : home;
      s.from = goes ? home : null;
    });
  if (open && companyId && actor)
    return (
      <Frame
        key='about'
        icon={<Building2 size={36} strokeWidth={1.75} />}
        title='Your company'
        onBack={() => setOpen(false)}
        secondary={{ label: 'Another one', onClick: () => setOpen(false) }}
        primary={{ label: `Run ${actor.name.length > 18 ? 'it' : actor.name}` }}
        onSubmit={() => {
          settle(office?.place);
          next();
        }}
      >
        <CompanyAbout key={companyId} id={companyId} links={false}>
          <Town companyId={companyId} name={actor.name} />
        </CompanyAbout>
      </Frame>
    );
  return (
    <Frame
      key='wall'
      icon={<Building2 size={36} strokeWidth={1.75} />}
      title='Which one do you want to run?'
      lead='Tap one, or search for any other.'
      onBack={back}
      primary={{ label: 'Next', disabled: !companyId || !actor }}
      onSubmit={() => setOpen(true)}
    >
      <CompanyPicker
        onPick={(id) => {
          settle(undefined);
          setup.set((s) => {
            s.companyId = id;
            s.stays = false;
          });
          setOpen(true);
        }}
      />
    </Frame>
  );
}
