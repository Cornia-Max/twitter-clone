import { useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { getActor } from '@/world/actors';
import { getAgreement, useAgreements } from '@/world/agreements';
import { useHoldings } from '@/world/holdings';
import { usd } from '@/world/money';
import { shortDate, timeAgo } from '@/ui/format';
import { levelsNow, setPlatform } from '../../engine/books';
import {
  acceptBid,
  callOffWindDown,
  merge,
  putUpForSale,
  refuseBid,
  spinOff,
  stopSale,
  windDown,
  worthOf
} from '../../engine/exit';
import { askPerks } from '../../engine/life';
import { takePerk } from '../../engine/perks';
import {
  companyFor,
  getFirm,
  holdingFor,
  nameOf,
  ownerName,
  ownersPart,
  parentFor,
  runs
} from '../../engine/state';
import {
  Area,
  Badge,
  Block,
  Button,
  Choice,
  Empty,
  Field,
  LINE,
  Modal,
  Page,
  problemText,
  QUIET,
  Row,
  day,
  useConsole,
  openPapers
} from '../kit';
import type { Bid, Perk } from '../../engine/state';

const percent = (part: number): string => `${(part * 100).toFixed(part === 1 ? 0 : 1)}%`;
const DANGER = 'text-[#b3261e] dark:text-[#ff9b93]';

function Shares(): React.JSX.Element {
  const { firm } = useConsole();
  const holding = holdingFor(firm);
  const company = companyFor(firm);
  const [worth, setWorth] = useState<number>();
  const [busy, setBusy] = useState(false);
  const mine = ownersPart(firm);
  const parent = parentFor(firm);
  const holders = company
    ? company.holders.map((h) => ({
        name: h.name,
        part: h.shares / company.holders.reduce((s, x) => s + x.shares, 0)
      }))
    : [
        { name: parent?.name ?? 'You', part: mine },
        ...(mine < 1 ? [{ name: 'Other shareholders', part: 1 - mine }] : [])
      ];
  return (
    <Block title='Shares' flush>
      {holders.map((h) => (
        <Row key={h.name} className='py-1.5'>
          <span className='min-w-0 flex-1 truncate'>{h.name}</span>
          <span className={cn('h-1.5 w-24 overflow-hidden rounded-full bg-black/8 dark:bg-white/10')}>
            <span className='block h-full bg-[var(--ac)]' style={{ width: percent(h.part) }} />
          </span>
          <span className='w-14 text-right tabular-nums'>{percent(h.part)}</span>
        </Row>
      ))}
      <dl className='space-y-1.5 px-3.5 py-3'>
        {holding && (
          <div className='flex justify-between'>
            <dt className={QUIET}>{parent ? `${parent.name} paid` : 'You paid'}</dt>
            <dd className='tabular-nums'>{usd(holding.costCents, { compact: true })}</dd>
          </div>
        )}
        <div className='flex justify-between'>
          <dt className={QUIET}>{parent ? 'Since' : 'Yours since'}</dt>
          <dd>{day(holding?.since ?? firm.since)}</dd>
        </div>
        {firm.kind === 'held' && (
          <div className='flex min-h-6 items-center justify-between'>
            <dt className={QUIET}>Worth today, estimate</dt>
            <dd className='tabular-nums'>
              {worth ? (
                usd(worth * mine, { compact: true })
              ) : (
                <Button
                  look='ghost'
                  className='pr-0'
                  busy={busy}
                  onClick={async () => {
                    setBusy(true);
                    setWorth(await worthOf(firm));
                    setBusy(false);
                  }}
                >
                  Work it out
                </Button>
              )}
            </dd>
          </div>
        )}
      </dl>
    </Block>
  );
}

function BidCard({ bid }: { bid: Bid }): React.JSX.Element {
  const { firm } = useConsole();
  // Signing happens in DocuSign.
  useAgreements();
  const contract = bid.agreementId ? getAgreement(bid.agreementId) : undefined;
  const email = bid.actorId && getActor(bid.actorId)?.handles.email;
  const part = ownersPart(firm);
  const over = bid.status === 'open' && bid.until < clock.now();
  return (
    <div className={cn('border-b px-3.5 py-3 last:border-b-0', LINE)}>
      <div className='flex items-baseline gap-2'>
        <span className='min-w-0 flex-1 font-semibold'>{bid.name}</span>
        <span className='text-[15px] font-semibold tabular-nums'>{usd(bid.cents)}</span>
      </div>
      {part < 1 && (
        <p className={cn('text-right text-[12px]', QUIET)}>
          {usd(bid.cents * part)} for {parentFor(firm) ? `the part of ${ownerName(firm)}` : 'your part'}
        </p>
      )}
      <p className='mt-1 leading-[1.5]'>{bid.words}</p>
      <div className='mt-2 flex flex-wrap items-center gap-2'>
        {bid.status === 'open' && !over ? (
          <>
            <Button
              look='main'
              onClick={() => {
                const agreement = acceptBid(firm.id, bid.id);
                if (agreement) openPapers(agreement);
              }}
            >
              {contract?.status === 'offered' ? 'Open the contract' : 'Accept'}
            </Button>
            {email && (
              <Button
                onClick={() =>
                  openApp(
                    'gmail',
                    `/compose?to=${encodeURIComponent(email)}&subject=${encodeURIComponent(`Your offer for ${firm.name}`)}`
                  )
                }
              >
                Write
              </Button>
            )}
            <Button onClick={() => refuseBid(firm.id, bid.id)}>Refuse</Button>
            <span className={QUIET}>stands until {shortDate(bid.until)}</span>
          </>
        ) : (
          <Badge tone={bid.status === 'accepted' || bid.status === 'paid' ? 'good' : 'plain'}>
            {bid.status === 'accepted'
              ? 'Signed, closing soon'
              : bid.status === 'paid'
                ? 'Paid'
                : over || bid.status === 'expired'
                  ? 'Ran out'
                  : 'Refused'}
          </Badge>
        )}
      </div>
    </div>
  );
}

function Perks(): React.JSX.Element {
  const { firm, go } = useConsole();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const run = async (id: string, work: () => Promise<unknown>): Promise<void> => {
    setBusy(id);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(problemText(e));
    }
    setBusy('');
  };
  return (
    <Block
      title='What is in it for you'
      aside={
        <Button look='ghost' busy={busy === 'ask'} onClick={() => void run('ask', () => askPerks(firm.id))}>
          {firm.perks.length ? 'Ask again' : 'Ask the staff'}
        </Button>
      }
      flush
    >
      {firm.perks.map((p: Perk) => (
        <div key={p.id} className={cn('border-b px-3.5 py-3 last:border-b-0', LINE)}>
          <div className='font-semibold'>{p.title}</div>
          <p className='mt-0.5 leading-[1.5]'>{p.detail}</p>
          {p.outcome && <p className={cn('mt-1.5 border-l-2 pl-2.5', LINE)}>{p.outcome}</p>}
          <div className={cn('mt-1.5 flex items-center gap-3', QUIET)}>
            <button type='button' className='hover:underline' onClick={() => go(`/people/${p.by}`)}>
              {nameOf(p.by)}
            </button>
            {p.takenAt ? (
              <span>Taken up {timeAgo(p.takenAt, { style: 'long' })}</span>
            ) : (
              <Button
                className='ml-auto'
                busy={busy === p.id}
                onClick={() => void run(p.id, () => takePerk(firm.id, p.id))}
              >
                Take it up
              </Button>
            )}
          </div>
        </div>
      ))}
      {!firm.perks.length && (
        <Empty>
          Owning {firm.name} can be worth more than its dividends. Its people know what it could do for you
          and for your other companies.
        </Empty>
      )}
      {error && <p className={cn('px-3.5 py-2', DANGER)}>{error}</p>}
    </Block>
  );
}

