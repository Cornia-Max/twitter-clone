import type { Id, Ms } from './common';
import type { Place } from './hands';

export type Platform = 'x' | 'email' | 'discord' | 'linkedin' | 'github' | 'huggingface' | 'phone';

/** Dispositions, 0..1. They bias numeric behaviour (who likes, buys, donates, reports) and colour the prompts. */
export interface Traits {
  warmth: number;
  skepticism: number;
  humor: number;
  generosity: number;
  techSavvy: number;
  temper: number;
  /** How often they are online / respond at all. */
  activity: number;
}

export interface MemoryNote {
  at: Ms;
  text: string;
}

/**
 * Anyone who can act in the world. One actor is the same mind everywhere: Anthropic in X DMs and Anthropic by email
 * share `relation` and memory.
 */
export interface Actor {
  id: Id;
  kind: 'org' | 'public_figure' | 'persona' | 'service';
  name: string;
  /** True when this mirrors a real-world identity. Everything Claude writes for it is provenance 'simulated'. */
  real: boolean;
  /**
   * Real private individuals are mirror-only: we may show their public posts, but Claude never speaks for them.
   * Only organisations and public figures (and fictional personas) are simulatable.
   */
  simulatable: boolean;
  handles: Partial<Record<Platform, string>>;
  avatarUrl?: string;
  bannerUrl?: string;
  headline?: string;
  bio?: string;
  location?: string;
  website?: string;
  occupation?: string;
  age?: number;
  interests: string[];
  /** How they write: register, quirks, length. */
  voice: string;
  traits: Traits;
  /** Rough audience size, used to weigh reach and how unlikely a reply is. */
  reach: number;
  relation: {
    /** -100 hostile .. 0 stranger .. 100 devoted */
    sentiment: number;
    /** 0 never met .. 100 close */
    familiarity: number;
    lastContactAt?: Ms;
    blockedPlayer?: boolean;
    /** Wasted time and bad behaviour, as of `strikesAt`; fades. Read it with `strikesOf(actor)`. */
    strikes?: number;
    strikesAt?: Ms;
    notes: MemoryNote[];
  };
}

export type Channel =
  | 'x_dm'
  | 'x_public'
  | 'email'
  | 'discord'
  | 'discord_dm'
  | 'linkedin'
  | 'sms'
  | 'work_chat'
  | 'call'
  | 'interview'
  | 'support_chat'
  | 'hf_discussion'
  | 'github_issue'
  | 'in_person';

/** How the player came across, as the other side saw it. Everything but 'fine' costs patience. */
export type Conduct = 'fine' | 'pointless' | 'pushy' | 'abusive' | 'threatening' | 'fraudulent';

export interface AbilityArgs {
  amount?: number;
  text?: string;
}

/**
 * Something the other side can really do for (or to) the player: raise a limit, issue a credit, offer a contract, close an
 * account. Code carries it out, so what they say and what happens never differ.
 */
export interface Ability {
  id: string;
  /** For the model: what it does, when they would do it, what `amount` and `text` mean and which values are possible now. */
  what: string;
  /** True, or why it cannot be done. Asked before anything is promised. */
  allow?: (args: AbilityArgs) => true | string;
  /** Only for customers who are approved in the record, before or with the same decision. */
  approvedOnly?: boolean;
  /**
   * Words that belong to it and go out as a message of their own, right behind what they say: an account number, a link.
   * Code writes them, because a model would invent them.
   */
  adds?: (args: AbilityArgs, where: { channel: Channel }) => string;
  /** Does it. Returns one factual sentence about the result. */
  run: (args: AbilityArgs) => string | Promise<string>;
}

/** Plain data, so it can wait in a scheduled task until the answer arrives. */
export interface PlannedAction {
  abilityId: string;
  args: AbilityArgs;
}

export interface TranscriptLine {
  from: 'player' | 'actor' | 'other';
  name?: string;
  text: string;
  at: Ms;
}

export interface ConverseRequest {
  actorId: Id;
  channel: Channel;
  transcript: TranscriptLine[];
  /** What the actor needs to know about this situation (job being interviewed for, order in dispute, ...). */
  situation?: string;
  /** Force an answer (support chats, interviews, employees on shift). Default false: silence is a valid choice. */
  mustReply?: boolean;
  /** They speak as the owners of the place, about the place itself: the record of the player as a customer stays shut. */
  owners?: boolean;
  /** Reading and answering this is somebody's job there: silence is left for spam and lost patience. True for `askDesk`. */
  theirJob?: boolean;
  /** For matters that run over several letters: they weigh where it stands before they decide. Nobody gets to read it. */
  weigh?: boolean;
  /** When an answer decided on after `delayMs` is really on its way: offices close, people sleep. What they do waits for it. */
  leaves?: (delayMs: Ms) => Ms;
  /**
   * Where this is said, when a room is open for it (`src/world/hands/rooms.ts`). Whoever agrees to something can then really
   * do it at their computer and comes back here with what came out.
   */
  place?: Place;
  /**
   * What they can really do because of this conversation. For companies use `askDesk` from src/world/desks.ts. What they
   * can do anyway (src/world/powers.ts) is added and carried out by `converse` itself.
   */
  abilities?: Ability[];
}

export interface ConverseResult {
  decision: 'reply' | 'ignore' | 'later' | 'block';
  /** Realistic latency before the first message lands. */
  delayMs: number;
  messages: string[];
  /** Optional emoji reaction to the player's last message. */
  reaction?: string;
  conduct?: Conduct;
  /** Decided among `request.abilities` but not done yet: run them when the messages arrive. */
  actions?: PlannedAction[];
}
