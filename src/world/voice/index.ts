/**
 * The one voice kit of the world: how others sound (`who`, `voices`), what they say aloud (`mouth`), what the player says
 * (`ear`), and minds that answer while they are still thinking (`talk`). Phone calls, Discord, Meet and Spaces all use it.
 */
export { stayAwake } from './awake';
export {
  canInterrupt,
  canListen,
  askForMicrophone,
  closeEar,
  cutIn,
  earState,
  isHandheld,
  openEar,
  pauseEar,
  resumeEar,
  retryEar,
  speechService,
  switchEarOff
} from './ear';
export type { EarHandlers, EarStatus } from './ear';
export {
  canSpeak,
  enterRoom,
  holdFloor,
  hush,
  isSpeaking,
  mouthState,
  say,
  speakingTime,
  unlockVoices
} from './mouth';
export type { Saying, Spoken } from './mouth';
export { isNod } from './hearing';
export { sentencesOf, speakable } from './sentences';
export { LANGUAGES, spokenLanguage, voiceSettings } from './settings';
export { afterTalk, talk } from './talk';
export type { TalkRequest } from './talk';
export { agentSpeaker, genderOfName, machineSpeaker, nameSaid, speakerOf } from './who';
export type { Speaker } from './who';
