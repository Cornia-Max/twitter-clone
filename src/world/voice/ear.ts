import { createSlice } from '@/kernel/slice';
import { Hearing, isNod, patience, withoutEcho } from './hearing';
import { hush, inTheAir, isSpeaking, mouthState } from './mouth';
import { spokenLanguage, voiceSettings } from './settings';

/**
 * The player's side of every spoken conversation: the microphone stays open, a pause ends a sentence, nobody presses a
 * button. The browser's own speech service turns sound into words.
 */
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult:
    | ((event: {
        results: ArrayLike<ArrayLike<{ transcript: string; confidence?: number }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionClass = new () => Recognition;

const recognitionClass = (): RecognitionClass | undefined => {
  if (typeof window === 'undefined') return undefined;
  const host = window as unknown as Record<string, RecognitionClass | undefined>;
  return host.SpeechRecognition ?? host.webkitSpeechRecognition;
};
export const canListen = (): boolean => !!recognitionClass();

const agent = (): string => (typeof navigator === 'undefined' ? '' : navigator.userAgent);
const isApplePhone = (): boolean =>
  /iP(hone|ad|od)/.test(agent()) || (/Macintosh/.test(agent()) && navigator.maxTouchPoints > 1);
export const isHandheld = (): boolean => isApplePhone() || /Android|Mobile/i.test(agent());

/** Who gets the sound of the player's voice. It has to be said before they speak. */
export const speechService = (): string =>
  /Edg\//.test(agent())
    ? 'Microsoft'
    : /Safari\//.test(agent()) && !/Chrome|Chromium|CriOS/.test(agent())
      ? 'Apple'
      : isApplePhone()
        ? 'Apple'
        : 'Google';

/**
 * - `asking`     the browser asks the player for the microphone
 * - `on`         listening
 * - `waiting`    closed while others talk, because this device would hear them
 * - `off`        closed: muted, on hold, no conversation
 * - `denied`     the player said no
 * - `missing`    this browser has no speech recognition, or its service does not answer
 * - `silent`     there is no microphone
 */
export type EarStatus = 'off' | 'asking' | 'on' | 'waiting' | 'denied' | 'missing' | 'silent';

export const earState = createSlice(
  'voice_ear',
  () => ({
    status: 'off' as EarStatus,
    /** What the player is saying at this moment. */
    words: '',
    /** They wear something on their ears, so nothing comes back. */
    headset: false
  }),
  { persist: false }
);
const setStatus = (status: EarStatus): void => {
  if (earState.get().status !== status) earState.set((s) => void (s.status = status));
};
const setWords = (words: string): void => {
  if (earState.get().words !== words) earState.set((s) => void (s.words = words));
};

/**
 * Can the player be heard while somebody else is? Computers take what comes out of their own loudspeaker well enough to
 * tell it apart by its words. Phones cannot: Android's speech service takes the sound for itself, and an iPhone turns
 * the voices down as long as it listens. There a tap interrupts, unless the player has a headset or insists.
 */
export function canInterrupt(): boolean {
  const { interrupt } = voiceSettings.get();
  if (interrupt !== 'auto') return interrupt === 'on';
  return !isHandheld() || (earState.get().headset && !isApplePhone());
}

/**
 * An iPhone plays everything quietly and through the earpiece as long as a page may record, and not at all when it is
 * switched to silent. While the others talk the page says that it only plays.
 */
function session(type: 'auto' | 'playback'): void {
  const { audioSession } = navigator as { audioSession?: { type: string } };
  if (audioSession && audioSession.type !== type) audioSession.type = type;
}

async function lookForHeadset(): Promise<void> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const headset = devices.some(
      ({ kind, label }) =>
        kind !== 'videoinput' && /head(set|phone)|airpods|buds|bluetooth|hands-?free/i.test(label)
    );
    if (headset !== earState.get().headset) earState.set((s) => void (s.headset = headset));
  } catch {
    // Not every browser tells.
  }
}

export interface EarHandlers {
  /** The player has begun to say something that is not just a nod. */
  onSpeech?: () => void;
  /** A short pause: they are probably done. What answers can already think about it. */
  onPause?: (text: string) => void;
  /** They are done. */
  onTurn: (text: string) => void;
}

const PROBABLY = 340;
let handlers: EarHandlers | null = null;
let wanted = false;
let running: Recognition | null = null;
let hearing = new Hearing();
/** In the current turn something of the player's own was heard. */
let talking = false;
let last = '';
let final = false;
/** When the current sentence counts as finished, unless more comes. */
let dueAt = 0;
let thinkTimer: ReturnType<typeof setTimeout> | undefined;
let turnTimer: ReturnType<typeof setTimeout> | undefined;
let restartTimer: ReturnType<typeof setTimeout> | undefined;
let watchdog: ReturnType<typeof setTimeout> | undefined;
let startedAt = 0;
/** Runs that ended at once without a word. Too many of them and something is broken. */
let vain = 0;
let granted = false;

/** Opens the microphone. The first time it has to come from a tap, because the browser asks the player then. */
export function openEar(next: EarHandlers): void {
  handlers = next;
  wanted = true;
  vain = 0;
  reset();
  watchDevice();
  if (!voiceSettings.get().microphone) return setStatus('off');
  void lookForHeadset();
  listen();
}
/** Muted, on hold: the conversation goes on, the microphone does not. */
export function pauseEar(): void {
  wanted = false;
  halt();
  reset();
  if (!hopeless()) setStatus('off');
}
export function resumeEar(): void {
  if (!handlers || wanted) return;
  wanted = true;
  vain = 0;
  listen();
}
export function closeEar(): void {
  pauseEar();
  session('auto');
  handlers = null;
  setStatus('off');
}
/** The player changed their mind about the microphone, or wants to try it again. */
export function retryEar(): void {
  voiceSettings.set((s) => void (s.microphone = true));
  setStatus('off');
  vain = 0;
  wanted = !!handlers;
  halt();
  listen();
}
export function switchEarOff(): void {
  voiceSettings.set((s) => void (s.microphone = false));
  halt();
  reset();
  setStatus('off');
}
/**
 * Asks for the microphone during the tap that starts a call, long before anybody picks up. On an iPhone that tap is the
 * only moment at which it can be opened for the first time.
 */
export function askForMicrophone(): void {
  if (granted || !canListen() || !voiceSettings.get().microphone || running) return;
  const Class = recognitionClass() as RecognitionClass;
  const trial = new Class();
  running = trial;
  setStatus('asking');
  const over = (): void => {
    if (running !== trial) return;
    running = null;
    if (earState.get().status === 'asking') setStatus('off');
    if (wanted) listen();
  };
  trial.onstart = () => {
    granted = true;
    trial.abort();
  };
  trial.onerror = ({ error }) => fail(error);
  trial.onend = over;
  try {
    trial.start();
  } catch {
    over();
  }
}
/** The player taps while somebody talks: it is their turn now. */
export function cutIn(): void {
  if (!handlers) return;
  hush();
  handlers.onSpeech?.();
  if (wanted) listen();
}

const hopeless = (): boolean => ['denied', 'missing', 'silent'].includes(earState.get().status);

function reset(): void {
  hearing = new Hearing();
  talking = false;
  last = '';
  final = false;
  clearTimeout(thinkTimer);
  clearTimeout(turnTimer);
  setWords('');
}

function halt(): void {
  clearTimeout(restartTimer);
  clearTimeout(watchdog);
  const old = running;
  running = null;
  if (!old) return;
  old.onstart = old.onresult = old.onerror = old.onend = null;
  try {
    old.abort();
  } catch {
    // Already over.
  }
}

function fail(error: string): void {
  if (error === 'not-allowed') setStatus('denied');
  else if (error === 'service-not-allowed' || error === 'language-not-supported') setStatus('missing');
  else if (error === 'audio-capture') setStatus('silent');
  // No service behind it (Brave, other Chromiums), or no network. Once can happen.
  else if (error === 'network' && ++vain > 2) setStatus('missing');
}

function listen(): void {
  clearTimeout(restartTimer);
  if (!wanted || !handlers || running || !voiceSettings.get().microphone) return;
  const Class = recognitionClass();
  if (!Class) return setStatus('missing');
  if (hopeless()) return;
  if (isSpeaking() && !canInterrupt()) return setStatus('waiting');
  const mine = new Class();
  running = mine;
  mine.lang = spokenLanguage();
  mine.interimResults = true;
  mine.continuous = true;
  mine.maxAlternatives = 1;
  session('auto');
  hearing.restart();
  startedAt = Date.now();
  mine.onstart = () => {
    granted = true;
    if (running === mine) setStatus('on');
  };
  mine.onresult = ({ results }) => {
    if (running !== mine) return;
    vain = 0;
    watch(mine);
    const pieces = Array.from(results);
    hearing.hear(pieces.map((piece) => ({ text: piece[0]?.transcript ?? '', final: piece.isFinal })));
    heard(pieces.at(-1)?.isFinal ?? false);
  };
  mine.onerror = ({ error }) => {
    if (running === mine) fail(error);
  };
  mine.onend = () => {
    if (running !== mine) return;
    running = null;
    clearTimeout(watchdog);
    if (hopeless()) return;
    if (Date.now() - startedAt < 700) vain++;
    if (vain > 8) return setStatus('missing');
    if (!wanted) return;
    // Every browser ends it after a while. The words so far are kept, and the gap is as short as it can be.
    restartTimer = setTimeout(listen, vain ? Math.min(2500, 150 * 2 ** vain) : 40);
  };
  if (!granted) setStatus('asking');
  watch(mine);
  try {
    mine.start();
  } catch {
    running = null;
    vain++;
    restartTimer = setTimeout(listen, 400);
  }
}

/** Some stop hearing without saying so. */
function watch(mine: Recognition): void {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => {
    if (running !== mine || document.hidden) return;
    halt();
    listen();
  }, 45_000);
}

