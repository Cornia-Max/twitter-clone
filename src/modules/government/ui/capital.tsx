import { useId, useState } from 'react';
import cn from 'clsx';
import { seatOf } from '@/world/governments/seats';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { SimMark } from '@/ui/sim-mark';
import {
  dismiss,
  donate,
  giftRules,
  hire,
  notAllowed,
  offersIn,
  registerOf,
  sendOut
} from '../engine/capital';
import { government } from '../engine/state';
import type { PaySource } from '@/contracts/money';
import type { ReactNode } from 'react';
import type { Voice } from '../engine/state';

const day = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

const Card = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <div className='rounded-lg border border-[#d6d3d1] bg-white p-4 text-[15px]'>{children}</div>
);
const Problem = ({ text }: { text: string }): React.JSX.Element | null =>
  text ? (
    <p role='alert' className='mt-2 text-sm font-medium text-[#b91c1c]'>
      {text}
    </p>
  ) : null;
const main = 'min-h-11 rounded bg-[#1f2a44] px-5 font-semibold text-white disabled:opacity-50';
const quiet = 'min-h-11 rounded border border-[#1f2a44] px-4 text-sm font-medium text-[#1f2a44]';

/** Who can speak for the player there, and what the law there says about giving money to a party. */
export function Capital({ country }: { country: string }): React.JSX.Element | null {
  const { voices = [] } = government.use();
  if (country === 'UN') return null;
  const voice = voices.find((one) => one.country === country && !one.endedAt);
  return (
    <>
      <section className='mb-6'>
        <h2 className='mb-2 text-lg font-semibold'>
          Somebody in {seatOf(country)?.city ?? 'the capital'} who speaks for you
        </h2>
        {voice ? <Hired voice={voice} /> : <Offers country={country} />}
      </section>
      <Gifts country={country} />
    </>
  );
}

