import { say, speakingTime } from '@/world/voice';
import type { Saying } from '@/world/voice';

/*
 * What is said on a line that Autopilot has. Nobody has to hear it, and still every sentence takes its time, so that the
 * player can follow it, step in, or switch the sound on in the middle of a word. The one mouth of the phone is left alone
 * as long as the sound is off: whoever is being listened to somewhere else goes on.
 */

interface Job extends Saying {
  heard: number;
  begun?: boolean;
}
const jobs: Job[] = [];
let audible = false;
let stopIt: (() => void) | undefined;

function next(): void {
  const job = jobs[0];
  if (!job) return;
  const rest = job.text.slice(job.heard);
  const from = job.heard;
  const start = (): void => {
    if (job.begun) return;
    job.begun = true;
    job.onStart?.();
  };
  const progress = (chars: number): void => {
    job.heard = Math.min(job.text.length, from + chars);
    job.onProgress?.(job.heard);
  };
  const done = (): void => {
    if (jobs[0] !== job) return;
    stopIt = undefined;
    progress(rest.length);
    jobs.shift();
    next();
    job.onEnd?.();
  };
  if (audible) {
    const spoken = say({ ...job, text: rest, onStart: start, onProgress: progress, onEnd: done });
    stopIt = () => void spoken.stop();
    return;
  }
  start();
  const began = Date.now();
  const ms = speakingTime(rest);
  const timer = setInterval(() => {
    const share = Math.min(1, (Date.now() - began) / ms);
    progress(Math.floor(share * rest.length));
    if (share < 1) return;
    clearInterval(timer);
    done();
  }, 120);
  stopIt = () => clearInterval(timer);
}

export function sayQuietly(saying: Saying): void {
  jobs.push({ ...saying, text: saying.text.trim(), heard: 0 });
  if (jobs.length === 1) next();
}

/** With or without sound, from the next word on. */
export function soundOn(on: boolean): void {
  if (audible === on) return;
  audible = on;
  if (!jobs.length) return;
  stopIt?.();
  stopIt = undefined;
  const [job] = jobs;
  // Nobody begins again in the middle of a word.
  const word = job.text.lastIndexOf(' ', job.heard);
  job.heard = word > 0 ? word + 1 : 0;
  next();
}

export function sayNoMore(): void {
  jobs.length = 0;
  stopIt?.();
  stopIt = undefined;
}
