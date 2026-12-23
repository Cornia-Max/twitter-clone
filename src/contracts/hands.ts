import type { z } from 'zod';
import type { Sight } from '@/brain';
import type { Actor, TranscriptLine } from './actors';
import type { Id, Ms } from './common';

/*
 * People do things, they do not only talk about them. Whoever agrees to something that is done at a computer, or has an
 * idea of their own, sits down at theirs: a machine of this world with a shell, files and a browser, the keys the player
 * gave them, and the rights the services know about. Claude decides on every step, looks at what really came out, and goes
 * on from there. See "Hands" in docs/ARCHITECTURE.md.
 */

/** Where somebody talks with the player, so that the answer lands where the question was asked. */
export interface Place {
  /** 'discord' (channels, threads, direct messages), 'email', 'sms', 'x_dm', 'linkedin', 'hf', 'github'. */
  app: string;
  /** The module's own id for it: channel, mail thread, conversation, discussion. */
  ref: Id;
}

/** A file on somebody's own computer, ready to be attached to a message. */
export interface DeskFile {
  /** Absolute, on their machine. */
  path: string;
  name: string;
  mime: string;
  sizeBytes: number;
  /** `vfs:<volume>:<path>` */
  url: string;
  width?: number;
  height?: number;
  /** What a picture shows, for those who only read about it. */
  alt?: string;
}

/** One app in which people talk with the player. The module that owns it opens it with `openRoom`. */
export interface Room {
  app: string;
  /** They write there. False when it is not possible any more: blocked, deleted, no right to. */
  say(input: { actorId: Id; ref: Id; text: string; files: DeskFile[]; at: Ms }): boolean | Promise<boolean>;
  /** Whether they may attach files there. Left out: yes. */
  canAttach?(input: { actorId: Id; ref: Id }): boolean;
  /** Why this one file cannot go along there: too big, not a picture. Left out or null: it can. */
  refuses?(file: DeskFile): string | null;
  /** What was said there after `after`, oldest first: somebody at work notices "stop" and "one more thing". */
  heard(input: { actorId: Id; ref: Id; after: Ms }): TranscriptLine[];
  /** Files the player sent there after `after`: they land in the Downloads folder of whoever works for this chat. */
  files?(input: { actorId: Id; ref: Id; after: Ms }): { name: string; url: string }[];
  /** Where that is, for Claude: 'a direct message on Discord', '#help on the server "tiny labs", 40 members'. */
  where?(input: { actorId: Id; ref: Id }): string;
  /** Shows that they are writing, where the app shows that. */
  typing?(input: { actorId: Id; ref: Id; forMs: Ms }): void;
}

/** A token, password or private key that somebody got hold of. */
export interface Key {
  /** The secret itself. It goes into the environment of their machine, never to Claude. */
  secret: string;
  /** How it is written everywhere else: 'hf_…Qx9d'. */
  shown: string;
  /** 'write token "laptop" of alexr'. When it opens nothing: why, as the service would say it. */
  what: string;
  works: boolean;
  /** This world never gave it out. It may be a real one that the player pasted by mistake: it is not used for anything. */
  unknown?: boolean;
}

/** A service people can be let into. The module that owns it opens it with `openDoor`. */
export interface Door {
  /** 'huggingface', 'github', 'vercel', 'x', 'drive', 'discord', 'machines' ... */
  service: string;
  /**
   * Everything in a text that has the shape of a key for this service, also what opens nothing in this world: a real token
   * pasted by mistake must be recognised to be kept from Claude.
   */
  keysIn(text: string): Key[];
  /**
   * What this person may do there right now that not everybody may, a few words each: from the keys they hold and from what
   * the service itself knows (member of the organisation, collaborator, moderator, employee). Asked often, so cheap.
   */
  rights(actor: Actor, keys: Key[]): string[];
  /** Variables the keys set on their machine: { HF_TOKEN: 'hf_…' }. */
  env?(keys: Key[]): Record<string, string>;
  /** What git on their machine signs in with, per server: { 'huggingface.co': 'hf_…' }. */
  git?(keys: Key[]): Record<string, string>;
}

export interface Job {
  id: Id;
  actorId: Id;
  /** What they set out to do, in their own words. */
  goal: string;
  /** Where the player asked for it, or where they will tell about it. None: they keep it to themselves. */
  place?: Place;
  /** 'asking': they need an answer before they can go on. */
  status: 'working' | 'asking' | 'done' | 'gave_up';
  startedAt: Ms;
  doneAt?: Ms;
  /** What really changed or came out, one factual line each. This is what everybody remembers, not what they claim. */
  did: string[];
  /** What they opened, read and counted there without changing anything: 'hf download reed/songs songs.txt'. */
  looked?: string[];
  /** Files they handed over with their words. */
  brought?: DeskFile[];
  /** The last words they had for the player about it. */
  closing?: string;
  steps: number;
  /** They got up and go on then: 'at eight, when I am home'. */
  restsUntil?: Ms;
  /** What happened elsewhere in the meantime and matters for this. They read it at the next step. */
  news?: string[];
  /** Their own idea: comes last when the budget is short. */
  unasked?: boolean;
}

/** Somebody's own computer. */
export interface Desk {
  volume: string;
  /** Where they are in their terminal. */
  readonly cwd: string;
  /** They work in this folder now, below their home (null: in the home folder itself). It is made when it is not there. */
  workIn(folder: string | null): void;
  /** Runs a command line in their shell, like a person at a terminal. `output` holds both streams, uncut. */
  run(command: string, signal?: AbortSignal): Promise<{ output: string; code: number }>;
  /** Puts a file there, below their home unless the path is absolute. */
  save(path: string, data: string | Uint8Array, mime?: string): Promise<DeskFile>;
  file(path: string): Promise<DeskFile | null>;
  readText(path: string): Promise<string>;
  /** What stands in their terminal window: prompts, commands and output, oldest first, with ANSI colours. */
  screen(): string;
}

/** What a tool gets to know about who uses it. */
export interface Worker {
  actor: Actor;
  job: Job;
  desk: Desk;
  /** The keys they hold for a service, those that work first. */
  keys(service: string): Key[];
}

export interface ToolResult {
  /** What they see then. Long output is cut in the middle by the caller. */
  text: string;
  /** What they see as pictures, for things that have to be looked at. */
  sights?: Sight[];
  /** Files it left on their computer: a screenshot, a download. */
  files?: DeskFile[];
  /** It did not work. `text` then says why in the words of the service: '403 Forbidden: …'. */
  failed?: boolean;
  /** What changed in the world, one factual line for `job.did`: 'changed README.md in alexr/tiny (commit 3fa91c2)'. */
  did?: string;
  /** How long this takes a person. Default: a minute or two. */
  minutes?: number;
}

/** Something one can do with a computer that the shell alone does not offer. The module that owns it offers it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each tool has its own input, checked by its schema
export interface Tool<I = any> {
  /** Global, snake_case: 'screenshot', 'x_post', 'open_pull_request'. */
  name: string;
  /** For Claude: what it does, when one takes it, what comes back. One to three sentences. */
  what: string;
  input: z.ZodType<I>;
  run(input: I, worker: Worker, signal: AbortSignal): Promise<ToolResult>;
}
