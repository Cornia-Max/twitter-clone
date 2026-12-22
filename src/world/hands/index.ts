/** What people do at their computers. See "Hands" in docs/ARCHITECTURE.md. */
export { offerTools, toolsFor } from './tools';
export type { ToolSource } from './tools';
export { openRoom, roomOf } from './rooms';
export { envOf, handOver, keyring, keysIn, keysOf, mask, openDoor, rightsOf, strangeKeys } from './doors';
export { hands, jobNow, jobsOf, nudge, startJob, witnessed } from './jobs';
export { deskOf, deskVolume } from './desk';
export { AT_COMPUTER, atComputer, callOff, hasHands, sitDown, WHAT_HANDS_DO, workOf } from './begin';
export { startHands } from './loop';
