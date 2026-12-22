import type { TermuxConfig } from '../engine/config';

let audio: AudioContext | undefined;

export function ring(kind: TermuxConfig['bell']): void {
  if (kind === 'vibrate') return void navigator.vibrate?.(50);
  if (kind === 'ignore') return;
  audio ??= new AudioContext();
  const tone = audio.createOscillator();
  const gain = audio.createGain();
  const at = audio.currentTime;
  tone.frequency.value = 880;
  gain.gain.setValueAtTime(0.12, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + 0.18);
  tone.connect(gain).connect(audio.destination);
  tone.start(at);
  tone.stop(at + 0.2);
}
