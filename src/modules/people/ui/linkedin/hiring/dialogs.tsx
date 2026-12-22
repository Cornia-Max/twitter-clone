import { useEffect, useState } from 'react';
import cn from 'clsx';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { toast } from '@/os/api';
import { currentCompany } from '@/world/company';
import { reject, sendTakeHome } from '../../../engine/candidates';
import { proposeInterview, suggestedTimes } from '../../../engine/interviews';
import { makeOffer, offerBlock } from '../../../engine/offers';
import { goingRate, loadedCost } from '../../../engine/pay';
import { whenText } from '../../../engine/situation';
import { usd } from '../../../engine/words';
import { addDays, dayAt, dayKey, momentOf, parseDay, workdayFrom } from '../../../engine/worktime';
import { useWayOut } from '.';
import { Area, Button, Field, Select, Sheet, Small, useWho } from '../kit';
import type { Place } from '@/contracts/outside';
import type { Candidate, Job } from '../../../engine/types';

interface Props {
  candidate: Candidate;
  open: boolean;
  onClose: () => void;
}
const first = (name: string): string => name.split(' ')[0];

/* ------------------------------------------------------- interview ----------------------------------------------- */

export const InterviewDialog = (props: Props): React.JSX.Element => (
  <Sheet open={props.open} onClose={props.onClose} title='Schedule an interview' width='w-[552px]'>
    {props.open && <InterviewForm {...props} />}
  </Sheet>
);
function InterviewForm({ candidate: c, onClose }: Props): React.JSX.Element {
  const { name } = useWho(c.actorId);
  const [times] = useState(() => suggestedTimes());
  const [at, setAt] = useState<number | 'other'>(times[0]);
  const [day, setDay] = useState(dayKey(workdayFrom(addDays(dayAt(clock.now()), 1))));
  const [hour, setHour] = useState('10:00');
  const [minutes, setMinutes] = useState(30);
  const [note, setNote] = useState(
    `Hi ${first(name)}, thank you for applying. I would like to get to know you in a short conversation.`
  );
  const [error, setError] = useState('');
  const [inPerson, setInPerson] = useState(false);
  const [place, setPlace] = useState<Place>();
  const submit = (): void => {
    let when = at;
    if (when === 'other') {
      const date = parseDay(day);
      const [h, m] = hour.split(':').map(Number);
      when = date ? momentOf(date, h + m / 60) : 0;
    }
    if (when < clock.now() + HOUR / 4) return setError('Choose a time that is still to come.');
    if (when > clock.now() + 60 * DAY) return setError('That is too far away.');
    if (inPerson && !place) return setError('Choose where you want to meet.');
    proposeInterview(c.id, when, minutes, note, inPerson ? place : undefined);
    toast(`${first(name)} was invited. You’ll see the answer in your messages.`);
    onClose();
  };
  return (
    <div className='space-y-4'>
      <fieldset>
        <legend className='mb-1 text-[14px] text-(--li-soft)'>Time</legend>
        {[...times, 'other' as const].map((t) => (
          <label key={t} className='flex items-center gap-2 py-1.5 text-[14px]'>
            <input
              type='radio'
              name='time'
              className='size-4 accent-[#057642]'
              checked={at === t}
              onChange={() => setAt(t)}
            />
            {t === 'other' ? 'Another time' : whenText(t)}
          </label>
        ))}
      </fieldset>
      {at === 'other' && (
        <div className='grid grid-cols-2 gap-3'>
          <Field label='Date' type='date' value={day} onChange={({ target }) => setDay(target.value)} />
          <Field
            label='Time'
            type='time'
            step={900}
            value={hour}
            onChange={({ target }) => setHour(target.value)}
          />
        </div>
      )}
      <Select label='Length' value={minutes} onChange={({ target }) => setMinutes(Number(target.value))}>
        {[15, 30, 45, 60].map((m) => (
          <option key={m} value={m}>
            {m} minutes
          </option>
        ))}
      </Select>
      {tryService('outside') && (
        <Select
          label='Where'
          value={inPerson ? 'person' : 'video'}
          onChange={({ target }) => setInPerson(target.value === 'person')}
        >
          <option value='video'>Video call (Google Meet)</option>
          <option value='person'>In person</option>
        </Select>
      )}
      {inPerson && <PlaceField value={place} onChange={setPlace} />}
      <Area
        label='Message'
        rows={4}
        max={1000}
        value={note}
        onChange={({ target }) => setNote(target.value)}
      />
      <Small>
        {inPerson ? '' : 'A Google Meet room is created. '}Once {first(name)} accepts, it goes into your
        calendar.
      </Small>
      {error && (
        <p role='alert' className='text-[14px] text-(--li-red)'>
          {error}
        </p>
      )}
      <div className='flex justify-end'>
        <Button onClick={submit}>Send invitation</Button>
      </div>
    </div>
  );
}

