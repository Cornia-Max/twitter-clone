import cn from 'clsx';
import { ArrowLeft, ExternalLink, X as Close } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DAY, useNow } from '@/kernel/clock';
import { openApp, openUrl } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { fullDate, plural, shortDate, timeAgo } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { useActor } from '@/world/actors';
import { tryService } from '@/kernel/services';
import { usd } from '@/world/money';
import { answerInPublic, giveBack, voiceOf } from '../engine/respond';
import { isOurs, nameOf } from '../engine/subjects';
import { watch } from '../engine/state';
import type { SurfaceProps } from '@/contracts/module';
import type { Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Change, Difference, Matter, Said, Voice } from '../engine/state';

/* A file of cuttings: the words themselves are the largest thing on the page, underlined where they were not kept. */

const QUIET = 'text-[#6b675c] dark:text-[#a39f93]';
const LINE = 'border-[#dcd5c3] dark:border-[#34322c]';
const BUTTON =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-md px-4 text-[14px] font-medium transition-colors disabled:opacity-45';
const DARK =
  'bg-[#1d1b16] text-white hover:bg-[#35322a] dark:bg-[#efe9da] dark:text-[#1d1b16] dark:hover:bg-white';
const LIGHT =
  'border border-[#c9c1ac] hover:bg-black/[0.04] dark:border-[#4a473e] dark:hover:bg-white/[0.06]';

const Quote = ({
  children,
  struck,
  className
}: {
  children: string;
  struck?: boolean;
  className?: string;
}): React.JSX.Element => (
  <q
    className={cn(
      'font-serif leading-snug break-words [quotes:"\u201c""\u201d"]',
      struck &&
        'underline decoration-[#d6402b] decoration-2 underline-offset-[5px] [text-decoration-skip-ink:none]',
      className
    )}
  >
    {children}
  </q>
);

const DID: Record<Voice['how'], string> = {
  post: 'posted on X',
  mail: 'wrote you a mail',
  support: 'wrote to support',
  office: 'complained to the authorities',
  deed: ''
};

function Differences({ parts }: { parts: Difference[] }): React.JSX.Element {
  return (
    <ul className='space-y-4'>
      {parts.map(({ was, now, what }, i) => (
        <li key={i}>
          <div className='grid gap-x-5 gap-y-2 @xl/public:grid-cols-2'>
            {(
              [
                ['Before', was, 'Nothing about it'],
                ['Now', now, 'Gone']
              ] as const
            ).map(([label, words, none]) => (
              <div key={label} className={cn('border-t pt-1.5', LINE)}>
                <p className={cn('text-[12px]', QUIET)}>{label}</p>
                {words ? (
                  <Quote className='text-[17px]' struck={label === 'Before'}>
                    {words}
                  </Quote>
                ) : (
                  <p className={cn('text-[15px]', QUIET)}>{none}</p>
                )}
              </div>
            ))}
          </div>
          <p className={cn('mt-1.5 text-[13px]', QUIET)}>{what}</p>
        </li>
      ))}
    </ul>
  );
}

