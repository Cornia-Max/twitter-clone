import { brainAvailable } from '@/brain';
import { secrets } from '@/world/settings';

/** Why nobody answers, in one honest sentence. */
export function wordsFor(problem: string): { text: string; settings: boolean } {
  switch (problem) {
    case 'no_key':
    case 'bad_key':
      return {
        text: 'The people here are played by Claude. Connect your Claude API key and they answer.',
        settings: true
      };
    case 'budget':
      return {
        text: 'Today’s Claude budget is used up, so nobody can answer. Raise it or come back tomorrow.',
        settings: true
      };
    case 'no_credit':
      return { text: 'Your Anthropic account is out of credit, so nobody can answer.', settings: true };
    default:
      return { text: 'Claude did not answer. It is tried again by itself in a minute.', settings: false };
  }
}

/** Set when nobody could answer the player at the moment. */
export function useSilence(): 'no_key' | 'budget' | null {
  const { known } = secrets.use((s) => ({ known: !!s.anthropicKey }));
  if (!known) return 'no_key';
  return brainAvailable('react') ? null : 'budget';
}
