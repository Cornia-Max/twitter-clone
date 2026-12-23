import { useState } from 'react';
import { Check, CreditCard } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { useMethodOnFile } from '@/world/methods';
import { money, usd } from '@/world/money';
import { describeSource, PayWith } from '@/ui/pay-with';
import { longDay } from '../kit/status';
import { payLook } from '../domains/buy';
import {
  changeMethod,
  downgrade,
  invoicesIn,
  proPrice,
  upgrade,
  usePeriodUsage,
  usePlan
} from '../engine/plan';
import { SERVICE, vercel } from '../engine/state';
import { overageCents, PRO_PRICE } from '../engine/usage';
import { Button, TextLink } from '../kit/controls';
import { Card, Modal, Note, Pill, Setting } from '../kit/surface';
import { useNav } from '../nav';
import type { PaySource } from '@/contracts/money';

function Upgrade({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const { used } = vercel.use((s) => ({ used: s.trialUsed }));
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      open={open}
      onClose={() => {
        setError(null);
        onClose();
      }}
      title={used ? 'Upgrade to Pro' : 'Start your Pro Trial'}
      text={
        used
          ? `${usd(proPrice())} per month with $20 of included usage credit. You are charged now.`
          : `14 days free, then ${usd(proPrice())} per month with $20 of included usage credit. Downgrade before the trial ends and nothing is charged.`
      }
      action={used ? `Pay ${usd(proPrice())}` : 'Start Trial'}
      disabled={!source}
      onAction={() => {
        if (!source) return;
        const problem = upgrade(source, !used);
        setError(problem);
        if (problem) return;
        toast(used ? 'Welcome to Pro' : 'Your Pro trial has started');
        onClose();
      }}
    >
      <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
      {error && (
        <Note kind='error' className='mt-4'>
          {error}
        </Note>
      )}
    </Modal>
  );
}

const PLANS = [
  {
    id: 'hobby',
    name: 'Hobby',
    price: 'Free',
    lines: [
      '100 GB Fast Data Transfer',
      '1M Edge Requests',
      '1M Function Invocations',
      '30 days of Web Analytics',
      'Community support'
    ]
  },
  {
    id: 'pro',
    name: 'Pro',
    price: `${usd(PRO_PRICE)} / month`,
    lines: [
      '1 TB Fast Data Transfer',
      '10M Edge Requests',
      '$20 of included usage credit',
      'Longer Web Analytics',
      'Email support'
    ]
  }
] as const;

