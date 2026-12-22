import cn from 'clsx';
import { getActor } from '@/world/actors';
import { useSeats } from '@/world/seats';
import { usd } from '@/world/money';
import { openApp } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { shortDate, timeOfDay } from '@/ui/format';
import { boardThread } from '../../engine/board';
import { useThread } from '../../engine/state';
import { Chat } from '../chat';
import { Badge, Block, Button, Empty, Page, QUIET, Row, useConsole } from '../kit';
import type { BoardMember, BoardMinute, Seat } from '@/world/seats';
import type { Tone } from '../kit';

const KIND: Record<BoardMinute['kind'], { label: string; tone: Tone }> = {
  appointment: { label: 'Appointment', tone: 'plain' },
  praise: { label: 'Praise', tone: 'good' },
  question: { label: 'Question', tone: 'plain' },
  worry: { label: 'Concern', tone: 'warn' },
  warning: { label: 'Warning', tone: 'bad' },
  notice: { label: 'Meeting called', tone: 'bad' },
  vote: { label: 'Vote', tone: 'plain' }
};
/** What one could tell from how somebody behaves at the table. */
const leaning = (trust: number): { label: string; tone: Tone } =>
  trust > 0.66
    ? { label: 'Backs you', tone: 'good' }
    : trust > 0.4
      ? { label: 'Waits and sees', tone: 'plain' }
      : trust > 0.22
        ? { label: 'Has doubts', tone: 'warn' }
        : { label: 'Against you', tone: 'bad' };

function Member({ seat, member }: { seat: Seat; member: BoardMember }): React.JSX.Element {
  const { firm } = useConsole();
  const actor = getActor(member.id);
  const id = `board:${firm.id}:${member.id}`;
  const known = useThread(id);
  const lean = leaning(member.trust);
  return (
    <Page
      parent={{ label: 'Board', path: '/board' }}
      title={
        <span className='flex items-center gap-3'>
          <Avatar src={actor?.avatarUrl} name={actor?.name ?? '?'} size={44} />
          <span className='min-w-0'>
            <span className='block'>{actor?.name}</span>
            <span className={cn('block text-[13px] font-normal tracking-normal', QUIET)}>{member.role}</span>
          </span>
        </span>
      }
    >
      <div className='grid gap-4 @4xl/console:grid-cols-[minmax(0,1fr)_260px]'>
        <Block
          flush
          className='flex h-[min(620px,64cqh)] min-h-[340px] flex-col [&>div]:min-h-0 [&>div]:flex-1'
        >
          <Chat
            key={known ? 'known' : 'new'}
            className='h-full'
            thread={
              known ?? {
                id,
                firmId: firm.id,
                kind: 'board',
                withId: member.id,
                title: '',
                at: 0,
                movedAt: 0,
                seenAt: 0,
                messages: []
              }
            }
            starts={() => void boardThread(firm, member.id)}
            placeholder={`Message ${actor?.name.split(' ')[0] ?? ''}`}
          />
        </Block>
        <Block title='What is known'>
          <p className='mb-2'>
            <Badge tone={lean.tone}>{lean.label}</Badge>
          </p>
          <p className='leading-[1.5]'>{actor?.occupation}</p>
          <p className={cn('mt-2 leading-[1.5]', QUIET)}>
            {member.id === seat.board[0]?.id
              ? 'Chairs the board. Pay and contract are talked about here.'
              : `${actor?.location ?? ''}`}
          </p>
        </Block>
      </div>
    </Page>
  );
}

