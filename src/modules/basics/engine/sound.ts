import { os } from '@/os/api';

let context: AudioContext | undefined;

/** Null without an audio device, or before the browser allows sound. */
function audio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  try {
    context ??= new AudioContext();
    // Besides 'suspended' an iPhone knows 'interrupted', after the screen was off.
    if (context.state !== 'running') void context.resume().catch(() => undefined);
    return context;
  } catch {
    return null;
  }
}

/** [seconds from the start, frequency or frequencies, length in seconds] */
type Note = [number, number | number[], number];
interface Sound {
  notes: Note[];
  /** Seconds until it starts again. */
  every: number;
  wave?: OscillatorType;
  /** Rings out like a bell instead of stopping like a tone. */
  bell?: boolean;
  loudness?: number;
  /** Comes down the telephone line, which carries nothing below 300 Hz and nothing above 3400. */
  line?: boolean;
}

/** Call it from a tap, and sounds may start later without one. */
export const wakeSound = (): void => void audio();

/** What is left of a sound at the other end of a telephone line. */
function narrow(ctx: AudioContext, into: AudioNode): AudioNode {
  const low = ctx.createBiquadFilter();
  low.type = 'highpass';
  low.frequency.value = 300;
  const high = ctx.createBiquadFilter();
  high.type = 'lowpass';
  high.frequency.value = 3400;
  low.connect(high).connect(into);
  return low;
}

/** An open line is never quite silent. One hears that somebody is there before they say a word. */
export function openLine(gainOf: () => number = volume): () => void {
  const ctx = audio();
  if (!ctx) return () => undefined;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  let drift = 0;
  for (let i = 0; i < samples.length; i++) {
    drift = drift * 0.97 + (Math.random() * 2 - 1) * 0.03;
    // The end runs into the beginning, so that the loop does not click.
    samples[i] = drift * Math.min(1, i / 2000, (samples.length - i) / 2000);
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  noise.loop = true;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, ctx.currentTime);
  out.gain.linearRampToValueAtTime(gainOf() * 0.09, ctx.currentTime + 0.05);
  noise.connect(narrow(ctx, out));
  out.connect(ctx.destination);
  noise.start();
  return () => {
    // A line goes dead at once.
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
    noise.stop(ctx.currentTime + 0.1);
  };
}

function play(sound: Sound, gainOf: () => number): () => void {
  const ctx = audio();
  if (!ctx) return () => undefined;
  const out = ctx.createGain();
  out.gain.value = gainOf() * (sound.loudness ?? 0.14);
  out.connect(sound.line ? narrow(ctx, ctx.destination) : ctx.destination);
  const start = ctx.currentTime + 0.03;
  for (const [at, pitch, length] of sound.notes)
    for (const hz of [pitch].flat()) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = sound.wave ?? 'sine';
      oscillator.frequency.value = hz;
      gain.gain.setValueAtTime(0, start + at);
      gain.gain.linearRampToValueAtTime(1, start + at + 0.012);
      if (sound.bell) gain.gain.exponentialRampToValueAtTime(0.0008, start + at + length);
      else {
        gain.gain.setValueAtTime(1, start + at + Math.max(0.013, length - 0.015));
        gain.gain.linearRampToValueAtTime(0, start + at + length);
      }
      oscillator.connect(gain).connect(out);
      oscillator.start(start + at);
      oscillator.stop(start + at + length + 0.05);
    }
  return () => {
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    setTimeout(() => out.disconnect(), 200);
  };
}

const volume = (): number => os.get().volume ** 1.6;

/** Repeats until the returned function is called. */
export function loop(sound: Sound, gainOf: () => number = volume): () => void {
  let stop = play(sound, gainOf);
  const timer = setInterval(() => (stop = play(sound, gainOf)), sound.every * 1000);
  return () => {
    clearInterval(timer);
    stop();
  };
}

const KEYS: Record<string, [number, number]> = Object.fromEntries(
  ['123', '456', '789', '*0#'].flatMap((row, y) =>
    [...row].map((key, x) => [key, [[697, 770, 852, 941][y], [1209, 1336, 1477][x]]])
  )
);
/** The two tones every telephone key has. */
export function dtmf(key: string): void {
  if (KEYS[key]) play({ notes: [[0, KEYS[key], 0.14]], every: 1, loudness: 0.07 }, volume);
}

export const LINE_SOUNDS = {
  /** North American ringback: two seconds on, four off. */
  ringback: { notes: [[0, [440, 480], 2]], every: 6, loudness: 0.05, line: true },
  busy: { notes: [[0, [480, 620], 0.5]], every: 1, loudness: 0.05, line: true },
  /** "The number you have dialed": three rising tones. */
  notInService: {
    notes: [
      [0, 985.2, 0.38],
      [0.4, 1428.5, 0.28],
      [0.7, 1776.7, 0.38]
    ],
    every: 3600,
    loudness: 0.05,
    line: true
  },
  beep: { notes: [[0, 1000, 0.4]], every: 3600, loudness: 0.06, line: true },
  ringtone: {
    notes: [
      [0, 659.26, 0.9],
      [0.18, 783.99, 0.9],
      [0.36, 987.77, 1.1],
      [0.72, 1318.5, 1.3],
      [1.26, 987.77, 0.9],
      [1.44, 1174.66, 1.3],
      [2.1, 783.99, 1.2]
    ],
    every: 3.6,
    bell: true,
    wave: 'triangle',
    loudness: 0.2
  },
  /** Somebody else rings while one is talking. */
  knock: { notes: [[0, 440, 0.3]], every: 4, loudness: 0.05, line: true },
  /** Sixteen seconds of waiting. */
  hold: {
    notes: (
      [
        [261.63, [329.63, 392, 493.88, 392]],
        [220, [261.63, 329.63, 392, 329.63]],
        [174.61, [220, 261.63, 329.63, 261.63]],
        [196, [246.94, 293.66, 349.23, 293.66]]
      ] as [number, number[]][]
    ).flatMap(([bass, melody], bar): Note[] => [
      [bar * 4, bass, 3.6],
      ...melody.flatMap((hz, i): Note[] => [
        [bar * 4 + i, hz, 1.6],
        [bar * 4 + i + 0.5, hz * 2, 0.9]
      ])
    ]),
    every: 16,
    bell: true,
    loudness: 0.09,
    line: true
  }
} satisfies Record<string, Sound>;

