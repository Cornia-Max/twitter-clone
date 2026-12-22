import { createSlice } from '@/kernel/slice';
import { clamp } from '@/kernel/rng';
import { spokenLanguage } from './settings';
import { languageOf } from './language';
import { soundOf } from './voices';
import type { Ms } from '@/contracts/common';
import type { Speaker } from './who';

/**
 * Everything that is said aloud in this world goes through here, one sentence after the other. Browsers differ in what
 * they do wrong: some have no voices, some never report that they are done, iPhones stay silent until the player has
 * tapped, Chrome gives up on long texts. Whoever calls `say` need not care: it always starts and always ends.
 */
export interface Saying {
  text: string;
  who: Speaker;
  /** 0..1 */
  volume?: number;
  /** Text only: it takes its time, but nobody hears it. */
  silent?: boolean;
  onStart?: () => void;
  /** How many characters have been heard so far. */
  onProgress?: (chars: number) => void;
  onEnd?: () => void;
}
export interface Spoken {
  /** Ends it at once, without `onEnd`. Returns how many characters had been heard. */
  stop: () => number;
}

export const mouthState = createSlice(
  'voice_mouth',
  () => ({
    /** Somebody can be heard right now. */
    speaking: false,
    /** The browser wants a tap before it makes a sound. */
    blocked: false
  }),
  { persist: false }
);

const synth = (): SpeechSynthesis | undefined =>
  typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined'
    ? undefined
    : speechSynthesis;
export const canSpeak = (): boolean => !!synth();

/* ----------------------------------------------------- the voices -------------------------------------------------- */

let voices: SpeechSynthesisVoice[] = [];
function refresh(): void {
  const now = synth()?.getVoices() ?? [];
  if (now.length) voices = now;
}
/** They arrive late, and in Chrome only after somebody has asked for them. */
export function loadVoices(): void {
  refresh();
  const s = synth();
  if (s && !s.onvoiceschanged) s.onvoiceschanged = refresh;
}
if (typeof window !== 'undefined') loadVoices();

/** Those who are in a room together, so that no two of them sound the same. */
let room = new Map<string, string>();
export function enterRoom(people: Speaker[] = [], stay = false): void {
  const before = stay ? room : new Map<string, string>();
  room = new Map(people.flatMap(({ seed }) => (before.has(seed) ? [[seed, before.get(seed)!]] : [])));
  for (const who of people) {
    if (room.has(who.seed)) continue;
    const { voice } = soundOf(who, voices, { taken: [...room.values()] });
    if (voice) room.set(who.seed, voice.voiceURI);
  }
}

/* ------------------------------------------------------ timing ---------------------------------------------------- */

/** How long it takes to say something: about 165 words a minute. */
export const speakingTime = (text: string): Ms =>
  Math.max(700, text.trim().split(/\s+/).length * 345 + (text.match(/[.!?,;:]/g)?.length ?? 0) * 140);

/** Voices are quicker or slower than that. Learned from what they have said, so that an interruption cuts the right word. */
const tempo = new Map<string, number>();
const tempoOf = (key: string): number => tempo.get(key) ?? 1;

/* ------------------------------------------------------ speaking -------------------------------------------------- */

interface Job extends Saying {
  begun?: number;
  heard: number;
  over: boolean;
  air?: (typeof air)[number];
  utterance?: SpeechSynthesisUtterance;
  timers: ReturnType<typeof setTimeout>[];
}
const queue: Job[] = [];
let current: Job | undefined;
/** What was audible lately, and how much of it: the microphone may hear it again. */
let air: { text: string; chars: number; until: number }[] = [];
/** A voice that never began. After two of them in a row nobody waits for a third. */
let mute = 0;

export const isSpeaking = (): boolean => !!current;
/** Somebody has more to say than what is written yet. */
let floor = false;
/** While it is held, the gap between two sentences is no invitation to answer. */
export function holdFloor(on: boolean): void {
  floor = on;
  if (!on && !current) next();
}
/** What has been audible since `from`, up to this word, for whoever has to tell it from the player's own words. */
export function heardSince(from: number): { said: string; quiet: Ms } {
  const mine = air.filter(({ until, chars }) => until >= from && chars > 0);
  const last = mine.at(-1);
  return {
    said: mine.map(({ text, chars }) => text.slice(0, chars)).join(' '),
    quiet: !last || last.until === Infinity ? 0 : Date.now() - last.until
  };
}

export function say(saying: Saying): Spoken {
  const job: Job = { ...saying, text: saying.text.trim(), heard: 0, over: false, timers: [] };
  queue.push(job);
  if (!current) next();
  return {
    stop: () => {
      const heard = job.heard;
      const wasOn = current === job;
      drop(job);
      if (wasOn) {
        silence();
        next();
      }
      return heard;
    }
  };
}

/** Nobody says another word. */
export function hush(): void {
  for (const job of queue.splice(0)) finish(job);
  if (current) drop(current);
  floor = false;
  silence();
  mouthState.set((s) => void (s.speaking = false));
}

function finish(job: Job): void {
  job.over = true;
  if (job.air) job.air.until = Date.now();
  for (const timer of job.timers) clearTimeout(timer);
}
function drop(job: Job): void {
  finish(job);
  const at = queue.indexOf(job);
  if (at >= 0) queue.splice(at, 1);
  if (current === job) current = undefined;
}
let cancelledAt = 0;
function silence(): void {
  const s = synth();
  if (!s || !(s.speaking || s.pending)) return;
  cancelledAt = Date.now();
  s.cancel();
}

/** How many characters of it have been heard by now. */
function progress(job: Job, chars: number): void {
  job.heard = chars;
  if (job.air) job.air.chars = chars;
  job.onProgress?.(chars);
}

