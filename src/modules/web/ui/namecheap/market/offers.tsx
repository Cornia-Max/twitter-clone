import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Check, Clock3, HandCoins, LockKeyhole } from 'lucide-react';
import { clock, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { useActor } from '@/world/actors';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { timeAgo } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { SimMark } from '@/ui/sim-mark';
import { cleanDomain, domainProblem } from '../../../engine';
import {
  acceptAsk,
  answerOwner,
  BROKER,
  CONTACT_FEE,
  costOf,
  isOver,
  makeOffer,
  names,
  payDeal,
  talkAbout,
  withdraw
} from '../../../engine/names';
import { REGISTRAR, SERVICE } from '../engine/state';
import { Button, Field, focus, Input, Modal, Notice, PANEL, payLook, Switch } from '../kit';
import type { DomainQuote } from '@/contracts/web';
import type { PaySource } from '@/contracts/money';
import type { Talk } from '../../../engine/names';
import type { Go } from '../shop/frame';

const OFFERS = '/domains/offers/';
export const offerPath = (name: string): string => `${OFFERS}?domain=${encodeURIComponent(name)}`;
const talkPath = (id: string): string => `${OFFERS}?id=${id}`;

const day = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** '12,500', '$12.5k' and '2m' as cents; undefined for nothing, NaN for something else. */
export function readMoney(text: string): number | undefined {
  const clean = text
    .trim()
    .toLowerCase()
    .replace(/[$\s,]|usd/g, '');
  if (!clean) return undefined;
  const [, digits, unit] = /^(\d+(?:\.\d+)?)(k|m|million|b)?$/.exec(clean) ?? [];
  if (!digits) return NaN;
  const times = unit === 'k' ? 1e3 : unit === 'b' ? 1e9 : unit ? 1e6 : 1;
  return Math.round(Number(digits) * times * 100);
}

const STATE: Record<Talk['stage'], [text: string, tone: string]> = {
  sent: ['Contacting the owner', 'bg-(--teal-soft) text-(--teal-ink)'],
  open: ['Negotiating', 'bg-[#fff0e6] text-[#b04300]'],
  agreed: ['Payment due', 'bg-(--orange) text-white'],
  paid: ['Transferring', 'bg-(--teal-soft) text-(--teal-ink)'],
  done: ['Yours', 'bg-(--green) text-white'],
  declined: ['Declined', 'bg-(--hair) text-(--muted)'],
  silent: ['No answer', 'bg-(--hair) text-(--muted)'],
  withdrawn: ['Withdrawn', 'bg-(--hair) text-(--muted)'],
  failed: ['Cancelled', 'bg-[#fdeeec] text-[#a32a1b]']
};
const State = ({ stage }: { stage: Talk['stage'] }): React.JSX.Element => (
  <span className={cn('shrink-0 rounded-sm px-2 py-1 text-[11px] font-bold uppercase', STATE[stage][1])}>
    {STATE[stage][0]}
  </span>
);

const PoweredBy = (): React.JSX.Element => (
  <p className='mt-10 text-center text-[13px] text-(--faint)'>
    Negotiations are run by our partner {BROKER}. Payments are held by Escrow.com.
  </p>
);

const heading = 'text-3xl font-light break-words text-(--muted)';

/** Asks the owner of a taken name for it. */
function NewOffer({ name, go }: { name: string; go: Go }): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const { credits } = names.use((s) => ({ credits: s.credits }));
  const [quote, setQuote] = useState<DomainQuote | null>();
  const [amount, setAmount] = useState('');
  const [words, setWords] = useState('');
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let open = true;
    void service('web')
      .checkDomain(name, REGISTRAR)
      .then(
        (q) => open && setQuote(q),
        () => open && setQuote(null)
      );
    return () => void (open = false);
  }, [name]);
  if (quote === undefined)
    return <div className='mx-auto mt-10 h-64 max-w-xl animate-pulse rounded bg-(--panel)' />;
  const label = quote?.sale?.priceCents;
  if (!quote?.taken)
    return (
      <div className='mx-auto max-w-xl px-5 py-12'>
        <h1 className={heading}>{name}</h1>
        <div className='mt-6 grid gap-5'>
          <Notice kind={quote?.available ? 'good' : 'warning'}>
            {quote?.available
              ? `${name} is free. You can register it right away.`
              : (quote?.reason ?? 'The registry did not answer. Try again in a moment.')}
          </Notice>
          <Button
            look='orange'
            className='h-11 justify-self-start'
            onClick={() => go(`/domains/registration/results/?domain=${encodeURIComponent(name)}`)}
          >
            {quote?.available ? `Register ${name}` : 'Back to the search'}
          </Button>
        </div>
      </div>
    );
  return (
    <div className='mx-auto max-w-xl px-5 py-10'>
      <h1 className={heading}>
        Make an offer for <b className='font-bold break-all text-(--strong)'>{name}</b>
      </h1>
      <p className='mt-3 leading-7 text-(--muted)'>
        {quote.reason}
        {quote.sale ? `, for sale at ${quote.sale.market}${label ? ` for ${usd(label)}` : ''}` : ''}. We send
        your offer to the owner. They can accept it, name a price of their own, or say no. We do not tell them
        who you are.
      </p>
      <form
        className='mt-7 grid grid-cols-[minmax(0,1fr)] gap-6'
        onSubmit={(event) => {
          event.preventDefault();
          if (!source) return;
          const answer = makeOffer(name, readMoney(amount) ?? NaN, words, source);
          if (typeof answer === 'string') return setError(answer);
          setMethodOnFile(SERVICE, source);
          go(talkPath(answer.id), { replace: true });
        }}
      >
        <Field label='Your offer in US dollars'>
          {(id) => (
            <span className='relative block'>
              <span className='absolute top-1/2 left-4 -translate-y-1/2 text-lg text-(--muted)'>$</span>
              <Input
                id={id}
                inputMode='decimal'
                autoComplete='off'
                placeholder='5,000'
                value={amount}
                className='h-13! pl-9! text-lg! font-bold'
                onChange={(event) => {
                  setAmount(event.target.value);
                  setError(null);
                }}
              />
            </span>
          )}
        </Field>
        <Field label='Message to the owner (optional)'>
          {(id) => (
            <textarea
              id={id}
              rows={3}
              maxLength={1500}
              value={words}
              onChange={(event) => setWords(event.target.value)}
              className={cn(
                focus,
                'w-full rounded-[3px] border border-[#cccccc] bg-white px-3 py-2 text-base text-(--ink) @md:text-sm'
              )}
            />
          )}
        </Field>
        <div>
          <p className='mb-3 text-sm leading-6 text-(--muted)'>
            {credits > 0 ? (
              <>Reaching the owner is free this time: you have a credit.</>
            ) : (
              <>
                Reaching the owner costs <b className='text-(--strong)'>{usd(CONTACT_FEE)}</b> once. If they
                cannot be reached in 7 days, you get a credit.
              </>
            )}
          </p>
          <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
        </div>
        {error && <Notice kind='error'>{error}</Notice>}
        <Button
          type='submit'
          look='orange'
          className='h-12 text-sm!'
          disabled={!readMoney(amount) || !source}
        >
          Send offer
        </Button>
      </form>
      <PoweredBy />
    </div>
  );
}

