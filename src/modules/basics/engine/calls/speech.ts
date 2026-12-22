import { os } from '@/os/api';
import { getActor } from '@/world/actors';
import { agentSpeaker, say, speakerOf, spokenLanguage, unlockVoices } from '@/world/voice';
import type { Speaker } from '@/world/voice';

/* Dictation into a text field, and single texts read aloud. Conversations use the voice kit (src/world/voice) itself. */

export { canListen, canSpeak, speakingTime } from '@/world/voice';

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start: () => void;
  abort: () => void;
}
type RecognitionClass = new () => Recognition;

/** Listens to one utterance. `onText` gets what was understood so far, `onDone` the end of it. */
export function listen(input: {
  onText: (text: string, final: boolean) => void;
  onDone: (problem?: 'denied' | 'failed') => void;
}): () => void {
  const host = window as unknown as Record<string, RecognitionClass | undefined>;
  const Class = host.SpeechRecognition ?? host.webkitSpeechRecognition;
  if (!Class) {
    input.onDone('failed');
    return () => undefined;
  }
  const recognition = new Class();
  recognition.lang = spokenLanguage();
  recognition.interimResults = true;
  recognition.continuous = false;
  let problem: 'denied' | 'failed' | undefined;
  recognition.onresult = ({ results }) => {
    const all = Array.from(results);
    input.onText(all.map((r) => r[0].transcript).join(' '), all.at(-1)?.isFinal ?? false);
  };
  recognition.onerror = ({ error }) => {
    if (error === 'not-allowed' || error === 'service-not-allowed') problem = 'denied';
    else if (error !== 'no-speech' && error !== 'aborted') problem = 'failed';
  };
  recognition.onend = () => input.onDone(problem);
  try {
    recognition.start();
  } catch {
    input.onDone('failed');
  }
  return () => recognition.abort();
}

/** How loud a call is. A telephone is never quite silent, whatever the media volume says. */
export const lineVolume = (loud: boolean): number =>
  Math.max(0.3, Math.min(1, os.get().volume * (loud ? 1.6 : 1)));

/** Whoever has this number, as a voice. `key` is 'actor:<id>', 'as:<id>:<name>' or a number. */
export function voiceOfKey(key: string): Speaker {
  // Somebody of an office sounds the same on the voicemail as in the call.
  if (key.startsWith('as:')) return agentSpeaker(key.slice(3), key.split(':').pop());
  const actor = key.startsWith('actor:') ? getActor(key.slice(6)) : undefined;
  return actor ? speakerOf(actor) : agentSpeaker(key);
}

/** Reads a text aloud in the voice of `key`. Call it from a tap. Returns how to stop it. */
export function speak(text: string, key: string, onEnd: () => void): () => void {
  unlockVoices();
  const spoken = say({ text, who: voiceOfKey(key), volume: lineVolume(true), onEnd });
  return () => void spoken.stop();
}