function Person({
  voice,
  matter,
  onPay
}: {
  voice: Voice;
  matter: Matter;
  onPay: (voice: Voice) => void;
}): React.JSX.Element {
  const actor = useActor(voice.actorId);
  const { how, text, postId, threadId, wantsCents, paidCents, settledAt, left, at } = voice;
  const link = 'underline underline-offset-2 hover:no-underline min-h-8';
  return (
    <li className={cn('flex gap-3 border-t py-3.5', LINE)}>
      <Avatar src={actor?.avatarUrl} name={voice.name} size={34} />
      <div className='min-w-0 flex-1'>
        <p className='text-[13.5px]'>
          <b className='font-semibold'>{voice.name}</b> {DID[how]}
          <span className={QUIET}> {timeAgo(at)}</span>
        </p>
        <p className={cn('text-[12.5px]', QUIET)}>{voice.who}</p>
        <p className='mt-1.5 text-[15px] leading-normal break-words whitespace-pre-line'>{text}</p>
        <p className='mt-1 flex flex-wrap items-center gap-x-4 text-[13.5px]'>
          {settledAt ? (
            <span className='text-[#2f6b3c] dark:text-[#8fcb9b]'>Lets it rest</span>
          ) : (
            left && <span className='text-[#b23420] dark:text-[#ff9d8c]'>Has left</span>
          )}
          {!!paidCents && <span className={QUIET}>You paid {usd(paidCents)} back</span>}
          {postId && (
            <button type='button' className={link} onClick={() => openApp('x', `/i/status/${postId}`)}>
              Open post
            </button>
          )}
          {threadId && (
            <button
              type='button'
              className={link}
              onClick={() => openApp('gmail', `/thread/${encodeURIComponent(threadId)}`)}
            >
              Open mail
            </button>
          )}
          {!threadId && how !== 'deed' && actor?.handles.email && (
            <button
              type='button'
              className={link}
              onClick={() =>
                openApp(
                  'gmail',
                  `/compose?to=${encodeURIComponent(actor.handles.email!)}&subject=${encodeURIComponent(matter.title)}`
                )
              }
            >
              Write to them
            </button>
          )}
          {!!wantsCents && !paidCents && (
            <button type='button' className={link} onClick={() => onPay(voice)}>
              Pay {usd(wantsCents)} back
            </button>
          )}
        </p>
      </div>
    </li>
  );
}