function PayBox({ talk, go }: { talk: Talk; go: Go }): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [autoRenew, setAutoRenew] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const cost = costOf(talk.agreedCents ?? 0);
  return (
    <section className='mt-6 rounded border-2 border-(--orange) p-5'>
      <h2 className='text-lg font-bold text-(--strong)'>
        You agreed on {usd(cost.price)}. Pay by {day(talk.payBy ?? 0)}
      </h2>
      <dl className='my-4 space-y-2 text-sm'>
        {[
          [talk.name, cost.price],
          [`${BROKER} commission`, cost.commission],
          ['Escrow.com fee', cost.escrow]
        ].map(([label, cents]) => (
          <div key={label} className='flex justify-between gap-4'>
            <dt className='min-w-0 break-all'>{label}</dt>
            <dd className='tabular-nums'>{usd(Number(cents))}</dd>
          </div>
        ))}
        <div className='flex justify-between border-t border-(--line) pt-3 text-lg font-bold text-(--strong)'>
          <dt>Total</dt>
          <dd className='tabular-nums'>{usd(cost.total)}</dd>
        </div>
      </dl>
      <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
      <span className='mt-4 flex items-center gap-3 text-sm text-(--muted)'>
        <Switch label='Auto-renew' on={autoRenew} onChange={setAutoRenew} />
        Renew it automatically every year
      </span>
      <p className='mt-4 flex gap-2 text-[13px] leading-5 text-(--muted)'>
        <LockKeyhole size={15} className='mt-0.5 shrink-0' /> The money stays in escrow until the domain is in
        your account. If the owner does not hand it over, you get all of it back.
      </p>
      {error && (
        <div className='mt-4'>
          <Notice kind='error'>{error}</Notice>
        </div>
      )}
      <Button
        look='orange'
        className='mt-5 h-12 w-full text-sm!'
        disabled={!source}
        onClick={() => {
          if (!source) return;
          const problem = payDeal(talk.id, source, autoRenew, true);
          if (problem) return setError(problem);
          setMethodOnFile(SERVICE, source);
          go(talkPath(talk.id), { replace: true });
        }}
      >
        Pay {usd(cost.total)} into escrow
      </Button>
    </section>
  );
}

