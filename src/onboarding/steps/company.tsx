import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { CompanyAbout } from '@/ui/run-company/about';
import { CompanyPicker } from '@/ui/run-company/picker';
import { useActor } from '@/world/actors';
import { Frame } from '../frame';
import { setup } from '../state';
import type { StepProps } from '../frame';

/** Which one: first the wall and the search, then one page about it. */
export function Company({ next, back }: StepProps): React.JSX.Element {
  const { companyId } = setup.use((s) => ({ companyId: s.companyId }));
  const [open, setOpen] = useState(!!companyId);
  const actor = useActor(companyId ?? undefined);
  if (open && companyId && actor)
    return (
      <Frame
        key='about'
        icon={<Building2 size={36} strokeWidth={1.75} />}
        title='Your company'
        onBack={() => setOpen(false)}
        secondary={{ label: 'Another one', onClick: () => setOpen(false) }}
        primary={{ label: `Run ${actor.name.length > 18 ? 'it' : actor.name}` }}
        onSubmit={next}
      >
        <CompanyAbout key={companyId} id={companyId} links={false} />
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
          setup.set((s) => void (s.companyId = id));
          setOpen(true);
        }}
      />
    </Frame>
  );
}