/** Real places nearby: a quiet café to begin with, or whatever is typed. */
function PlaceField({
  value,
  onChange
}: {
  value?: Place;
  onChange: (place: Place) => void;
}): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Place[] | null>(null);
  useEffect(() => {
    const outside = tryService('outside');
    if (!outside) return;
    let gone = false;
    const wish = query.trim();
    const timer = setTimeout(
      () => {
        void (wish.length > 2 ? outside.search(wish) : outside.nearest('cafe').then((cafe) => [cafe]))
          .catch(() => [])
          .then((places) => {
            if (gone) return;
            const home = wish ? undefined : outside.home?.();
            setFound([...places.slice(0, 4), ...(home ? [home] : [])]);
          });
      },
      wish ? 500 : 0
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [query]);
  return (
    <fieldset>
      <Field
        label='Place'
        placeholder='Search for a place or an address'
        value={query}
        onChange={({ target }) => setQuery(target.value)}
      />
      {found?.map((p) => (
        <label key={p.id} className='flex items-center gap-2 py-1.5 text-[14px] leading-5'>
          <input
            type='radio'
            name='place'
            className='size-4 shrink-0 accent-[#057642]'
            checked={value?.id === p.id}
            onChange={() => onChange(p)}
          />
          <span className='min-w-0'>
            <span className='block truncate'>{p.name}</span>
            <span className='block truncate text-[12px] text-(--li-soft)'>
              {p.address ?? p.category ?? p.city}
            </span>
          </span>
        </label>
      ))}
      {found?.length === 0 && <Small>No place found for this.</Small>}
    </fieldset>
  );
}

/* ------------------------------------------------------- take-home ----------------------------------------------- */

export const TakeHomeDialog = (props: Props): React.JSX.Element => (
  <Sheet open={props.open} onClose={props.onClose} title='Send a take-home task' width='w-[620px]'>
    {props.open && <TakeHomeForm {...props} />}
  </Sheet>
);
function TakeHomeForm({ candidate: c, onClose }: Props): React.JSX.Element {
  const { name } = useWho(c.actorId);
  const [brief, setBrief] = useState('');
  const [days, setDays] = useState(4);
  return (
    <div className='space-y-4'>
      <Area
        label='What should they do?'
        required
        rows={8}
        max={3000}
        autoFocus
        placeholder='Here are 200 customer messages in a CSV. Write a small script that groups them by topic, and tell us in half a page what you would do with more time.'
        value={brief}
        onChange={({ target }) => setBrief(target.value)}
      />
      <Select label='Time' value={days} onChange={({ target }) => setDays(Number(target.value))}>
        {[2, 3, 4, 7, 10].map((d) => (
          <option key={d} value={d}>
            {d} days
          </option>
        ))}
      </Select>
      <Small>Good people have little time. Tasks of more than two or three hours are often refused.</Small>
      <div className='flex justify-end'>
        <Button
          disabled={brief.trim().length < 20}
          onClick={() => {
            sendTakeHome(c.id, brief, days);
            toast(`The task was sent to ${first(name)}.`);
            onClose();
          }}
        >
          Send task
        </Button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- offer ------------------------------------------------- */

export const OfferDialog = (props: Props & { job: Job }): React.JSX.Element => (
  <Sheet
    open={props.open}
    onClose={props.onClose}
    title={props.candidate.offer ? 'Change the offer' : 'Make an offer'}
    width='w-[620px]'
  >
    {props.open && <OfferForm {...props} />}
  </Sheet>
);
function OfferForm({ candidate: c, job, onClose }: Props & { job: Job }): React.JSX.Element {
  const { name } = useWho(c.actorId);
  const go = useWayOut();
  const old = c.offer;
  const [salary, setSalary] = useState(
    String(Math.round((old?.counter?.salaryCents ?? old?.salaryCents ?? c.asksCents) / 100))
  );
  const [equity, setEquity] = useState(String((old?.equityBps ?? 25) / 100));
  const [signing, setSigning] = useState(String((old?.signingCents ?? 0) / 100));
  const [start, setStart] = useState(() =>
    dayKey(
      old && old.startsAt > clock.now() + 2 * DAY
        ? dayAt(old.startsAt)
        : workdayFrom(addDays(dayAt(clock.now()), 14))
    )
  );
  const [valid, setValid] = useState(7);
  const [note, setNote] = useState(
    `Hi ${first(name)}, we would love to have you at ${currentCompany()?.name}.`
  );
  const [error, setError] = useState('');
  const number = (text: string): number => Number(text.replace(/[^\d.]/g, '')) || 0;
  const terms = {
    salaryCents: Math.round(number(salary)) * 100,
    equityBps: Math.round(number(equity) * 100),
    signingCents: Math.round(number(signing)) * 100
  };
  const block = offerBlock(terms);
  return (
    <div className='space-y-4'>
      <div className='grid gap-4 @xl:grid-cols-2'>
        <Field
          label='Base salary, a year ($)'
          required
          inputMode='numeric'
          value={salary}
          hint={`${first(name)} hopes for ${usd(c.asksCents)}. Usual for the job: ${usd(goingRate(job.title, job.department, job.location))}.`}
          onChange={({ target }) => setSalary(target.value)}
        />
        <Field
          label='Equity (% of the company)'
          inputMode='decimal'
          value={equity}
          hint='Options, vesting over four years after a one-year cliff.'
          onChange={({ target }) => setEquity(target.value)}
        />
        <Field
          label='Signing bonus ($)'
          inputMode='numeric'
          value={signing}
          hint='Paid with the first paycheck.'
          onChange={({ target }) => setSigning(target.value)}
        />
        <Field
          label='First day'
          required
          type='date'
          value={start}
          onChange={({ target }) => setStart(target.value)}
        />
      </div>
      <Select
        label='Offer is valid for'
        value={valid}
        onChange={({ target }) => setValid(Number(target.value))}
      >
        {[3, 5, 7, 14].map((d) => (
          <option key={d} value={d}>
            {d} days
          </option>
        ))}
      </Select>
      <Area
        label='Personal message'
        rows={3}
        max={1000}
        value={note}
        onChange={({ target }) => setNote(target.value)}
      />
      <p className='rounded-lg bg-(--li-box) px-3 py-2 text-[14px] leading-5'>
        Costs the company about <b>{usd(Math.round(loadedCost(terms.salaryCents) / 1200) * 100)}</b> a month
        with taxes and benefits.
      </p>
      {block && (
        <div role='alert' className='rounded-lg border border-(--li-line) p-3 text-[14px] leading-5'>
          {block.text}
          <Button look='link' className='mt-1 -ml-3' onClick={() => go(block.path)}>
            {block.why === 'company'
              ? 'Start a company'
              : block.why === 'payroll'
                ? 'Set up payroll'
                : 'Open Gusto'}
          </Button>
        </div>
      )}
      {error && (
        <p role='alert' className='text-[14px] text-(--li-red)'>
          {error}
        </p>
      )}
      <div className='flex justify-end'>
        <Button
          disabled={!!block}
          onClick={() => {
            if (terms.equityBps < 0 || terms.equityBps > 2500)
              return setError('The equity has to be between 0% and 25%.');
            const result = makeOffer(c.id, { ...terms, startDay: start, validDays: valid, note });
            if (!result.ok) return setError(result.message);
            toast(`The offer letter went to ${first(name)} through DocuSign.`);
            onClose();
          }}
        >
          Send offer letter
        </Button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- reject ------------------------------------------------ */

export const RejectDialog = (props: Props & { job: Job }): React.JSX.Element => (
  <Sheet open={props.open} onClose={props.onClose} title='Reject this application?' width='w-[552px]'>
    {props.open && <RejectForm {...props} />}
  </Sheet>
);
function RejectForm({ candidate: c, job, onClose }: Props & { job: Job }): React.JSX.Element {
  const { name } = useWho(c.actorId);
  const met = c.interviews.some(({ status }) => status === 'done');
  const [tell, setTell] = useState(true);
  const [text, setText] = useState(
    `Hi ${first(name)}, thank you for ${met ? 'the time you took to talk with us' : 'applying'} for the ${job.title} position. We have decided to go on with other candidates. I wish you all the best for your search.`
  );
  return (
    <div className='space-y-4'>
      <label className='flex items-center gap-2 text-[14px]'>
        <input
          type='checkbox'
          className='size-4 accent-[#057642]'
          checked={tell}
          onChange={({ target }) => setTell(target.checked)}
        />{' '}
        Send a message
      </label>
      <div className={cn(!tell && 'pointer-events-none opacity-40')}>
        <Area
          label='Message'
          rows={6}
          max={2000}
          disabled={!tell}
          value={text}
          onChange={({ target }) => setText(target.value)}
        />
      </div>
      {!tell && <Small>People remember a company that never answers, and they talk about it.</Small>}
      <div className='flex justify-end'>
        <Button
          onClick={() => {
            reject(c.id, tell ? text : '');
            toast(`${name} was rejected.`);
            onClose();
          }}
        >
          Reject
        </Button>
      </div>
    </div>
  );
}
