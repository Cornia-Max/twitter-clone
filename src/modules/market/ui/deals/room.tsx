import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowUp, Check, Clock, FileText, Landmark, TriangleAlert } from 'lucide-react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { isScheduled } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { brainAvailable } from '@/brain';
import { isInstalled, openApp, openUrl } from '@/os/api';
import { actors, getActor } from '@/world/actors';
import { useAgreement } from '@/world/agreements';
import { holdings } from '@/world/holdings';
import { money, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { orgActor, orgsIn, findOrg } from '@/world/orgs';
import { Avatar } from '@/ui/avatar';
import { compact, timeAgo } from '@/ui/format';
import { askBacker, lenders, showFunds } from '../../deals/powers';
import { confidentiality, ndaLapsed, paperKey } from '../../deals/papers';
import { accepted } from '../../deals/situation';
import { booksOf, connectsPayments } from '../../deals/books';
import { listings } from '../../deals/listings';
import { boardAgreed, boardNeeded, purse } from '../../deals/buyer';
import { bid } from '../../deals/rivals';
import { isRunning, onMarket, percent, priceOf } from '../../deals/state';
import { acceptFinance, askForContract, askOwnBoard, payPrice, walkAway } from '../../deals/steps';
import { nudge, say } from '../../deals/talk';
import { Area, Btn, Card, Chip, Fact, Field, Label, readMoney } from './look';
import type { Pursuit } from '../../deals/state';

const STAGES: { ids: Pursuit['stage'][]; name: string }[] = [
  { ids: ['opening', 'talks'], name: 'Talks' },
  { ids: ['letter'], name: 'Letter of intent' },
  { ids: ['diligence'], name: 'Due diligence' },
  { ids: ['signing'], name: 'Purchase agreement' },
  { ids: ['approvals', 'tender'], name: 'Approvals' },
  { ids: ['closing'], name: 'Closing' }
];
const NAMES: Record<Pursuit['stage'], string> = {
  opening: 'First contact',
  talks: 'In talks',
  letter: 'Letter of intent',
  diligence: 'Due diligence',
  signing: 'Purchase agreement',
  approvals: 'Approvals',
  tender: 'Tender offer',
  closing: 'Closing',
  owned: 'Closed',
  over: 'Ended'
};
export const stageName = (p: Pick<Pursuit, 'stage'>): string => NAMES[p.stage];
const date = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const big = (cents: number): string => (cents >= 100_000_000 ? `$${compact(cents / 100)}` : usd(cents));

export const openAgreement = (id: string): void =>
  isInstalled('docusign')
    ? openApp('docusign', `/agreements/${id}`)
    : openUrl(`https://app.docusign.com/agreements/${id}`);

export function DealRoom({ deal: p, headline }: { deal: Pursuit; headline?: string }): React.JSX.Element {
  const at = p.stage === 'owned' ? STAGES.length : STAGES.findIndex(({ ids }) => ids.includes(p.stage));
  const price = priceOf(p);
  return (
    <div className='text-[14px] leading-[22px] text-(--d-body)'>
      <header className='flex flex-wrap items-start justify-between gap-x-8 gap-y-4 pb-6'>
        <div className='min-w-0'>
          <h1 className='text-[26px] leading-8 font-bold tracking-[-0.3px] text-(--d-ink) @3xl:text-[32px] @3xl:leading-10'>
            {p.name}
          </h1>
          <p className='mt-1'>
            {headline ??
              (p.share >= 0.999
                ? 'Purchase of the whole company'
                : `Purchase of ${percent(p.share)} of the company`)}
          </p>
        </div>
        <Chip tone={p.stage === 'owned' ? 'good' : p.stage === 'over' ? 'bad' : 'accent'}>
          {stageName(p)}
        </Chip>
      </header>
      {p.stage !== 'over' && (
        <ol className='mb-6 flex gap-1.5' aria-label='Progress'>
          {STAGES.map(({ name }, i) => (
            <li key={name} aria-current={i === at ? 'step' : undefined} className='min-w-0 flex-1'>
              <span className={cn('block h-1', i <= at ? 'bg-(--d-accent)' : 'bg-(--d-soft)')} />
              <span
                className={cn(
                  'mt-2 hidden truncate text-[12px] @3xl:block',
                  i === at ? 'font-bold text-(--d-ink)' : 'text-(--d-muted)'
                )}
              >
                {name}
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className='grid grid-cols-1 items-start gap-5 @4xl:grid-cols-[minmax(0,1fr)_400px]'>
        <div className='contents @4xl:block @4xl:space-y-5'>
          <div className='order-first'>
            <Next p={p} />
          </div>
          <OwnBoard p={p} />
          <Books p={p} />
          <Findings p={p} />
          <Approvals p={p} />
          <Card title='Terms'>
            <dl className='grid grid-cols-2 gap-x-6 gap-y-5 @lg:grid-cols-4'>
              <Fact label='Part of the company' value={percent(p.share)} />
              {p.bidCents ? <Fact label='Your last offer' value={big(p.bidCents)} /> : null}
              {p.askCents ? <Fact label='They ask for' value={big(p.askCents)} /> : null}
              {p.agreedCents ? <Fact label='Agreed price' value={big(p.agreedCents)} /> : null}
              {p.worthCents && !p.listingId ? (
                <Fact label='Estimated total value' value={big(p.worthCents)} />
              ) : null}
              {p.exclusiveUntil && p.exclusiveUntil > clock.now() ? (
                <Fact label='Exclusive until' value={date(p.exclusiveUntil)} />
              ) : null}
            </dl>
            {p.basis && !p.listingId && (
              <p className='mt-4 text-[13px] leading-5 text-(--d-muted)'>{p.basis}</p>
            )}
            {p.controller && !p.listingId && (
              <p className='mt-1 text-[13px] leading-5 text-(--d-muted)'>Who decides: {p.controller}</p>
            )}
            {p.rivals.length > 0 && (
              <div className='mt-4 border-t border-(--d-line) pt-4'>
                {p.rivals.map((r) => (
                  <p key={r.actorId} className='flex justify-between gap-4'>
                    <span>{r.name} made an offer as well</span>
                    <b className='text-(--d-ink)'>{big(r.cents)}</b>
                  </p>
                ))}
              </div>
            )}
          </Card>
          <Papers p={p} />
          {isRunning(p) && !!price && p.stage !== 'opening' && p.stage !== 'tender' && <Funding p={p} />}
          <Card title='Record'>
            <ol className='space-y-2.5'>
              {p.log
                .slice()
                .reverse()
                .map((entry, i) => (
                  <li key={i} className='flex gap-4 text-[13px] leading-5'>
                    <time className='w-24 shrink-0 text-(--d-muted)'>{date(entry.at)}</time>
                    <span className='min-w-0 break-words'>{entry.text}</span>
                  </li>
                ))}
              {!p.log.length && <li className='text-(--d-muted)'>Nothing on record yet.</li>}
            </ol>
          </Card>
          {isRunning(p) && ['opening', 'talks', 'letter', 'diligence'].includes(p.stage) && (
            <WalkAway p={p} />
          )}
        </div>
        <Talk p={p} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------- next step ------------------------------------------------ */

function Next({ p }: { p: Pursuit }): React.JSX.Element {
  const [message, setMessage] = useState('');
  const now = useNow(MINUTE);
  const nda = useAgreement(p.ndaId ?? '');
  const signable = p.stage === 'letter' ? p.letterId : p.stage === 'signing' ? p.contractId : undefined;
  const paper = useAgreement(signable ?? '');
  const unsignedNda = nda?.status === 'offered' ? nda : undefined;

  if (p.stage === 'over')
    return (
      <Card title='This deal is over'>
        <p>{p.ended?.reason}</p>
      </Card>
    );
  if (p.stage === 'owned')
    return (
      <Card
        title={
          p.share >= 0.999
            ? `${p.name} ${p.buyer ? `belongs to ${p.buyer.name}` : 'is yours'}`
            : `${p.buyer ? `${p.buyer.name} owns` : 'You own'} ${percent(p.share)} of ${p.name}`
        }
      >
        <p>The shares were transferred and the price was paid. The signed papers stay available below.</p>
        <Inside p={p} />
      </Card>
    );
  if (unsignedNda)
    return (
      <Card title='Sign the confidentiality agreement'>
        <p className='mb-4'>{p.name} opens its books only to people who may not talk about them.</p>
        <Btn onClick={() => openAgreement(unsignedNda.id)}>Review and sign</Btn>
      </Card>
    );
  if (nda && ndaLapsed(p) && (p.stage === 'opening' || p.stage === 'talks') && !p.agreedCents)
    return (
      <Card
        title={
          nda.status === 'expired'
            ? 'The confidentiality agreement ran out'
            : 'You refused the confidentiality agreement'
        }
      >
        <p className='mb-4'>
          {nda.status === 'expired' ? 'It was not signed in time. ' : ''}
          {p.name} opens its books only to people who may not talk about them.
        </p>
        <Btn onClick={() => openAgreement(confidentiality(p))}>Get a new copy and sign</Btn>
        {p.funds === 'asked' && (
          <div className='mt-3'>
            <Btn tone='line' onClick={() => showFunds(p.id)}>
              Send proof of funds
            </Btn>
          </div>
        )}
      </Card>
    );
  const wrote = p.messages.some(({ from }) => from === 'them');
  if (p.planned && p.stage !== 'tender')
    return (
      <Card title='Your board decides first'>
        <p>
          The offer to all shareholders costs {usd(p.board?.cents ?? p.bidCents ?? 0)}. That is above what you
          may decide alone, and what is published binds. It goes out by itself as soon as the board has
          agreed.
        </p>
      </Card>
    );
  if (p.stage === 'opening' && !wrote)
    return (
      <Card title='Waiting for an answer'>
        <p>
          Your message went out on {date(p.openedAt)}. They decide whether they want to talk at all; many
          never answer. You can add something in the conversation.
        </p>
      </Card>
    );
  if (p.stage === 'talks' && p.agreedCents && isScheduled(paperKey(p.id, 'letter')))
    return (
      <Card title={`You agree on ${usd(p.agreedCents)}`}>
        <p>
          The lawyers put it into a letter of intent. It arrives by mail and here within hours. Nothing binds
          anybody before it is signed.
        </p>
      </Card>
    );
  if (p.owes && p.funds !== 'asked')
    return (
      <Card title='It is their turn'>
        <p>
          They want to come back to you by {date(p.owes.by)}. Until then nothing is expected of you. You can
          still write, or name a new price.
        </p>
        <div className='mt-5 border-t border-(--d-line) pt-5'>
          <Offer p={p} again />
        </div>
      </Card>
    );
  if (p.stage === 'talks' || p.stage === 'opening')
    return (
      <Card
        title={
          p.funds === 'asked'
            ? 'They want to see your money'
            : p.stage === 'opening'
              ? 'They have written back'
              : 'Make an offer'
        }
      >
        {p.stage === 'opening' && p.funds !== 'asked' && (
          <p className='mb-5'>Answer them in the conversation, or name your price here.</p>
        )}
        {p.funds === 'asked' && (
          <div className='mb-5 border-b border-(--d-line) pb-5'>
            <p className='mb-4'>
              {p.buyer
                ? `The bank of ${p.buyer.name} confirms what it has`
                : 'Your bank confirms what you have'}
              : {usd(purse(p))}. The other side reads exactly that number.
            </p>
            <Btn onClick={() => showFunds(p.id)}>Send proof of funds</Btn>
          </div>
        )}
        <Offer p={p} />
        {p.funds !== 'asked' && p.funds !== 'shown' && (
          <Btn tone='text' className='mt-4' onClick={() => showFunds(p.id)}>
            Send proof of funds with it
          </Btn>
        )}
      </Card>
    );
  if (p.stage === 'letter' || p.stage === 'signing') {
    const what = p.stage === 'letter' ? 'letter of intent' : 'purchase agreement';
    return paper?.status === 'offered' ? (
      <Card title={`Sign the ${what}`}>
        <p className='mb-4'>
          {p.stage === 'letter'
            ? `It fixes the price of ${usd(p.agreedCents ?? 0)} and opens the books to you. After signing they may not negotiate with others for a while.`
            : 'This one is binding. If you sign and do not pay when everything is approved, you owe the break fee written in it.'}
        </p>
        <div className='flex flex-wrap gap-3'>
          <Btn onClick={() => openAgreement(paper.id)}>Review and sign</Btn>
        </div>
      </Card>
    ) : (
      <Card title={`The ${what} is being drawn up`}>
        <p>The lawyers write it down as agreed. It arrives by mail and here.</p>
      </Card>
    );
  }
  if (p.stage === 'diligence' && isScheduled(paperKey(p.id, 'contract')))
    return (
      <Card title='The purchase agreement is being drawn up'>
        <p>
          For {usd(p.agreedCents ?? 0)} at closing, with everything else both sides settled in the
          conversation. It arrives by mail and here.
        </p>
      </Card>
    );
  if (p.stage === 'diligence') {
    const late = (p.diligenceEndsAt ?? 0) <= now;
    const reading = !p.findings.length && (!late || isScheduled(`findings:${p.id}`));
    return (
      <Card title={reading ? 'Your people read the documents' : 'You have seen the books'}>
        <p className='mb-4'>
          {reading
            ? `Contracts, accounts, code and lawsuits. ${late ? 'The last pages of the report are being written.' : `The report should be here by ${date(p.diligenceEndsAt ?? now)}.`}`
            : p.findings.length
              ? 'Use what they found to renegotiate in the conversation, or ask for the final contract.'
              : 'Your people have nothing to report. Name a new price in the conversation, or ask for the final contract.'}
        </p>
        {message && (
          <p role='alert' className='mb-3 text-(--d-bad)'>
            {message}
          </p>
        )}
        <Btn disabled={reading} onClick={() => setMessage(askForContract(p.id) ?? '')}>
          Ask for the purchase agreement
        </Btn>
        {!reading && (
          <div className='mt-5 border-t border-(--d-line) pt-5'>
            <Offer p={p} again />
          </div>
        )}
      </Card>
    );
  }
  if (p.stage === 'approvals') {
    const open = p.approvals.filter(({ status }) => status === 'waiting');
    return (
      <Card
        title={
          open.length
            ? `Waiting for ${open.length === 1 ? 'one approval' : `${open.length} approvals`}`
            : 'Everything is approved'
        }
      >
        <p>
          {open.length
            ? 'The contract is signed. The price is due when all of them have agreed; any of them can stop the deal.'
            : 'The price will be due in a moment.'}
        </p>
      </Card>
    );
  }
  if (p.stage === 'tender' && p.tender)
    return (
      <Card title='Your public offer is running'>
        <dl className='grid grid-cols-2 gap-5 @lg:grid-cols-3'>
          <Fact label='Per share' value={usd(Math.round(p.tender.perShare * 100))} />
          <Fact label='Ends' value={date(p.tender.endsAt)} />
          <Fact
            label='The board'
            value={
              p.tender.board === 'for'
                ? 'Recommends it'
                : p.tender.board === 'against'
                  ? 'Fights it'
                  : 'Has not spoken'
            }
          />
        </dl>
        {p.tender.statement && (
          <blockquote className='mt-5 border-l-2 border-(--d-accent) pl-4'>{p.tender.statement}</blockquote>
        )}
      </Card>
    );
  return <Pay p={p} />;
}

/** Above what the head may decide alone the own board has a say, and before the signature it helps most. */
function OwnBoard({ p }: { p: Pursuit }): React.JSX.Element | null {
  const price = p.planned ? p.bidCents : priceOf(p);
  const { board } = p;
  const waits = board?.status === 'waiting';
  const open = ['opening', 'talks', 'letter', 'diligence', 'signing'].includes(p.stage);
  if (!p.buyer || (!board && (!price || !open || !boardNeeded(p, price)))) return null;
  const agreed = !!board && boardAgreed(p, board.cents);
  const limit = board?.limitCents ?? board?.cents ?? 0;
  const again = open && !!price && !waits && (!board || !boardAgreed(p, price)) && boardNeeded(p, price);
  return (
    <Card
      title={`The board of ${p.buyer.name}`}
      aside={
        board && (
          <Chip tone={waits ? 'plain' : board.status === 'rejected' ? 'bad' : 'good'}>
            {waits
              ? `By ${date(board.dueAt)}`
              : board.status === 'rejected'
                ? 'Said no'
                : limit === board.cents
                  ? 'Agreed'
                  : `Up to ${big(limit)}`}
          </Chip>
        )
      }
    >
      {!board && (
        <p>
          {usd(price ?? 0)} is above what you may decide alone. Ask your board now and show the other side its
          yes, or it votes after the contract is signed.
        </p>
      )}
      {waits && (
        <p>
          It looks at {usd(board.cents)} for {percent(p.share)} of {p.name}, with your finance chief and your
          lawyers.
        </p>
      )}
      {board && !waits && (
        <>
          <blockquote className='border-l-2 border-(--d-accent) pl-4'>{board.statement}</blockquote>
          {[
            ['Finance chief', board.finance],
            ['General counsel', board.legal]
          ].map(
            ([who, says]) =>
              says && (
                <p key={who} className='mt-4'>
                  <b className='block text-(--d-ink)'>{who}</b>
                  {says}
                </p>
              )
          )}
          <p className='mt-4 text-[13px] leading-5 text-(--d-muted)'>
            {agreed && isRunning(p)
              ? 'The other side sees that your board agrees, not how far it would go. '
              : ''}
            Asked about {usd(board.cents)}.
          </p>
        </>
      )}
      {again && (
        <Btn tone={board ? 'line' : undefined} className='mt-4' onClick={() => askOwnBoard(p.id)}>
          Ask your board about {big(price)}
        </Btn>
      )}
    </Card>
  );
}

/** Whoever owns a company gets into its console. */
function Inside({ p }: { p: Pursuit }): React.JSX.Element | null {
  const held = holdings.use((s) => s.items);
  const id = Object.values(held).find(
    (h) => h.control && (h.companyId === p.companyId || (!!p.domain && h.domain === p.domain))
  )?.companyId;
  const console = tryService('hq')
    ?.firms()
    .find((firm) => firm.id === id);
  return console ? (
    <Btn className='mt-4' onClick={() => openUrl(console.url)}>
      Open {new URL(console.url).host}
    </Btn>
  ) : null;
}

function Offer({ p, again }: { p: Pursuit; again?: boolean }): React.JSX.Element {
  const [amount, setAmount] = useState('');
  const [text, setText] = useState('');
  const cents = readMoney(amount);
  const send = (): void => {
    if (!cents) return;
    bid(p.id, cents);
    say(
      p.id,
      `${text.trim() ? `${text.trim()}\n\n` : ''}My offer: ${usd(cents)} for ${percent(p.share)} of ${p.name}.`,
      { mail: !onMarket(p) }
    );
    setAmount('');
    setText('');
  };
  return (
    <form
      className='space-y-4'
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <Label
        text={again ? 'New price' : `Your price for ${percent(p.share)}`}
        hint={amount && !cents ? 'Write it like 250,000 or 2.5M.' : cents ? usd(cents) : undefined}
      >
        <Field
          name='offer'
          inputMode='text'
          placeholder='$'
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </Label>
      <Label text='Message (optional)'>
        <Area rows={2} name='offer-text' value={text} onChange={(e) => setText(e.target.value)} />
      </Label>
      <Btn type='submit' disabled={!cents}>
        Send offer
      </Btn>
    </form>
  );
}

function Pay({ p }: { p: Pursuit }): React.JSX.Element {
  const accounts = money.use((s) =>
    Object.values(s.accounts).filter(
      (a) => a.status === 'active' && ['checking', 'savings', 'business'].includes(a.kind)
    )
  );
  const best = accounts.slice().sort((a, b) => b.balanceCents - a.balanceCents)[0];
  const [chosen, setChosen] = useState('');
  const [error, setError] = useState('');
  const contract = useAgreement(p.contractId ?? '');
  const due = contract?.obligations.find((o) => o.by === 'player' && o.check?.kind === 'payment')?.dueAt;
  const total = p.agreedCents ?? 0;
  const own = Math.max(0, total - accepted(p));
  return (
    <Card title='Pay the price and close'>
      <dl className='mb-5 space-y-2'>
        <Row label='Price' value={usd(total)} />
        {accepted(p) > 0 && <Row label='Paid by your backers' value={`-${usd(accepted(p))}`} />}
        <Row strong label='Your wire' value={usd(own)} />
        {due && <Row label='Due' value={date(due)} />}
      </dl>
      {p.buyer && (
        <p className='mb-5'>
          From the books of {p.buyer.name}, which has {usd(purse(p))}.
        </p>
      )}
      <fieldset hidden={!!p.buyer} className='mb-5 space-y-2'>
        <legend className='mb-2 text-[13px] font-medium text-(--d-muted)'>From</legend>
        {accounts.map((a) => (
          <label
            key={a.id}
            style={{ borderRadius: 'var(--d-field)' }}
            className='flex cursor-pointer items-center gap-3 border border-(--d-line) px-3 py-2.5 has-checked:border-(--d-accent)'
          >
            <input
              type='radio'
              name='account'
              checked={(chosen || best?.id) === a.id}
              onChange={() => setChosen(a.id)}
              className='accent-(--d-accent)'
            />
            <span className='flex-1'>{a.name}</span>
            <span className='tabular-nums'>{usd(a.balanceCents)}</span>
          </label>
        ))}
        {!accounts.length && <p>You have no bank account that could send a wire.</p>}
      </fieldset>
      {error && (
        <p role='alert' className='mb-4 text-(--d-bad)'>
          {error}
        </p>
      )}
      <Btn
        disabled={!accounts.length && !p.buyer}
        onClick={() => {
          const r = payPrice(p.id, p.buyer ? '' : chosen || best.id);
          setError(r.ok ? '' : r.message);
        }}
      >
        Wire {usd(own)}
      </Btn>
    </Card>
  );
}
const Row = ({
  label,
  value,
  strong
}: {
  label: string;
  value: string;
  strong?: boolean;
}): React.JSX.Element => (
  <div
    className={cn(
      'flex justify-between gap-6',
      strong && 'border-t border-(--d-line) pt-2 font-bold text-(--d-ink)'
    )}
  >
    <dt>{label}</dt>
    <dd className='tabular-nums'>{value}</dd>
  </div>
);

function WalkAway({ p }: { p: Pursuit }): React.JSX.Element {
  const [sure, setSure] = useState(false);
  return sure ? (
    <div className='flex flex-wrap items-center gap-4'>
      <span>End the talks with {p.name}?</span>
      <Btn tone='line' onClick={() => walkAway(p.id)}>
        End talks
      </Btn>
      <Btn tone='text' onClick={() => setSure(false)}>
        Keep going
      </Btn>
    </div>
  ) : (
    <Btn tone='text' onClick={() => setSure(true)}>
      Walk away from this deal
    </Btn>
  );
}

/* --------------------------------------------------------- lists -------------------------------------------------- */

/** What a founder shows of the last year. Whoever compares the two columns sees what does not add up. */
function Books({ p }: { p: Pursuit }): React.JSX.Element | null {
  const l = listings.use((s) => s.items[p.listingId ?? '']);
  const letter = useAgreement(p.letterId ?? '');
  if (!l || l.access !== 'granted') return null;
  const months = booksOf(l);
  const connected = connectsPayments(l) || !!letter?.signedAt;
  const sum = (key: 'statedCents' | 'receivedCents'): string =>
    usd(months.reduce((all, m) => all + m[key], 0));
  const cell = 'py-1.5 text-right tabular-nums';
  return (
    <Card title='Books of the last twelve months'>
      <table className='w-full text-[13px] leading-5'>
        <thead>
          <tr className='border-b border-(--d-line) text-(--d-muted)'>
            <th className='pb-2 text-left font-medium'>Month</th>
            <th className='pb-2 text-right font-medium'>Revenue, stated</th>
            {connected && <th className='pb-2 text-right font-medium'>Payments received</th>}
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.at}>
              <td className='py-1.5'>
                {new Date(m.at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
              </td>
              <td className={cell}>{usd(m.statedCents)}</td>
              {connected && <td className={cell}>{usd(m.receivedCents)}</td>}
            </tr>
          ))}
        </tbody>
        <tfoot className='border-t border-(--d-line) font-bold text-(--d-ink)'>
          <tr>
            <td className='pt-2'>Total</td>
            <td className='pt-2 text-right tabular-nums'>{sum('statedCents')}</td>
            {connected && <td className='pt-2 text-right tabular-nums'>{sum('receivedCents')}</td>}
          </tr>
        </tfoot>
      </table>
      <p className='mt-4 text-[12px] leading-[18px] text-(--d-muted)'>
        {connected
          ? 'Payments received come straight from the payment provider. Stated revenue is what the seller entered.'
          : 'Entered by the seller. The payment account is opened to you with a signed letter of intent.'}
      </p>
    </Card>
  );
}

function Findings({ p }: { p: Pursuit }): React.JSX.Element | null {
  if (!p.findings.length) return null;
  return (
    <Card
      title='Due diligence report'
      aside={
        <span className='text-[13px] text-(--d-muted)'>
          {p.findings.length} {p.findings.length === 1 ? 'finding' : 'findings'}
        </span>
      }
    >
      <ul className='divide-y divide-(--d-line)'>
        {p.findings.map((f) => (
          <li key={f.id} className='flex gap-4 py-4 first:pt-0 last:pb-0'>
            <TriangleAlert
              size={18}
              className={cn(
                'mt-0.5 shrink-0',
                f.severity === 'high'
                  ? 'text-(--d-bad)'
                  : f.severity === 'medium'
                    ? 'text-[#b7791f]'
                    : 'text-(--d-muted)'
              )}
            />
            <div className='min-w-0 flex-1'>
              <b className='text-(--d-ink)'>{f.title}</b>
              <p className='mt-0.5'>{f.detail}</p>
              <p className='mt-1.5 text-[12px] text-(--d-muted)'>
                {f.document}
                {f.costCents ? ` · may cost ${usd(f.costCents)}` : ''}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Approvals({ p }: { p: Pursuit }): React.JSX.Element | null {
  if (!p.approvals.length) return null;
  return (
    <Card title='Approvals'>
      <ul className='divide-y divide-(--d-line)'>
        {p.approvals.map((a) => (
          <li key={a.id} className='py-4 first:pt-0 last:pb-0'>
            <div className='flex items-center justify-between gap-4'>
              <b className='text-(--d-ink)'>{a.body}</b>
              <Chip tone={a.status === 'rejected' ? 'bad' : a.status === 'waiting' ? 'plain' : 'good'}>
                {a.status === 'waiting'
                  ? `By ${date(a.dueAt)}`
                  : a.status === 'conditions'
                    ? 'With conditions'
                    : a.status === 'approved'
                      ? 'Approved'
                      : 'Rejected'}
              </Chip>
            </div>
            <p className='mt-1 text-[13px] leading-5 text-(--d-muted)'>{a.why}</p>
            {a.statement && (
              <blockquote className='mt-2 border-l-2 border-(--d-line) pl-3'>{a.statement}</blockquote>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Papers({ p }: { p: Pursuit }): React.JSX.Element | null {
  const ids = [p.ndaId, p.letterId, p.contractId, ...p.finance.map((f) => f.agreementId)].filter(
    (id): id is string => !!id
  );
  if (!ids.length) return null;
  return (
    <Card title='Documents'>
      <ul className='divide-y divide-(--d-line)'>
        {ids.map((id) => (
          <Paper key={id} id={id} />
        ))}
      </ul>
    </Card>
  );
}
function Paper({ id }: { id: string }): React.JSX.Element | null {
  const a = useAgreement(id);
  if (!a) return null;
  return (
    <li className='flex items-center gap-4 py-3 first:pt-0 last:pb-0'>
      <FileText size={19} className='shrink-0 text-(--d-muted)' />
      <span className='min-w-0 flex-1'>
        <span className='block truncate font-medium text-(--d-ink)'>{a.title}</span>
        <span className='text-[12px] text-(--d-muted)'>
          {a.signedAt
            ? `Signed ${date(a.signedAt)}`
            : a.status === 'offered'
              ? `Sent ${date(a.offeredAt)}, waiting for you`
              : a.status}
        </span>
      </span>
      <Btn tone='text' onClick={() => openAgreement(id)}>
        {a.status === 'offered' ? 'Sign' : 'Open'}
      </Btn>
    </li>
  );
}

/** Banks and investors who might pay for a part. They read a letter and answer by mail; most want to see the business first. */
function Funding({ p }: { p: Pursuit }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [sent, setSent] = useState('');
  const known = actors.use((s) => Object.keys(s.byId).length);
  const houses = [...lenders.map(findOrg), ...orgsIn('investor')].filter((o) => o !== undefined);
  const price = priceOf(p) ?? 0;
  const own = purse(p);
  const send = (): void => {
    const org = houses.find((h) => h.domain === to) ?? houses[0];
    askBacker(p.id, orgActor(org).id, text.trim());
    setSent(org.name);
    setText('');
    setOpen(false);
  };
  return (
    <Card
      title='Paying for it'
      aside={<Landmark size={19} className='text-(--d-muted)' />}
      key={known ? 'known' : 'none'}
    >
      <dl className='space-y-2'>
        <Row label='Price' value={usd(price)} />
        <Row label={p.buyer ? `${p.buyer.name} has` : 'You have'} value={usd(own)} />
        {p.finance
          .filter((f) => f.status !== 'gone')
          .map((f) => (
            <div
              key={f.id}
              className='flex flex-wrap items-center justify-between gap-3 border-t border-(--d-line) pt-3'
            >
              <span>
                <b className='text-(--d-ink)'>{f.name}</b>
                <span className='block text-[13px] text-(--d-muted)'>
                  {f.kind === 'loan'
                    ? `${usd(f.cents)} loan, ${f.percent}% a year over ${f.months} months`
                    : `${usd(f.cents)} for ${f.percent}% of what you buy`}
                </span>
              </span>
              {f.status === 'offered' ? (
                <Btn onClick={() => acceptFinance(p.id, f.id)}>Accept</Btn>
              ) : (
                <Chip tone='good'>
                  <Check size={13} className='mr-1' /> {f.status === 'funded' ? 'Paid out' : 'Committed'}
                </Chip>
              )}
            </div>
          ))}
        {own + accepted(p) < price && (
          <p className='pt-2 text-(--d-bad)'>{usd(price - own - accepted(p))} are still missing.</p>
        )}
      </dl>
      {sent && <p className='mt-4'>Your letter went to {sent}. They answer by mail.</p>}
      {open ? (
        <form
          className='mt-5 space-y-4 border-t border-(--d-line) pt-5'
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) send();
          }}
        >
          <Label text='Who could pay a part'>
            <select
              value={to || houses[0]?.domain}
              onChange={(e) => setTo(e.target.value)}
              style={{ borderRadius: 'var(--d-field)' }}
              className='h-[42px] w-full border border-(--d-line) bg-(--d-bg) px-3 text-[14px] text-(--d-ink)'
            >
              {houses.map((h) => (
                <option key={h.domain} value={h.domain}>
                  {h.name}
                </option>
              ))}
            </select>
          </Label>
          <Label text='Your letter'>
            <Area
              name='backer'
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder='How much you need, for what, and how it comes back'
            />
          </Label>
          <div className='flex gap-4'>
            <Btn type='submit' disabled={!text.trim()}>
              Send
            </Btn>
            <Btn tone='text' onClick={() => setOpen(false)}>
              Cancel
            </Btn>
          </div>
        </form>
      ) : (
        <Btn tone='line' className='mt-5' onClick={() => setOpen(true)}>
          Ask a bank or an investor
        </Btn>
      )}
    </Card>
  );
}

/* ------------------------------------------------------ conversation ---------------------------------------------- */

function Talk({ p }: { p: Pursuit }): React.JSX.Element {
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const count = p.messages.length;
  const now = useNow(MINUTE);
  const listing = listings.use((s) => s.items[p.listingId ?? '']);
  const secret = !!listing && listing.access !== 'granted';
  const them = secret ? undefined : getActor(p.companyId);
  const name = secret ? 'Founder' : (them?.name ?? p.name);
  const last = p.messages.findLast(({ from }) => from !== 'note');
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [count]);
  const send = (): void => {
    if (!text.trim()) return;
    say(p.id, text.trim(), { mail: !onMarket(p) });
    setText('');
  };
  const quiet = isRunning(p) && last?.from === 'player' && now - last.at > 3 * 86_400_000;
  return (
    <section
      style={{ borderRadius: 'var(--d-card)' }}
      className='order-first flex h-[560px] flex-col @4xl:order-none overflow-hidden border border-(--d-line) @4xl:sticky @4xl:top-5 @4xl:h-[min(680px,calc(100cqh-140px))]'
    >
      <header className='flex items-center gap-3 bg-(--d-head) px-5 py-4 text-white'>
        <Avatar name={name} src={them?.avatarUrl} size={40} />
        <div className='min-w-0'>
          <b className='block truncate text-[15px] leading-5'>{name}</b>
          <span className='block truncate text-[12px] leading-4 opacity-75'>
            {p.listingId ? p.name : (p.domain ?? p.ticker ?? 'Shareholders')}
          </span>
        </div>
      </header>
      <div ref={box} className='min-h-0 flex-1 space-y-3 overflow-y-auto bg-(--d-tint) p-4'>
        {p.messages.map((m) =>
          m.from === 'note' ? (
            <p key={m.id} className='px-4 py-1 text-center text-[12px] leading-[17px] text-(--d-muted)'>
              {m.text}
            </p>
          ) : (
            <div key={m.id} className={cn('flex', m.from === 'player' && 'justify-end')}>
              <div
                className={cn(
                  'max-w-[86%] px-4 py-3 text-[14px] leading-[21px] break-words whitespace-pre-wrap text-(--d-ink)',
                  m.from === 'player'
                    ? 'rounded-[16px] rounded-br-none bg-(--d-mine)'
                    : 'rounded-[16px] rounded-bl-none bg-white'
                )}
              >
                {m.text}
                {m.files?.names.map((name) => (
                  <span key={name} className='mt-1.5 flex items-center gap-1.5 text-[13px] leading-5'>
                    <FileText size={15} className='shrink-0 text-(--d-muted)' />
                    <span className='min-w-0 truncate'>{name}</span>
                  </span>
                ))}
                <span className='mt-1 block text-[11px] leading-4 text-(--d-muted)'>
                  {m.from === 'player' ? playerName() : secret ? name : (m.name ?? p.name)} · {timeAgo(m.at)}
                </span>
              </div>
            </div>
          )
        )}
        {!count && <p className='pt-6 text-center text-(--d-muted)'>No messages yet.</p>}
        {quiet && (
          <div className='text-center'>
            <p className='mb-1 text-[12px] text-(--d-muted)'>
              <Clock size={12} className='mr-1 inline' />
              No answer since {date(last.at)}
            </p>
            <Btn
              tone='text'
              className='text-[13px]'
              onClick={() =>
                nudge(p.id, 'The buyer asks politely whether there is an answer to the last message.')
              }
            >
              Follow up
            </Btn>
          </div>
        )}
        {!brainAvailable('live') && last?.from === 'player' && (
          <p className='text-center text-[12px] text-(--d-muted)'>
            Nobody can answer while Claude is not connected. Your message is kept.
          </p>
        )}
      </div>
      {isRunning(p) && p.stage !== 'tender' ? (
        <form
          className='flex items-end gap-3 border-t border-(--d-line) bg-(--d-bg) p-3'
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            rows={1}
            aria-label='Message'
            value={text}
            placeholder='Write a message'
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            className='field-sizing-content max-h-36 min-h-11 flex-1 resize-none rounded-[22px] bg-[#eeedf1] px-4 py-[11px] text-[14px] leading-[22px] text-(--d-ink) outline-none placeholder:text-(--d-muted)'
          />
          <button
            type='submit'
            aria-label='Send'
            disabled={!text.trim()}
            className='grid size-11 shrink-0 place-items-center rounded-full bg-(--d-accent) text-white disabled:bg-[#d8d6de]'
          >
            <ArrowUp size={20} />
          </button>
        </form>
      ) : (
        <p className='border-t border-(--d-line) bg-(--d-bg) p-4 text-center text-[13px] text-(--d-muted)'>
          {p.stage === 'tender'
            ? 'A public offer speaks to all shareholders at once.'
            : 'This conversation is closed.'}
        </p>
      )}
    </section>
  );
}
