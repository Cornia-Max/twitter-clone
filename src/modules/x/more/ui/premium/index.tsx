import { useState } from 'react';
import { clock } from '@/kernel/clock';
import cn from 'clsx';
import { fullDate } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { useCompany } from '@/world/company';
import { usd } from '@/world/money';
import { useMe } from '../../../engine';
import { ConfirmDialog, Icon, IconButton, to, useActions, useNav, VerifiedBadge, XButton } from '../../../ui';
import { FEATURES, isOrgPlan, PLANS, priceOf, yearlySaving } from '../../engine/plans';
import { Affiliates } from './affiliates';
import { canSubscribe, join, leave, reviewOf, useMembership } from '../../engine/premium';
import type { MoreScreenProps } from '../../../ui';
import type { Interval, PlanId, Tier } from '../../engine/plans';

const TIERS: Tier[] = ['basic', 'premium', 'plus'];
const price = (cents: number): string => usd(cents).replace(/\.00$/, '');

/** x.com/i/premium_sign_up: choose a plan, pay, done. */
export default function Premium({ path }: MoreScreenProps): React.JSX.Element | null {
  const { close, navigate, layout } = useNav();
  const query = new URLSearchParams(path.split('?')[1]);
  const wanted = query.get('plan');
  const membership = useMembership();
  const forOrgs =
    path.includes('verified-orgs') || query.has('orgs') || (!!membership && isOrgPlan(membership.plan));
  const me = useMe();
  const [orgs, setOrgs] = useState(forOrgs);
  const [interval, setInterval] = useState<Interval>('year');
  const [picked, setPicked] = useState<PlanId>(
    (wanted && wanted in PLANS
      ? wanted
      : forOrgs
        ? membership?.plan === 'org_basic'
          ? 'org_full'
          : 'org_basic'
        : 'premium') as PlanId
  );
  const [paying, setPaying] = useState(false);
  if (!me) return null;
  if (paying) return <Checkout plan={picked} interval={interval} onBack={() => setPaying(false)} />;
  const current = membership && !membership.until ? membership.plan : undefined;
  const narrow = layout === 'narrow';
  const show = (business: boolean): void => {
    setOrgs(business);
    setPicked(business ? 'org_basic' : 'premium');
  };
  return (
    <div className='relative min-h-full'>
      <div
        aria-hidden
        className='pointer-events-none absolute inset-x-0 top-0 h-[420px]'
        style={{ background: 'radial-gradient(60% 90% at 50% 0%, var(--x-accent-soft), transparent)' }}
      />
      <IconButton label='Close' onClick={close} className='absolute! top-2 left-2 z-10'>
        <Icon name='close' />
      </IconButton>
      <div className={cn('relative mx-auto max-w-[1080px] pt-12 pb-40', narrow ? 'px-4' : 'px-8')}>
        <h1 className='text-center font-chirp-extended text-[clamp(28px,5cqw,52px)] leading-tight font-extrabold text-balance'>
          {orgs ? 'Verified Organizations' : 'Upgrade to Premium'}
        </h1>
        <p className='mx-auto mt-3 max-w-[520px] text-center text-[17px] leading-6 text-(--x-dim)'>
          {orgs
            ? 'Stand out as the official home of your company, and vouch for the people who work there.'
            : 'Enjoy an enhanced experience, exclusive creator tools and top-tier verification.'}
        </p>

        <div className='mt-7 flex flex-wrap items-center justify-center gap-3'>
          <Switcher
            label='Billing'
            value={interval}
            onChange={setInterval}
            options={[
              ['year', 'Annual', orgs ? undefined : 'Best value'],
              ['month', 'Monthly']
            ]}
          />
          <Switcher
            label='For'
            value={orgs ? 'orgs' : 'me'}
            onChange={(value) => show(value === 'orgs')}
            options={[
              ['me', 'For me'],
              ['orgs', 'For business']
            ]}
          />
        </div>

        <div
          className={cn(
            'mt-8 grid gap-4',
            !narrow && (orgs ? 'mx-auto max-w-[760px] grid-cols-2' : 'grid-cols-3')
          )}
        >
          {(orgs ? (['org_basic', 'org_full'] as const) : TIERS).map((id) => (
            <PlanCard
              key={id}
              id={id}
              interval={interval}
              on={picked === id}
              current={current === id}
              onPick={() => setPicked(id)}
            />
          ))}
        </div>

        {!orgs && <Comparison narrow={narrow} picked={picked as Tier} />}
        <p className='mx-auto mt-10 max-w-[640px] text-center text-[13px] leading-4 text-(--x-dim)'>
          Plans renew automatically until canceled in Settings. Prices are those of X in the United States;
          the money is that of this world, and nothing is bought from the real X.
        </p>
      </div>

      <div className='sticky bottom-0 z-10 border-t border-(--x-line) bg-(--x-glass) px-4 pt-3 pb-4 backdrop-blur-md'>
        <div className='mx-auto flex max-w-[600px] flex-col items-stretch gap-2'>
          {current === picked ? (
            <XButton size='lg' look='outline' onClick={() => navigate('/settings/premium')}>
              Manage your {PLANS[picked].name} plan
            </XButton>
          ) : (
            <Subscribe plan={picked} interval={interval} onGo={() => setPaying(true)} changing={!!current} />
          )}
        </div>
      </div>
    </div>
  );
}

