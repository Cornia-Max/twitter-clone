import { onTheWayOut } from '@/brain/knowledge';
import { knowingTheName } from './door';
import { startFanLife } from './life';
import { openMarks } from './mark';
import type { Unsubscribe } from '@/contracts/common';

/*
 * People who believe in a name, on every channel. ./door tells every question how each of them stands to it, ./who finds
 * them where they are met, ./life lets them do things by themselves, ./state keeps what has come between them and the name.
 */

export { standMark } from './mark';
export { addFanPlace, setSpoke, setTalk } from './places';
export { mentions } from './words';
export { buyerAt, comeUnder, followersOf, ledBy, setBuyerAt, setBuyers, setRegulars } from './who';

export function startFans(): Unsubscribe[] {
  openMarks(true);
  onTheWayOut(knowingTheName, 'fans');
  return [() => openMarks(false), ...startFanLife()];
}
