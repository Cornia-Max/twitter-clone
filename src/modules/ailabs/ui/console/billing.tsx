import { useState } from 'react';
import { toast } from '@/os/api';
import { usd } from '@/world/money';
import { describeSource, PayWith } from '@/ui/pay-with';
import { buyCredits, dollars, edit, nextTier, paidCents, tierOf } from '../../engine/dev/orgs';
import { FIELD, Main, Outline, TextLink } from '../chat/kit';
import { Card, Chip, Empty, Modal, PageBody, Problem, TH, useConsole } from './kit';
import { DOCS } from './vendor';
import { openUrl } from '@/os/api';
import type { PaySource } from '@/contracts/money';

const cents = (text: string): number => Math.round(Number(text.replace(/[$,\s]/g, '')) * 100);
const MOST = 1_000_000;

const Amount = ({
  label,
  value,
  onChange,
  hint
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
}): React.JSX.Element => (
  <label className='grid gap-1.5'>
    <span className='font-medium'>{label}</span>
    <span className='relative'>
      <span className='absolute top-2 left-3 text-[15px] leading-6 text-(--soft)'>$</span>
      <input
        inputMode='decimal'
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/[^\d.,]/g, ''))}
        className={`${FIELD} pl-7! tabular-nums`}
      />
    </span>
    {hint && <span className='text-[13px] text-(--soft)'>{hint}</span>}
  </label>
);