function Reply({ talk }: { talk: Talk }): React.JSX.Element {
  const [amount, setAmount] = useState('');
  const [words, setWords] = useState('');
  const [error, setError] = useState<string | null>(null);
  const cents = readMoney(amount);
  return (
    <form
      className='mt-5 rounded bg-(--panel) p-4'
      onSubmit={(event) => {
        event.preventDefault();
        const problem = answerOwner(talk.id, words, cents);
        setError(problem);
        if (problem) return;
        setAmount('');
        setWords('');
      }}
    >
      <textarea
        rows={2}
        maxLength={1500}
        value={words}
        aria-label='Message to the owner'
        placeholder='Write to the owner'
        onChange={(event) => setWords(event.target.value)}
        className={cn(
          focus,
          'w-full rounded-[3px] border border-[#cccccc] bg-white px-3 py-2 text-base text-(--ink) placeholder:text-(--faint) @md:text-sm'
        )}
      />
      <div className='mt-2 flex gap-2'>
        <span className='relative min-w-0 flex-1'>
          <span className='absolute top-1/2 left-3 -translate-y-1/2 text-(--muted)'>$</span>
          <Input
            aria-label='New offer in US dollars'
            inputMode='decimal'
            autoComplete='off'
            placeholder='New offer (optional)'
            value={amount}
            className='h-11! pl-7!'
            onChange={(event) => {
              setAmount(event.target.value);
              setError(null);
            }}
          />
        </span>
        <Button type='submit' look='orange' className='h-11!' disabled={!words.trim() && cents === undefined}>
          {cents === undefined ? 'Send' : 'Send offer'}
        </Button>
      </div>
      {error && (
        <p role='alert' className='mt-2 text-[13px] text-(--red)'>
          {error}
        </p>
      )}
    </form>
  );
}

