/** What people do at their computers. See "Hands" in docs/ARCHITECTURE.md. */
export { offerTools, toolsFor } from './tools';
export type { ToolSource } from './tools';
export { openRoom, roomOf } from './rooms';
export {
  airedKeys,
  airKeys,
  envOf,
  handOver,
  keyring,
  keysIn,
  keysOf,
  mask,
  openDoor,
  rightsOf,
  strangeKeys
} from './doors';
export { bringNews, hands, isPlan, jobNow, jobsOf, nudge, plansOf, startJob, witnessed } from './jobs';
export { deskOf, deskVolume, folderOf } from './desk';
export {
  AT_COMPUTER,
  atComputer,
  callOff,
  didLately,
  employerOf,
  inOneSitting,
  hasHands,
  sitDown,
  WHAT_HANDS_DO,
  workOf
} from './begin';
export { asMarkdown, parcel } from './parcel';
export { realHome, warnOfKeys } from './foreign';
export { startHands } from './loop';
