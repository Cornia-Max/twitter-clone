import { openApp, openUrl } from '@/os/api';
import { again } from '../../engine/chat/send';
import { useApp } from './app';
import { Outline } from './kit';
import { usePlan, whenFree } from './money';
import type { Failure, Message } from '../../engine/chat/store';

/** Why there is no answer, and what helps. */
export function Failed({
  message,
  readOnly
}: {
  message: Message;
  readOnly?: boolean;
}): React.JSX.Element | null {
  const { product, chat, go, account } = useApp();
  const { allowance, plan } = usePlan();
  const failed = message.failed as Failure;
  if (failed === 'stopped')
    return (
      <p className='mt-2 text-[14px] text-(--soft)'>
        {message.text ? 'You stopped this response.' : 'You stopped this response before it began.'}
      </p>
    );
  const settings = { label: 'Open Settings', run: () => openApp('settings', '/claude') };
  const top = product.plans.at(-1)?.id === plan.id;
  const { text, action } = {
    no_key: {
      text: `${product.name} needs a working Claude API key to answer in this world. Check yours in the phone's settings.`,
      action: settings
    },
    budget: {
      text: 'The daily budget for Claude is used up, or the API account has no credit left.',
      action: settings
    },
    overloaded: {
      text: `${product.name} is not reachable right now. This has nothing to do with your message.`,
      action: { label: 'Check status', run: () => openUrl(`https://${product.statusHost}`) }
    },
    refused: {
      text: `${product.name} cannot help with this one. Try asking in a different way.`,
      action: null
    },
    network: { text: 'The connection was lost while the answer was being written.', action: null },
    limit: {
      text: allowance.blocked
        ? `You're out of messages until ${whenFree(allowance.freeAt)}.`
        : 'You were out of messages. You can go on now.',
      action:
        allowance.blocked && !top
          ? { label: account ? 'Upgrade your plan' : 'Sign in', run: () => go(account ? 'upgrade' : 'login') }
          : null
    }
  }[failed];
  return (
    <div
      role='alert'
      className='mt-1 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-(--line) bg-(--card) px-4 py-3 text-[14px]'
    >
      <p className='min-w-0 flex-1 basis-56'>{text}</p>
      {!readOnly && (
        <span className='flex gap-2'>
          {action && (
            <Outline className='h-8!' onClick={action.run}>
              {action.label}
            </Outline>
          )}
          {chat && failed !== 'refused' && !(failed === 'limit' && allowance.blocked) && (
            <Outline className='h-8!' onClick={() => again(product.id, chat.id, message.id)}>
              Try again
            </Outline>
          )}
        </span>
      )}
    </div>
  );
}
