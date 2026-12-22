import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  CalendarPlus,
  ClipboardList,
  FileSignature,
  Mail,
  MapPin,
  MessageSquareText,
  PhoneCall,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  UserX,
  Video
} from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { openApp, openUrl, toast } from '@/os/api';
import { plural, shortDate } from '@/ui/format';
import { FileChip } from '@/ui/media';
import { Menu } from '@/ui/menu';
import { useActor } from '@/world/actors';
import {
  addNote,
  askReferences,
  isOpenCandidate,
  markSeen,
  openApplication,
  rate,
  removeNote,
  STAGE_NAME
} from '../../../engine/candidates';
import { cancelInterview, confirmInterview, meetUrl, whereText } from '../../../engine/interviews';
import { offerBlock, retractOffer } from '../../../engine/offers';
import { whenText } from '../../../engine/situation';
import { hiring, useMember } from '../../../engine/state';
import { usd } from '../../../engine/words';
import { useWayOut } from '.';
import {
  Block,
  Bones,
  Button,
  Card,
  Chip,
  Empty,
  Face,
  Go,
  RoundButton,
  Silent,
  Small,
  SubBar,
  Trouble,
  useNav,
  useWho,
  useLoad
} from '../kit';
import { age, Dots, since } from '../post';
import { InterviewDialog, OfferDialog, RejectDialog, TakeHomeDialog } from './dialogs';
import type { Id } from '@/contracts/common';
import type { Candidate, Interview, Job } from '../../../engine/types';

type Open = 'interview' | 'takehome' | 'offer' | 'reject';
const SOURCE = {
  applied: 'Applied on LinkedIn',
  sourced: 'You wrote to them',
  referral: 'Recommended',
  recruiter: 'Brought by a recruiter'
};

/** One applicant: who they are, what was said, and everything that can be done next. */
/** How long it was planned to be, and afterwards how long it really was. */
const lengthOf = ({ minutes, startedAt, endedAt }: Interview): number =>
  startedAt && endedAt ? Math.max(1, Math.round((endedAt - startedAt) / MINUTE)) : minutes;

