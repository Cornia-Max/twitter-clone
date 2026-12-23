import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronDown } from 'lucide-react';
import { BrainError } from '@/brain';
import { clock, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { brandOfHost } from '@/ui/brands';
import { fullDate, timeAgo } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { getActor } from '@/world/actors';
import { usd } from '@/world/money';
import { gripOf, modeOf } from '@/world/levers/grips';
import { build, goToLaw, sayTo, takeOffer } from '@/world/levers/desk';
import { lift } from '@/world/levers/hold';
import { askStaff, goAhead, plan } from '@/world/levers/mind';
import { domainOf, nameOf, neighbours, reachOver } from '@/world/levers/reach';
import { fightsOf, isOn, isSet, levers, otherSide } from '@/world/levers/state';
import { Area, Badge, Block, Button, Choice, Empty, LINE, Page, QUIET, useConsole } from '../kit';
import type { Id } from '@/contracts/common';
import type { Fight, Hold } from '@/world/levers/types';
import type { Done } from '@/world/levers/desk';
import type { Plan } from '@/world/levers/mind';
import type { Reach } from '@/world/levers/reach';

/** Things of this kind that wait for the head of the company: somebody holds something up, or has made an offer. */
export const useLeverCount = (firm: Id): number =>
  levers.use((s) => {
    const now = clock.now();
    return {
      n:
        s.holds.filter((one) => one.on === firm && isSet(one, now)).length +
        s.fights.filter(
          ({ offer, over, a, b }) => !over && offer && offer.by !== firm && (a === firm || b === firm)
        ).length
    };
  }).n;

const sorry = (error: unknown): string =>
  error instanceof BrainError
    ? error.problem === 'no_key'
      ? 'Connect Claude in Settings first: your staff cannot think without it.'
      : error.problem === 'budget'
        ? 'Today’s budget for Claude is used up. Raise it in Settings, or try again tomorrow.'
        : 'Your staff could not be reached. Try again in a moment.'
    : 'That did not work. Try again in a moment.';

function Logo({ id, size = 28 }: { id: Id; size?: number }): React.JSX.Element {
  const domain = domainOf(id);
  const brand = domain && brandOfHost(domain);
  return brand ? (
    <BrandLogo brand={brand} size={size} variant='tile' title={nameOf(id)} />
  ) : (
    <Avatar src={getActor(id)?.avatarUrl} name={nameOf(id)} size={size} square />
  );
}

/* ------------------------------------------------------ what is on now --------------------------------------------- */

function HoldRow({ hold, firm }: { hold: Hold; firm: Id }): React.JSX.Element {
  const mine = hold.by === firm;
  return (
    <div className={cn('flex flex-wrap items-start gap-3 border-b px-3.5 py-3 last:border-b-0', LINE)}>
      <Logo id={mine ? hold.on : hold.by} />
      <div className='min-w-0 flex-1 basis-48'>
        <p className='font-medium'>
          {gripOf(hold.grip).name}: {hold.thing}
        </p>
        <p className={cn('text-[12.5px] first-letter:uppercase', QUIET)}>
          {modeOf(hold.grip, hold.mode).what}
          {hold.countries?.length ? ` (${hold.countries.join(', ')})` : ''}.{' '}
          {isOn(hold) ? `Until ${fullDate(hold.until)}` : `Starts ${fullDate(hold.from)}`}
        </p>
        <p className='mt-1 text-[13px] leading-[1.45]'>
          {mine ? 'We say' : `${hold.byName} says`}: “{hold.said}”{' '}
          {!mine && <SimMark provenance='simulated' />}
        </p>
        {hold.answer && (
          <p className={cn('mt-1 text-[12.5px]', QUIET)}>
            {mine ? `${hold.onName} tells its users` : 'What your users read there'}: “{hold.answer.text}”
          </p>
        )}
        {hold.around && <p className={cn('mt-1 text-[12.5px]', QUIET)}>Way round it: {hold.around.text}</p>}
      </div>
      {mine ? (
        <Button
          onClick={() => {
            lift(hold.id, `${hold.byName} let go of it by itself.`);
            toast(`${gripOf(hold.grip).name} works again for ${hold.thing}`);
          }}
        >
          Let go
        </Button>
      ) : (
        <Badge tone='bad'>Held up</Badge>
      )}
    </div>
  );
}

/* --------------------------------------------------------- a fight ------------------------------------------------ */

function FightCard({
  fight,
  onHitBack
}: {
  fight: Fight;
  onHitBack: (other: Id) => void;
}): React.JSX.Element {
  const { firm, go } = useConsole();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const other = otherSide(fight, firm.id);
  const name = nameOf(other);
  const now = useNow(60_000);
  const hit = levers
    .use((s) => s.holds)
    .some((one) => one.fightId === fight.id && one.on === firm.id && isSet(one, now));
  const steps = fight.steps.filter((one) => one.at <= now && (!one.quiet || one.by === firm.id)).toReversed();
  const said = (done: Done, good: string): void => void toast(done.ok ? good : done.message);
  const money = /\$\s?([\d,.]+)\s*(k|m|million|b|billion)?\b/i.exec(text);
  const cents = money
    ? Math.round(
        Number(money[1].replace(/,/g, '')) *
          ({ k: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 }[money[2]?.toLowerCase() ?? ''] ?? 1) *
          100
      ) || 0
    : 0;
  return (
    <Block
      title={
        <span className='flex items-center gap-2'>
          <Logo id={other} size={20} /> {name}
        </span>
      }
      aside={<Badge tone={fight.over ? 'good' : 'warn'}>{fight.over ? 'Over' : 'Going on'}</Badge>}
    >
      <div className='space-y-4'>
        {fight.over && <p>{fight.over.how}</p>}
        {fight.offer && !fight.over && fight.offer.by !== firm.id && (
          <div className={cn('space-y-2.5 rounded-[6px] border p-3', LINE)}>
            <p className='font-medium'>
              {name} offers{fight.offer.cents ? ` (${usd(fight.offer.cents, { compact: true })} to pay)` : ''}
            </p>
            <p className='leading-[1.5]'>{fight.offer.text}</p>
            <Button
              look='main'
              onClick={() => said(takeOffer(fight.id, firm.id), 'Agreed. Everything works again.')}
            >
              Accept
            </Button>
          </div>
        )}
        <ol className='space-y-3'>
          {steps.slice(0, all ? 40 : 4).map((one, i) => (
            <li key={`${one.at}-${i}`} className='flex gap-3'>
              <Logo id={one.by} size={22} />
              <div className='min-w-0 flex-1'>
                <p className={cn('text-[12px]', QUIET)}>
                  {nameOf(one.by)} · {timeAgo(one.at)}
                  {one.quiet && ' · only you know'}
                </p>
                <p className='leading-[1.5] whitespace-pre-wrap'>{one.text}</p>
              </div>
            </li>
          ))}
        </ol>
        {steps.length > 4 && (
          <Button look='ghost' onClick={() => setAll(!all)}>
            {all ? 'Show less' : `Show all ${steps.length}`}
          </Button>
        )}
        {!!fight.tickets?.length && hit && (
          <div>
            <p className='mb-2 font-medium text-[#b3261e] dark:text-[#ff9b93]'>From your support</p>
            <ul className='space-y-2'>
              {fight.tickets
                .filter(({ at }) => at <= now)
                .slice(0, 5)
                .map((one) => (
                  <li key={one.id} className={cn('rounded-[6px] border px-3 py-2', LINE)}>
                    <p className='leading-[1.45]'>{one.text}</p>
                    <p className={cn('mt-0.5 text-[12px]', QUIET)}>
                      {one.name} · {timeAgo(one.at)}
                    </p>
                  </li>
                ))}
            </ul>
          </div>
        )}
        {fight.plan && hit && (
          <div className={cn('space-y-2 rounded-[6px] border p-3', LINE)}>
            <p className='font-medium'>A way round it</p>
            <p className='leading-[1.5]'>{fight.plan.text}</p>
            <p className={cn('text-[12.5px]', QUIET)}>
              {Math.max(1, Math.round(fight.plan.days))} days, {usd(fight.plan.cents, { compact: true })}
              {fight.plan.startedAt ? '. Being built.' : ''}
            </p>
            {!fight.plan.startedAt && (
              <Button look='main' onClick={() => said(build(fight.id, firm.id), 'They have started')}>
                Build it
              </Button>
            )}
          </div>
        )}
        {!fight.over && (
          <div className='space-y-2.5'>
            <Area
              label={`Write to ${name}`}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder='What you want, what you offer, what you will do otherwise. Name a sum if you would pay.'
            />
            <div className='flex flex-wrap gap-2'>
              <Button
                look='main'
                disabled={!text.trim()}
                onClick={() => {
                  said(
                    sayTo(fight.id, firm.id, text, cents),
                    `Sent to ${name}${cents ? `, with ${usd(cents, { compact: true })}` : ''}`
                  );
                  setText('');
                }}
              >
                Send
              </Button>
              <Button onClick={() => onHitBack(other)}>Use something against them</Button>
              {hit && (
                <>
                  <Button
                    busy={busy}
                    onClick={() => {
                      setBusy(true);
                      askStaff(fight.id, firm.id, text)
                        .then(
                          (one) => one && toast(`${one.who} has an idea`),
                          (error: unknown) => toast(sorry(error))
                        )
                        .finally(() => setBusy(false));
                    }}
                  >
                    Ask the engineers for a way round
                  </Button>
                  <Button
                    onClick={() =>
                      said(
                        goToLaw(fight.id, firm.id, 'court', text),
                        'Filed. The judge decides in about five days.'
                      )
                    }
                  >
                    Go to court
                  </Button>
                  <Button
                    onClick={() =>
                      said(
                        goToLaw(fight.id, firm.id, 'authority', text),
                        'Sent. An answer takes about eleven days.'
                      )
                    }
                  >
                    Complain to the authorities
                  </Button>
                </>
              )}
              <Button look='ghost' onClick={() => go('/people')}>
                Talk to your staff
              </Button>
            </div>
          </div>
        )}
      </div>
    </Block>
  );
}

/* ------------------------------------------------------ a new decision -------------------------------------------- */

const SPANS = [
  { value: '3', label: '3 days' },
  { value: '14', label: '2 weeks' },
  { value: '30', label: '1 month' },
  { value: '180', label: '6 months' },
  { value: '730', label: 'Until I let go' }
];
const STAND = {
  for: ['good', 'For it'],
  against: ['warn', 'Against it'],
  refuses: ['bad', 'Refuses']
} as const;

function Decide({ onto, onDone }: { onto?: Id; onDone: () => void }): React.JSX.Element {
  const { firm } = useConsole();
  const near = useMemo(
    () => neighbours(firm.id).filter((id) => reachOver(firm.id, id).length > 0),
    [firm.id]
  );
  const [who, setWho] = useState(onto && near.includes(onto) ? onto : (near[0] ?? ''));
  const [text, setText] = useState('');
  const [days, setDays] = useState('14');
  const [busy, setBusy] = useState(false);
  const [no, setNo] = useState<string | null>(null);
  const [draft, setDraft] = useState<Plan | null>(null);
  const reaches = who ? reachOver(firm.id, who) : [];
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (onto) top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [onto]);
  if (!near.length)
    return (
      <Block title='Use what you control'>
        <Empty>
          {firm.name} holds nothing that another company cannot do without. That changes when others build on
          it, sign contracts with it or need what it makes.
        </Empty>
      </Block>
    );
  const idea = ({ grip, target }: Reach, mode: string): string =>
    `${gripOf(grip).name} for ${target.thing}: ${modeOf(grip, mode).what}.`;
  const ask = (): void => {
    setBusy(true);
    setNo(null);
    plan(firm.id, text, { on: who, days: Number(days) })
      .then(
        (found) => ('no' in found ? setNo(found.no) : setDraft(found)),
        (error: unknown) => setNo(sorry(error))
      )
      .finally(() => setBusy(false));
  };
  if (draft)
    return (
      <Block title={`${gripOf(draft.reach.grip).name}: ${draft.reach.target.thing}`}>
        <div className='space-y-4'>
          <p className='text-[14px] leading-[1.5] font-medium'>
            {modeOf(draft.reach.grip, draft.mode).what[0].toUpperCase()}
            {modeOf(draft.reach.grip, draft.mode).what.slice(1)}.{' '}
            {draft.inDays ? `Starts in ${draft.inDays} days, for` : 'Starts at once, for'} {draft.days} days
            {draft.countries.length ? `, in ${draft.countries.join(', ')}` : ''}.
          </p>
          {draft.missing && <p className={cn('leading-[1.5]', QUIET)}>{draft.missing}</p>}
          <ul className='space-y-3.5'>
            {draft.voices.map((one) => (
              <li key={one.name} className='flex gap-3'>
                <Avatar src={one.id && getActor(one.id)?.avatarUrl} name={one.name} size={36} />
                <div className='min-w-0 flex-1'>
                  <p className='flex flex-wrap items-center gap-x-2 gap-y-1'>
                    <span className='font-medium'>{one.name}</span>
                    <span className={cn('text-[12px]', QUIET)}>{one.job}</span>
                    <Badge tone={STAND[one.stand][0]}>{STAND[one.stand][1]}</Badge>
                  </p>
                  <p className='mt-0.5 leading-[1.5]'>{one.text}</p>
                </div>
              </li>
            ))}
          </ul>
          {draft.price && (
            <p className='leading-[1.5]'>
              <span className='font-medium'>What it costs you: </span>
              {draft.price}
            </p>
          )}
          <Area
            label='What you say publicly'
            value={draft.said}
            onChange={(event) => setDraft({ ...draft, said: event.target.value })}
          />
          <Area
            label={`What ${nameOf(who)} gets`}
            rows={5}
            value={draft.notice}
            onChange={(event) => setDraft({ ...draft, notice: event.target.value })}
          />
          <div className='flex flex-wrap gap-2'>
            <Button
              look='danger'
              disabled={!draft.said.trim()}
              onClick={() => {
                const hold = goAhead(draft);
                setDraft(null);
                setText('');
                toast(isOn(hold) ? 'Done. It works from now on.' : `Set. It starts ${fullDate(hold.from)}.`);
                onDone();
              }}
            >
              Do it anyway
            </Button>
            <Button onClick={() => setDraft(null)}>Rather not</Button>
          </div>
        </div>
      </Block>
    );
  return (
    <Block title='Use what you control'>
      <div ref={top} className='scroll-mt-16 space-y-3.5'>
        <div className='flex flex-wrap gap-3'>
          <Choice
            label='Against'
            value={who}
            onChange={(id) => {
              setWho(id);
              setNo(null);
            }}
            options={near.map((id) => ({ value: id, label: nameOf(id) }))}
            className='min-w-0 flex-1 basis-40'
          />
          <Choice
            label='For how long'
            value={days}
            onChange={setDays}
            options={SPANS}
            className='flex-1 basis-32'
          />
        </div>
        <Area
          label='What you want'
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={reaches[0] && `For example: ${idea(reaches[0], gripOf(reaches[0].grip).modes[0].id)}`}
        />
        <div className='flex flex-wrap gap-2'>
          {reaches.slice(0, 5).map((reach) => {
            const { modes } = gripOf(reach.grip);
            const mode = modes[Math.min(1, modes.length - 1)];
            return (
              <button
                key={`${reach.grip}-${reach.target.thing}`}
                type='button'
                onClick={() => setText(idea(reach, mode.id))}
                className={cn(
                  'min-h-8 rounded-2xl border px-3 py-1.5 text-left text-[12.5px] leading-4',
                  LINE
                )}
              >
                {gripOf(reach.grip).name}: {reach.target.thing}
              </button>
            );
          })}
        </div>
        {no && (
          <p role='alert' className='text-[#b3261e] dark:text-[#ff9b93]'>
            {no}
          </p>
        )}
        <div className='flex items-center gap-3'>
          <Button look='main' busy={busy} disabled={!text.trim()} onClick={ask}>
            Ask your people first
          </Button>
          <span className={cn('text-[12px]', QUIET)}>Nothing happens before you decide.</span>
        </div>
      </div>
    </Block>
  );
}

