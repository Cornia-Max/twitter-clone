import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Building2, Check, ExternalLink, MapPin, Plane, Search } from 'lucide-react';
import { mirror } from '@/mirror';
import { clock, useNow } from '@/kernel/clock';
import { openApp, openUrl, toast } from '@/os/api';
import { SimMark } from '@/ui/sim-mark';
import { PayWith } from '@/ui/pay-with';
import { Spinner } from '@/ui/spinner';
import { useHeadOffice } from '@/ui/run-company/move';
import { usd } from '@/world/money';
import {
  answerMove,
  callOff,
  closeOffice,
  earliest,
  headingOf,
  moveTo,
  placeText,
  planMove,
  sameTown,
  saveDraft,
  startMove,
  timeline,
  townName,
  useDraft,
  useMoves,
  useOthers,
  usual
} from '@/world/offices';
import { usePlayer } from '@/world/player';
import {
  Badge,
  Block,
  Button,
  day,
  Empty,
  Field,
  LINE,
  Modal,
  Page,
  problemText,
  QUIET,
  useConsole
} from '../kit';
import type { GeoPlace, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Draft, Move, MovePlan } from '@/world/offices';

const HOUR_12 = 12 * 3_600_000;
const iso = (at: Ms): string => new Date(at).toLocaleDateString('en-CA');

function TownSearch({ onPick }: { onPick: (town: GeoPlace) => void }): React.JSX.Element {
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ for: string; towns: GeoPlace[] } | null>(null);
  const wanted = text.trim();
  useEffect(() => {
    if (wanted.length < 2) return;
    let gone = false;
    const timer = setTimeout(
      () =>
        void mirror
          .searchPlace(wanted)
          .catch(() => [])
          .then((towns) => gone || setFound({ for: wanted, towns: towns.slice(0, 6) })),
      350
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [wanted]);
  const ready = found?.for === wanted;
  return (
    <div>
      <Field
        label='Town'
        value={text}
        autoFocus
        autoComplete='off'
        placeholder='Austin, Miami, Dublin'
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && ready && found.towns[0]) onPick(found.towns[0]);
        }}
      />
      {wanted.length > 1 && (
        <ul className={cn('mt-2 overflow-hidden rounded-lg border', LINE)}>
          {!ready ? (
            <li className='flex h-11 items-center gap-2 px-3.5'>
              <Spinner className='size-4' /> <span className={QUIET}>Searching</span>
            </li>
          ) : found.towns.length ? (
            found.towns.map((town) => (
              <li key={`${town.lat},${town.lon}`}>
                <button
                  type='button'
                  className='flex min-h-11 w-full items-center gap-2.5 px-3.5 py-2 text-left hover:bg-black/4 dark:hover:bg-white/5'
                  onClick={() => onPick(town)}
                >
                  <MapPin size={16} className='shrink-0' /> {placeText(town)}
                </button>
              </li>
            ))
          ) : (
            <li className={cn('px-3.5 py-3', QUIET)}>No town of that name.</li>
          )}
        </ul>
      )}
    </div>
  );
}

const Said = ({ who, says }: { who: string; says: string }): React.JSX.Element | null =>
  who && says ? (
    <div className='py-2'>
      <p className='font-medium'>{who}</p>
      <p className='mt-0.5'>&ldquo;{says}&rdquo;</p>
    </div>
  ) : null;