function Negotiation({ talk, go }: { talk: Talk; go: Go }): React.JSX.Element {
  const now = useNow(30_000);
  const [leaving, setLeaving] = useState(false);
  const { holder } = names.use((s) => ({ holder: s.holders[talk.name] }));
  const real = useActor(holder?.actorId)?.real;
  const end = useRef<HTMLDivElement>(null);
  const count = talk.lines.length;
  useEffect(() => {
    names.set((s) => {
      if (s.talks[talk.id]) s.talks[talk.id].readAt = clock.now();
    });
    if (count > 3) end.current?.scrollIntoView({ block: 'nearest' });
  }, [talk.id, count]);
  const asks = talk.askCents !== undefined && (!talk.askUntil || talk.askUntil > now);
  const active = talk.stage === 'open' || talk.stage === 'sent';
  return (
    <div className='mx-auto max-w-2xl px-4 py-6'>
      <button
        type='button'
        onClick={() => go(OFFERS)}
        className={cn(focus, 'flex items-center gap-1.5 py-1 text-[13px] font-bold text-(--teal-ink)')}
      >
        <ArrowLeft size={15} /> All offers
      </button>
      <div className='mt-2 flex flex-wrap items-center justify-between gap-3'>
        <h1 className='min-w-0 text-2xl font-bold break-all text-(--strong)'>{talk.name}</h1>
        <State stage={talk.stage} />
      </div>
      <dl className='mt-4 grid grid-cols-2 border-y-2 border-(--teal)'>
        <div className='py-3'>
          <dt className='text-[13px] text-(--muted)'>{talk.agreedCents ? 'Agreed price' : 'Your offer'}</dt>
          <dd className='text-xl font-bold text-(--strong) tabular-nums'>
            {usd(talk.agreedCents ?? talk.offerCents)}
          </dd>
        </div>
        {!talk.agreedCents && (
          <div className='border-l border-(--hair) py-3 pl-4'>
            <dt className='text-[13px] text-(--muted)'>
              Owner asks{asks && talk.askUntil ? `, until ${day(talk.askUntil)}` : ''}
            </dt>
            <dd className='text-xl font-bold text-(--strong) tabular-nums'>
              {asks ? usd(talk.askCents!) : <span className='font-light text-(--faint)'>No price yet</span>}
            </dd>
          </div>
        )}
      </dl>
      <ol className='mt-5 space-y-3'>
        {talk.lines.map((line) =>
          line.from === 'broker' ? (
            <li key={line.id} className='px-4 py-1 text-center text-[13px] leading-5 text-(--muted)'>
              {line.text} <span className='text-(--faint)'>{timeAgo(line.at)}</span>
            </li>
          ) : (
            <li
              key={line.id}
              className={cn(
                'w-fit max-w-[85%] rounded px-4 py-3',
                line.from === 'me' ? 'ml-auto bg-(--teal-soft)' : 'bg-(--panel)'
              )}
            >
              <p className='flex items-center gap-1.5 text-[12px] text-(--muted)'>
                {line.from === 'me' ? 'You' : 'Owner'}
                {line.from === 'owner' && real && <SimMark provenance='simulated' />}
                <span className='text-(--faint)'>{timeAgo(line.at)}</span>
              </p>
              {line.cents !== undefined && (
                <p className='mt-0.5 text-lg font-bold text-(--strong) tabular-nums'>{usd(line.cents)}</p>
              )}
              {line.text && (
                <p className='mt-0.5 leading-6 break-words whitespace-pre-wrap text-(--ink)'>{line.text}</p>
              )}
            </li>
          )
        )}
      </ol>
      <div ref={end} />
      {active && !talk.lines.some(({ from }) => from === 'owner') && (
        <p className='mt-5 flex items-center justify-center gap-2 text-sm text-(--muted)'>
          <Clock3 size={16} /> The owner has it now. You get an email when they answer.
        </p>
      )}
      {active && asks && (
        <Button
          look='orange'
          className='mt-6 h-12 w-full text-sm!'
          onClick={() => {
            const problem = acceptAsk(talk.id);
            if (problem) toast(problem);
          }}
        >
          <Check size={17} /> Accept {usd(talk.askCents!)}
        </Button>
      )}
      {active && <Reply talk={talk} />}
      {talk.stage === 'agreed' && <PayBox talk={talk} go={go} />}
      <div className='mt-6 flex justify-center gap-3'>
        {(active || talk.stage === 'agreed') && (
          <Button look='plain' onClick={() => setLeaving(true)}>
            Withdraw
          </Button>
        )}
        {talk.stage === 'done' && (
          <Button
            look='orange'
            className='h-11!'
            onClick={() => go(`${PANEL}/Domains/DomainControlPanel/${talk.name}/domain`)}
          >
            Manage {talk.name}
          </Button>
        )}
        {isOver(talk) && talk.stage !== 'done' && (
          <Button look='orange' className='h-11!' onClick={() => go(`${offerPath(talk.name)}&again=1`)}>
            Make a new offer
          </Button>
        )}
      </div>
      {leaving && (
        <Modal
          title='Withdraw from this negotiation?'
          onClose={() => setLeaving(false)}
          action='Withdraw'
          onAction={() => {
            withdraw(talk.id);
            setLeaving(false);
          }}
        >
          {talk.stage === 'agreed'
            ? `You already agreed on a price for ${talk.name}. The owner will remember that you backed out.`
            : `The owner of ${talk.name} is told that you are no longer interested. The contact fee is not paid back.`}
        </Modal>
      )}
      <PoweredBy />
    </div>
  );
}