/** Android's alarm names, each with a melody of its own. */
export const ALARM_SOUNDS: Record<string, Sound> = {
  'Bright Morning': {
    notes: [
      [0, 523.25, 1.2],
      [0.25, 659.26, 1.2],
      [0.5, 783.99, 1.2],
      [0.75, 1046.5, 1.8],
      [1.5, 783.99, 1],
      [1.75, 1046.5, 1.8]
    ],
    every: 3.5,
    bell: true,
    loudness: 0.22
  },
  'Cuckoo Clock': {
    notes: [
      [0, 783.99, 0.22],
      [0.32, 622.25, 0.36],
      [1.1, 783.99, 0.22],
      [1.42, 622.25, 0.36]
    ],
    every: 2.4,
    wave: 'triangle',
    loudness: 0.2
  },
  'Early Twilight': {
    notes: [
      [0, 293.66, 2],
      [0.6, 440, 2],
      [1.2, 587.33, 2.4],
      [1.8, 739.99, 2.4]
    ],
    every: 4.4,
    bell: true,
    loudness: 0.24
  },
  Icicles: {
    notes: [0, 2, 4, 1, 3, 5].map((n, i): Note => [i * 0.17, 1318.5 * 2 ** (n / 6), 0.8]),
    every: 2,
    bell: true,
    loudness: 0.14
  },
  'Loose Change': {
    notes: [
      [0, 1567.98, 0.1],
      [0.13, 2093, 0.16],
      [0.5, 1567.98, 0.1],
      [0.63, 2093, 0.16]
    ],
    every: 1.4,
    wave: 'square',
    loudness: 0.05
  },
  'Rolling Fog': {
    notes: [
      [0, [220, 277.18], 2.8],
      [1.4, [246.94, 329.63], 2.8]
    ],
    every: 4,
    bell: true,
    loudness: 0.2
  },
  'Beep-beep': {
    notes: [0, 0.16, 0.32, 0.48].map((at): Note => [at, 2000, 0.09]),
    every: 1,
    wave: 'square',
    loudness: 0.06
  }
};
export const DEFAULT_ALARM = 'Bright Morning';
export const TIMER_SOUND: Sound = {
  notes: [
    [0, 880, 0.5],
    [0.2, 1108.73, 0.5],
    [0.4, 1318.5, 0.9]
  ],
  every: 1.6,
  bell: true,
  loudness: 0.22
};

/** An alarm that starts softly and is at full volume after half a minute. An alarm is never silent. */
export function startAlarm(name: string, gently: boolean): () => void {
  const since = performance.now();
  return loop(ALARM_SOUNDS[name] ?? ALARM_SOUNDS[DEFAULT_ALARM], () => {
    const rise = gently ? Math.min(1, 0.15 + (performance.now() - since) / 30_000) : 1;
    return Math.max(0.12, volume()) * rise;
  });
}

export const SLEEP_SOUNDS = ['Ocean waves', 'Rain', 'Brown noise', 'White noise'] as const;
export type SleepSound = (typeof SLEEP_SOUNDS)[number];

/** Filtered noise, for falling asleep. */
export function startSleepSound(name: SleepSound): () => void {
  const ctx = audio();
  if (!ctx) return () => undefined;
  const seconds = 6;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let brown = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    brown = (brown + 0.02 * white) / 1.02;
    data[i] = name === 'White noise' || name === 'Rain' ? white * 0.5 : brown * 3.5;
  }
  // The end flows into the beginning.
  const seam = ctx.sampleRate / 4;
  for (let i = 0; i < seam; i++) {
    const mix = i / seam;
    data[i] = data[i] * mix + data[data.length - seam + i] * (1 - mix);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.loopEnd = seconds - 0.25;
  const filter = ctx.createBiquadFilter();
  filter.type = name === 'Rain' ? 'highpass' : 'lowpass';
  filter.frequency.value = { 'Ocean waves': 700, Rain: 1400, 'Brown noise': 900, 'White noise': 9000 }[name];
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(0.25 * Math.max(0.1, volume()), ctx.currentTime + 1.5);
  source.connect(filter).connect(gain).connect(ctx.destination);
  let swell: OscillatorNode | undefined;
  if (name === 'Ocean waves') {
    swell = ctx.createOscillator();
    const depth = ctx.createGain();
    swell.frequency.value = 0.11;
    depth.gain.value = 0.12 * Math.max(0.1, volume());
    swell.connect(depth).connect(gain.gain);
    swell.start();
  }
  source.start();
  return () => {
    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
    source.stop(ctx.currentTime + 1.5);
    swell?.stop(ctx.currentTime + 1.5);
  };
}
