import { brain, BrainError, brainState, connectClaude } from '@/brain';
import { bus } from '@/kernel/bus';
import { secrets, settings } from '@/world/settings';
import type { BrainProblem } from '@/brain';
import type { BrainModel } from '@/world/settings';

export const KEYS_URL = 'https://platform.claude.com/settings/keys';
export const CREDIT_URL = 'https://platform.claude.com/settings/billing';

/** Something wrong with the text itself, before anyone is asked. */
export function keyMistake(key: string): string | null {
  const trimmed = key.trim();
  if (!trimmed) return 'Paste your key first.';
  if (/^sk-ant-admin/i.test(trimmed))
    return 'This is an admin key. The world needs a normal API key; create one under API keys.';
  if (!trimmed.startsWith('sk-ant-')) return 'Claude API keys start with sk-ant-. Copy the whole key again.';
  if (/\s/.test(trimmed)) return 'There is a space or line break in the key. Copy it again in one piece.';
  return null;
}

/**
 * Checks a key for real. Listing models proves the key; only an actual answer proves there is credit behind it, so one
 * tiny question is asked too. A key without credit stays saved: it starts working the moment credit is added.
 */
export async function connectAndTest(key: string): Promise<BrainModel> {
  const model = await connectClaude(key);
  try {
    await brain.text({
      task: 'setup.check',
      lane: 'live',
      system: '',
      bareSystem: 'Answer with the single word: ready',
      prompt: 'Ready?',
      maxTokens: 1024
    });
  } catch (error) {
    if (error instanceof BrainError && error.problem === 'no_credit') throw error;
  }
  return settings.get().model ?? model;
}

export function removeKey(): void {
  secrets.set((s) => void (s.anthropicKey = ''));
  settings.set((s) => {
    s.model = null;
    s.availableModels = [];
  });
  brainState.set((s) => void (s.problem = null));
  bus.emit('brain.offline', { reason: 'no_key', message: 'The Claude API key was removed.' });
}

export const maskKey = (key: string): string => (key ? `sk-ant-\u2026${key.slice(-4)}` : '');

export interface Trouble {
  title: string;
  text: string;
  link?: { label: string; url: string };
}

/** The SDK puts the whole error body in its message; people only need the sentence inside. */
const sentence = (message: string): string => {
  const inner = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(message)?.[1];
  return (inner ?? message).replace(/\\(.)/g, '$1').trim();
};

/** What went wrong with Claude, and what to do about it. */
export function explain(problem: BrainProblem, message = ''): Trouble {
  switch (problem) {
    case 'no_key':
      return { title: 'No Claude key', text: 'Nobody in the world can answer until you add one.' };
    case 'bad_key':
      return {
        title: 'Anthropic does not accept this key',
        text: 'It may be incomplete or deleted, or its organization may be disabled. Copy it again, or create a new one.',
        link: { label: 'Open your API keys', url: KEYS_URL }
      };
    case 'no_credit':
      return {
        title: 'The key works, but the account has no credit',
        text: 'Add a few dollars in the Claude Console and try again. The key is saved.',
        link: { label: 'Add credit', url: CREDIT_URL }
      };
    case 'rate_limited':
      return {
        title: 'Anthropic is asking to slow down',
        text: 'This key has reached its rate limit. The world continues by itself in a moment.'
      };
    case 'budget':
      return {
        title: 'Today\u2019s budget is used up',
        text: 'The world is quiet until midnight, or until you raise the daily budget.'
      };
    case 'network':
      return {
        title: 'Can\u2019t reach Anthropic',
        text: /^could not reach/i.test(message)
          ? 'Check your internet connection. An ad blocker or company network can also block api.anthropic.com.'
          : sentence(message) || 'Check your internet connection and try again.'
      };
    default:
      return { title: 'That did not work', text: sentence(message) || 'Try again.' };
  }
}