function next(): void {
  const job = queue.shift();
  if (!job) {
    if (!floor && mouthState.get().speaking) mouthState.set((s) => void (s.speaking = false));
    return;
  }
  current = job;
  if (!mouthState.get().speaking) mouthState.set((s) => void (s.speaking = true));
  const s = synth();
  if (!job.text || job.silent || !s || mute > 1) return pretend(job);
  // Chrome swallows what is said in the same breath as a cancel.
  const wait = Math.max(0, 60 - (Date.now() - cancelledAt));
  if (wait) job.timers.push(setTimeout(() => !job.over && aloud(job, s), wait));
  else aloud(job, s);
}

function done(job: Job): void {
  if (job.over) return;
  progress(job, job.text.length);
  finish(job);
  if (current === job) current = undefined;
  // The next sentence goes out before anybody learns that this one has ended, so that there is no gap between them.
  const more = queue.length > 0;
  if (more) next();
  job.onEnd?.();
  if (!more && !current) next();
}

/** Shows how far it has got, by the clock. Voices that report every word correct it. */
function follow(job: Job, ms: Ms): void {
  const tick = (): void => {
    if (job.over || job.begun === undefined) return;
    const share = clamp((Date.now() - job.begun) / ms, 0, 1);
    const chars = Math.floor(share * job.text.length);
    if (chars > job.heard) progress(job, chars);
    job.timers.push(setTimeout(tick, 90));
  };
  tick();
}

function begin(job: Job): void {
  if (job.over || job.begun !== undefined) return;
  job.begun = Date.now();
  job.onStart?.();
}

/** Without a voice it still takes as long as saying it would. */
function pretend(job: Job): void {
  begin(job);
  const ms = job.text ? speakingTime(job.text) : 0;
  follow(job, ms);
  job.timers.push(setTimeout(() => done(job), ms));
}

function aloud(job: Job, s: SpeechSynthesis): void {
  if (!voices.length) refresh();
  const language = languageOf(job.text, spokenLanguage().split('-')[0].toLowerCase());
  const own = room.get(job.who.seed);
  const mine = voices.filter((v) => v.voiceURI === own && v.lang.toLowerCase().startsWith(language));
  const sound = soundOf(job.who, mine.length ? mine : voices, {
    language: voices.some(({ lang }) => lang.toLowerCase().startsWith(language)) ? language : 'en'
  });
  const words = new SpeechSynthesisUtterance(job.text);
  // Safari forgets an utterance that nobody holds on to, and with it that it has ended.
  job.utterance = words;
  if (sound.voice) {
    words.voice = sound.voice;
    words.lang = sound.voice.lang;
  } else
    words.lang = language !== 'en' ? language : (job.who.accents[0]?.replace(/-SCOTLAND$/, '-GB') ?? 'en-US');
  words.pitch = sound.pitch;
  words.rate = sound.rate;
  words.volume = clamp(job.volume ?? 1, 0.05, 1);
  const key = words.voice?.voiceURI ?? '';
  const expected = (speakingTime(job.text) * tempoOf(key)) / sound.rate;

  const started = (): void => {
    if (job.over || job.begun !== undefined) return;
    mute = 0;
    if (mouthState.get().blocked) mouthState.set((state) => void (state.blocked = false));
    job.air = { text: job.text, chars: 0, until: Infinity };
    air = [...air.slice(-30), job.air];
    begin(job);
    follow(job, expected);
    // Some never say that they are done.
    job.timers.push(
      setTimeout(
        () => {
          if (job.over) return;
          silence();
          done(job);
        },
        expected * 1.9 + 2500
      )
    );
  };
  words.onstart = started;
  words.onboundary = ({ charIndex, name }) => {
    if (job.over || (name && name !== 'word')) return;
    started();
    const end = job.text.slice(charIndex).search(/\s/);
    const chars = end < 0 ? job.text.length : charIndex + end;
    if (chars > job.heard) progress(job, chars);
  };
  words.onend = () => {
    if (job.begun !== undefined && job.text.length > 25) {
      const took = (Date.now() - job.begun) * sound.rate;
      tempo.set(key, clamp(tempoOf(key) * 0.5 + (took / speakingTime(job.text)) * 0.5, 0.4, 2.2));
    }
    done(job);
  };
  words.onerror = ({ error }) => {
    if (job.over) return;
    // Nothing was heard: the words are shown at the pace of speech instead.
    if (error === 'not-allowed') mouthState.set((state) => void (state.blocked = true));
    else mute++;
    if (job.begun === undefined) pretend(job);
    else done(job);
  };
  s.resume();
  s.speak(words);
  job.timers.push(
    setTimeout(() => {
      if (job.over || job.begun !== undefined) return;
      mute++;
      // An iPhone says nothing at all before the first tap.
      if (!unlocked) mouthState.set((state) => void (state.blocked = true));
      finishQuietly(words);
      silence();
      pretend(job);
    }, 3500)
  );
}
function finishQuietly(words: SpeechSynthesisUtterance): void {
  words.onstart = words.onend = words.onerror = words.onboundary = null;
}

let unlocked = false;
/**
 * Call it from a tap, as early as the one that starts or takes a call: from then on the browser lets others speak
 * without one.
 */
export function unlockVoices(): void {
  const s = synth();
  if (!s) return;
  loadVoices();
  mute = 0;
  if (mouthState.get().blocked) mouthState.set((state) => void (state.blocked = false));
  if (unlocked && !/iP(hone|ad|od)/.test(navigator.userAgent)) return;
  unlocked = true;
  if (s.speaking) return;
  const breath = new SpeechSynthesisUtterance(' ');
  breath.volume = 0;
  s.speak(breath);
}