/* ----------------------------------------------------------- the page ---------------------------------------------- */

function Depend({
  title,
  rows,
  none
}: {
  title: string;
  rows: [id: Id, reaches: Reach[]][];
  none: string;
}): React.JSX.Element {
  const [open, setOpen] = useState<Id | null>(null);
  return (
    <Block title={title} flush>
      {rows.map(([id, reaches]) => (
        <div key={id} className={cn('border-b last:border-b-0', LINE)}>
          <button
            type='button'
            aria-expanded={open === id}
            onClick={() => setOpen(open === id ? null : id)}
            className='flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left'
          >
            <Logo id={id} size={24} />
            <span className='min-w-0 flex-1'>
              <span className='block font-medium'>{nameOf(id)}</span>
              <span className={cn('block truncate text-[12px]', QUIET)}>
                {[...new Set(reaches.map(({ grip }) => gripOf(grip).name))].join(', ')}
              </span>
            </span>
            <ChevronDown
              size={16}
              className={cn('shrink-0 transition-transform', QUIET, open === id && 'rotate-180')}
            />
          </button>
          {open === id && (
            <ul className='space-y-1.5 px-3.5 pb-3 pl-[52px]'>
              {reaches.map(({ grip, target }) => (
                <li key={`${grip}-${target.thing}`} className='text-[12.5px] leading-[1.45]'>
                  <span className='font-medium'>{gripOf(grip).name}</span>: {target.thing}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      {!rows.length && <Empty>{none}</Empty>}
    </Block>
  );
}

/** What the company controls that others need, what others control that it needs, and what is going on because of it. */
export function Levers(): React.JSX.Element {
  const { firm } = useConsole();
  const [onto, setOnto] = useState<{ id?: Id; n: number }>({ n: 0 });
  levers.use((s) => s);
  const now = useNow(60_000);
  const { ours, theirs } = useMemo(() => {
    const near = neighbours(firm.id);
    const some = (list: [Id, Reach[]][]): [Id, Reach[]][] => list.filter(([, reaches]) => reaches.length > 0);
    return {
      ours: some(near.map((id) => [id, reachOver(firm.id, id)])),
      theirs: some(near.map((id) => [id, reachOver(id, firm.id)]))
    };
  }, [firm.id]);
  const running = levers
    .get()
    .holds.filter((one) => (one.by === firm.id || one.on === firm.id) && isSet(one, now));
  const fights = fightsOf(firm.id, now);
  const start = useRef<HTMLDivElement>(null);
  // What was just decided stands at the top.
  useEffect(() => {
    if (onto.n && !onto.id) start.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [onto]);
  return (
    <Page title='Leverage' sub='What you control and others need, and what others control and you need.'>
      <div ref={start} className='scroll-mt-20 space-y-4'>
        {running.length > 0 && (
          <Block title='Held up right now' flush>
            {running.map((hold) => (
              <HoldRow key={hold.id} hold={hold} firm={firm.id} />
            ))}
          </Block>
        )}
        {fights.map((fight) => (
          <FightCard
            key={fight.id}
            fight={fight}
            onHitBack={(id) => setOnto(({ n }) => ({ id, n: n + 1 }))}
          />
        ))}
        <Decide key={onto.n} onto={onto.id} onDone={() => setOnto(({ n }) => ({ n: n + 1 }))} />
        <Depend title={`Who needs ${firm.name}`} rows={ours} none='Nobody depends on this company yet.' />
        <Depend
          title={`Who ${firm.name} needs`}
          rows={theirs}
          none='No other company could hold anything back that hurts.'
        />
        <p className={cn('text-[12px] leading-[1.5]', QUIET)}>
          Who depends on whom is from what the companies have published. What they do and say here is
          simulated.
        </p>
      </div>
    </Page>
  );
}
