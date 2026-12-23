import type { Id } from './common';

/** What is shown at a gate or a door, in the wallet of the phone. */
export interface TicketPass {
  id: Id;
  issuer: string;
  title: string;
  number: string;
  colour: string;
  /** Everything else that is printed on it, one fact per line. */
  notes?: string;
}

export interface PassesService {
  /** Puts it into the wallet, or replaces the one with the same id. */
  put(pass: TicketPass): void;
  /** It was used, or is no longer valid. */
  archive(id: Id): void;
}

declare module '@/kernel/services' {
  interface Services {
    passes: PassesService;
  }
}