function BuyCredits({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { org, info } = useConsole();
  const [amount, setAmount] = useState('25.00');
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const total = cents(amount);
  const pay = (): void => {
    if (!source) return setError('Choose how you want to pay.');
    if (!Number.isFinite(total)) return setError('Enter an amount.');
    if (total > MOST) return setError(`The most you can buy at once is ${usd(MOST)}.`);
    setPaying(true);
    const result = buyCredits(org.id, total, source);
    setPaying(false);
    if (!result.ok) return setError(result.message);
    toast(`${usd(total)} in credits added`);
    onClose();
  };
  return (
    <Modal title='Add to credit balance' onClose={onClose}>
      <div className='grid grid-cols-[minmax(0,1fr)] gap-4'>
        <Amount
          label='Amount to add'
          value={amount}
          hint={`Enter an amount between ${usd(info.minimumCents)} and ${usd(MOST)}`}
          onChange={(value) => {
            setAmount(value);
            setError(null);
          }}
        />
        <div>
          <p className='mb-1.5 font-medium'>Payment method</p>
          <PayWith
            autoSelect
            value={source}
            onChange={(value) => {
              setSource(value);
              setError(null);
            }}
          />
        </div>
        {error && <Problem>{error}</Problem>}
        <div className='flex items-center justify-between border-t border-(--line) pt-4 font-medium'>
          <span>Total</span>
          <span className='tabular-nums'>{Number.isFinite(total) ? usd(total) : '—'}</span>
        </div>
        <div className='flex justify-end gap-2'>
          <Outline onClick={onClose}>Cancel</Outline>
          <Main disabled={!source || paying} onClick={pay}>
            Buy credits
          </Main>
        </div>
        <p className='text-xs leading-4.5 text-(--soft)'>
          Credits expire one year after the purchase and cannot be refunded.
        </p>
      </div>
    </Modal>
  );
}

function AutoReload({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { org, info } = useConsole();
  const now = org.autoReload;
  const [below, setBelow] = useState(((now?.belowCents ?? 500) / 100).toFixed(2));
  const [to, setTo] = useState(((now?.toCents ?? 2500) / 100).toFixed(2));
  const [source, setSource] = useState<PaySource | null>(now?.source ?? null);
  const [error, setError] = useState<string | null>(null);
  const save = (): void => {
    const [low, high] = [cents(below), cents(to)];
    if (!source) return setError('Choose how you want to pay.');
    if (!(low >= info.minimumCents))
      return setError(`The lower amount has to be at least ${usd(info.minimumCents)}.`);
    if (!(high >= low + info.minimumCents))
      return setError(
        `The upper amount has to be at least ${usd(info.minimumCents)} more than the lower one.`
      );
    if (high > MOST) return setError(`The most is ${usd(MOST)}.`);
    edit(org.id, (draft) => {
      draft.autoReload = { belowCents: low, toCents: high, source };
    });
    toast('Automatic reload is on');
    onClose();
  };
  return (
    <Modal title='Auto reload' onClose={onClose}>
      <div className='grid grid-cols-[minmax(0,1fr)] gap-4'>
        <p className='text-(--soft)'>
          Credits are bought on their own after a request that leaves too few of them.
        </p>
        <Amount label='When the balance falls below' value={below} onChange={setBelow} />
        <Amount label='Bring it back up to' value={to} onChange={setTo} />
        <PayWith autoSelect variant='select' value={source} onChange={setSource} />
        {error && <Problem>{error}</Problem>}
        <div className='flex justify-end gap-2'>
          {now && (
            <Outline
              className='mr-auto text-(--danger)!'
              onClick={() => {
                edit(org.id, (draft) => void (draft.autoReload = null));
                onClose();
              }}
            >
              Turn off
            </Outline>
          )}
          <Outline onClick={onClose}>Cancel</Outline>
          <Main onClick={save}>Save</Main>
        </div>
      </div>
    </Modal>
  );
}

export function Billing(): React.JSX.Element {
  const { org, vendor, go } = useConsole();
  const [open, setOpen] = useState<'buy' | 'reload' | null>(null);
  const tier = tierOf(org);
  const next = nextTier(org);
  const paid = paidCents(org);
  return (
    <PageBody title='Billing' chip={<Chip>{`${/tier/i.test(tier.name) ? '' : 'Tier: '}${tier.name}`}</Chip>}>
      <div className='grid gap-4 @4xl/app:grid-cols-2'>
        <Card>
          <h2 className='font-medium'>Credit balance</h2>
          <p className='mt-2 text-[32px] leading-10 font-medium tabular-nums'>
            {dollars(Math.max(0, org.creditMicro))}
          </p>
          <p className='text-[13px] text-(--soft)'>
            {org.creditMicro > 0
              ? 'API requests use up this balance.'
              : 'API requests are rejected until you add credits.'}
          </p>
          <div className='mt-4 flex flex-wrap gap-2'>
            <Main onClick={() => setOpen('buy')}>
              {vendor === 'openai' ? 'Add to credit balance' : 'Buy credits'}
            </Main>
            <Outline onClick={() => openUrl(DOCS[vendor].pricing)}>Pricing</Outline>
          </div>
        </Card>
        <Card>
          <h2 className='flex items-center gap-2 font-medium'>
            Auto reload <Chip quiet={!org.autoReload}>{org.autoReload ? 'On' : 'Off'}</Chip>
          </h2>
          <p className='mt-2 leading-5 text-(--soft)'>
            {org.autoReload
              ? `When the balance falls below ${usd(org.autoReload.belowCents)}, it is brought back up to ${usd(org.autoReload.toCents)} with ${describeSource(org.autoReload.source)?.title ?? 'a card that is no longer there'}.`
              : 'When your balance reaches $0, requests stop working. Reload credits automatically to keep your programs running.'}
          </p>
          <Outline className='mt-4' onClick={() => setOpen('reload')}>
            {org.autoReload ? 'Change' : 'Set up'}
          </Outline>
        </Card>
      </div>
      <p className='mt-4 text-(--soft)'>
        {next
          ? `${usd(Math.max(0, next.fromCents - paid))} more in credit purchases takes this organization to ${next.name}. `
          : 'This organization has the highest limits. '}
        <TextLink onClick={() => go('limits')}>See limits</TextLink>
      </p>
      <h2 className='mt-8 mb-2 text-[16px] font-semibold'>History</h2>
      {org.purchases.length ? (
        <table className='w-full tabular-nums'>
          <thead>
            <tr className='border-b border-(--line)'>
              <th className={TH}>Date</th>
              <th className={TH}>Description</th>
              <th className={`${TH} text-right!`}>Amount</th>
              <th className={`${TH} w-24 text-right!`}>Status</th>
            </tr>
          </thead>
          <tbody>
            {org.purchases.map(({ id, at, cents: amount, note, kind }) => (
              <tr key={id} className='h-11 border-b border-(--line) last:border-0'>
                <td className='text-(--soft)'>
                  {new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' })}
                </td>
                <td>{note}</td>
                <td className='text-right'>{usd(amount)}</td>
                <td className='text-right text-(--soft)'>{kind === 'grant' ? 'Granted' : 'Paid'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty title='No purchases yet' text='Receipts are also sent to your email address.' />
      )}
      {open === 'buy' && <BuyCredits onClose={() => setOpen(null)} />}
      {open === 'reload' && <AutoReload onClose={() => setOpen(null)} />}
    </PageBody>
  );
}