type Step = 'sell' | 'merge' | 'spin' | 'close' | null;

function BigSteps({ step, onClose }: { step: Exclude<Step, null>; onClose: () => void }): React.JSX.Element {
  const { firm, go } = useConsole();
  const others = useHoldings().filter(
    (h) => h.control && h.companyId !== firm.id && getFirm(h.companyId)?.stage === 'ready'
  );
  const [text, setText] = useState('');
  const [into, setInto] = useState(others[0]?.companyId ?? '');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const done = (): void => {
    onClose();
    go('/ownership');
  };
  if (step === 'sell')
    return (
      <Modal
        open
        onClose={onClose}
        title={`Sell ${firm.name}`}
        footer={
          <Button look='main' onClick={() => (putUpForSale(firm.id), onClose())}>
            Ask around
          </Button>
        }
      >
        <p>
          A banker asks quietly who would buy. That takes a few days, and offers come here and by mail.
          Nothing is sold before you sign. The staff may hear of it.
          {parentFor(firm) && ` The price goes into the books of ${ownerName(firm)}.`}
        </p>
      </Modal>
    );
  if (step === 'merge')
    return (
      <Modal
        open
        onClose={onClose}
        title={`Merge ${firm.name} into another company`}
        footer={
          <Button
            look='danger'
            disabled={!into}
            onClick={() => {
              const result = merge(firm.id, into);
              if (result.ok) onClose();
              else setError(result.message);
            }}
          >
            Merge
          </Button>
        }
      >
        {others.length ? (
          <>
            <Choice
              label='Into'
              value={into}
              onChange={setInto}
              options={others.map((h) => ({ value: h.companyId, label: h.name }))}
            />
            <p>
              Its money, customers and people move over today. {firm.name} ends as a company, and so does this
              console.
            </p>
          </>
        ) : (
          <p>You control no other company it could go into.</p>
        )}
        {error && <p className={DANGER}>{error}</p>}
      </Modal>
    );
  if (step === 'spin')
    return (
      <Modal
        open
        onClose={onClose}
        title={`Make a part of ${firm.name} its own company`}
        footer={
          <Button
            look='main'
            busy={busy}
            disabled={text.trim().length < 4}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                const result = await spinOff(firm.id, text);
                if (result.ok) return done();
                setError(result.message);
              } catch (e) {
                setError(problemText(e));
              }
              setBusy(false);
            }}
          >
            Split it off
          </Button>
        }
      >
        <Area
          label='Which part, and what for'
          value={text}
          autoFocus
          rows={4}
          onChange={(e) => setText(e.target.value)}
          placeholder={firm.about.products[1]?.name ?? 'A product, a department, an office'}
        />
        <p className={QUIET}>
          Finance works out what goes with it: revenue, people and money.{' '}
          {parentFor(firm) ? `${ownerName(firm)} owns` : 'You own'} the same part of the new company.
        </p>
        {error && <p className={DANGER}>{error}</p>}
      </Modal>
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={`Shut down ${firm.name}`}
      footer={
        <Button
          look='danger'
          disabled={typed.trim() !== firm.name}
          onClick={() => {
            windDown(firm.id, text);
            onClose();
          }}
        >
          Announce the end
        </Button>
      }
    >
      <p>
        {Math.round(levelsNow(firm)?.headcount ?? 0).toLocaleString('en-US')} people lose their job. Everybody
        is told today, the last day is in a month. The staff is paid first; what is left goes to the owners.
      </p>
      <Area label='What you say about it' value={text} rows={3} onChange={(e) => setText(e.target.value)} />
      <Field
        label={`Type ${firm.name} to confirm`}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
    </Modal>
  );
}

