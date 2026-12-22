import { useState } from 'react';
import { MapPin } from 'lucide-react';
import { toast } from '@/os/api';
import { player, usePlayer } from '@/world/player';
import { Button } from '../../shared/controls';
import { PlaceCard, PlacePicker } from '../../shared/place-picker';
import { Empty, Group, Page, Row } from '../kit';

export function LocationPage(): React.JSX.Element {
  const me = usePlayer();
  const [moving, setMoving] = useState(false);
  if (!me)
    return (
      <Page title='Location'>
        <Empty icon={<MapPin />} title='No home yet' />
      </Page>
    );
  return (
    <Page title='Location'>
      <PlaceCard place={me.home} />
      {moving ? (
        <section className='flex flex-col gap-4'>
          <h2 className='px-3 text-[14px] font-medium text-(--m-accent)'>Move to</h2>
          <PlacePicker
            value={null}
            onPick={(place) => {
              player.set((s) => void (s.me && (s.me.home = place)));
              setMoving(false);
              toast(`You live in ${place.city || place.region} now`);
            }}
          />
          <Button look='text' size='s' className='self-end' onClick={() => setMoving(false)}>
            Cancel
          </Button>
        </section>
      ) : (
        <Group note='Used for local weather and time, storms and outages near you, nearby data centres and local trends. Only the rough area is looked up and kept.'>
          <Row title='Home city' detail={me.home.city || me.home.region} onClick={() => setMoving(true)} />
          <Row title='Time zone' detail={me.home.timezone.replace(/_/g, ' ')} />
          <Row
            title='Coordinates'
            detail={`${Math.abs(me.home.lat).toFixed(2)}° ${me.home.lat >= 0 ? 'N' : 'S'}, ${Math.abs(me.home.lon).toFixed(2)}° ${me.home.lon >= 0 ? 'E' : 'W'}`}
          />
        </Group>
      )}
    </Page>
  );
}