function heard(isFinal: boolean): void {
  if (!handlers) return;
  // Only what can be echo is looked at for echo: the player may well repeat what they have just been told.
  const air = talking && !isSpeaking() ? '' : inTheAir(isSpeaking() ? 1500 : 900);
  const text = air ? withoutEcho(hearing.text, air) : hearing.text;
  if (!text) return;
  if (isSpeaking() && isNod(text)) return;
  if (!talking) {
    talking = true;
    handlers.onSpeech?.();
  }
  if (text === last && (final || !isFinal)) return;
  const sameWords = text.split(' ').length === last.split(' ').length && last !== '';
  final = isFinal;
  last = text;
  setWords(text);
  clearTimeout(turnTimer);
  const wait = patience(text, isFinal);
  // The final version of the same words may shorten the wait, never prolong it.
  dueAt = Math.min(sameWords ? dueAt : Infinity, Date.now() + wait);
  turnTimer = setTimeout(finishTurn, dueAt - Date.now());
  // Spelling that is put right afterwards is no new thought.
  if (sameWords && isFinal) return;
  clearTimeout(thinkTimer);
  if (wait < 1000) thinkTimer = setTimeout(() => handlers?.onPause?.(last), Math.min(PROBABLY, wait));
}

function finishTurn(): void {
  clearTimeout(thinkTimer);
  const text = last;
  hearing.take();
  talking = false;
  last = '';
  final = false;
  setWords('');
  if (text) handlers?.onTurn(text);
}

/** On devices that would hear the others, the microphone and the voices take turns. */
mouthState.subscribe(({ speaking }, before) => {
  if (speaking === before.speaking || !handlers || !wanted) return;
  if (speaking) {
    if (canInterrupt()) return;
    halt();
    reset();
    if (!hopeless()) setStatus('waiting');
    session('playback');
    return;
  }
  // What came back through the loudspeaker is not the beginning of an answer.
  if (!talking) hearing.take();
  listen();
});

let watching = false;
/** The screen was off or another app in front: the browser has ended it meanwhile. */
function watchDevice(): void {
  if (watching || typeof document === 'undefined') return;
  watching = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !wanted || !handlers) return;
    vain = 0;
    halt();
    listen();
  });
  const devices = navigator.mediaDevices as MediaDevices | undefined;
  devices?.addEventListener?.('devicechange', () => void lookForHeadset());
}
