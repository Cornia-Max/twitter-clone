import { bus } from '@/kernel/bus';
import { clock, MINUTE } from '@/kernel/clock';
import { skipping } from '@/kernel/time';
import { os } from '../api';

let context: AudioContext | undefined;

/** Browsers allow sound only after the player has touched the page. */
function unlock(): void {
  try {
    context ??= new AudioContext();
    void context.resume();
  } catch {
    // No audio device: the phone is simply silent.
  }
}

function tone(at: number, hz: number, length: number, loudness: number): void {
  if (!context) return;
  const oscillator = context.createOscillator();
  const overtone = context.createOscillator();
  const gain = context.createGain();
  const shimmer = context.createGain();
  oscillator.frequency.value = hz;
  overtone.frequency.value = hz * 2.01;
  overtone.type = 'triangle';
  shimmer.gain.value = 0.18;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(loudness, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  oscillator.connect(gain);
  overtone.connect(shimmer).connect(gain);
  gain.connect(context.destination);
  for (const source of [oscillator, overtone]) {
    source.start(at);
    source.stop(at + length + 0.05);
  }
}

const SOUNDS = {
  notification: [
    [0, 783.99, 0.5],
    [0.11, 1174.66, 0.75]
  ],
  lock: [[0, 196, 0.12]],
  unlock: [[0, 294, 0.12]],
  volume: [[0, 880, 0.12]]
} as const;

/** Short system sounds at the phone's volume. */
export function playSound(name: keyof typeof SOUNDS): void {
  const { volume } = os.get();
  if (!context || context.state !== 'running' || volume <= 0) return;
  for (const [delay, hz, length] of SOUNDS[name])
    tone(context.currentTime + 0.01 + delay, hz, length, 0.16 * volume ** 1.6);
}

/** True while a notification may interrupt: not muted, not Do Not Disturb, and not old news after an absence. */
export const mayInterrupt = (n: { appId: string; at: number; silent?: boolean }): boolean =>
  !skipping() &&
  !n.silent &&
  !os.get().quick.dnd &&
  !os.get().muted.includes(n.appId) &&
  clock.now() - n.at < MINUTE;

export function startSounds(): () => void {
  let last = 0;
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
  const off = bus.on('notification', (n) => {
    if (!mayInterrupt(n) || performance.now() - last < 1500) return;
    last = performance.now();
    playSound('notification');
  });
  return () => {
    off();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
}
