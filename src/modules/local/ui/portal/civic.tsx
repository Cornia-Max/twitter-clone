import { useState } from 'react';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import {
  applyForPermit,
  FREE_WATTS,
  homeLoad,
  NIGHT_LIMIT,
  permitFee,
  permitTitle
} from '../../engine/civic';
import { cancelPolicy, insure, premium } from '../../engine/insurance';
import { cash, toCents } from '../../engine/money';
import { day } from '../../engine/notices';
import { local } from '../../engine/state';
import { Button, Card, Notice } from './look';
import type { PaySource } from '@/contracts/money';
import type { Permit } from '../../engine/state';

const KINDS: Permit['kind'][] = ['power', 'noise', 'business'];
const RESULT: Record<Permit['status'], string> = {
  pending: 'In review',
  granted: 'Granted',
  refused: 'Refused'
};

export function PermitsPage(): React.JSX.Element {
  const { permits, dwelling } = local.use((s) => s);
  const [kind, setKind] = useState<Permit['kind']>('power');
  const [about, setAbout] = useState('');
  const [source, setSource] = useState<PaySource | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fee = permitFee(kind);
  const load = homeLoad();
  const pending = permits.some((permit) => permit.kind === kind && permit.status === 'pending');
  return (
    <div className='mx-auto grid max-w-[720px] grid-cols-[minmax(0,1fr)] gap-5'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>Permits</h1>
      <p>
        In a residential building equipment may draw up to {FREE_WATTS / 1000} kW and be heard next door with
        at most {NIGHT_LIMIT} dB at night without asking. Beyond that you need a permit.
        {load.watts > 0 &&
          ` Your equipment draws ${(load.watts / 1000).toFixed(1)} kW, about ${Math.round(load.decibels)} dB next door.`}
      </p>
      {permits.length > 0 && (
        <Card title='Your applications'>
          <ul>
            {[...permits].reverse().map((permit) => (
              <li key={permit.id} className='border-t border-(--line) py-3 first:border-0'>
                <div className='flex justify-between gap-3 font-semibold'>
                  <span className='first-letter:uppercase'>{permitTitle(permit.kind)}</span>
                  <span>{RESULT[permit.status]}</span>
                </div>
                <p className='text-[14px] text-(--soft)'>
                  Filed {day(permit.appliedAt)}
                  {permit.status === 'pending' && `, decision expected ${day(permit.decideAt)}`}
                </p>
                {permit.reason && <p className='mt-1 text-[15px]'>{permit.reason}</p>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title='New application'>
        <div className='grid gap-4'>
          <label className='block'>
            <span className='block font-semibold'>What do you need?</span>
            <select
              value={kind}
              onChange={(event) => setKind(event.target.value as Permit['kind'])}
              className='mt-1 h-11 w-full rounded-(--btn-r) border border-(--line) bg-white px-3'
            >
              {KINDS.map((one) => (
                <option key={one} value={one}>
                  {permitTitle(one).replace(/^./, (first) => first.toUpperCase())}
                </option>
              ))}
            </select>
          </label>
          <label className='block'>
            <span className='block font-semibold'>Describe it</span>
            <span className='block text-[14px] text-(--soft)'>
              Equipment, power in kW, noise and hours, who installs it, how neighbours are protected. Address:{' '}
              {dwelling?.address}
            </span>
            <textarea
              value={about}
              onChange={(event) => setAbout(event.target.value)}
              rows={6}
              maxLength={900}
              className='mt-1 w-full rounded-(--btn-r) border border-(--line) p-3 outline-none focus:border-(--main)'
            />
          </label>
          <PayWith value={source} onChange={setSource} autoSelect variant='select' label='Fee paid with' />
          {message && (pending || !message.ok) && (
            <Notice tone={message.ok ? 'good' : 'bad'}>{message.text}</Notice>
          )}
          <Button
            disabled={!source || about.trim().length < 20 || pending}
            onClick={() => {
              if (!source) return;
              const result = applyForPermit(kind, about, source);
              setMessage(
                result.ok
                  ? { ok: true, text: 'Filed. You get the decision by mail within about a week.' }
                  : { ok: false, text: result.message }
              );
              if (result.ok) setAbout('');
            }}
          >
            {pending ? 'An application is in review' : `File and pay ${cash(fee.amount, fee.currency)}`}
          </Button>
        </div>
      </Card>
    </div>
  );
}

const COVERS = [15_000, 30_000, 50_000, 100_000, 250_000];

export function InsurancePage(): React.JSX.Element {
  const { policy, dwelling } = local.use((s) => s);
  const [level, setLevel] = useState(1);
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  const cover = COVERS[level] * 100;
  const { amount, currency } = premium(cover);
  if (policy)
    return (
      <div className='mx-auto grid max-w-[640px] grid-cols-[minmax(0,1fr)] gap-5'>
        <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>Your policy</h1>
        <Card title='Home contents'>
          <dl className='grid grid-cols-[auto_1fr] gap-x-6 gap-y-1'>
            <dt className='text-(--soft)'>Policy</dt>
            <dd>{policy.number}</dd>
            <dt className='text-(--soft)'>Address</dt>
            <dd>{dwelling?.address}</dd>
            <dt className='text-(--soft)'>Cover per claim</dt>
            <dd>{usd(policy.coverCents)}</dd>
            <dt className='text-(--soft)'>Deductible</dt>
            <dd>{usd(policy.deductibleCents)}</dd>
            <dt className='text-(--soft)'>Since</dt>
            <dd>{day(policy.since)}</dd>
          </dl>
          <p className='mt-4 text-[15px] text-(--soft)'>
            To claim, tell us in the chat what happened, when, and what was damaged.
          </p>
          <Button tone='line' className='mt-5' onClick={() => cancelPolicy()}>
            Cancel policy
          </Button>
        </Card>
      </div>
    );
  return (
    <div className='mx-auto grid max-w-[640px] grid-cols-[minmax(0,1fr)] gap-5'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>
        Insure what is in your home
      </h1>
      <Card title={dwelling?.address ?? 'Your home'}>
        <label className='block'>
          <span className='flex justify-between font-semibold'>
            <span>Your belongings are worth</span>
            <span>{usd(cover)}</span>
          </span>
          <input
            type='range'
            min={0}
            max={COVERS.length - 1}
            value={level}
            onChange={(event) => setLevel(Number(event.target.value))}
            className='mt-2 w-full accent-(--main)'
          />
        </label>
        <p className='mt-3 font-(family-name:--head) text-[34px] leading-[44px] font-bold'>
          {cash(amount, currency)} <span className='text-[17px] font-normal'>a month</span>
        </p>
        <p className='text-(--soft)'>
          Fire, theft, burst pipes, storm, power surge. Deductible {usd(500_00)} per claim. Cancel at any
          time.
          {currency !== 'USD' && ` ${usd(toCents(amount, currency))} are charged today.`}
        </p>
      </Card>
      <Card title='Payment method'>
        <PayWith value={source} onChange={setSource} autoSelect />
      </Card>
      {error && <Notice tone='bad'>{error}</Notice>}
      <Button
        disabled={!source}
        onClick={() => {
          const result = source && insure(cover, source);
          if (result && !result.ok) setError(result.message);
        }}
      >
        Buy policy
      </Button>
    </div>
  );
}
