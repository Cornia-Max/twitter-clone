import { getPlayer } from '@/world/player';
import { bearing, destination } from './geo';
import { streetAt } from './routes';
import { homeDirection, homePlace, outside, sameTown } from './state';
import type { Place } from '@/contracts/outside';

let looking: Promise<void> | undefined;

/**
 * Gives the invented home a street: a random direction from the centre of the city, snapped to the nearest road, with an
 * invented number. The spot before that is good enough for everything but the address line.
 */
export function settleHome(): Promise<void> {
  const me = getPlayer();
  const { home } = outside.get();
  if (!me || (home?.final && sameTown(home, me.home))) return Promise.resolve();
  looking ??= (async () => {
    const numberFirst = /^(US|CA|GB|IE|AU|NZ|JM|ZA|IN|SG|NG|GH|KE|BS|BB|TT)$/.test(me.home.countryCode);
    for (let attempt = 0; attempt < 8; attempt++) {
      const way = homeDirection(attempt);
      const wanted = destination(me.home, way.bearing, way.metres);
      const street = await streetAt(wanted);
      if (!street) break; // offline: try again another time
      if (!street.name || street.metres > 160) continue;
      const door = destination(street.at, bearing(street.at, wanted), 12);
      const place: Place & { final: true } = {
        ...homePlace(),
        ...me.home,
        ...door,
        id: 'home',
        name: 'Home',
        kind: 'home',
        category: 'Home',
        address: numberFirst ? `${way.number} ${street.name}` : `${street.name} ${way.number % 180}`,
        final: true
      };
      outside.set((s) => {
        // Whoever is at home moves along with the better spot.
        if (!s.place || s.place.id === 'home') {
          s.place = place;
          if (s.indoors) s.spot = null;
        }
        s.home = place;
      });
      return;
    }
  })().finally(() => (looking = undefined));
  return looking;
}
