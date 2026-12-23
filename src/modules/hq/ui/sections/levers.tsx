import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronDown } from 'lucide-react';
import { BrainError } from '@/brain';
import { clock, DAY, useNow } from '@/kernel/clock';
import { openUrl, toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { brandOfHost } from '@/ui/brands';
import { fullDate, timeAgo } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { getActor } from '@/world/actors';
import { usd } from '@/world/money';
import { gripOf, modeOf } from '@/world/levers/grips';
import { askStaff, planOf } from '@/world/levers/around';
import { build, goToLaw, sayTo, takeOffer } from '@/world/levers/desk';
import { answerAt, lift, untilWhen } from '@/world/levers/hold';
import { complaintsLeft } from '@/world/levers/law';
import { termsOf } from '@/world/levers/mind';
import { goAhead, ideaOf, plan } from '@/world/levers/plan';
import { placeOf } from '@/world/levers/places';
import { appeal } from '@/world/levers/rules';
import { moneyIn } from '@/world/levers/words';
import { domainOf, nameOf, neighbours, reachOver } from '@/world/levers/reach';
import { fightsOf, isOn, isSet, levers, otherSide } from '@/world/levers/state';
import { Area, Badge, Block, Button, Choice, Empty, LINE, Page, QUIET, useConsole } from '../kit';
import type { Id } from '@/contracts/common';
import type { Fight, Hold, Sheet } from '@/world/levers/types';
import type { Done, Terms } from '@/world/levers/desk';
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
  const place = placeOf(hold);
  const [form, setForm] = useState<'appeal' | 'users' | null>(null);
  const [text, setText] = useState('');
  const waits = hold.appeals?.find(({ decided }) => !decided);
  const last = hold.appeals?.findLast(({ decided }) => decided);
  const send = (): void => {
    if (form === 'users') answerAt(hold.id, text);
    const done = form === 'appeal' ? appeal(hold.id, text) : { ok: true as const };
    toast(!done.ok ? done.message : form === 'appeal' ? `Sent to ${hold.byName}` : 'Your users read it now');
    if (!done.ok) return;
    setForm(null);
    setText('');
  };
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
          {isOn(hold)
            ? hold.open && mine
              ? 'Until you let go of it'
              : `U${untilWhen(hold).slice(1)}`
            : `Starts ${fullDate(hold.from)}`}
          .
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
        <p className='mt-1 text-[12.5px] leading-[1.45]'>
          <span className='font-medium'>Where it shows: </span>
          {place.text}{' '}
          {place.url && isOn(hold) && (
            <button
              type='button'
              onClick={() => openUrl(place.url!)}
              className='-my-2 py-2 font-medium underline underline-offset-2'
            >
              Go and look
            </button>
          )}
        </p>
        {!mine && waits && (
          <p className={cn('mt-1 text-[12.5px]', QUIET)}>
            Your appeal is being read. An answer comes by {fullDate(waits.dueAt)}.
          </p>
        )}
        {!mine && !waits && last?.decided && (
          <p className='mt-1 text-[12.5px] leading-[1.45]'>
            Their answer to your appeal: {last.decided.text}
          </p>
        )}
        {!mine && (
          <div className='mt-2.5 space-y-2.5'>
            {form && (
              <Area
                label={form === 'appeal' ? `To the support of ${hold.byName}` : 'What your users read there'}
                rows={3}
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={
                  form === 'appeal'
                    ? 'Why the reason they give is wrong, or what you have changed.'
                    : 'What does not work, and what still does. One or two short sentences.'
                }
              />
            )}
            <div className='flex flex-wrap gap-2'>
              {form ? (
                <>
                  <Button look='main' disabled={!text.trim()} onClick={send}>
                    {form === 'appeal' ? 'Send the appeal' : 'Put it there'}
                  </Button>
                  <Button look='ghost' onClick={() => setForm(null)}>
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  {!waits && <Button onClick={() => setForm('appeal')}>Appeal</Button>}
                  <Button onClick={() => setForm('users')}>Tell our users</Button>
                </>
              )}
            </div>
          </div>
        )}
        {mine && (
          <Button
            className='mt-2.5'
            onClick={() => {
              lift(hold.id, `${hold.byName} let go of it.`);
              toast(`${gripOf(hold.grip).name} works again for ${hold.thing}`);
            }}
          >
            Let go
          </Button>
        )}
      </div>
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
  // A sum in a letter moves nothing unless somebody is to pay it. What the words say is chosen already.
  const found = moneyIn(text);
  const [payer, setPayer] = useState<'read' | 'none' | Terms['payer']>('read');
  const pays = payer === 'read' ? (found?.payer ?? 'none') : payer;
  const terms: Terms | undefined = found && pays !== 'none' ? { cents: found.cents, payer: pays } : undefined;
  const way = planOf(fight, firm.id);
  const open = (fight.cases ?? []).filter(({ ruled }) => !ruled);
  const orders = (fight.cases ?? []).filter(({ ruled }) => ruled?.stop);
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
            <p className='font-medium'>{name} offers</p>
            <p className='leading-[1.5]'>{fight.offer.text}</p>
            {fight.offer.cents > 0 && <p className='font-medium'>{termsOf(fight.offer, firm.id)}.</p>}
            <Button
              look='main'
              onClick={() => said(takeOffer(fight.id, firm.id), 'Agreed. Everything works again.')}
            >
              Accept
            </Button>
          </div>
        )}
        {!fight.over &&
          open.map((one) => (
            <p key={one.id} className='leading-[1.5]'>
              <span className='font-medium'>Before {one.where}: </span>
              {nameOf(one.by)} against {nameOf(otherSide(fight, one.by))}. The decision comes by{' '}
              {fullDate(one.dueAt)}.
            </p>
          ))}
        {orders.map((one) => (
          <p key={one.id} className='leading-[1.5]'>
            <span className='font-medium'>Order of {one.where}: </span>
            {one.ruled?.text}
          </p>
        ))}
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
        {way && hit && (
          <div className={cn('space-y-2 rounded-[6px] border p-3', LINE)}>
            <p className='font-medium'>A way round it</p>
            <p className='leading-[1.5]'>{way.text}</p>
            <p className={cn('text-[12.5px]', QUIET)}>
              {way.startedAt
                ? `Being built. Ready on ${fullDate(way.startedAt + way.days * DAY)}.`
                : `${Math.max(1, Math.round(way.days))} days, ${usd(way.cents, { compact: true })}`}
            </p>
            {!way.startedAt && (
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
              placeholder='What you want, what you offer, what you will do otherwise.'
            />
            {found && (
              <Choice
                label={`The ${usd(found.cents, { compact: true })} in it`}
                value={pays}
                onChange={(value) => setPayer(value as typeof pays)}
                options={[
                  { value: 'none', label: 'Only mentioned, nobody pays' },
                  { value: 'we', label: `${firm.name} pays it when they agree` },
                  { value: 'they', label: `${name} pays it when they agree` }
                ]}
              />
            )}
            <div className='flex flex-wrap gap-2'>
              <Button
                look='main'
                disabled={!text.trim()}
                onClick={() => {
                  const done = sayTo(fight.id, firm.id, text, terms);
                  said(done, `Sent to ${name}`);
                  if (!done.ok) return;
                  setText('');
                  setPayer('read');
                }}
              >
                Send
              </Button>
              {reachOver(firm.id, other).length > 0 && (
                <Button onClick={() => onHitBack(other)}>Use something against them</Button>
              )}
              {hit && (
                <>
                  {!way?.startedAt && (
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
                  )}
                  {complaintsLeft(fight, firm.id, 'court', now).length > 0 && (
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
                  )}
                  {complaintsLeft(fight, firm.id, 'authority', now).length > 0 && (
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
                  )}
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
  { value: '', label: 'As I write it' },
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

/** Companies whose people are writing the paper right now. After a reload nobody is, whatever the sheet says. */
const asking = new Set<Id>();
const editSheet = (firm: Id, change: Partial<Sheet> | null): void =>
  levers.set((s) => {
    if (change) s.sheets[firm] = { who: '', text: '', days: '', ...s.sheets[firm], ...change };
    else delete s.sheets[firm];
  });

function Decide({ onto, onDone }: { onto?: Id; onDone: () => void }): React.JSX.Element {
  const { firm } = useConsole();
  const near = useMemo(
    () => neighbours(firm.id).filter((id) => reachOver(firm.id, id).length > 0),
    [firm.id]
  );
  const { sheet } = levers.use((s) => ({ sheet: s.sheets[firm.id] }));
  const [who, setWho] = useState(
    () => [onto, sheet?.who].find((id) => id && near.includes(id)) ?? near[0] ?? ''
  );
  const [text, setText] = useState(sheet?.text ?? '');
  const [days, setDays] = useState(sheet?.days ?? '');
  const [busy, setBusy] = useState(() => asking.has(firm.id));
  const [no, setNo] = useState<string | null>(() =>
    sheet?.askedAt && !asking.has(firm.id) ? 'Your people were interrupted. Ask them again.' : null
  );
  const reaches = who ? reachOver(firm.id, who) : [];
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (onto) top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [onto]);
  // Kept a moment after the last key, so that closing the page loses nothing.
  useEffect(() => {
    const save = setTimeout(() => {
      const known = levers.get().sheets[firm.id];
      if (known ? known.text !== text || known.who !== who || known.days !== days : text)
        editSheet(firm.id, { who, text, days });
    }, 400);
    return () => clearTimeout(save);
  }, [firm.id, who, text, days]);
  if (!near.length)
    return (
      <Block title='Use what you control'>
        <Empty>
          {firm.name} holds nothing that another company cannot do without. That changes when others build on
          it, sign contracts with it or need what it makes.
        </Empty>
      </Block>
    );
  const ask = (): void => {
    if (asking.has(firm.id)) return;
    asking.add(firm.id);
    setBusy(true);
    setNo(null);
    editSheet(firm.id, { who, text, days, askedAt: clock.now() });
    plan(firm.id, text, { on: who, ...(days && { days: Number(days) }) })
      .then(
        (found) => {
          if ('no' in found) setNo(found.no);
          editSheet(firm.id, { askedAt: undefined, ...('no' in found ? {} : { plan: found }) });
        },
        (error: unknown) => {
          setNo(sorry(error));
          editSheet(firm.id, { askedAt: undefined });
        }
      )
      .finally(() => {
        asking.delete(firm.id);
        setBusy(false);
      });
  };
  const draft = sheet?.plan;
  if (draft) {
    const what = modeOf(draft.reach.grip, draft.mode).what;
    const write = (change: Partial<typeof draft>): void =>
      editSheet(firm.id, { plan: { ...draft, ...change } });
    return (
      <Block title={`${gripOf(draft.reach.grip).name}: ${draft.reach.target.thing}`}>
        <div className='space-y-4'>
          <p className='text-[14px] leading-[1.5] font-medium'>
            {what[0].toUpperCase()}
            {what.slice(1)}. {draft.inDays ? `Starts in ${draft.inDays} days` : 'Starts at once'},{' '}
            {draft.open ? 'until you let go of it' : `for ${draft.days} ${draft.days === 1 ? 'day' : 'days'}`}
            {draft.countries.length ? `, in ${draft.countries.join(', ')}` : ''}.
          </p>
          {draft.missing && <p className={cn('leading-[1.5]', QUIET)}>{draft.missing}</p>}
          <ul className='space-y-3.5'>
            {draft.voices.map((one, i) => (
              <li key={`${one.name}-${i}`} className='flex gap-3'>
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
            onChange={(event) => write({ said: event.target.value })}
          />
          <Area
            label={`The letter ${draft.reach.target.name} gets`}
            rows={5}
            value={draft.notice}
            onChange={(event) => write({ notice: event.target.value })}
          />
          <div className='flex flex-wrap gap-2'>
            <Button
              look='danger'
              disabled={!draft.said.trim()}
              onClick={() => {
                // A second tap finds nothing on the desk any more.
                if (!levers.get().sheets[firm.id]?.plan) return;
                editSheet(firm.id, null);
                const hold = goAhead(draft);
                setText('');
                toast(isOn(hold) ? 'Done. It works from now on.' : `Set. It starts ${fullDate(hold.from)}.`);
                onDone();
              }}
            >
              {draft.voices.some(({ stand }) => stand !== 'for') ? 'Do it anyway' : 'Do it'}
            </Button>
            <Button onClick={() => editSheet(firm.id, { plan: undefined })}>Change it</Button>
            <Button
              look='ghost'
              onClick={() => {
                editSheet(firm.id, null);
                setText('');
              }}
            >
              Rather not
            </Button>
          </div>
        </div>
      </Block>
    );
  }
  const chosen = reaches.find((reach) =>
    gripOf(reach.grip).modes.some(({ id }) => text.startsWith(ideaOf(reach, id).slice(0, -1)))
  );
  const chip = cn('min-h-9 rounded-2xl border px-3 py-1.5 text-left text-[12.5px] leading-4', LINE);
  const lit = 'border-current font-medium';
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
          placeholder={
            reaches[0] && `For example: ${ideaOf(reaches[0], gripOf(reaches[0].grip).modes[0].id)}`
          }
        />
        <div className='flex flex-wrap gap-2'>
          {reaches.map((reach) => {
            const { modes, name } = gripOf(reach.grip);
            return (
              <button
                key={`${reach.grip}-${reach.target.thing}`}
                type='button'
                aria-pressed={reach === chosen}
                onClick={() => setText(ideaOf(reach, modes[Math.min(1, modes.length - 1)].id))}
                className={cn(chip, reach === chosen && lit)}
              >
                {name}: {reach.target.thing}
              </button>
            );
          })}
        </div>
        {chosen && gripOf(chosen.grip).modes.length > 1 && (
          <div>
            <p className={cn('mb-1.5 text-[12px]', QUIET)}>How hard</p>
            <div className='flex flex-wrap gap-2'>
              {gripOf(chosen.grip).modes.map(({ id, what }) => (
                <button
                  key={id}
                  type='button'
                  aria-pressed={text === ideaOf(chosen, id)}
                  onClick={() => setText(ideaOf(chosen, id))}
                  className={cn(chip, 'first-letter:uppercase', text === ideaOf(chosen, id) && lit)}
                >
                  {what}
                </button>
              ))}
            </div>
          </div>
        )}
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
