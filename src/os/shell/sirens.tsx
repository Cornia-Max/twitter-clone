import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { useReducedMotion } from 'framer-motion';
import { clock, SECOND, useNow } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { skipping } from '@/kernel/time';
import { criminalLaw } from '@/world/criminal-law';
import { sirenSettings } from '@/world/sirens';
import { os } from '../api';
import css from './sirens.module.css';
import type {} from '@/contracts/emergency';
import type {} from '@/contracts/justice';
import type { SirenSound } from '@/world/criminal-law';

/** How far away a siren can be heard, in time on the road. */
const HEARD = 100 * SECOND;
/** The lights stay on for a while after the doors have opened. */
const PARKED = 100 * SECOND;

interface Near {
  /** 0 at the end of the town, 1 in front of the house. */
  near: number;
  parked: boolean;
}

function nearest(now: number): Near | null {
  const place = tryService('outside')?.whereabouts().place;
  const units = (tryService('emergency')?.units() ?? []).filter(
    ({ siren, to }) => siren && place && Math.hypot(to.lat - place.lat, to.lon - place.lon) < 0.004
  );
  const car = tryService('justice')?.car?.();
  const arrivals = [...units.map(({ arrivesAt }) => arrivesAt), ...(car ? [car.arrivesAt] : [])];
  let best: Near | null = null;
  for (const at of arrivals) {
    const left = at - now;
    if (left > HEARD || left < -PARKED) continue;
    const near = left > 0 ? clamp(1 - left / HEARD, 0, 1) : 1;
    if (!best || near > best.near) best = { near, parked: left <= 0 };
  }
  return best;
}

/** One vehicle, made of two oscillators: it rises and falls as that country's does, and is muffled by the walls. */
class Siren {
  private readonly context = new AudioContext();
  private readonly gain = this.context.createGain();
  private readonly walls = this.context.createBiquadFilter();
  private readonly voices = [this.context.createOscillator(), this.context.createOscillator()];
  private timer: ReturnType<typeof setInterval>;
  private at = 0;

  constructor(private readonly sound: SirenSound) {
    this.gain.gain.value = 0;
    this.walls.type = 'lowpass';
    this.walls.frequency.value = 500;
    this.voices[0].type = 'sawtooth';
    this.voices[1].type = 'triangle';
    this.voices[1].detune.value = 7;
    for (const voice of this.voices) {
      voice.connect(this.walls);
      voice.start();
    }
    this.walls.connect(this.gain).connect(this.context.destination);
    this.at = this.context.currentTime;
    this.write();
    this.timer = setInterval(() => this.write(), 1000);
    void this.context.resume();
  }

  /** The melody, written a few seconds ahead so that a busy phone does not make it stumble. */
  private write(): void {
    const until = this.context.currentTime + 4;
    while (this.at < until) {
      for (const { frequency } of this.voices) {
        if (this.sound === 'two_tone') {
          frequency.setValueAtTime(435, this.at);
          frequency.setValueAtTime(580, this.at + 0.7);
        } else {
          const [low, high] = this.sound === 'slow_wail' ? [430, 870] : [560, 1250];
          const half = this.sound === 'slow_wail' ? 4 : 2.2;
          frequency.setValueAtTime(low, this.at);
          frequency.linearRampToValueAtTime(high, this.at + half * 0.55);
          frequency.linearRampToValueAtTime(low, this.at + half * 2);
        }
      }
      this.at += this.sound === 'two_tone' ? 1.4 : this.sound === 'slow_wail' ? 8 : 4.4;
    }
  }

  set(near: number, volume: number): void {
    const now = this.context.currentTime;
    this.gain.gain.setTargetAtTime(0.11 * near ** 2.2 * volume ** 1.4, now, 0.6);
    this.walls.frequency.setTargetAtTime(350 + near ** 2 * 1900, now, 0.6);
  }

  stop(): void {
    clearInterval(this.timer);
    this.gain.gain.setTargetAtTime(0, this.context.currentTime, 0.35);
    setTimeout(() => void this.context.close().catch(() => undefined), 1500);
  }
}

function useSiren(near: Near | null, volume: number): void {
  const siren = useRef<Siren | null>(null);
  // In front of the house they switch it off; the lights stay.
  const wanted = !!near && !near.parked && volume > 0;
  useEffect(() => {
    if (!wanted || typeof AudioContext === 'undefined') return;
    let made: Siren;
    try {
      made = new Siren(criminalLaw().siren);
    } catch {
      return; // No audio device: the light says it all.
    }
    siren.current = made;
    return () => {
      made.stop();
      siren.current = null;
    };
  }, [wanted]);
  useEffect(() => {
    if (near) siren.current?.set(near.near, volume);
  }, [near, volume]);
}

/** Blue light runs along the edges of the screen while somebody comes with a siren, slowly enough for everybody. */
export function Sirens(): React.JSX.Element | null {
  useNow(SECOND);
  const still = useReducedMotion();
  const { lights, sound } = sirenSettings.use();
  const { volume, dnd } = os.use((s) => ({ volume: s.volume, dnd: s.quick.dnd }));
  const near = skipping() ? null : nearest(clock.now());
  useSiren(near, sound && !dnd ? volume : 0);
  if (!near || !lights) return null;
  const [left, right] = criminalLaw().lights;
  // In front of the house it is only a glow behind what one has to read.
  const strength = near.parked ? 0.34 : 0.25 + near.near * 0.4;
  return (
    <div aria-hidden data-sirens className='pointer-events-none absolute inset-0 z-50 overflow-hidden'>
      {[left, right].map((color, i) => (
        <span
          key={i}
          className={still ? 'absolute inset-0' : cn('absolute inset-0', css.sweep)}
          style={{
            opacity: still ? strength * 0.4 : undefined,
            animationDelay: `${i * -0.65}s`,
            ['--siren' as string]: strength,
            background: `linear-gradient(${i ? 270 : 90}deg, ${color} 0%, transparent 34%), radial-gradient(130% 60% at ${i ? '100%' : '0%'} 0%, ${color} 0%, transparent 60%)`
          }}
        />
      ))}
    </div>
  );
}
