import { MapPinned } from 'lucide-react';
import { PlacePicker } from '@/modules/settings/shared/place-picker';
import { Frame } from '../frame';
import { setup } from '../state';
import type { StepProps } from '../frame';

export function Location({ next, back }: StepProps): React.JSX.Element {
  const place = setup.use((s) => ({ place: s.place })).place;
  return (
    <Frame
      icon={<MapPinned size={36} strokeWidth={1.75} />}
      title='Where do you live?'
      lead='Used for local weather and time, storms and outages near you, and local trends. Only the rough area is looked up and kept.'
      onBack={back}
      primary={{ label: 'Next', disabled: !place }}
      onSubmit={next}
    >
      <PlacePicker auto value={place} onPick={(picked) => setup.set((s) => void (s.place = picked))} />
    </Frame>
  );
}
