import { useState } from 'react';
import cn from 'clsx';
import { Check } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { shortDate } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { endPlan, planEnds, PREMIUM, startPlan } from '../../engine/premium';
import { linkedin } from '../../engine/state';
import { usd } from '../../engine/words';
import { Block, Button, Card, Sheet, Small, SubBar, useNav } from './kit';
import type { PaySource } from '@/contracts/money';
import type { Premium as Plan } from '../../engine/types';

export function Premium(): React.JSX.Element {
  const { navigate } = useNav();
  const { premium, trialUsed } = linkedin.use((s) => ({ premium: s.premium, trialUsed: s.trialUsed }));
  const [choice, setChoice] = useState<Plan['plan']>();
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  const [ending, setEnding] = useState(false);
  const plan = choice && PREMIUM[choice];
  const next = premium ? planEnds(premium) : undefined;
  return (
    <div className='flex h-full flex-col'>
      <SubBar title='Premium' />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[960px] space-y-4 p-4 pb-10 @3xl:py-8'>
          <div className='text-center'>
            <span className='mx-auto mb-3 block size-10 rounded-[6px] bg-[linear-gradient(135deg,#f8c77e,#c37d16)]' />
            <h1 className='text-[24px] leading-8 font-light @3xl:text-[32px] @3xl:leading-10'>
              {premium
                ? `You have ${PREMIUM[premium.plan].name}`
                : trialUsed
                  ? 'Get more out of LinkedIn with Premium'
                  : 'Try 1 month of Premium for free'}
            </h1>
            {!premium && !trialUsed && (
              <p className='mt-1 text-[14px] text-(--li-soft)'>
                Cancel any time in the first 30 days and you pay nothing.
              </p>
            )}
          </div>
          {premium && (
            <Block title='Your subscription'>
              <dl className='grid grid-cols-[1fr_auto] gap-y-2 text-[14px] leading-5'>
                <dt>InMail credits left</dt>
                <dd className='font-semibold'>{premium.inmails}</dd>
                <dt>Next payment</dt>
                <dd className='font-semibold'>
                  {usd(PREMIUM[premium.plan].cents)}
                  {next ? ` on ${shortDate(next)}` : ''}
                </dd>
              </dl>
              <div className='mt-4 flex flex-wrap gap-2'>
                <Button look='line' onClick={() => navigate('/me/profile-views')}>
                  Who’s viewed your profile
                </Button>
                <Button look='text' onClick={() => setEnding(true)}>
                  Cancel subscription
                </Button>
              </div>
            </Block>
          )}
          <div className='grid gap-3 @3xl:grid-cols-3'>
            {(Object.keys(PREMIUM) as Plan['plan'][]).map((id) => {
              const { name, cents, points, for: aim } = PREMIUM[id];
              const mine = premium?.plan === id;
              return (
                <Card
                  key={id}
                  className={cn(
                    'flex flex-col rounded-lg border p-5',
                    mine ? 'border-(--li-gold)' : 'border-(--li-line)'
                  )}
                >
                  <Small className='text-(--li-gold)'>{aim}</Small>
                  <h2 className='mt-1 text-[20px] leading-7 font-semibold'>{name}</h2>
                  <p className='mt-1 text-[14px]'>
                    <b className='text-[20px]'>{usd(cents)}</b> a month
                  </p>
                  <ul className='mt-4 flex-1 space-y-2 text-[14px] leading-5'>
                    {points.map((p) => (
                      <li key={p} className='flex gap-2'>
                        <Check size={18} className='shrink-0 text-(--li-gold)' /> {p}
                      </li>
                    ))}
                  </ul>
                  <Button
                    look={mine ? 'grey' : 'gold'}
                    disabled={mine}
                    className='mt-5 w-full'
                    onClick={() => setChoice(id)}
                  >
                    {mine ? 'Your plan' : trialUsed ? 'Select' : 'Start free month'}
                  </Button>
                </Card>
              );
            })}
          </div>
        </div>
      </div>
      <Sheet
        open={!!plan}
        onClose={() => setChoice(undefined)}
        title={plan?.name ?? ''}
        width='w-[520px]'
        footer={
          <Button
            look='gold'
            disabled={!source}
            onClick={() => {
              if (!choice || !source) return;
              const result = startPlan(choice, source);
              if (!result.ok) return setError(result.message);
              setError('');
              setChoice(undefined);
            }}
          >
            {trialUsed ? 'Pay and start' : 'Start your free trial'}
          </Button>
        }
      >
        {plan && (
          <dl className='mb-4 grid grid-cols-[1fr_auto] gap-y-1 text-[14px] leading-5'>
            <dt>{trialUsed ? 'Due today' : 'Free until'}</dt>
            <dd className='font-semibold'>{trialUsed ? usd(plan.cents) : <TrialEnd />}</dd>
            <dt className='text-(--li-soft)'>{trialUsed ? 'Then every month' : 'Afterwards every month'}</dt>
            <dd className='text-(--li-soft)'>{usd(plan.cents)}</dd>
          </dl>
        )}
        <PayWith value={source} onChange={setSource} autoSelect />
        {error && (
          <p role='alert' className='mt-3 text-[14px] text-(--li-red)'>
            {error}
          </p>
        )}
      </Sheet>
      <Sheet
        open={ending}
        onClose={() => setEnding(false)}
        title='Cancel Premium?'
        width='w-[480px]'
        small
        footer={
          <>
            <Button look='grey' onClick={() => setEnding(false)}>
              Keep Premium
            </Button>
            <Button
              onClick={() => {
                endPlan();
                setEnding(false);
              }}
            >
              Cancel Premium
            </Button>
          </>
        }
      >
        <p className='text-[14px] leading-5'>
          Your InMail credits and the list of people who viewed your profile go away at once. Nothing more is
          charged.
        </p>
      </Sheet>
    </div>
  );
}
function TrialEnd(): React.JSX.Element {
  const [at] = useState(() => clock.now() + 30 * DAY);
  return <>{shortDate(at)}</>;
}
