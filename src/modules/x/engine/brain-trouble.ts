import { BrainError } from '@/brain';

/** One honest sentence for the place where people would be. */
export function troubleText(error: unknown): string {
  if (!(error instanceof BrainError)) return 'Something went wrong. Try reloading.';
  switch (error.problem) {
    case 'no_key':
    case 'bad_key':
      return 'Nobody is around: connect your Claude API key in Settings to bring people to life.';
    case 'budget':
      return 'Nobody is around: today’s Claude budget is used up. Real posts keep updating.';
    case 'no_credit':
      return 'Nobody is around: your Anthropic account is out of credit.';
    case 'refused':
      return 'Nobody wanted to answer this one.';
    default:
      return 'Something went wrong. Try reloading.';
  }
}