export function Ownership(): React.JSX.Element {
  const { firm } = useConsole();
  const [step, setStep] = useState<Step>(null);
  const held = firm.kind === 'held';
  const signed = firm.bids.some(({ status }) => status === 'accepted');
  return (
    <Page
      title='Ownership'
      sub={`${parentFor(firm) ? `${ownerName(firm)} owns` : 'You own'} ${percent(ownersPart(firm))} of ${firm.name}.`}
    >
      <div className='grid items-start gap-4 @4xl/console:grid-cols-[minmax(0,1fr)_340px]'>
        <div className='min-w-0 space-y-4'>
          {firm.windDownAt && (
            <Block title={`Closing on ${shortDate(firm.windDownAt)}`}>
              <p className='mb-3'>Everybody has been told. Customers are leaving every day.</p>
              <Button onClick={() => callOffWindDown(firm.id)}>Call it off</Button>
            </Block>
          )}
          {(firm.forSaleSince || firm.bids.length > 0) && (
            <Block
              title='Offers for the company'
              aside={
                firm.forSaleSince &&
                !signed && (
                  <Button look='ghost' onClick={() => stopSale(firm.id)}>
                    Stop looking
                  </Button>
                )
              }
              flush
            >
              {firm.bids.map((b) => (
                <BidCard key={b.id} bid={b} />
              ))}
              {!firm.bids.length && (
                <Empty>The banker is asking around. The first answers take a few days.</Empty>
              )}
            </Block>
          )}
          <Perks />
        </div>
        <div className='min-w-0 space-y-4'>
          <Shares />
          <Block title='What users do'>
            <Choice
              label='Kind of product'
              value={firm.platform ?? 'none'}
              onChange={(value) =>
                runs(firm.id) && setPlatform(firm.id, value === 'ai' || value === 'content' ? value : null)
              }
              options={[
                { value: 'none', label: 'Nothing that needs review' },
                { value: 'ai', label: 'They talk to a model' },
                { value: 'content', label: 'They publish or sell things' }
              ]}
            />
            <p className={cn('mt-2 text-[12px]', QUIET)}>
              Turns the review queue, accounts and policy on or off.
              {firm.business?.flat &&
                ' How many people use a model and what that earns is not available in this world, so revenue stays at the last known figure.'}
            </p>
          </Block>
          {held ? (
            <Block title='Big steps'>
              <div className='flex flex-col items-stretch gap-2'>
                <Button
                  disabled={!!firm.forSaleSince || !!firm.windDownAt || signed}
                  onClick={() => setStep('sell')}
                >
                  Sell the company
                </Button>
                <Button disabled={signed} onClick={() => setStep('merge')}>
                  Merge it into another one
                </Button>
                <Button disabled={!!firm.windDownAt || signed} onClick={() => setStep('spin')}>
                  Split off a part
                </Button>
                <Button look='danger' disabled={!!firm.windDownAt || signed} onClick={() => setStep('close')}>
                  Shut it down
                </Button>
              </div>
            </Block>
          ) : (
            <Block title='Selling and closing'>
              <p>Offers for your own company come by mail. It is closed where you registered it.</p>
              <Button className='mt-3' onClick={() => openApp('gmail', '/')}>
                Open mail
              </Button>
            </Block>
          )}
        </div>
      </div>
      {step && <BigSteps step={step} onClose={() => setStep(null)} />}
    </Page>
  );
}