function Offers({ country }: { country: string }): React.JSX.Element {
  const [chosen, setChosen] = useState<string | null>(null);
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  return (
    <Card>
      <p className='mb-3 text-sm text-[#57534e]'>
        They see ministers and offices for you, tell you what they really want, and your letters are read
        sooner. {registerOf(country)}
      </p>
      <ul className='divide-y divide-[#e7e5e4]'>
        {offersIn(country).map((offer) => (
          <li key={offer.id} className='py-3 first:pt-0 last:pb-0'>
            <div className='flex gap-3'>
              <img src={offer.avatarUrl} alt='' className='size-12 shrink-0 rounded-full bg-[#e7e5e4]' />
              <div className='min-w-0 flex-1'>
                <p className='font-semibold'>{offer.name}</p>
                <p className='text-sm text-[#57534e]'>{offer.firm}</p>
                <p className='mt-1 text-sm'>{offer.about}</p>
                <p className='mt-1 text-sm font-semibold'>{usd(offer.monthlyCents)} a month</p>
              </div>
            </div>
            {chosen === offer.id ? (
              <div className='mt-3'>
                <PayWith value={source} onChange={setSource} showBalance />
                <Problem text={error} />
                <div className='mt-3 flex flex-wrap gap-2'>
                  <button
                    className={main}
                    disabled={!source}
                    onClick={() => {
                      if (!source) return;
                      const result = hire(country, offer.id, source);
                      if (!result.ok) setError(result.message);
                    }}
                  >
                    Hire and pay {usd(offer.monthlyCents)}
                  </button>
                  <button className={quiet} onClick={() => setChosen(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                className={cn(quiet, 'mt-3')}
                onClick={() => {
                  setError('');
                  setChosen(offer.id);
                }}
              >
                Hire {offer.name.split(' ')[0]}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Hired({ voice }: { voice: Voice }): React.JSX.Element {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [ending, setEnding] = useState(false);
  const busy = voice.errands.some(({ report }) => !report);
  return (
    <Card>
      <p className='font-semibold'>{voice.name}</p>
      <p className='text-sm text-[#57534e]'>
        Speaks for {voice.client} since {day(voice.since)}, {usd(voice.monthlyCents)} a month
      </p>
      {[...voice.errands].reverse().map(({ id, at, text: wanted, report }) => (
        <div key={id} className='mt-3 border-t border-[#e7e5e4] pt-3'>
          <p className='text-xs text-[#57534e]'>You, {day(at)}</p>
          <p>{wanted}</p>
          {report ? (
            <div className='mt-2 rounded bg-[#f7f5f0] p-3'>
              <p className='flex flex-wrap items-center gap-2 text-xs text-[#57534e]'>
                <span>
                  {voice.name}, {day(report.at)}. Saw {report.with.split(' ').slice(0, -1).join(' ')}{' '}
                  <span className='whitespace-nowrap'>
                    {report.with.split(' ').at(-1)} <SimMark provenance='simulated' />
                  </span>
                </span>
              </p>
              <p className='mt-1 whitespace-pre-wrap'>{report.text}</p>
            </div>
          ) : (
            <p className='mt-1 text-sm text-[#57534e]'>On the way. You hear back within two days.</p>
          )}
        </div>
      ))}
      {!busy && (
        <div className='mt-3'>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            aria-label='What they should achieve'
            placeholder='What should they bring up, and with whom?'
            className='w-full rounded border border-[#a8a29e] bg-white p-3 text-base'
          />
          <Problem text={error} />
          <button
            className={cn(main, 'mt-2')}
            disabled={!text.trim()}
            onClick={() => {
              const result = sendOut(voice.id, text);
              setError(result.ok ? '' : result.message);
              if (result.ok) setText('');
            }}
          >
            Send them
          </button>
        </div>
      )}
      <div className='mt-4 flex flex-wrap items-center gap-2'>
        {ending ? (
          <>
            <span className='text-sm'>No more fees, and nobody speaks for you there.</span>
            <button className={quiet} onClick={() => dismiss(voice.id)}>
              End it
            </button>
            <button className={quiet} onClick={() => setEnding(false)}>
              Keep them
            </button>
          </>
        ) : (
          <button className={quiet} onClick={() => setEnding(true)}>
            End the contract
          </button>
        )}
      </div>
    </Card>
  );
}

function Gifts({ country }: { country: string }): React.JSX.Element | null {
  const rules = giftRules(country);
  const { gifts = [] } = government.use();
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const field = useId();
  if (!rules) return null;
  const cents = Math.round(Number(amount.replace(/[$,\s]/g, '')) * 100) || 0;
  // From the first dollar on, when the law there takes nothing at all from somebody like the player.
  const closed = notAllowed(country, 100);
  const mine = gifts.filter((gift) => gift.country === country);
  return (
    <section className='mb-6'>
      <h2 className='mb-2 text-lg font-semibold'>Give money to a party</h2>
      <Card>
        <p>{rules.law}</p>
        <p className='mt-1 text-sm text-[#57534e]'>
          {rules.open} A donation buys no decision. The real parties get nothing: this is play money.
        </p>
        {closed ? (
          <p className='mt-3 rounded border-l-4 border-[#b45309] bg-[#fff7e6] p-3 font-medium'>{closed}</p>
        ) : (
          <>
            <label htmlFor={`${field}to`} className='mt-3 block text-sm font-medium'>
              To
            </label>
            <select
              id={`${field}to`}
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className='mt-1 min-h-11 w-full rounded border border-[#a8a29e] bg-white px-3 text-base'
            >
              <option value=''>Choose a party</option>
              {rules.parties.map((party) => (
                <option key={party}>{party}</option>
              ))}
            </select>
            <label htmlFor={`${field}amount`} className='mt-3 block text-sm font-medium'>
              Amount in US dollars
            </label>
            <input
              id={`${field}amount`}
              inputMode='decimal'
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder='100'
              className='mt-1 mb-3 min-h-11 w-full rounded border border-[#a8a29e] bg-white px-3 text-base'
            />
            <PayWith value={source} onChange={setSource} showBalance />
            <Problem text={error} />
            <button
              className={cn(main, 'mt-3')}
              disabled={!source || !cents || !to}
              onClick={() => {
                if (!source) return;
                const result = donate(country, to, cents, source);
                setError(result.ok ? '' : result.message);
                setDone(result.ok ? `${usd(cents)} given to ${to}. The receipt is in your mail.` : '');
                if (result.ok) setAmount('');
              }}
            >
              Give {cents ? usd(cents) : ''}
            </button>
            {done && <p className='mt-2 text-sm font-medium text-[#14532d]'>{done}</p>}
          </>
        )}
        {mine.length > 0 && (
          <ul className='mt-4 space-y-1 border-t border-[#e7e5e4] pt-3 text-sm'>
            {mine.map((gift) => (
              <li key={gift.id}>
                {day(gift.at)}, {gift.to}: {usd(gift.cents)}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
