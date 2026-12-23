import { startKnowing } from './knows';
import { startRounds } from './round';
import type { Unsubscribe } from '@/contracts/common';

export { led, whatFollowed } from './chain';
export { catches, isTech } from './knows';
export { openPlace } from './places';
export { answeredAt, cameOut, hush, isAlive, saidAt } from './round';
export { heardBy, paced, travels, usually } from './speed';
export { stirOf } from './state';
export { heardAbout, isAbout, subjectOf, tellTalk } from './talk';
export type { Follow } from './chain';
export type { Place, Remark, Room, Said } from './places';
export type { Ear } from './speed';
export type { Heard, Subject } from './talk';

export const startBuzz = (): Unsubscribe[] => [startKnowing(), ...startRounds()];