function PayBack({
  matter,
  voice,
  onClose
}: {
  matter: Matter;
  voice: Voice;
  onClose: () => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [amount, setAmount] = useState(((voice.wantsCents ?? 0) / 100).toFixed(2));
  const [error, setError] = useState('');
  const cents = Math.round(Number(amount.replace(/[$,\s]/g, '')) * 100);
  const pay = (): void => {
    if (!source) return setError('Choose where the money comes from.');
    const problem = giveBack(matter.id, voice.id, source, cents);
    if (problem) setError(problem);
    else onClose();
  };
  return (
    <div
      className='absolute inset-0 z-20 flex items-end justify-center bg-black/45 @xl/public:items-center'
      onClick={onClose}
    >
      <div
        role='dialog'
        aria-label={`Pay ${voice.name} back`}
        className='max-h-[90%] w-full max-w-[440px] space-y-4 overflow-y-auto rounded-t-xl bg-white p-4 @xl/public:rounded-xl dark:bg-[#23211c]'
        onClick={(event) => event.stopPropagation()}
      >
        <div className='flex items-center justify-between'>
          <h2 className='text-[17px] font-semibold'>Pay {voice.name} back</h2>
          <button
            type='button'
            aria-label='Close'
            className='grid size-10 place-items-center'
            onClick={onClose}
          >
            <Close size={19} />
          </button>
        </div>
        <label className='block text-[13px]'>
          Amount in dollars
          <input
            inputMode='decimal'
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className={cn(
              'mt-1 h-11 w-full rounded-md border bg-transparent px-3 text-[16px] outline-none focus:border-current',
              LINE
            )}
          />
        </label>
        <PayWith value={source} onChange={setSource} allowAccounts autoSelect showBalance />
        {error && (
          <p role='alert' className='text-[14px] text-[#b23420] dark:text-[#ff9d8c]'>
            {error}
          </p>
        )}
        <button type='button' disabled={!(cents > 0)} className={cn(BUTTON, DARK, 'w-full')} onClick={pay}>
          Pay {cents > 0 ? usd(cents) : ''}
        </button>
      </div>
    </div>
  );
}

function Case({ matter }: { matter: Matter }): React.JSX.Element {
  const now = useNow();
  const { said, changes, outages } = watch.use((s) => s);
  const press = tryService('press');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [paying, setPaying] = useState<Voice>();
  const change = changes.find(({ id }) => id === matter.changeId);
  const outage = outages.find(({ id }) => id === matter.outageId);
  const words = said.filter(({ id }) => matter.saidIds.includes(id));
  const voices = matter.voices.filter(({ at }) => at <= now);
  const articles = matter.headlineId
    ? (press?.articles() ?? []).filter(
        ({ headlineId, publishedAt }) => headlineId === matter.headlineId && publishedAt <= now
      )
    : [];
  const account = voiceOf(matter.by);
  const send = (): void => {
    try {
      answerInPublic(matter.id, text.trim());
      setText('');
      setError('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'It could not be posted.');
    }
  };
  return (
    <article className='mx-auto max-w-[720px] px-4 pt-3 pb-12'>
      <p className={cn('text-[13px]', QUIET)}>
        {matter.name}, {shortDate(matter.at)}
        {matter.status === 'quiet' && ', nobody talks about it any more'}
      </p>
      <h1 className='mt-1 text-[24px] leading-tight font-semibold text-balance'>{matter.title}</h1>
      {!change &&
        words.map((one) => (
          <blockquote key={one.id} className='mt-4'>
            <Quote className='text-[21px]' struck={one.state === 'broken'}>
              {one.words}
            </Quote>
            <p className={cn('mt-1 text-[13px]', QUIET)}>
              {one.where}, {fullDate(one.at)}
              {one.dueAt && `, due ${shortDate(one.dueAt)}`}
            </p>
          </blockquote>
        ))}
      {change && (
        <section className='mt-5'>
          <Differences parts={change.parts} />
          {change.url && (
            <button type='button' className={cn(BUTTON, LIGHT, 'mt-4')} onClick={() => openUrl(change.url)}>
              <ExternalLink size={15} /> {change.where}
            </button>
          )}
        </section>
      )}
      {outage && (
        <p className='mt-4 text-[15px]'>
          Since {fullDate(outage.from)}
          {outage.endedAt && outage.endedAt <= now
            ? `, works again since ${fullDate(outage.endedAt)}`
            : ', still not working'}
          .{' '}
          <button
            type='button'
            className='underline underline-offset-2'
            onClick={() => openUrl(`https://notjustme.live/${encodeURIComponent(outage.id)}`)}
          >
            What people report
          </button>
        </p>
      )}
      <h2 className='mt-8 mb-2 text-[16px] font-semibold'>What people say</h2>
      {voices.length ? (
        <ul>
          {voices.map((voice) => (
            <Person key={voice.id} voice={voice} matter={matter} onPay={setPaying} />
          ))}
        </ul>
      ) : (
        <p className={cn('text-[14px]', QUIET)}>Somebody has noticed it. Nobody has said anything yet.</p>
      )}
      {articles.length > 0 && (
        <>
          <h2 className='mt-8 mb-2 text-[16px] font-semibold'>In the press</h2>
          <ul>
            {articles.map((one) => (
              <li key={one.url} className={cn('border-t', LINE)}>
                <button type='button' className='w-full py-3 text-left' onClick={() => openUrl(one.url)}>
                  <span className='block font-serif text-[17px] leading-snug'>{one.title}</span>
                  <span className={cn('text-[13px]', QUIET)}>
                    {one.outlet}, {timeAgo(one.publishedAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <h2 className='mt-8 mb-2 text-[16px] font-semibold'>What you said to it</h2>
      {matter.answers.map((one) => (
        <p key={one.at} className={cn('border-t py-2.5 text-[15px]', LINE)}>
          {one.text}
          <span className={cn('block text-[13px]', QUIET)}>
            {one.where}, {timeAgo(one.at)}
          </span>
        </p>
      ))}
      {account ? (
        <div className='mt-2'>
          <textarea
            aria-label='Your answer'
            rows={3}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder='Explain it, put it right, say sorry, or say it is not true'
            className={cn(
              'w-full resize-y rounded-md border bg-white p-3 text-[16px] leading-normal outline-none placeholder:text-[#7a7568] focus:border-current dark:bg-[#23211c] dark:placeholder:text-[#8d897d]',
              LINE
            )}
          />
          {error && (
            <p role='alert' className='text-[14px] text-[#b23420] dark:text-[#ff9d8c]'>
              {error}
            </p>
          )}
          <div className='mt-2 flex flex-wrap items-center justify-between gap-2'>
            <span className={cn('text-[13px]', QUIET)}>Goes out on X as @{account.handle}</span>
            <button type='button' disabled={!text.trim()} className={cn(BUTTON, DARK)} onClick={send}>
              Post answer
            </button>
          </div>
        </div>
      ) : (
        <button type='button' className={cn(BUTTON, LIGHT)} onClick={() => openApp('x')}>
          Open X to answer
        </button>
      )}
      {paying && <PayBack matter={matter} voice={paying} onClose={() => setPaying(undefined)} />}
    </article>
  );
}

const STATE: Record<Said['state'], string> = {
  stands: '',
  kept: 'Kept',
  broken: 'Not kept',
  gone: 'Taken back'
};

function Promises({ said, now }: { said: Said[]; now: Ms }): React.JSX.Element {
  const due = said
    .filter(({ state, dueAt }) => state === 'stands' && dueAt)
    .sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0));
  const rest = said.filter((one) => !due.includes(one));
  const item = (one: Said): React.JSX.Element => {
    const days = one.dueAt ? Math.ceil((one.dueAt - now) / DAY) : 0;
    return (
      <li key={one.id} className={cn('border-t py-3.5', LINE)}>
        <Quote className='text-[18px]' struck={one.state === 'broken'}>
          {one.words}
        </Quote>
        <p className={cn('mt-1 text-[13px]', QUIET)}>
          {one.url ? (
            <button type='button' className='underline underline-offset-2' onClick={() => openUrl(one.url)}>
              {one.where}
            </button>
          ) : (
            one.where
          )}
          , {shortDate(one.at)}
          {one.state !== 'stands' && (
            <b
              className={cn(
                'font-semibold',
                one.state === 'broken'
                  ? 'text-[#b23420] dark:text-[#ff9d8c]'
                  : one.state === 'kept' && 'text-[#2f6b3c] dark:text-[#8fcb9b]'
              )}
            >
              . {STATE[one.state]}
            </b>
          )}
          {one.state === 'broken' && one.note && `. ${one.note}`}
          {one.state === 'stands' && one.dueAt && (
            <b className={cn('font-semibold', days <= 7 && 'text-[#b23420] dark:text-[#ff9d8c]')}>
              {days > 0
                ? `. Due in ${plural(days, 'day')}, ${shortDate(one.dueAt)}`
                : `. Was due ${shortDate(one.dueAt)}`}
            </b>
          )}
        </p>
      </li>
    );
  };
  if (!said.length)
    return (
      <p className={cn('py-6 text-[15px]', QUIET)}>
        No promises yet. Prices, dates and claims on your site and in your posts are kept here, in your own
        words.
      </p>
    );
  return (
    <>
      {due.length > 0 && (
        <section className='mb-8'>
          <h2 className='mb-2 text-[16px] font-semibold'>With a date</h2>
          <ul>{due.map(item)}</ul>
        </section>
      )}
      {rest.length > 0 && (
        <section>
          <h2 className='mb-2 text-[16px] font-semibold'>What you said</h2>
          <ul>{rest.slice(0, 60).map(item)}</ul>
        </section>
      )}
    </>
  );
}

function Changes({ changes, now }: { changes: Change[]; now: Ms }): React.JSX.Element {
  if (!changes.length)
    return (
      <p className={cn('py-6 text-[15px]', QUIET)}>
        Nothing has changed. When a price, a rule or a promise on your site does, both versions are kept here.
      </p>
    );
  return (
    <ul className='space-y-8'>
      {changes.map((one) => (
        <li key={one.id}>
          <p className='mb-2 text-[14px] font-semibold'>
            {one.where}, {fullDate(one.at)}
            <span className={cn('font-normal', QUIET)}>
              {one.undoneAt
                ? '. Put back before anybody saw it'
                : one.seenAt && one.seenAt <= now
                  ? `. Noticed ${timeAgo(one.seenAt)}`
                  : '. Nobody has said anything about it'}
            </span>
          </p>
          <Differences parts={one.parts} />
        </li>
      ))}
    </ul>
  );
}

const TABS = [
  ['', 'Held against you'],
  ['promises', 'What you said'],
  ['changes', 'What changed']
] as const;

export default function InPublic({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const now = useNow();
  const book = watch.use((s) => s);
  const parts = path.split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
  const of: Id | undefined = parts[0] === 'of' ? parts[1] : undefined;
  const rest = of ? parts.slice(2) : parts;
  const base = of ? `/of/${encodeURIComponent(of)}` : '';
  const mine = ({ by }: { by: Id }): boolean => (of ? by === of : isOurs(by));
  const matter = rest[0] === 'matter' ? book.matters.find(({ id }) => id === rest[1]) : undefined;
  const matters = book.matters.filter((one) => mine(one) && one.at <= now);
  const tab = rest[0] === 'promises' || rest[0] === 'changes' ? rest[0] : '';
  // Somebody opened a link to a case that is gone by now.
  useEffect(() => {
    if (rest[0] === 'matter' && !matter) navigate(base || '/', { replace: true });
  }, [rest, matter, navigate, base]);

  return (
    <div className='relative flex h-full flex-col bg-[#faf6ea] font-sans text-[#1d1b16] @container/public dark:bg-[#1a1814] dark:text-[#efe9da]'>
      {matter ? (
        <>
          <header className='flex h-12 shrink-0 items-center px-1'>
            <button
              type='button'
              aria-label='Back'
              className='grid size-11 place-items-center'
              onClick={back}
            >
              <ArrowLeft size={21} />
            </button>
          </header>
          <main className='min-h-0 flex-1 overflow-y-auto'>
            <Case key={matter.id} matter={matter} />
          </main>
        </>
      ) : (
        <main className='min-h-0 flex-1 overflow-y-auto'>
          <div className='mx-auto max-w-[720px] px-4 pt-5 pb-12'>
            <h1 className='text-[26px] leading-tight font-semibold'>
              {of ? `${nameOf(of)} in public` : 'In public'}
            </h1>
            <nav className={cn('mt-4 mb-4 flex gap-5 overflow-x-auto border-b [scrollbar-width:none]', LINE)}>
              {TABS.map(([id, label]) => (
                <button
                  key={id}
                  type='button'
                  aria-current={tab === id ? 'page' : undefined}
                  className={cn(
                    '-mb-px min-h-11 shrink-0 border-b-2 text-[14.5px]',
                    tab === id ? 'border-current font-semibold' : cn('border-transparent', QUIET)
                  )}
                  onClick={() => navigate(`${base}/${id}`, { replace: true })}
                >
                  {label}
                </button>
              ))}
            </nav>
            {tab === 'promises' ? (
              <Promises said={book.said.filter(mine)} now={now} />
            ) : tab === 'changes' ? (
              <Changes changes={book.changes.filter(mine)} now={now} />
            ) : matters.length ? (
              <ul>
                {matters.map((one) => {
                  const voices = one.voices.filter(({ at }) => at <= now);
                  const words = book.said.find(({ id }) => one.saidIds.includes(id));
                  return (
                    <li key={one.id} className={cn('border-b', LINE, one.status === 'quiet' && 'opacity-60')}>
                      <button
                        type='button'
                        className='w-full py-4 text-left'
                        onClick={() => navigate(`${base}/matter/${one.id}`)}
                      >
                        <span className='block text-[17px] leading-snug font-semibold'>{one.title}</span>
                        {words && (
                          <Quote
                            className='mt-1 line-clamp-2 block text-[16px]'
                            struck={words.state === 'broken'}
                          >
                            {words.words}
                          </Quote>
                        )}
                        <span className={cn('mt-1.5 block text-[13px]', QUIET)}>
                          {one.name}, {timeAgo(one.at)}
                          {voices.length > 0 &&
                            `. ${[...new Set(voices.map(({ name }) => name))].slice(0, 3).join(', ')}`}
                          {one.status === 'quiet' ? '. Quiet now' : !one.answers.length && '. Not answered'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={cn('py-6 text-[15px]', QUIET)}>
                Nobody holds anything against you. When somebody notices a broken promise, a changed page or a
                site that is down, it stands here.
              </p>
            )}
          </div>
        </main>
      )}
    </div>
  );
}
