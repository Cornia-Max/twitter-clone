import type { Id, Ms } from './common';

/** The Slack workspaces of the companies the player runs. */
export interface SlackService {
  /** The company has a workspace, and its people are in it. */
  has(companyId: Id): boolean;
  /**
   * Where it is, for `openApp('slack', path)`. Leads to the list of workspaces while there is none. With somebody who works
   * there: to the conversation between the two of them.
   */
  path(companyId: Id, actorId?: Id): string;
  /** The player writes to somebody who works there, from another screen. False while they cannot be reached there. */
  write(input: { companyId: Id; actorId: Id; text: string }): boolean;
  /** Somebody who works there writes to the player. False when they cannot: then say it elsewhere. */
  dm(input: { companyId: Id; actorId: Id; text: string; at?: Ms }): boolean;
  /**
   * One of the company's tools (its console, a status page, the store) reports something that really happened, in the channel
   * that fits `about` best. Its people see it and may talk about it. False when there is no workspace.
   */
  post(input: {
    companyId: Id;
    /** What the channel should be about, in a few words: 'incidents outage status', 'press media'. */
    about: string;
    /** Name of the tool. */
    app: string;
    /** Its mark, a key into src/ui/brands.ts. */
    brand?: string;
    text: string;
    card?: { title: string; url?: string; text?: string; color?: string; app?: string };
    at?: Ms;
  }): boolean;
}

declare module '@/kernel/services' {
  interface Services {
    slack: SlackService;
  }
}
