import { brainAvailable } from '@/brain';
import { secrets } from '@/world/settings';

/** Why nobody is talking, in one honest sentence and with what to do about it. */
export function troubleText(problem: string): { title: string; text: string; settings: boolean } {
  switch (problem) {
    case 'no_key':
    case 'bad_key':
      return {
        title: 'Nobody is here yet',
        text: 'People in this world are played by Claude. Connect your Claude API key in Settings and the conversation starts.',
        settings: true
      };
    case 'budget':
      return {
        title: "It's quiet for today",
        text: 'Today’s Claude budget is used up. Raise it in Settings or come back tomorrow.',
        settings: true
      };
    case 'no_credit':
      return {
        title: "It's quiet",
        text: 'Your Anthropic account is out of credit, so nobody can talk.',
        settings: true
      };
    case 'network':
    case 'rate_limited':
    case 'overloaded':
      return {
        title: 'Messages failed to load',
        text: 'Claude did not answer. Try again in a moment.',
        settings: false
      };
    default:
      return {
        title: 'Messages failed to load',
        text: 'Something went wrong on the way. Try again.',
        settings: false
      };
  }
}

/** Set when nobody could answer the player at the moment: 'no_key' or 'budget'. */
export function useSilence(): 'no_key' | 'budget' | null {
  const { known } = secrets.use((s) => ({ known: !!s.anthropicKey }));
  if (!known) return 'no_key';
  return brainAvailable('react') ? null : 'budget';
}