/** What it means, before anybody says yes. */
function PlanText({ plan }: { plan: MovePlan }): React.JSX.Element {
  const comes = plan.staff.filter((one) => one.comes).length;
  return (
    <>
      <Block
        title='What it costs'
        aside={<b className='tabular-nums'>{usd(plan.totalCents, { compact: plan.totalCents > 1e8 })}</b>}
      >
        <dl className='space-y-1.5'>
          {plan.costs.map(({ what, cents }) => (
            <div key={what} className='flex justify-between gap-4'>
              <dt className={QUIET}>{what}</dt>
              <dd className='shrink-0 tabular-nums'>{usd(cents, { compact: cents > 1e8 })}</dd>
            </div>
          ))}
          <div className={cn('flex justify-between gap-4 border-t pt-1.5', LINE)}>
            <dt className={QUIET}>
              Rent a month, {plan.desks === 1 ? 'one desk' : `${plan.desks.toLocaleString('en-US')} desks`}
            </dt>
            <dd className='shrink-0 text-right tabular-nums'>
              {usd(plan.deskCents * plan.desks, { compact: plan.deskCents * plan.desks > 1e8 })}
              {plan.deskNowCents > 0 && (
                <span className={cn('block', QUIET)}>
                  now {usd(plan.deskNowCents * plan.desks, { compact: plan.deskNowCents * plan.desks > 1e8 })}
                </span>
              )}
            </dd>
          </div>
        </dl>
      </Block>
      {(plan.staff.length > 0 || plan.desks > 3) && (
        <Block
          flush
          title='Who comes along'
          aside={
            <span className={QUIET}>
              {plan.staff.length > 0 && `${comes} of ${plan.staff.length} asked, `}
              {Math.round(plan.share * 100)}% of the others
            </span>
          }
        >
          <ul>
            {plan.staff.map(({ name, title, comes: yes, says }) => (
              <li key={name} className={cn('border-b px-3.5 py-2.5 last:border-0', LINE)}>
                <div className='flex items-center gap-2'>
                  <p className='min-w-0 flex-1 truncate'>
                    <b className='font-medium'>{name}</b> <span className={QUIET}>{title}</span>
                  </p>
                  <Badge tone={yes ? 'good' : 'bad'}>{yes ? 'Comes' : 'Says no'}</Badge>
                </div>
                <p className='mt-0.5'>&ldquo;{says}&rdquo;</p>
              </li>
            ))}
          </ul>
        </Block>
      )}
      <Block title='Taxes, law and papers'>
        <div className='space-y-2'>
          <p>{plan.taxes}</p>
          <p>{plan.law}</p>
          {plan.papers.length > 0 && (
            <ul className='space-y-1'>
              {plan.papers.map((paper) => (
                <li key={paper} className='flex gap-2'>
                  <Check size={15} className={cn('mt-0.5 shrink-0', QUIET)} /> {paper}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Block>
      <Block title='What others say' aside={<SimMark provenance='simulated' />}>
        <div className='-my-2'>
          <Said {...plan.welcome} />
          <Said {...plan.farewell} />
          <p className='py-1'>{plan.landlord}</p>
          <p className={cn('py-1', QUIET)}>{plan.left}</p>
        </div>
      </Block>
    </>
  );
}

function Decide({ draft, onDone }: { draft: Draft; onDone: () => void }): React.JSX.Element {
  const { firm } = useConsole();
  const [when, setWhen] = useState(() => iso(clock.now() + usual(draft.plan)));
  const [source, setSource] = useState<PaySource | null>(null);
  const [problem, setProblem] = useState('');
  const first = iso(clock.now() + earliest(draft.plan));
  const order = (): void => {
    const done = startMove({
      companyId: firm.id,
      kind: draft.kind,
      plan: draft.plan,
      why: draft.why || 'It is better for the company.',
      by: 'player',
      dayAt: Date.parse(`${when}T00:00:00`) + HOUR_12,
      ...(firm.kind === 'own' && source && { source })
    });
    if (!done.ok) return setProblem(done.message);
    toast(
      draft.kind === 'move' ? `The move to ${townName(draft.plan.to)} is ordered` : 'The office is ordered'
    );
    onDone();
  };
  return (
    <div className='space-y-4'>
      <div>
        <h2 className='text-[19px] font-semibold tracking-tight'>
          {draft.kind === 'move' ? 'Move to' : 'New office in'} {placeText(draft.plan.to)}
        </h2>
        <p className={cn('mt-0.5', QUIET)}>
          {draft.plan.address ? `${draft.plan.address}. ` : ''}Usually {draft.plan.weeks} weeks.
        </p>
      </div>
      <PlanText plan={draft.plan} />
      <Block title='Your decision'>
        <div className='space-y-3'>
          <Field
            label={draft.kind === 'move' ? 'Moving day' : 'Opening day'}
            type='date'
            value={when}
            min={first}
            onChange={(event) => event.target.value && setWhen(event.target.value)}
          />
          {firm.kind === 'own' && (
            <PayWith variant='select' autoSelect value={source} onChange={setSource} label='Pay from' />
          )}
          {problem && (
            <p role='alert' className='text-[#b3261e] dark:text-[#f28b82]'>
              {problem}
            </p>
          )}
          <div className='flex flex-wrap gap-2'>
            <Button look='main' disabled={when < first} onClick={order}>
              {draft.kind === 'move' ? 'Give the order' : 'Open it'},{' '}
              {usd(draft.plan.totalCents, { compact: draft.plan.totalCents > 1e8 })}
            </Button>
            <Button
              look='ghost'
              onClick={() => {
                saveDraft(firm.id, null);
                onDone();
              }}
            >
              Drop it
            </Button>
          </div>
        </div>
      </Block>
    </div>
  );
}

function MoveBlock({ move }: { move: Move }): React.JSX.Element {
  const now = useNow(60_000);
  const [asking, setAsking] = useState(false);
  const running = move.status === 'under_way';
  const text = headingOf(move);
  return (
    <Block
      title={`${text.charAt(0).toUpperCase()}${text.slice(1)}`}
      aside={
        <Badge tone={running ? 'warn' : move.status === 'done' ? 'good' : 'plain'}>
          {running ? day(move.dayAt) : move.status === 'done' ? 'Done' : 'Called off'}
        </Badge>
      }
    >
      <ol className='-my-1'>
        {timeline(move).map(({ at, text: what }, i) => (
          <li key={i} className={cn('flex gap-3 py-1.5', at > now && QUIET)}>
            <span className='w-24 shrink-0 tabular-nums'>{day(at)}</span>
            <span className='min-w-0'>{what}</span>
          </li>
        ))}
      </ol>
      {running && (
        <div className='mt-3'>
          <Button onClick={() => setAsking(true)}>Call it off</Button>
        </div>
      )}
      <Modal open={asking} onClose={() => setAsking(false)} title='Call it off?'>
        <p>Deposit, lawyers and what is already packed are lost. The rest comes back.</p>
        <div className='mt-4 flex gap-2'>
          <Button
            look='danger'
            onClick={() => {
              const done = callOff(move.id);
              toast(done.ok ? `Called off. ${usd(done.backCents)} came back.` : done.message);
              setAsking(false);
            }}
          >
            Call it off
          </Button>
          <Button onClick={() => setAsking(false)}>Keep going</Button>
        </div>
      </Modal>
    </Block>
  );
}

/** Where the company sits, and how it comes to sit somewhere else. */
export function Offices(): React.JSX.Element {
  const { firm } = useConsole();
  const me = usePlayer();
  const office = useHeadOffice(firm.id);
  const others = useOthers(firm.id) ?? [];
  const moves = useMoves(firm.id);
  const draft = useDraft(firm.id);
  const [kind, setKind] = useState<Draft['kind'] | null>(null);
  const [town, setTown] = useState<GeoPlace | null>(null);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const moving = moves.some((move) => move.status === 'under_way' && move.kind === 'move');
  const street = office?.address ?? (firm.kind === 'own' ? firm.about.offices[0] : undefined);
  const far = !!me && !!office && !sameTown(me.home, office.place);

  const work = async (): Promise<void> => {
    if (!town || !kind) return;
    setBusy(true);
    setProblem('');
    try {
      const plan = await planMove(firm.id, town, kind, { why });
      saveDraft(firm.id, { kind, plan, why: why.trim(), at: clock.now() });
      setKind(null);
      setTown(null);
      setWhy('');
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };

  return (
    <Page title='Offices' sub='Where the company sits. Its address, its clock and its law follow from that.'>
      <div className='space-y-4'>
        <Block title='Head office'>
          <div className='flex items-start gap-3'>
            <Building2 size={22} strokeWidth={1.6} className='mt-0.5 shrink-0' />
            <div className='min-w-0 flex-1'>
              <p className='text-[17px] font-medium'>
                {office ? placeText(office.place) : (street ?? 'Not known')}
              </p>
              {office && street && street !== placeText(office.place) && <p className={QUIET}>{street}</p>}
              {office?.since ? (
                <p className={cn('mt-1 flex flex-wrap items-center gap-1.5', QUIET)}>
                  <SimMark provenance='simulated' /> Since {day(office.since)}, in this world.
                  {office.real && (
                    <button type='button' className='underline' onClick={() => openUrl(office.real!.url)}>
                      Really in {townName(office.real.place)}
                    </button>
                  )}
                </p>
              ) : (
                office?.url && (
                  <button
                    type='button'
                    className={cn('mt-1 flex items-center gap-1 underline', QUIET)}
                    onClick={() => openUrl(office.url)}
                  >
                    {office.from} <ExternalLink size={13} />
                  </button>
                )
              )}
              <div className='mt-3 flex flex-wrap gap-2'>
                {!moving && (
                  <Button look='main' onClick={() => setKind('move')}>
                    Move
                  </Button>
                )}
                <Button onClick={() => setKind('open')}>Open another office</Button>
                <Button
                  icon={<Plane size={15} />}
                  onClick={() => openApp('outside', `/travel/new?company=${firm.id}`)}
                >
                  Plan a trip
                </Button>
              </div>
            </div>
          </div>
        </Block>
        {far && office && (
          <Block title={`You live in ${townName(me.home)}`}>
            <div>
              <p>
                If you move to {townName(office.place)} as well, your home, clock, weather, bills and
                neighbours are those of {townName(office.place)}.
              </p>
              <div className='mt-3'>
                <Button
                  onClick={() => {
                    moveTo(office.place);
                    answerMove(firm.id, 'moved');
                    toast(`You live in ${townName(office.place)} now`);
                  }}
                >
                  Move to {townName(office.place)} too
                </Button>
              </div>
            </div>
          </Block>
        )}
        {draft && <Decide key={draft.at} draft={draft} onDone={() => undefined} />}
        {moves.map((move) => (
          <MoveBlock key={move.id} move={move} />
        ))}
        {others.length > 0 && (
          <Block flush title='Other offices'>
            <ul>
              {others.map(({ id, place, address, since }) => (
                <li
                  key={id}
                  className={cn('flex items-center gap-3 border-b px-3.5 py-2.5 last:border-0', LINE)}
                >
                  <span className='min-w-0 flex-1'>
                    {placeText(place)}
                    <span className={cn('block', QUIET)}>
                      {[address, `since ${day(since)}`].filter(Boolean).join(', ')}
                    </span>
                  </span>
                  <Button look='ghost' onClick={() => toast(closeOffice(firm.id, place, ''))}>
                    Close
                  </Button>
                </li>
              ))}
            </ul>
          </Block>
        )}
        {!moves.length && !others.length && !draft && (
          <Empty>
            You can also just say it: tell somebody who works here &ldquo;we move to Austin&rdquo;. They work
            out what it means and put it here for you to decide.
          </Empty>
        )}
      </div>
      <Modal
        open={!!kind}
        onClose={() => !busy && setKind(null)}
        title={kind === 'open' ? 'Open another office' : 'Move the head office'}
      >
        {town ? (
          <div className='space-y-3'>
            <div className='flex items-center gap-2.5'>
              <MapPin size={18} className='shrink-0' />
              <p className='min-w-0 flex-1 text-[16px] font-medium'>{placeText(town)}</p>
              <Button look='ghost' disabled={busy} icon={<Search size={14} />} onClick={() => setTown(null)}>
                Other town
              </Button>
            </div>
            <Field
              label='Why, in your words'
              value={why}
              maxLength={300}
              placeholder='Lower rent, better taxes, closer to customers'
              onChange={(event) => setWhy(event.target.value)}
            />
            {problem && (
              <p role='alert' className='text-[#b3261e] dark:text-[#f28b82]'>
                {problem}
              </p>
            )}
            <Button look='main' busy={busy} onClick={() => void work()}>
              See what it means
            </Button>
            <p className={QUIET}>
              Nothing is decided yet. Rent, taxes, papers and what your people say come first.
            </p>
          </div>
        ) : (
          <TownSearch onPick={setTown} />
        )}
      </Modal>
    </Page>
  );
}