function Subscribe({
  plan,
  interval,
  onGo,
  changing
}: {
  plan: PlanId;
  interval: Interval;
  onGo: () => void;
  changing: boolean;
}): React.JSX.Element {
  const { navigate } = useNav();
  useCompany();
  const allowed = canSubscribe(plan);
  return (
    <>
      <div className='flex items-center justify-between gap-3'>
        <span className='min-w-0'>
          <b className='block truncate'>{PLANS[plan].name}</b>
          <span className='text-(--x-dim)'>
            {price(priceOf(plan, interval))} / {interval}
          </span>
        </span>
        <XButton size='lg' look='accent' disabled={!allowed.ok} onClick={onGo}>
          {changing ? 'Change plan' : 'Subscribe & Pay'}
        </XButton>
      </div>
      {!allowed.ok && (
        <p className='text-[13px] leading-4 text-(--x-danger)'>
          {allowed.message}{' '}
          {isOrgPlan(plan) && (
            <button type='button' className='underline' onClick={() => navigate(to.settings)}>
              Back to settings
            </button>
          )}
        </p>
      )}
    </>
  );
}

function Switcher<T extends string>({
  options,
  value,
  onChange,
  label
}: {
  options: (readonly [T, string, string?])[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}): React.JSX.Element {
  return (
    <div role='radiogroup' aria-label={label} className='flex rounded-full bg-(--x-field) p-1'>
      {options.map(([id, text, extra]) => (
        <button
          key={id}
          type='button'
          role='radio'
          aria-checked={id === value}
          onClick={() => onChange(id)}
          className={cn(
            'h-8 rounded-full px-4 text-[14px] font-bold transition-colors',
            id === value ? 'bg-(--x-bg) shadow-sm' : 'text-(--x-dim)'
          )}
        >
          {text}
          {extra && <span className='ml-1.5 text-[12px] font-medium text-(--x-repost)'>{extra}</span>}
        </button>
      ))}
    </div>
  );
}

const ABOUT: Record<PlanId, string[]> = {
  basic: ['Small reply boost', 'Edit post and longer posts', 'Bookmark folders', 'More Grok'],
  premium: [
    'Everything in Basic',
    'Checkmark after a review',
    'Larger reply boost',
    'Get paid to post',
    'Write Articles',
    'Higher Grok limits'
  ],
  plus: ['Everything in Premium', 'Largest reply boost', 'Highest Grok limits'],
  org_basic: ['Gold checkmark after a review', 'Larger reach', 'All Premium features'],
  org_full: [
    'Everything in Business Basic',
    'Affiliates: your logo next to the names of your people',
    'Highest Grok limits'
  ]
};

function PlanCard({
  id,
  interval,
  on,
  current,
  onPick
}: {
  id: PlanId;
  interval: Interval;
  on: boolean;
  current: boolean;
  onPick: () => void;
}): React.JSX.Element {
  const plan = PLANS[id];
  const monthly = interval === 'year' ? Math.round(plan.year / 12) : plan.month;
  return (
    <button
      type='button'
      role='radio'
      aria-checked={on}
      onClick={onPick}
      className={cn(
        'flex flex-col rounded-2xl border-2 p-5 text-left transition-colors',
        on ? 'border-(--x-accent) bg-(--x-bg)' : 'border-transparent bg-(--x-card) hover:bg-(--x-field)'
      )}
    >
      <span className='flex items-center justify-between'>
        <span className='flex items-center gap-1 text-[19px] font-bold'>
          {plan.name}
          {plan.badge && <VerifiedBadge kind={plan.badge} size={20} />}
        </span>
        <span
          aria-hidden
          className={cn(
            'grid size-5 place-items-center rounded-full border-2',
            on ? 'border-(--x-accent) bg-(--x-accent) text-(--x-on-accent)' : 'border-(--x-line-strong)'
          )}
        >
          {on && <Icon name='check' size={12} />}
        </span>
      </span>
      <span className='mt-3 flex items-baseline gap-1'>
        <span className='text-[31px] leading-9 font-extrabold'>{price(monthly)}</span>
        <span className='text-(--x-dim)'>/ month</span>
      </span>
      <span className='mt-0.5 min-h-5 text-[13px] text-(--x-dim)'>
        {interval === 'year' ? (
          <>
            {price(plan.year)} billed annually <b className='text-(--x-repost)'>SAVE {yearlySaving(id)}%</b>
          </>
        ) : (
          'Billed monthly'
        )}
      </span>
      {current && (
        <span className='mt-2 w-fit rounded-full bg-(--x-accent-soft) px-2 py-0.5 text-[13px] font-bold text-(--x-accent)'>
          Your current plan
        </span>
      )}
      <span className='mt-4 flex flex-col gap-2 border-t border-(--x-line) pt-4'>
        {ABOUT[id].map((line) => (
          <span key={line} className='flex gap-2 text-[14px] leading-5'>
            <Icon name='check' size={16} className='mt-0.5 shrink-0 text-(--x-accent)' /> {line}
          </span>
        ))}
      </span>
    </button>
  );
}

/** "Compare tiers & features" */
function Comparison({ narrow, picked }: { narrow: boolean; picked: Tier }): React.JSX.Element {
  const shown = narrow ? [picked] : TIERS;
  return (
    <section className='mt-14'>
      <h2 className='mb-4 text-center text-[23px] font-extrabold'>Compare tiers &amp; features</h2>
      <table className='w-full border-collapse text-left'>
        <thead>
          <tr>
            <th className='w-2/5' />
            {shown.map((id) => (
              <th
                key={id}
                className={cn('px-3 py-2 text-center text-[17px]', id === picked && 'text-(--x-accent)')}
              >
                {PLANS[id].name}
              </th>
            ))}
          </tr>
        </thead>
        {FEATURES.map(({ group, rows }) => (
          <tbody key={group}>
            <tr>
              <th colSpan={shown.length + 1} className='pt-7 pb-2 text-[17px] font-extrabold'>
                {group}
              </th>
            </tr>
            {rows.map(({ label, has }) => (
              <tr key={label} className='border-t border-(--x-line)'>
                <td className='py-3 pr-2 text-[14px] text-(--x-dim)'>{label}</td>
                {shown.map((id) => (
                  <td key={id} className='px-3 py-3 text-center text-[14px]'>
                    {has[id] === true ? (
                      <Icon
                        name='check'
                        size={18}
                        className='inline text-(--x-accent)'
                        aria-label='Included'
                      />
                    ) : (
                      (has[id] ?? <span aria-label='Not included'>–</span>)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </section>
  );
}

function Checkout({
  plan,
  interval,
  onBack
}: {
  plan: PlanId;
  interval: Interval;
  onBack: () => void;
}): React.JSX.Element {
  const { navigate } = useNav();
  const me = useMe();
  const known = useMethodOnFile('x');
  const [source, setSource] = useState(known);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState(false);
  const { badge, name } = PLANS[plan];
  const cents = priceOf(plan, interval);
  if (done)
    return (
      <div className='grid min-h-full place-items-center p-8 text-center'>
        <div className='max-w-[420px]'>
          <span className='mx-auto grid size-20 place-items-center rounded-full bg-(--x-accent-soft) text-(--x-accent)'>
            {badge ? <VerifiedBadge kind={badge} size={44} /> : <Icon name='check' size={40} />}
          </span>
          <h1 className='mt-6 text-[31px] leading-9 font-extrabold'>Welcome to {name}</h1>
          <p className='mt-3 text-(--x-dim)'>
            {badge
              ? 'Your features are on. We’re reviewing your account now; the checkmark appears when that is done. Don’t change your name, photo or username until then.'
              : 'Your features are on. You can edit posts, write longer ones and sort your bookmarks into folders.'}
          </p>
          <XButton size='lg' className='mt-8' onClick={() => navigate(to.home, { replace: true })}>
            Back to X
          </XButton>
        </div>
      </div>
    );
  return (
    <div className='mx-auto flex min-h-full max-w-[520px] flex-col px-5 pb-8'>
      <header className='flex h-[53px] items-center gap-4'>
        <IconButton label='Back' onClick={onBack} className='-ml-2'>
          <Icon name='back' />
        </IconButton>
        <h1 className='text-xl font-bold'>Checkout</h1>
      </header>
      <div className='mt-4 rounded-2xl bg-(--x-card) p-4'>
        <p className='flex justify-between text-[17px] font-bold'>
          <span className='flex items-center gap-1'>
            {name} {badge && <VerifiedBadge kind={badge} />}
          </span>
          <span>{usd(cents)}</span>
        </p>
        <p className='text-(--x-dim)'>
          For @{me?.handle}, billed every {interval} until you cancel
        </p>
        <p className='mt-3 flex justify-between border-t border-(--x-line) pt-3 font-bold'>
          <span>Total due today</span>
          <span>{usd(cents)}</span>
        </p>
      </div>
      <h2 className='mt-6 mb-2 text-[17px] font-bold'>Pay with</h2>
      <PayWith
        value={source}
        onChange={(next) => {
          setSource(next);
          setError(undefined);
        }}
        autoSelect
        appearance={{ rowSelected: 'border-(--x-accent)!' }}
      />
      {error && (
        <p role='alert' className='mt-4 rounded-xl bg-(--x-danger)/10 px-4 py-3 text-(--x-danger)'>
          {error}
        </p>
      )}
      <div className='flex-1' />
      <XButton
        size='xl'
        look='accent'
        className='mt-8 w-full'
        disabled={!source}
        onClick={() => {
          if (!source) return;
          const paid = join(plan, interval, source);
          if (!paid.ok) return setError(paid.message);
          setMethodOnFile('x', source);
          setDone(true);
        }}
      >
        Pay {usd(cents)}
      </XButton>
      <p className='mt-3 text-center text-[13px] leading-4 text-(--x-dim)'>
        By subscribing, you agree to the Purchaser Terms of Service. Subscriptions auto-renew until canceled.
      </p>
    </div>
  );
}

/** The plan of the account in use, in Settings. */
export function PlanPanel(): React.JSX.Element {
  const { navigate } = useNav();
  const { toast } = useActions();
  const membership = useMembership();
  const me = useMe();
  const [asking, setAsking] = useState(false);
  if (!membership)
    return (
      <div className='p-4'>
        <div className='rounded-2xl bg-(--x-card) p-5'>
          <h2 className='flex items-center gap-1 text-xl font-extrabold'>
            Get verified <VerifiedBadge kind='blue' />
          </h2>
          <p className='mt-1 mb-4 text-(--x-dim)'>
            Edit posts, write longer ones, reach more people and get paid for what you create.
          </p>
          <XButton look='accent' onClick={() => navigate(to.premium)}>
            Upgrade to Premium
          </XButton>
        </div>
      </div>
    );
  const plan = PLANS[membership.plan];
  const missing = me && reviewOf({ ...me, joinedAt: 0 }, clock.now());
  return (
    <div className='flex flex-col gap-4 p-4'>
      <div className='rounded-2xl border border-(--x-line) p-5'>
        <h2 className='flex items-center gap-1 text-xl font-extrabold'>
          {plan.name} {plan.badge && <VerifiedBadge kind={plan.badge} />}
        </h2>
        <p className='mt-1 text-(--x-dim)'>
          {usd(plan[membership.interval])} per {membership.interval}
        </p>
        <p className='mt-3'>
          {membership.until
            ? `Canceled. Your features stay on until ${fullDate(membership.until)}.`
            : me?.verified !== 'none'
              ? 'Your account is verified.'
              : membership.reviewAt && !membership.reviewedAt
                ? missing
                  ? `Before we can verify your account, ${missing}.`
                  : 'Your account is being reviewed. The checkmark appears when that is done.'
                : plan.badge
                  ? 'Your last review found something to fix. Check your notifications.'
                  : 'Basic doesn’t include a checkmark.'}
        </p>
      </div>
      <div className='flex flex-wrap gap-2'>
        <XButton onClick={() => navigate(to.premium)}>
          {membership.until ? 'Subscribe again' : 'Change plan'}
        </XButton>
        {!membership.until && (
          <XButton look='outline-danger' onClick={() => setAsking(true)}>
            Cancel subscription
          </XButton>
        )}
      </div>
      {membership.plan === 'org_full' && <Affiliates />}
      <ConfirmDialog
        open={asking}
        onCancel={() => setAsking(false)}
        title='Cancel your subscription?'
        text='You keep your features until the end of the period you paid for. After that your checkmark, longer posts and creator earnings stop.'
        confirm='Cancel subscription'
        danger
        cancel='Keep Premium'
        onConfirm={() => {
          setAsking(false);
          leave();
          toast('Your subscription was canceled.');
        }}
      />
    </div>
  );
}
