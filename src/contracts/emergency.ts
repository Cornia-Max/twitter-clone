import type { TranscriptLine } from './actors';
import type { GeoPlace, Id, Ms } from './common';
import type { EmergencyNumber, Force } from '@/world/emergency-numbers';

/** What the phone knows about a call to or from an emergency number. */
export interface EmergencyCall {
  id: Id;
  number: string;
  direction: 'in' | 'out';
  lines: TranscriptLine[];
}

/** A vehicle and the people in it. */
export interface EmergencyUnit {
  id: Id;
  force: Force;
  /** 'Police car', 'Fire engine', 'Ambulance' */
  name: string;
  from: { name: string; lat: number; lon: number };
  to: GeoPlace;
  /** Longitude, latitude along the streets. */
  path?: [number, number][];
  sentAt: Ms;
  arrivesAt: Ms;
  /** Blue lights and siren. */
  siren: boolean;
}

export interface AnswerHow {
  /** Something that is not in the lines: a silence, a key. */
  moment?: string;
  /** One sentence at a time, while the rest is still being written. */
  hear: (sentence: string) => void;
  signal?: AbortSignal;
}
export interface EmergencyAnswer {
  /** The call-taker hangs up after these words. */
  over: boolean;
  /** They were really said: units go, the file is written. */
  settle(): void;
}

export interface EmergencyService {
  /** The numbers of the country the player is in now. */
  numbers(): EmergencyNumber[];
  /** Undefined when nobody in this country answers that number. */
  line(dialled: string): EmergencyNumber | undefined;
  /** Why a number that looks like one leads nowhere here. */
  refusal(dialled: string): string;
  /** The control room behind that number, as somebody the phone can show and be rung by. */
  room(number: string): Id;
  /** Somebody takes the call: after how long, and with which words. */
  pickUp(call: Omit<EmergencyCall, 'lines'>): { after: Ms; says: string[] };
  /** What the call-taker says next. Nothing of it has happened before `settle`: the caller may cut in and it is void. */
  answer(call: EmergencyCall, how: AnswerHow): Promise<EmergencyAnswer>;
  /** The line is dead, whoever ended it. `met` is false when the player let their call back ring. */
  hungUp(call: EmergencyCall, how: { by: 'player' | 'them' | 'line'; met: boolean }): void;
  /** Everybody who is on the road because of the player. */
  units(): EmergencyUnit[];
  /** What the police has on file about the player's losses: insurers and banks ask for the number. */
  reports(): { at: Ms; ref: string; text: string }[];
  /** The phone's own dialler for emergencies, over everything else. */
  openDialler(): void;
}

declare module '@/kernel/services' {
  interface Services {
    emergency: EmergencyService;
  }
}
