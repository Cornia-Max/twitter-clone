/** What the player bought and has at home: who comes in sees it, and it can be used. */
export interface HouseholdService {
  /** Titles, newest first. */
  things(limit?: number): string[];
}

declare module '@/kernel/services' {
  interface Services {
    household: HouseholdService;
  }
}
