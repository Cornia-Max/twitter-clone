import { useState } from 'react';
import { Banknote, Landmark } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { balance } from '../../engine/ledger';
import { flows } from '../../engine/state';
import { PayoutBadge, utcDay } from '../kit/format';
import { useNav } from '../kit/nav';
import { useBankLabel } from '../dashboard/bank';
import { useDashboard } from '../dashboard/live';
import { PayoutDialog } from '../dashboard/payout-dialog';
import { AppTab } from './frame';
import { More, None, Row } from './parts';

export default function AppBalances(): React.JSX.Element {
  const { live, merchant } = useDashboard();
  const { go } = useNav();
  const now = useNow(60_000);
  const { payouts } = flows.use((s) => ({ payouts: s.payouts, ledger: s.ledger }));
  const [paying, setPaying] = useState(false);
  const [shown, setShown] = useState(20);
  const bank = useBankLabel(live ? merchant.activation.bankAccountId : undefined);
  const money = balance(live, now);
  const mine = payouts.filter((p) => p.live === live);
  const rows: [string, number, boolean][] = [
    ['Available to pay out', money.availableCents, true],
    ['On the way to bank', money.inTransitCents, false],
    ['Available soon', money.pendingCents, false],
    ['Total', money.totalCents, true]
  ];
  return (
    <AppTab title='Balances'>
      <div className='border-b border-[#ebeef1] px-2 pt-1 pb-4'>
        <div className='rounded-md bg-[#f5f6f8] p-4'>
          {rows.map(([label, cents, strong]) => (
            <p
              key={label}
              className={`mb-4 flex justify-between text-[15px] leading-6 tabular-nums ${strong ? 'font-medium' : 'text-[#596171]'}`}
            >
              {label} <span>{usd(cents)}</span>
            </p>
          ))}
          <button
            type='button'
            disabled={money.availableCents < 100 || (live && !!merchant.hold?.payouts)}
            onClick={() => setPaying(true)}
            className='flex h-11 w-full items-center justify-center gap-2 rounded-md bg-white text-[16px] font-medium shadow-[0_0_0_1px_#d8dee4,0_1px_2px_#0000000f] active:bg-[#f7f8fa] disabled:text-[#a3acba]'
          >
            <Banknote size={18} />
            Pay out funds
          </button>
          {live && merchant.hold?.payouts && (
            <button
              type='button'
              onClick={() => go('/account/status')}
              className='mt-3 text-left text-[14px] text-[#b3093c]'
            >
              Payouts are paused. Review your account.
            </button>
          )}
        </div>
      </div>
      <section className='px-4 pt-5'>
        <h2 className='text-[20px] font-bold'>Payouts</h2>
        {mine.length === 0 && <None>Your payouts appear here once your first sales have settled.</None>}
        {mine.slice(0, shown).map((p) => (
          <Row key={p.id} onClick={() => go(`/payouts/${p.id}`)}>
            <span className='flex items-center gap-2 text-[15px] leading-6 font-medium tabular-nums'>
              {usd(p.amountCents)} <PayoutBadge payout={p} />
            </span>
            <span className='block text-[14px] leading-7 text-[#596171]'>
              {p.status === 'paid' ? 'Deposited' : 'Expected'} {utcDay(p.arrivesAt)}
            </span>
            <span className='flex items-center gap-2 text-[14px] text-[#414552]'>
              <span className='grid size-[22px] place-items-center rounded bg-[#cff5f6]/70 text-[#0055bc]'>
                <Landmark size={13} />
              </span>
              •• {p.bankLast4}
            </span>
          </Row>
        ))}
        <More hidden={mine.length - shown} onClick={() => setShown(shown + 30)} />
      </section>
      {paying && <PayoutDialog live={live} bank={bank} onClose={() => setPaying(false)} />}
    </AppTab>
  );
}