export function CandidateView({ id, job }: { id: Id; job: Job }): React.JSX.Element | null {
  const c = hiring.use((s) => s.candidates[id]);
  const [open, setOpen] = useState<Open>();
  const { navigate } = useNav();
  const now = useNow(MINUTE);
  const actor = useActor(c?.actorId);
  const member = useMember(c?.actorId);
  const who = useWho(c?.actorId ?? '');
  const go = useWayOut();
  const [state, load] = useLoad(id, () => openApplication(id));
  useEffect(() => markSeen(id), [id]);
  if (!c) return null;
  const active = isOpenCandidate(c);
  const resume = member?.resume;
  const block = active ? offerBlock() : null;
  const upcoming = c.interviews.find((i) =>
    ['proposed', 'confirmed', 'countered', 'live'].includes(i.status)
  );
  const chat = (): void => navigate(`/messaging/${c.actorId}`);
  return (
    <div className='flex h-full flex-col'>
      <SubBar title={who.name}>
        <RoundButton aria-label='Message' onClick={chat}>
          <MessageSquareText size={22} />
        </RoundButton>
      </SubBar>
      <div className='min-h-0 flex-1 space-y-2 overflow-y-auto pb-6'>
        <Card className='px-4 py-4 @3xl:px-6'>
          <div className='flex items-start gap-3'>
            <Go to={who.path} label={who.name}>
              <Face id={c.actorId} size={72} />
            </Go>
            <div className='min-w-0 flex-1'>
              <Go to={who.path} className='text-[20px] leading-7 font-semibold hover:underline'>
                {who.name}
              </Go>
              <p className='text-[14px] leading-5'>{c.current}</p>
              <p className='text-[14px] leading-5 text-(--li-soft)'>{actor?.location}</p>
              <Small className='mt-1'>
                {SOURCE[c.source]} · {since(c.appliedAt, now)}
                {c.feePart ? ` · Fee ${Math.round(c.feePart * 100)}% of the first year` : ''}
              </Small>
            </div>
            <span className='shrink-0 rounded-full bg-(--li-box) px-3 py-1 text-[12px] font-semibold'>
              {STAGE_NAME[c.stage]}
            </span>
          </div>
          <dl className='mt-4 grid grid-cols-3 gap-2 rounded-lg bg-(--li-box) p-3 text-[14px] leading-5'>
            <Fact label='Experience' value={plural(c.years, 'year')} />
            <Fact label='Salary wish' value={`${usd(c.asksCents)}`} />
            <Fact
              label='Your range'
              value={job.salaryMaxCents ? `up to ${usd(job.salaryMaxCents)}` : 'not stated'}
            />
          </dl>
          {active && (
            <div className='mt-4 flex flex-wrap items-center gap-2'>
              <Next candidate={c} upcoming={upcoming} onOpen={setOpen} />
              <Button look='line' onClick={chat}>
                Message
              </Button>
              <Button look='grey' onClick={() => setOpen('reject')}>
                Reject
              </Button>
              <Menu
                align='end'
                trigger={
                  <button
                    type='button'
                    aria-label='More steps'
                    className='grid size-8 place-items-center rounded-full text-(--li-button) shadow-[inset_0_0_0_1px_var(--li-edge)] hover:bg-(--li-hover)'
                  >
                    <Dots size={18} />
                  </button>
                }
                items={[
                  {
                    label: 'Schedule an interview',
                    icon: <CalendarPlus size={18} />,
                    onSelect: () => setOpen('interview')
                  },
                  {
                    label: c.takeHome ? 'Send another take-home task' : 'Send a take-home task',
                    icon: <ClipboardList size={18} />,
                    disabled: c.takeHome?.status === 'sent' || c.takeHome?.status === 'working',
                    onSelect: () => setOpen('takehome')
                  },
                  {
                    label: 'Check references',
                    icon: <PhoneCall size={18} />,
                    disabled: c.references.length > 0 || c.stage === 'references',
                    onSelect: () => {
                      askReferences(id);
                      toast(`${who.name.split(' ')[0]} was asked for two references.`);
                    }
                  },
                  {
                    label: c.offer ? 'Change the offer' : 'Make an offer',
                    icon: <FileSignature size={18} />,
                    onSelect: () => setOpen('offer')
                  },
                  'divider',
                  { label: 'View profile', icon: <Mail size={18} />, onSelect: () => navigate(who.path) },
                  {
                    label: 'Reject',
                    icon: <UserX size={18} />,
                    danger: true,
                    onSelect: () => setOpen('reject')
                  }
                ]}
              />
              <span className='ml-auto flex gap-1.5'>
                <Chip on={c.rating === 'good'} aria-label='Good fit' onClick={() => rate(id, 'good')}>
                  <ThumbsUp size={16} />
                </Chip>
                <Chip on={c.rating === 'maybe'} onClick={() => rate(id, 'maybe')}>
                  Maybe
                </Chip>
                <Chip on={c.rating === 'no'} aria-label='Not a fit' onClick={() => rate(id, 'no')}>
                  <ThumbsDown size={16} />
                </Chip>
              </span>
            </div>
          )}
          {block && (
            <p className='mt-3 text-[12px] leading-4 text-(--li-soft)'>
              {block.text}{' '}
              <button
                type='button'
                className='font-semibold text-(--li-blue) hover:underline'
                onClick={() => go(block.path)}
              >
                {block.why === 'company' ? 'Start a company' : 'Open payroll'}
              </button>
            </p>
          )}
        </Card>
        {c.offer && <OfferCard candidate={c} onEdit={() => setOpen('offer')} />}
        {c.interviews.length > 0 && <Interviews candidate={c} onAgain={() => setOpen('interview')} />}
        {c.takeHome && <TakeHomeCard candidate={c} />}
        {(c.references.length > 0 || c.stage === 'references') && <References candidate={c} />}
        <Block title='Application'>
          <p className='text-[14px] leading-5 whitespace-pre-wrap'>{c.letter ?? c.pitch}</p>
          {job.questions.length > 0 && c.source === 'applied' && (
            <dl className='mt-4 space-y-3 text-[14px] leading-5'>
              {job.questions.map((q, i) => (
                <div key={q}>
                  <dt className='font-semibold'>{q}</dt>
                  <dd className='text-(--li-soft)'>{c.answers ? c.answers[i] || 'No answer' : 'Loading…'}</dd>
                </div>
              ))}
            </dl>
          )}
        </Block>
        {resume ? (
          <Block title='Resume'>
            {resume.about && <p className='text-[14px] leading-5 whitespace-pre-wrap'>{resume.about}</p>}
            <h3 className='mt-4 text-[14px] font-semibold text-(--li-soft)'>Experience</h3>
            <ul>
              {resume.experience.map((p, i) => (
                <li key={i} className='border-t border-(--li-line) py-3 text-[14px] leading-5 first:border-0'>
                  <b>{p.title}</b> · {p.company}
                  <Small>
                    {p.from} - {p.to ?? 'Present'}
                    {p.place ? ` · ${p.place}` : ''}
                  </Small>
                  {p.text && <p className='mt-1 whitespace-pre-wrap'>{p.text}</p>}
                </li>
              ))}
            </ul>
            {resume.education.length > 0 && (
              <>
                <h3 className='mt-3 text-[14px] font-semibold text-(--li-soft)'>Education</h3>
                <ul>
                  {resume.education.map((p, i) => (
                    <li key={i} className='py-2 text-[14px] leading-5'>
                      <b>{p.school}</b>
                      <Small>
                        {[p.degree, [p.from, p.to].filter(Boolean).join(' - ')].filter(Boolean).join(' · ')}
                      </Small>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className='mt-3 flex flex-wrap gap-2'>
              {resume.skills.map((s) => (
                <span key={s} className='rounded-full bg-(--li-box) px-3 py-1 text-[12px] font-semibold'>
                  {s}
                </span>
              ))}
            </p>
          </Block>
        ) : state === 'loading' ? (
          <Card>
            <Bones rows={3} />
          </Card>
        ) : (
          <Card>
            <Silent what='The resume cannot be opened' />
            {state === 'failed' && <Trouble text='The resume could not be loaded.' onRetry={load} />}
          </Card>
        )}
        <Notes candidate={c} />
      </div>
      <InterviewDialog candidate={c} open={open === 'interview'} onClose={() => setOpen(undefined)} />
      <TakeHomeDialog candidate={c} open={open === 'takehome'} onClose={() => setOpen(undefined)} />
      <OfferDialog candidate={c} job={job} open={open === 'offer'} onClose={() => setOpen(undefined)} />
      <RejectDialog candidate={c} job={job} open={open === 'reject'} onClose={() => setOpen(undefined)} />
    </div>
  );
}
const Fact = ({ label, value }: { label: string; value: string }): React.JSX.Element => (
  <div className='min-w-0'>
    <dt className='text-[12px] leading-4 text-(--li-soft)'>{label}</dt>
    <dd className='truncate font-semibold'>{value}</dd>
  </div>
);

/** The most likely next step as the blue button. */
function Next({
  candidate: c,
  upcoming,
  onOpen
}: {
  candidate: Candidate;
  upcoming?: Interview;
  onOpen: (what: Open) => void;
}): React.JSX.Element {
  const met = c.interviews.some(({ status }) => status === 'done');
  if (upcoming && (upcoming.status === 'confirmed' || upcoming.status === 'live'))
    return <JoinButton interview={upcoming}>Join interview</JoinButton>;
  if (met || c.stage === 'takehome' || c.stage === 'references')
    return c.offer?.status === 'sent' ? (
      <Button disabled>Offer sent</Button>
    ) : (
      <Button onClick={() => onOpen('offer')}>{c.offer ? 'New offer' : 'Make an offer'}</Button>
    );
  return (
    <Button disabled={!!upcoming} onClick={() => onOpen('interview')}>
      {upcoming ? 'Waiting for an answer' : 'Schedule interview'}
    </Button>
  );
}

/** Into the video room, or to the directions when it is face to face. */
function JoinButton({
  interview,
  look,
  children
}: {
  interview: Interview;
  look?: 'line';
  children: string;
}): React.JSX.Element {
  const { visitId } = interview;
  return visitId ? (
    <Button look={look} onClick={() => openApp('outside', `/visit/${visitId}`)}>
      <MapPin size={16} /> Directions
    </Button>
  ) : (
    <Button look={look} onClick={() => openUrl(meetUrl(interview))}>
      <Video size={16} /> {children}
    </Button>
  );
}

const IS: Record<Interview['status'], string> = {
  proposed: 'Waiting for an answer',
  confirmed: 'Confirmed',
  countered: 'Another time proposed',
  live: 'Running now',
  done: 'Done',
  missed: 'You did not come',
  cancelled: 'Cancelled'
};
function Interviews({
  candidate: c,
  onAgain
}: {
  candidate: Candidate;
  onAgain: () => void;
}): React.JSX.Element {
  const [shown, setShown] = useState<Id>();
  const { name } = useWho(c.actorId);
  return (
    <Block
      title='Interviews'
      action={
        isOpenCandidate(c) &&
        c.interviews.every(
          ({ status }) => status === 'done' || status === 'cancelled' || status === 'missed'
        ) && (
          <Button look='link' onClick={onAgain}>
            Schedule another
          </Button>
        )
      }
    >
      <ul>
        {[...c.interviews].reverse().map((i) => (
          <li key={i.id} className='border-t border-(--li-line) py-3 text-[14px] leading-5 first:border-0'>
            <div className='flex flex-wrap items-center gap-2'>
              <span className='min-w-0 flex-1 basis-52'>
                <b className='block'>{whenText(i.at)}</b>
                <Small>
                  {IS[i.status]} · {plural(lengthOf(i), 'minute')} · {whereText(i)}
                </Small>
                {i.status === 'countered' && i.counterAt && (
                  <p className='mt-1'>Suggests {whenText(i.counterAt)}</p>
                )}
              </span>
              {i.status === 'countered' && (
                <>
                  <Button onClick={() => void confirmInterview(c.id)}>Accept this time</Button>
                  <Button look='grey' onClick={onAgain}>
                    Other time
                  </Button>
                </>
              )}
              {(i.status === 'confirmed' || i.status === 'live') && (
                <JoinButton interview={i} look='line'>
                  Join
                </JoinButton>
              )}
              {(i.status === 'confirmed' || i.status === 'proposed') && isOpenCandidate(c) && (
                <Button look='text' onClick={() => cancelInterview(c.id, i.id)}>
                  Cancel
                </Button>
              )}
              {i.transcript.length > 0 && (
                <Button
                  look='text'
                  aria-expanded={shown === i.id}
                  onClick={() => setShown(shown === i.id ? undefined : i.id)}
                >
                  Transcript
                </Button>
              )}
            </div>
            {i.summary && <p className='mt-2'>{i.summary}</p>}
            {shown === i.id && (
              <ol className='mt-3 space-y-2 rounded-lg bg-(--li-box) p-3'>
                {i.transcript.map((t, n) => (
                  <li key={n}>
                    <b>{t.from === 'player' ? 'You' : name.split(' ')[0]}:</b> {t.text}
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ul>
    </Block>
  );
}
function TakeHomeCard({ candidate: c }: { candidate: Candidate }): React.JSX.Element {
  const task = c.takeHome!;
  const now = useNow(MINUTE);
  return (
    <Block title='Take-home task'>
      <p className='text-[14px] leading-5 whitespace-pre-wrap text-(--li-soft)'>{task.brief}</p>
      <p className='mt-3 text-[14px] leading-5 font-semibold'>
        {task.status === 'delivered'
          ? `Handed in ${shortDate(task.deliveredAt ?? now)}`
          : task.status === 'refused'
            ? 'Did not want to do it'
            : task.dueAt < now
              ? `Overdue since ${shortDate(task.dueAt)}`
              : `Due ${shortDate(task.dueAt)}`}
      </p>
      {task.text && <p className='mt-1 text-[14px] leading-5 whitespace-pre-wrap'>{task.text}</p>}
      <div className='mt-2 flex flex-wrap gap-2'>
        {task.files?.map((f) => (
          <FileChip
            key={f.url}
            item={{ id: f.url, kind: 'file', url: f.url, name: f.name, provenance: 'fictional' }}
          />
        ))}
      </div>
    </Block>
  );
}
function References({ candidate: c }: { candidate: Candidate }): React.JSX.Element {
  const done = c.references.filter((r) => r.text);
  return (
    <Block title='References'>
      {!done.length && (
        <p className='text-[14px] leading-5 text-(--li-soft)'>
          The people they named are being called. It takes a working day or so.
        </p>
      )}
      <ul>
        {done.map((r) => (
          <li key={r.name} className='border-t border-(--li-line) py-3 text-[14px] leading-5 first:border-0'>
            <b>{r.name}</b>
            <Small>{r.relation}</Small>
            <p className='mt-1'>{r.text}</p>
          </li>
        ))}
      </ul>
    </Block>
  );
}
function OfferCard({
  candidate: c,
  onEdit
}: {
  candidate: Candidate;
  onEdit: () => void;
}): React.JSX.Element {
  const offer = c.offer!;
  const now = useNow(MINUTE);
  const word = {
    sent: `Waiting for an answer until ${shortDate(offer.expiresAt)}`,
    countered: 'Wants something else',
    accepted:
      c.stage === 'hired'
        ? offer.startsAt > now
          ? `Accepted. Starts ${shortDate(offer.startsAt)}`
          : 'Accepted and started'
        : 'Accepted',
    declined: 'Declined',
    withdrawn: 'You took it back',
    expired: 'Expired'
  }[offer.status];
  return (
    <Block
      title='Offer'
      action={
        <Button look='link' onClick={() => openApp('docusign', `/agreements/${offer.agreementId}`)}>
          Offer letter
        </Button>
      }
    >
      <dl className='grid grid-cols-2 gap-3 text-[14px] leading-5 @xl:grid-cols-4'>
        <Fact label='Salary' value={usd(offer.salaryCents)} />
        <Fact label='Equity' value={`${(offer.equityBps / 100).toFixed(2)}%`} />
        <Fact label='Signing bonus' value={usd(offer.signingCents)} />
        <Fact label='First day' value={shortDate(offer.startsAt)} />
      </dl>
      <p
        className={cn(
          'mt-3 text-[14px] leading-5 font-semibold',
          offer.status === 'accepted' && 'text-(--li-green)'
        )}
      >
        {word}
      </p>
      {offer.counter && offer.status === 'countered' && (
        <p className='mt-1 rounded-lg bg-(--li-box) px-3 py-2 text-[14px] leading-5'>
          {offer.counter.salaryCents && !/\d/.test(offer.counter.text)
            ? `Asks for ${usd(offer.counter.salaryCents)} a year. `
            : ''}
          {offer.counter.text}
        </p>
      )}
      {(offer.status === 'sent' || offer.status === 'countered') && (
        <div className='mt-3 flex gap-2'>
          <Button look='line' onClick={onEdit}>
            Change the offer
          </Button>
          <Button look='text' onClick={() => retractOffer(c.id)}>
            Take it back
          </Button>
        </div>
      )}
    </Block>
  );
}

function Notes({ candidate: c }: { candidate: Candidate }): React.JSX.Element {
  const [text, setText] = useState('');
  const now = useNow(MINUTE);
  return (
    <Block title='Notes and history'>
      <form
        className='flex gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          addNote(c.id, text);
          setText('');
        }}
      >
        <input
          value={text}
          aria-label='Add a note'
          placeholder='Add a note. Only you can see it.'
          className='h-9 min-w-0 flex-1 rounded-[4px] bg-(--li-field) px-3 text-[14px] outline-none placeholder:text-(--li-soft)'
          onChange={({ target }) => setText(target.value)}
        />
        <Button type='submit' className='h-9' disabled={!text.trim()}>
          Add
        </Button>
      </form>
      <ul className='mt-3 space-y-2 text-[14px] leading-5'>
        {[...c.notes].reverse().map((n) => (
          <li key={n.at} className='flex items-start gap-2 rounded-lg bg-(--li-box) px-3 py-2'>
            <span className='min-w-0 flex-1 whitespace-pre-wrap'>{n.text}</span>
            <Small>{age(n.at, now)}</Small>
            <button
              type='button'
              aria-label='Delete note'
              className='text-(--li-soft) hover:text-(--li-text)'
              onClick={() => removeNote(c.id, n.at)}
            >
              <Trash2 size={16} />
            </button>
          </li>
        ))}
      </ul>
      <ol className='mt-4 space-y-1.5 border-l-2 border-(--li-line) pl-4 text-[14px] leading-5'>
        {[...c.log].reverse().map((l, i) => (
          <li key={i} className='flex justify-between gap-3'>
            <span>{l.text}</span>
            <Small className='shrink-0'>{shortDate(l.at)}</Small>
          </li>
        ))}
      </ol>
      {!c.log.length && !c.notes.length && <Empty title='Nothing happened yet' />}
    </Block>
  );
}