/** Whoever put the player into the chair, and can take them out of it again. */
export function Board(): React.JSX.Element {
  const { firm, go, rest } = useConsole();
  const seat = useSeats().find(({ companyId }) => companyId === firm.id);
  const member = seat?.board.find(({ id }) => id === rest[0]);
  if (!seat) return <Empty>There is no board here.</Empty>;
  if (member) return <Member key={member.id} seat={seat} member={member} />;
  return (
    <Page title='Board' sub={`It appointed you on ${shortDate(seat.since)} and can remove you.`}>
      {seat.voteAt ? (
        <p className='mb-4 rounded-[6px] bg-[#fbe1df] px-3.5 py-2.5 text-[#8c1c15] dark:bg-[#3d1d1b] dark:text-[#ffb3ac]'>
          The board votes on {shortDate(seat.voteAt)}, {timeOfDay(seat.voteAt)}, on whether you stay. Until
          then you can talk to every member.
        </p>
      ) : (
        seat.warnedAt && (
          <p className='mb-4 rounded-[6px] bg-[#fdf0d5] px-3.5 py-2.5 text-[#6b4a00] dark:bg-[#3a2f14] dark:text-[#f5d48a]'>
            The board warned you on {shortDate(seat.warnedAt)}. If nothing changes, the next step is a vote.
          </p>
        )
      )}
      <div className='grid items-start gap-4 @4xl/console:grid-cols-[minmax(0,1fr)_340px]'>
        <div className='min-w-0 space-y-4'>
          <Block title='Members' flush>
            {seat.board.map((m) => {
              const actor = getActor(m.id);
              const lean = leaning(m.trust);
              return (
                <Row key={m.id} onClick={() => go(`/board/${m.id}`)}>
                  <Avatar src={actor?.avatarUrl} name={actor?.name ?? '?'} size={32} />
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate font-medium'>{actor?.name}</span>
                    <span className={cn('block truncate text-[12px]', QUIET)}>{m.role}</span>
                  </span>
                  <Badge tone={lean.tone}>{lean.label}</Badge>
                </Row>
              );
            })}
            {!seat.board.length && <Empty>The board is still sitting together about your contract.</Empty>}
          </Block>
          <Block title='Minutes' flush>
            {seat.minutes.map((m) => (
              <div
                key={m.at}
                className='border-b border-[#e3e5e9] px-3.5 py-3 last:border-b-0 dark:border-[#2c2f35]'
              >
                <div className='flex items-center gap-2'>
                  <Badge tone={KIND[m.kind].tone}>{KIND[m.kind].label}</Badge>
                  <span className={cn('text-[12px]', QUIET)}>{shortDate(m.at)}</span>
                </div>
                <p className='mt-1.5 leading-[1.5] whitespace-pre-line'>{m.text}</p>
              </div>
            ))}
            {!seat.minutes.length && <Empty>Nothing has been written down yet.</Empty>}
          </Block>
        </div>
        <div className='min-w-0 space-y-4'>
          <Block title='What it measures you by'>
            <ul className='space-y-2 leading-[1.5]'>
              {seat.goals.map((goal) => (
                <li key={goal}>{goal}</li>
              ))}
              {!seat.goals.length && <li className={QUIET}>It has not said yet.</li>}
            </ul>
          </Block>
          <Block title='Your contract'>
            <dl className='space-y-1.5'>
              {[
                ['Pay a year', seat.salaryCents ? usd(seat.salaryCents) : 'Being written'],
                [
                  'Shares over four years',
                  seat.grant ? `${Number((seat.grant * 100).toPrecision(2))}%` : 'None'
                ],
                ['Signed', seat.signedAt ? shortDate(seat.signedAt) : 'Not yet, so no pay yet']
              ].map(([label, value]) => (
                <div key={label} className='flex justify-between gap-3'>
                  <dt className={QUIET}>{label}</dt>
                  <dd className='text-right'>{value}</dd>
                </div>
              ))}
            </dl>
            {seat.agreementId && (
              <Button
                className='mt-3 w-full'
                onClick={() =>
                  openApp(
                    'docusign',
                    seat.signedAt ? `/agreements/${seat.agreementId}` : `/sign/${seat.agreementId}`
                  )
                }
              >
                {seat.signedAt ? 'Read it' : 'Read and sign'}
              </Button>
            )}
          </Block>
        </div>
      </div>
    </Page>
  );
}