export function BillingSettings(): React.JSX.Element {
  const { go, team } = useNav();
  const { plan, subscription } = usePlan();
  const { used, to } = usePeriodUsage();
  const onFile = useMethodOnFile(SERVICE);
  const now = useNow(60_000);
  const { invoices } = money.use((s) => ({ invoices: s.txns }));
  const list = invoicesIn(invoices);
  const [dialog, setDialog] = useState<'upgrade' | 'downgrade' | 'method' | null>(null);
  const [method, setMethod] = useState<PaySource | null>(null);
  const openMethod = (): void => {
    setMethod(onFile);
    setDialog('method');
  };
  const pro = subscription?.amountCents ?? proPrice();
  const trial = subscription?.trialUntil && subscription.trialUntil > now;
  const over = plan === 'pro' ? overageCents(used) : 0;
  return (
    <>
      {subscription?.status === 'past_due' && (
        <Note
          kind='error'
          action={
            <Button size='small' look='secondary' onClick={openMethod}>
              Change
            </Button>
          }
        >
          The last payment for Pro failed. Choose another payment method so that your team stays on Pro.
        </Note>
      )}
      <div className='grid gap-4 @2xl:grid-cols-2'>
        {PLANS.map((p) => (
          <Card key={p.id} className='flex flex-col p-5'>
            <div className='flex items-center gap-2'>
              <h2 className='text-xl font-semibold tracking-[-0.02em]'>{p.name}</h2>
              {plan === p.id && <Pill tone='blue'>{trial ? 'Trial' : 'Current Plan'}</Pill>}
            </div>
            <p className='mt-1 text-(--muted)'>{p.id === 'pro' ? `${usd(pro)} / month` : p.price}</p>
            <ul className='mt-4 mb-6 flex-1 space-y-2'>
              {p.lines.map((line) => (
                <li key={line} className='flex gap-2'>
                  <Check size={16} className='mt-0.5 shrink-0 text-(--muted)' /> {line}
                </li>
              ))}
            </ul>
            {plan === p.id ? (
              <p className='leading-6 text-(--muted)'>
                {p.id === 'hobby'
                  ? 'For personal, non-commercial projects.'
                  : trial
                    ? `Your trial ends on ${longDay(subscription.trialUntil!)}.`
                    : `Next invoice on ${longDay(to)}: ${usd(pro + over)}.`}
              </p>
            ) : p.id === 'pro' ? (
              <Button onClick={() => setDialog('upgrade')}>Upgrade</Button>
            ) : (
              <Button look='secondary' onClick={() => setDialog('downgrade')}>
                Downgrade
              </Button>
            )}
          </Card>
        ))}
      </div>
      <Setting
        title='Payment Method'
        text='Used for your plan, on-demand usage and domains.'
        action={
          <Button size='small' look='secondary' onClick={openMethod}>
            {onFile ? 'Change' : 'Add Payment Method'}
          </Button>
        }
      >
        <p className='flex items-center gap-3 rounded-lg px-4 py-3 shadow-[0_0_0_1px_var(--edge)]'>
          <CreditCard size={18} className='text-(--muted)' />
          {onFile ? (describeSource(onFile)?.title ?? 'Payment method') : 'No payment method yet'}
        </p>
      </Setting>
      <Setting
        title='Invoices'
        note={
          <>
            A question about a charge? <TextLink onClick={() => go('/support')}>Contact support</TextLink>
          </>
        }
        action={
          <Button size='small' look='secondary' onClick={() => go(team('usage'))}>
            View Usage
          </Button>
        }
      >
        {list.length ? (
          <div className='overflow-x-auto'>
            <table className='w-full text-left'>
              <thead className='text-[13px] text-(--muted)'>
                <tr className='[&>th]:py-2 [&>th]:pr-4 [&>th]:font-normal'>
                  <th>Date</th>
                  <th>Description</th>
                  <th>Status</th>
                  <th className='pr-0! text-right'>Amount</th>
                </tr>
              </thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.id} className='border-t border-(--edge) [&>td]:py-2.5 [&>td]:pr-4'>
                    <td className='whitespace-nowrap'>{longDay(t.at)}</td>
                    <td>{t.memo ?? 'Vercel Pro'}</td>
                    <td>
                      <Pill tone={t.status === 'refunded' ? 'amber' : 'blue'}>
                        {t.status === 'refunded' ? 'Refunded' : 'Paid'}
                      </Pill>
                    </td>
                    <td className='pr-0! text-right tabular-nums'>{usd(-t.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className='rounded-lg bg-(--hover) px-4 py-6 text-center text-(--muted)'>
            You have no invoices yet.
          </p>
        )}
      </Setting>
      {dialog === 'upgrade' && <Upgrade open onClose={() => setDialog(null)} />}
      <Modal
        open={dialog === 'downgrade'}
        onClose={() => setDialog(null)}
        title='Downgrade to Hobby'
        text={
          trial
            ? 'Your trial ends now. Nothing is charged.'
            : `Pro ends now and the running month is not paid back.${over > 0 ? ` On-demand usage of ${usd(over)} is charged today.` : ''} Projects over the Hobby limits are paused.`
        }
        action='Downgrade'
        look='danger'
        onAction={() => {
          downgrade();
          setDialog(null);
          toast('Your team is on the Hobby plan');
        }}
      />
      <Modal
        open={dialog === 'method'}
        onClose={() => setDialog(null)}
        title='Payment Method'
        action='Save'
        disabled={!method}
        onAction={() => {
          if (method) changeMethod(method);
          setDialog(null);
          setMethod(null);
        }}
      >
        <PayWith value={method} onChange={setMethod} appearance={payLook} />
      </Modal>
    </>
  );
}
