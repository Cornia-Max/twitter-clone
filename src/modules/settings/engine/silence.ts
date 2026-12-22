import { brainAvailable, brainState } from '@/brain';
import { createSlice } from '@/kernel/slice';
import { dismissNotifications, notify } from '@/world/comms';
import { getPlayer } from '@/world/player';
import { secrets, settings } from '@/world/settings';
import { explain } from './connect';
import type { BrainProblem } from '@/brain';

/*
 * When Claude cannot be asked, nobody in the world answers, and nothing looks broken: mails, texts and posts just stay
 * without a reply. So the phone says why, once, and takes it back as soon as people can answer again.
 */

const GROUP = 'claude-silent';
const told = createSlice('claude_silence', () => ({ about: '' }));

/** Why nobody can answer the player right now. `null`: they can. */
export function whySilent(): BrainProblem | null {
  if (!secrets.get().anthropicKey) return 'no_key';
  const kind = brainState.get().problem?.kind;
  if (kind === 'bad_key' || kind === 'no_credit') return kind;
  return brainAvailable('react') ? null : 'budget';
}

const words = (why: BrainProblem): { title: string; body: string } => {
  if (why !== 'budget') {
    const { title, text } = explain(why);
    return { title: 'Nobody can answer right now', body: `${title}. ${text}` };
  }
  const budget = settings.get().dailyBudgetUsd.toFixed(2);
  return {
    title: 'Nobody can answer until tomorrow',
    body: `Today’s Claude budget of $${budget} is used up. Tap to raise it, and everybody goes on at once.`
  };
};

export function sayWhySilent(): void {
  if (!getPlayer()?.setupComplete) return;
  const why = whySilent();
  // The budget is a new one every day, by the calendar of the real bill.
  const about = why === 'budget' ? `budget ${new Date().toLocaleDateString('en-CA')}` : (why ?? '');
  if (about === told.get().about) return;
  told.set((s) => void (s.about = about));
  dismissNotifications((n) => n.group === GROUP);
  if (why) notify({ appId: 'settings', ...words(why), path: '/claude', group: GROUP });
}
