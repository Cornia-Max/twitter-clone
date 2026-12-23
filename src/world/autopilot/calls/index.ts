export { callMatterId, noteCall, phoneFacts, settleCall, talkPath, tellCall } from './after';
export {
  botName,
  changeTalk,
  holdLine,
  keepTalk,
  liveCall,
  onTheLine,
  phoneTalks,
  setLetRing,
  TAKES,
  talkOf
} from './state';
export type { CallControls, LiveCall, LiveLine, PhoneTalk, Said, Takes } from './state';
export { inDigits, spokenSums } from './sums';
export { decentHour, localHour, readTime } from './when';
export { firstWords, forgetLine, nextWords, plainNo, useBotName } from './words';
export type { Line, NextWords } from './words';
