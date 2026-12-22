import outsideModule from '@/modules/outside/module';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { Bench } from '@/os/bench';
import { service } from '@/kernel/services';
import { rememberActor } from '@/world/actors';
import { persona } from '@/world/personas';
import { nearest } from '@/modules/outside/engine/places';
import { homePlace, outside } from '@/modules/outside/engine/state';
import * as engine from '@/modules/outside/engine/scene';

/** Options: `plans` arranges three appointments, `at=<kind>` starts at the nearest place of that kind. */
async function seed(): Promise<void> {
  Object.assign(window, { __outside: { outside, homePlace, nearest, ...engine } });
  const params = new URLSearchParams(location.search);
  if (params.has('plans') && !service('outside').visits().length) {
    const investor = rememberActor({ ...persona('bench:investor'), occupation: 'Partner at a seed fund' });
    const clerk = rememberActor({ ...persona('bench:clerk'), occupation: 'Landlord of a workshop' });
    const now = clock.now();
    service('outside').arrange({
      kind: 'invest.meeting',
      title: `Seed round with ${investor.name}`,
      place: await nearest('cafe'),
      at: now + 50 * MINUTE,
      withIds: [investor.id],
      situation: `${investor.name} read the pitch and has doubts about the costs. They want to see revenue before they talk about money.`
    });
    service('outside').arrange({
      kind: 'lease.viewing',
      title: 'Viewing the workshop',
      place: await nearest('office'),
      at: now + 2 * DAY + 3 * HOUR,
      withIds: [clerk.id],
      situation: 'A viewing of a small workshop to rent. Two other parties are interested.'
    });
    service('outside').arrange({
      kind: 'talk',
      title: 'Questions about the invoice',
      place: homePlace(),
      at: now + 3 * MINUTE,
      byVideo: true,
      withIds: [clerk.id],
      situation: 'The last invoice is disputed.'
    });
  }
  const at = params.get('at');
  if (at) {
    const place = await nearest(at as Parameters<typeof nearest>[0]);
    outside.set((s) => {
      s.place = place;
      s.indoors = false;
      s.spot = { lat: place.lat, lon: place.lon, heading: 0 };
    });
  }
}

export default function OutsideBench(): React.JSX.Element {
  return <Bench modules={[outsideModule]} seed={seed} />;
}
