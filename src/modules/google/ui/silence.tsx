import cn from 'clsx';
import { CircleAlert } from 'lucide-react';
import { brainAvailable, brainState, usage } from '@/brain';
import { pendingTasks } from '@/kernel/scheduler';
import { openApp } from '@/os/api';
import { secrets } from '@/world/settings';
import { LINK, QUIET } from './shared';
import type { Id } from '@/contracts/common';

/** Why nobody can read the player's mail at the moment. Null while everything works. */
function useReason(): string | null {
  const problem = brainState.use((s) => s.problem?.kind);
  const hasKey = secrets.use((s) => !!s.anthropicKey);
  usage.use((s) => s.totalUsd);
  if (!hasKey) return 'Connect Claude in Settings to bring people to life.';
  if (problem === 'bad_key') return 'Claude does not accept your API key any more.';
  if (problem === 'no_credit') return 'Your Anthropic account is out of credit.';
  if (!brainAvailable('react'))
    return 'Today\u2019s Claude budget is used up. Raise it in Settings, or wait until tomorrow.';
  return problem === 'network' ? 'Claude can\u2019t be reached. It is tried again every few minutes.' : null;
}

/** Whether mail of a conversation, or any mail, still lies unread on the other side. */
const isWaiting = (threadOfMail?: (mailId: Id) => boolean): boolean =>
  [...pendingTasks('gmail.read'), ...pendingTasks('gmail.readMany')].some(
    ({ payload }) => !threadOfMail || threadOfMail(payload.mailId)
  );

/** Says honestly why mail stays unanswered. `about` limits it to the messages of one conversation. */
export function Silence({
  about,
  className
}: {
  about?: Id[];
  className?: string;
}): React.JSX.Element | null {
  const reason = useReason();
  if (!reason || !isWaiting(about && ((id) => about.includes(id)))) return null;
  return (
    <p
      role='note'
      className={cn(
        'flex gap-3 rounded-xl bg-[#f0f4f9] p-4 text-[14px] leading-5 dark:bg-[#282a2c]',
        className
      )}
    >
      <CircleAlert size={18} className={cn('mt-0.5 shrink-0', QUIET)} aria-hidden />
      <span>
        {about ? 'Nobody can read this yet. ' : 'Nobody can read your mail right now. '}
        {reason}{' '}
        <button
          type='button'
          className={cn('font-medium', LINK)}
          onClick={() => openApp('settings', '/claude')}
        >
          Open Settings
        </button>
      </span>
    </p>
  );
}
