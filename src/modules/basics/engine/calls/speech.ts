import { hash } from '@/kernel/rng';
import { os } from '@/os/api';

/** What the browser can do with voices. Both sides are optional; a call works without either. */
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

const recognitionClass = (): RecognitionClass | undefined =>
  typeof window === 'undefined'
    ? undefined
    : ((window as unknown as Record<string, RecognitionClass | undefined>).SpeechRecognition ??
      (window as unknown as Record<string, RecognitionClass | undefined>).webkitSpeechRecognition);

export const canListen = (): boolean => !!recognitionClass();
export const canSpeak = (): boolean => typeof speechSynthesis !== 'undefined';

/** Listens to one utterance. `onText` gets what was understood so far, `onDone` the end of it. */
export function listen(input: {
  onText: (text: string, final: boolean) => void;
  onDone: (problem?: 'denied' | 'failed') => void;
}): () => void {
  const Class = recognitionClass();
  if (!Class) {
    input.onDone('failed');
    return () => undefined;
  }
  const recognition = new Class();
  recognition.lang = navigator.language || 'en-US';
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

/** How long it takes to say something: about 165 words a minute. */
export const speakingTime = (text: string): number =>
  Math.max(900, text.trim().split(/\s+/).length * 365 + (text.match(/[.!?,;:]/g)?.length ?? 0) * 140);

/** Reads a line aloud in a voice that belongs to `seed`. Returns how to stop it. */
export function speak(text: string, seed: string, onEnd: () => void): () => void {
  let over = false;
  const end = (): void => {
    if (over) return;
    over = true;
    clearTimeout(guard);
    onEnd();
  };
  // Some browsers have no voices and never say that they are done.
  const guard = setTimeout(end, speakingTime(text) * 1.8 + 1500);
  const utterance = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices().filter(({ lang }) => lang.startsWith('en'));
  if (voices.length) utterance.voice = voices[hash(`voice:${seed}`) % voices.length];
  utterance.pitch = 0.85 + (hash(`pitch:${seed}`) % 30) / 100;
  utterance.rate = 1.02;
  utterance.volume = Math.min(1, os.get().volume + 0.15);
  utterance.onend = end;
  utterance.onerror = end;
  speechSynthesis.cancel();
  speechSynthesis.speak(utterance);
  return () => {
    over = true;
    clearTimeout(guard);
    speechSynthesis.cancel();
  };
}
