import { Sparkle } from 'lucide-react';
import { useApp } from './app';
import { TextLink } from './kit';
import { usePlan, whenFree } from './money';

/** Over the message box when the limit of the plan is near or reached. */
export function LimitLine(): React.JSX.Element | null {
  const { product, account, go } = useApp();
  const { plan, allowance } = usePlan();
  const { plans } = product;
  const next = plans[plans.findIndex(({ id }) => id === plan.id) + 1];
  const share = Math.max(allowance.window, allowance.week);
  if (share < 0.8) return null;
  const which = allowance.week >= allowance.window ? 'weekly limit' : 'limit';
  return (
    <div className='mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-(--line) bg-(--card) px-4 py-2 text-[13px]'>
      <span>
        {allowance.blocked
          ? `You're out of messages for now. ${next ? 'Upgrade your plan to continue, or wait' : 'Wait'} for more until ${whenFree(allowance.freeAt)}.`
          : `You have used ${Math.floor(share * 100)}% of your ${which}.`}
      </span>
      {next && (
        <TextLink
          className='flex items-center gap-1 font-medium'
          onClick={() => go(account ? 'upgrade' : 'login')}
        >
          <Sparkle size={13} /> {account ? `Upgrade to ${next.name}` : 'Sign in for more'}
        </TextLink>
      )}
    </div>
  );
}