function AllOffers({ go }: { go: Go }): React.JSX.Element {
  const [text, setText] = useState('');
  const { talks } = names.use((s) => ({ talks: s.talks }));
  const list = Object.values(talks).sort(
    (a, b) => Number(isOver(a)) - Number(isOver(b)) || (b.lines.at(-1)?.at ?? 0) - (a.lines.at(-1)?.at ?? 0)
  );
  const name = cleanDomain(text);
  return (
    <div className='mx-auto max-w-2xl px-4 py-8'>
      <h1 className={heading}>Your offers</h1>
      <p className='mt-2 leading-7 text-(--muted)'>
        The name you want belongs to somebody? Ask them what it would take.
      </p>
      <form
        className='mt-5 flex gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          const problem = domainProblem(name);
          if (problem) return toast(problem);
          go(offerPath(name));
        }}
      >
        <Input
          value={text}
          aria-label='Domain'
          autoCapitalize='off'
          spellCheck={false}
          placeholder='example.com'
          className='h-11!'
          onChange={(event) => setText(event.target.value)}
        />
        <Button type='submit' look='orange' className='h-11!' disabled={!name}>
          Make offer
        </Button>
      </form>
      <ul className='mt-7 border-t-2 border-(--teal)'>
        {list.map((talk) => {
          const last = talk.lines.at(-1);
          const unread = talk.lines.some(({ from, at }) => from !== 'me' && at > talk.readAt);
          return (
            <li key={talk.id} className='border-b border-(--hair)'>
              <button
                type='button'
                onClick={() => go(talkPath(talk.id))}
                className={cn(focus, 'flex w-full items-center gap-3 px-1 py-4 text-left hover:bg-(--panel)')}
              >
                <span className='min-w-0 flex-1'>
                  <span className='flex items-center gap-2'>
                    {unread && <span className='size-2 shrink-0 rounded-full bg-(--orange)' />}
                    <b className='truncate text-base text-(--strong)'>{talk.name}</b>
                  </span>
                  <span className='block truncate text-[13px] text-(--muted)'>
                    {last?.from === 'owner' ? 'Owner: ' : last?.from === 'me' ? 'You: ' : ''}
                    {last?.text || (last?.cents !== undefined ? usd(last.cents) : '')}
                  </span>
                </span>
                <State stage={talk.stage} />
              </button>
            </li>
          );
        })}
      </ul>
      {!list.length && (
        <div className='py-14 text-center text-(--muted)'>
          <HandCoins size={40} strokeWidth={1.3} className='mx-auto mb-3 text-(--faint)' />
          You have not made an offer yet.
        </div>
      )}
      <PoweredBy />
    </div>
  );
}

export function OffersPage({ query, go }: { query: URLSearchParams; go: Go }): React.JSX.Element {
  const account = useAccount(SERVICE);
  const wanted = cleanDomain(query.get('domain') ?? '');
  const id = query.get('id');
  const { talk } = names.use((s) => ({ talk: id ? s.talks[id] : undefined }));
  const here = `${OFFERS}?${query.toString()}`;
  const known = wanted && !query.get('again') ? talkAbout(wanted) : undefined;
  const signedIn = !!account;
  useEffect(() => {
    if (!signedIn) go(`/myaccount/login/?next=${encodeURIComponent(here)}`, { replace: true });
    else if (known) go(talkPath(known.id), { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for the page that was opened
  }, [signedIn, known?.id]);
  if (!account || known) return <></>;
  if (talk) return <Negotiation key={talk.id} talk={talk} go={go} />;
  if (wanted && !domainProblem(wanted)) return <NewOffer key={wanted} name={wanted} go={go} />;
  return <AllOffers go={go} />;
}
