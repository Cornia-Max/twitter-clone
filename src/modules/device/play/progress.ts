import type { Ms } from '@/contracts/common';

/** A download in the store. Everything on screen is worked out from these few facts and the clock. */
export interface Download {
  appId: string;
  bytes: number;
  /** Bytes per second. */
  speed: number;
  /** When the current stretch began; null while it waits its turn or for the network. */
  since: Ms | null;
  /** Bytes that were there before the current stretch. */
  had: number;
  queuedAt: Ms;
  update: boolean;
}

/** Unpacking and optimising: a moment plus what flash storage of a phone manages. */
export const setupMs = (bytes: number): Ms => 1200 + (bytes / 60e6) * 1000;

export const downloadMs = ({ bytes, had, speed }: Download): Ms => (Math.max(0, bytes - had) / speed) * 1000;
export const readyAt = (d: Download): Ms | null =>
  d.since === null ? null : d.since + downloadMs(d) + setupMs(d.bytes);

export interface Progress {
  phase: 'waiting' | 'downloading' | 'installing' | 'done';
  /** 0..1 of the download. */
  share: number;
  got: number;
  leftMs: Ms;
}

export function progressOf(d: Download, now: Ms): Progress {
  if (d.since === null)
    return { phase: 'waiting', share: d.had / d.bytes, got: d.had, leftMs: downloadMs(d) + setupMs(d.bytes) };
  const got = Math.min(d.bytes, d.had + (Math.max(0, now - d.since) / 1000) * d.speed);
  const leftMs = Math.max(0, readyAt(d)! - now);
  const loaded = now - d.since >= downloadMs(d);
  return {
    phase: !leftMs ? 'done' : loaded ? 'installing' : 'downloading',
    share: loaded ? 1 : got / d.bytes,
    got: loaded ? d.bytes : got,
    leftMs
  };
}

/** Stops the clock and keeps what has arrived. A finished download is not loaded twice. */
export const paused = (d: Download, now: Ms): Download => ({
  ...d,
  had: progressOf(d, now).got,
  since: null
});
export const resumed = (d: Download, now: Ms, speed = d.speed): Download => ({ ...d, since: now, speed });

/**
 * What this browser says about its connection, in bytes per second. Chrome reports at most 10 Mbit/s whatever the line
 * can do, so its top answer is read as an ordinary home connection of 100 Mbit/s.
 */
export function lineSpeed(downlinkMbps: number | undefined): number {
  const mbps = !downlinkMbps || downlinkMbps >= 10 ? 100 : Math.max(1, downlinkMbps);
  return (mbps * 1e6) / 8;
}
