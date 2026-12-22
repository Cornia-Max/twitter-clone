/** Shared vocabulary. Every module speaks these types. */

export type Id = string;
/** Epoch milliseconds. World time IS real time. */
export type Ms = number;
/** Integer US cents. Money is never a float. */
export type Cents = number;

/**
 * Where a piece of content came from. This is load-bearing: the UI must always let the player tell these apart.
 * - `mirrored`   copied unaltered from the real platform (has a `sourceUrl`)
 * - `simulated`  written by Claude in the voice of a REAL public figure/organisation -> must render the SIM mark
 * - `fictional`  written by Claude for a persona that does not exist in reality
 * - `player`     made by the human playing
 * - `system`     emitted by the simulated platforms themselves (receipts, alerts...)
 */
export type Provenance = 'player' | 'mirrored' | 'simulated' | 'fictional' | 'system';

export interface GeoPlace {
  lat: number;
  lon: number;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  timezone: string;
}

export interface MediaItem {
  id: Id;
  kind: 'image' | 'video' | 'gif' | 'svg' | 'audio' | 'file';
  /** https:, data: or blob: URL. For player files prefer `vfs:<volume>:<path>` and render through <VfsMedia>. */
  url: string;
  width?: number;
  height?: number;
  alt?: string;
  posterUrl?: string;
  durationMs?: number;
  name?: string;
  sizeBytes?: number;
  provenance: Provenance;
}

export type Unsubscribe = () => void;

/** 0..100 skill vector. Used for the player's models, rivals' models and leaderboards alike. */
export interface Capability {
  reasoning: number;
  coding: number;
  math: number;
  knowledge: number;
  writing: number;
  chat: number;
  safety: number;
  multilingual: number;
}
export type CapabilityKey = keyof Capability;
