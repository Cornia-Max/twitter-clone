import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { rememberPlace } from '../photos/library';
import { exifDate, writeExif } from '../photos/exif';
import { standing } from '../shared/places';
import type { Ms } from '@/contracts/common';

export type Ratio = '4:3' | '16:9' | '1:1';
export const RATIOS: Record<Ratio, number> = { '4:3': 3 / 4, '16:9': 9 / 16, '1:1': 1 };

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The part of a video frame that the viewfinder shows: its middle, cut to `aspect` (width / height) and zoomed in. */
export function frameBox(width: number, height: number, aspect: number, zoom: number): Box {
  const fit = Math.min(width, height * aspect);
  const w = fit / Math.max(1, zoom);
  const h = w / aspect;
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
}

export const megapixels = ({ width, height }: Pick<Box, 'width' | 'height'>): string => {
  const mp = (width * height) / 1e6;
  return `${mp >= 9.5 ? Math.round(mp) : Math.round(mp * 10) / 10} MP`;
};

/** Pixel phones name files after the moment to the millisecond. */
export function fileName(at: Ms, extension: string, suffix = ''): string {
  const time = exifDate(at).replace(/:/g, '').replace(' ', '_');
  return `PXL_${time}${String(Math.floor(at) % 1000).padStart(3, '0')}${suffix}.${extension}`;
}

/** Adds up frames of the same size. The mean of many has far less noise than one, and turns movement into a trail. */
export class Stack {
  private sum: Float32Array;
  frames = 0;
  constructor(readonly length: number) {
    this.sum = new Float32Array(length);
  }
  add(data: ArrayLike<number>): void {
    for (let i = 0; i < this.length; i++) this.sum[i] += data[i];
    this.frames++;
  }
  /** Gain that brings a dark picture to an ordinary brightness; never makes a bright one brighter. */
  gain(target = 96, most = 4): number {
    let total = 0;
    for (let i = 0; i < this.length; i += 4) total += this.sum[i] + this.sum[i + 1] + this.sum[i + 2];
    const mean = total / ((this.length / 4) * 3 * Math.max(1, this.frames));
    return mean <= 0 ? most : Math.min(most, Math.max(1, target / mean));
  }
  /** Writes the picture into `out`. `gain` lifts the shadows with a soft shoulder, so that lamps do not burn out. */
  result(out: Uint8ClampedArray, gain = 1): void {
    for (let i = 0; i < this.length; i++) {
      if (i % 4 === 3) {
        out[i] = 255;
        continue;
      }
      const v = this.sum[i] / Math.max(1, this.frames) / 255;
      out[i] = 255 * (gain === 1 ? v : (v * gain) / (1 + v * (gain - 1)));
    }
  }
}

const FOLDER = '/DCIM/Camera';

export async function savePhoto(jpeg: Blob, location: boolean, suffix = ''): Promise<string> {
  const at = clock.now();
  const place = location ? standing() : null;
  const path = `${FOLDER}/${fileName(at, 'jpg', suffix)}`;
  const data = writeExif(new Uint8Array(await jpeg.arrayBuffer()), {
    takenAt: at,
    make: 'Google',
    model: 'Pixel 10 Pro',
    ...(place && { lat: place.lat, lon: place.lon })
  });
  await vfs.write('phone', path, data);
  if (place) rememberPlace(place.lat, place.lon, place.name);
  return path;
}

export async function saveVideo(video: Blob, startedAt: Ms): Promise<string> {
  const path = `${FOLDER}/${fileName(startedAt, video.type.includes('mp4') ? 'mp4' : 'webm')}`;
  await vfs.write('phone', path, new Uint8Array(await video.arrayBuffer()));
  return path;
}

export type Trouble = 'refused' | 'missing' | 'busy' | 'unsupported';
export function troubleOf(error: unknown): Trouble {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'refused';
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'missing';
  return 'unsupported';
}

/** Asks the browser for a camera. The browser shows its own question the first time. */
export async function openLens(facing: 'user' | 'environment'): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no camera access here.');
  return navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 4096 }, height: { ideal: 3072 } }
  });
}

export const recordingType = (): string | undefined =>
  typeof MediaRecorder === 'undefined'
    ? undefined
    : [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm'
      ].find((type) => MediaRecorder.isTypeSupported(type));
