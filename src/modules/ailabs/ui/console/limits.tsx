import { useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import { useNow, DAY } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { count, plural } from '@/ui/format';
import { usd } from '@/world/money';
import { modelsOf } from '../../engine/dev/answer';
import { dollars, edit, monthStart, nextMonth, spentMicro, tierOf } from '../../engine/dev/orgs';
import { FIELD, Main, Outline, TextLink } from '../chat/kit';
import { dollars as perMillion } from '../../engine/race/price';
import { Bar, Card, Chip, Modal, PageBody, Problem, TH, useConsole } from './kit';
import { DOCS } from './vendor';

function EditLimit({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { org } = useConsole();
  const most = tierOf(org).monthlyCents;
  const [text, setText] = useState(org.ownLimitCents === null ? '' : String(org.ownLimitCents / 100));
  const [error, setError] = useState<string | null>(null);
  const put = (value: number | null): void => {
    edit(org.id, (draft) => void (draft.ownLimitCents = value));
    onClose();
  };
  return (
    <Modal title='Edit spend limit' onClose={onClose}>
      <form
        className='grid gap-3'
        onSubmit={(event) => {
          event.preventDefault();
          const value = Math.round(Number(text.replace(/,/g, '')) * 100);
          if (!text.trim() || !Number.isFinite(value) || value < 100) setError('Enter at least $1.');
          else if (value > most) setError(`Your tier allows up to ${usd(most)} a month.`);
          else put(value);
        }}
      >
        <p className='text-(--soft)'>
          Requests are rejected once this much has been spent in a calendar month (UTC).
        </p>
        <input
          autoFocus
          inputMode='decimal'
          aria-label='Monthly limit in dollars'
          placeholder={(most / 100).toLocaleString('en-US')}
          value={text}
          onChange={(event) => setText(event.target.value.replace(/[^\d.,]/g, ''))}
          className={FIELD}
        />
        {error && <Problem>{error}</Problem>}
        <div className='flex justify-end gap-2'>
          {org.ownLimitCents !== null && (
            <Outline className='mr-auto' onClick={() => put(null)}>
              Remove limit
            </Outline>
          )}
          <Outline onClick={onClose}>Cancel</Outline>
          <Main type='submit'>Save</Main>
        </div>
      </form>
    </Modal>
  );
}

function Models(): React.JSX.Element {
  const { vendor } = useConsole();
  return (
    <table className='w-full tabular-nums'>
      <thead>
        <tr className='border-b border-(--line)'>
          <th className={TH}>Model</th>
          <th className={`${TH} text-right!`}>Context</th>
          <th className={`${TH} text-right!`}>Input / MTok</th>
          <th className={`${TH} text-right!`}>Output / MTok</th>
        </tr>
      </thead>
      <tbody>
        {modelsOf(vendor)
          .sort((a, b) => b.releasedAt - a.releasedAt)
          .slice(0, 12)
          .map((model) => (
            <tr key={model.id} className='h-11 border-b border-(--line) last:border-0'>
              <td>{model.name}</td>
              <td className='text-right'>{count(model.contextLength)}</td>
              <td className='text-right'>{perMillion(model.inputPerMUsd)}</td>
              <td className='text-right'>{perMillion(model.outputPerMUsd)}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

export function Limits(): React.JSX.Element {
  const { org, vendor, info, go } = useConsole();
  const [editing, setEditing] = useState(false);
  const now = useNow(60_000);
  const tier = tierOf(org);
  const limit = org.ownLimitCents ?? tier.monthlyCents;
  const spent = spentMicro(org, monthStart(now));
  const own = org.ownLimitCents !== null;
  return (
    <PageBody
      title={vendor === 'openai' ? 'Limits' : 'Rate limits'}
      chip={<Chip>{/tier/i.test(tier.name) ? tier.name : `Usage tier: ${tier.name}`}</Chip>}
    >
      <h2 className='mb-3 text-[16px] font-semibold'>Spend</h2>
      <Card>
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <div>
            <h3 className='flex flex-wrap items-center gap-2 text-[16px] font-medium'>
              Organization spend limit
              <Chip quiet={!own}>
                {own ? <Lock size={13} /> : <LockOpen size={13} />} {own ? 'Your limit' : 'Tier limit'}
              </Chip>
            </h3>
            <p className='mt-0.5 text-[13px] text-(--faint)'>
              Resets in {plural(Math.max(1, Math.ceil((nextMonth(now) - now) / DAY)), 'day')}
            </p>
          </div>
          <Outline className='rounded-full!' disabled={!tier.monthlyCents} onClick={() => setEditing(true)}>
            Edit spend limit
          </Outline>
        </div>
        <p className='mt-4 mb-3 text-[28px] leading-9 tabular-nums'>
          {dollars(spent)} / {usd(limit)}
        </p>
        <Bar share={limit ? spent / 1e4 / limit : 0} />
        <p className='mt-3 text-[13px] text-(--soft)'>
          {!tier.monthlyCents
            ? 'Only free requests are possible before the first credit purchase.'
            : own
              ? 'Reaching this limit stops all requests until next month.'
              : 'This is the most your tier can spend in a month. Set a lower limit of your own to be safe.'}
        </p>
      </Card>
      <h2 className='mt-8 mb-1 text-[16px] font-semibold'>Rate limits</h2>
      <p className='mb-2 text-(--soft)'>
        For all requests of this organization together.{' '}
        <TextLink onClick={() => openUrl(DOCS[vendor].limits)}>Read about limits</TextLink>
      </p>
      <table className='w-full tabular-nums'>
        <thead>
          <tr className='border-b border-(--line)'>
            <th className={TH}>Tier</th>
            <th className={`${TH} hidden @2xl/app:table-cell`}>Credit purchase</th>
            <th className={`${TH} text-right!`}>Requests / min</th>
            <th className={`${TH} text-right!`}>Tokens / min</th>
            <th className={`${TH} text-right!`}>Monthly</th>
          </tr>
        </thead>
        <tbody>
          {info.tiers.map((entry) => (
            <tr
              key={entry.id}
              aria-current={entry === tier || undefined}
              className='h-11 border-b border-(--line) last:border-0 aria-[current=true]:font-semibold'
            >
              <td>{entry.name}</td>
              <td className='hidden @2xl/app:table-cell'>
                {entry.fromCents ? `${usd(entry.fromCents).replace(/\.00$/, '')} in total` : 'None'}
              </td>
              <td className='text-right'>{count(entry.requestsPerMinute)}</td>
              <td className='text-right'>{count(entry.tokensPerMinute)}</td>
              <td className='text-right'>
                {entry.monthlyCents ? usd(entry.monthlyCents).replace(/\.00$/, '') : 'Free only'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Outline className='mt-4' onClick={() => go('billing')}>
        Buy credits
      </Outline>
      <h2 className='mt-8 mb-2 text-[16px] font-semibold'>Models</h2>
      <Models />
      {editing && <EditLimit onClose={() => setEditing(false)} />}
    </PageBody>
  );
}
