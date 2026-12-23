import { Fragment, useState } from 'react';
import cn from 'clsx';
import { useNow, HOUR, MINUTE } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import { Avatar } from '@/ui/avatar';
import { shortDate, timeOfDay } from '@/ui/format';
import { answered } from '../../engine/desk';
import { nameOf, talks, usePeople } from '../../engine/state';
import { Counsel } from '../counsel';
import { Badge, Block, Button, QUIET, Row, useConsole } from '../kit';
import type { Seat } from '@/world/seats';

const until = (at: number, now: number): string =>
  at - now < 20 * HOUR ? `by ${timeOfDay(at)}` : `by ${shortDate(at)}`;

/** What waits for a yes, a no or another idea. */
export function Desk({ seat }: { seat: Seat }): React.JSX.Element | null {
  const { go } = useConsole();
  const now = useNow(MINUTE);
  talks.use((s) => s.byId);
  const open = seat.decisions.filter((d) => d.status === 'open' && !answered(d.threadId));
  if (!open.length) return null;
  return (
    <Block
      title={open.length === 1 ? 'Waits for your decision' : `${open.length} decisions wait for you`}
      flush
    >
      {/* Two are enough to begin with; what can be done here must not slip off the screen. */}
      {open.slice(0, open.length > 3 ? 2 : 3).map((d) => (
        <Fragment key={d.id}>
          <Row onClick={() => go(`/requests/${d.threadId}`)} className='items-start'>
            <Avatar src={getActor(d.by)?.avatarUrl} name={nameOf(d.by)} size={30} />
            <span className='min-w-0 flex-1'>
              <span className='block font-semibold'>{d.title}</span>
              <span className={cn('line-clamp-2 text-[12.5px]', QUIET)}>
                {nameOf(d.by)}: {d.text}
              </span>
            </span>
            <Badge tone={d.dueAt - now < 6 * HOUR ? 'bad' : 'warn'}>{until(d.dueAt, now)}</Badge>
          </Row>
          <Counsel threadId={d.threadId} className='px-3.5 pb-3 pl-[54px]' />
        </Fragment>
      ))}
      {open.length > 3 && (
        <Row onClick={() => go('/requests')}>
          <span className='font-medium'>{open.length - 2} more</span>
        </Row>
      )}
    </Block>
  );
}

/** Who comes by, and when. */
export function Diary({ seat }: { seat: Seat }): React.JSX.Element | null {
  const { go } = useConsole();
  const now = useNow(MINUTE);
  const next = seat.calendar.filter(({ endAt }) => endAt > now).slice(0, 6);
  if (!next.length) return null;
  return (
    <Block title='Calendar' flush>
      {next.map((c) => (
        <Row key={c.id} className='items-start' onClick={c.with ? () => go(`/people/${c.with}`) : undefined}>
          <span className='w-[74px] shrink-0 tabular-nums'>
            <span className='block font-medium'>{c.at <= now ? 'Now' : timeOfDay(c.at)}</span>
            <span className={cn('block text-[12px]', QUIET)}>{shortDate(c.at)}</span>
          </span>
          <span className='min-w-0 flex-1'>
            <span className='block font-medium'>{c.title}</span>
            <span className={cn('block text-[12px]', QUIET)}>
              {[c.with && nameOf(c.with), c.where].filter(Boolean).join(', ')}
            </span>
          </span>
        </Row>
      ))}
    </Block>
  );
}

/** Who is on what at this moment: what was ordered, and what the teams do by themselves. */
export function Teams({ all }: { all?: boolean }): React.JSX.Element | null {
  const { firm, go } = useConsole();
  const [more, setMore] = useState(all);
  const threads = talks.use((s) => s.byId);
  usePeople(firm);
  const orders = Object.values(threads)
    .filter((t) => t.firmId === firm.id && t.order?.stage === 'running')
    .sort((a, b) => (a.order!.dueAt ?? 0) - (b.order!.dueAt ?? 0));
  const teams = firm.teams ?? [];
  if (!teams.length && !orders.length) return null;
  return (
    <Block title={all ? 'Teams' : 'Who works on what'} flush>
      {!all &&
        orders.slice(0, 5).map((t) => (
          <Row key={t.id} onClick={() => go(`/requests/${t.id}`)}>
            <Avatar src={getActor(t.withId)?.avatarUrl} name={nameOf(t.withId)} size={26} />
            <span className='min-w-0 flex-1'>
              <span className='block truncate font-medium'>{t.title}</span>
              <span className={cn('block truncate text-[12px]', QUIET)}>{nameOf(t.withId)}, for you</span>
            </span>
            {!!t.order!.dueAt && <Badge tone='accent'>{until(t.order!.dueAt, t.at)}</Badge>}
          </Row>
        ))}
      {(more ? teams : teams.slice(0, 5)).map((team) => (
        <Row
          key={`${team.department}:${team.name}`}
          className='items-start'
          onClick={team.leadId ? () => go(`/people/${team.leadId}`) : undefined}
        >
          <Avatar
            src={team.leadId ? getActor(team.leadId)?.avatarUrl : undefined}
            name={team.leadId ? nameOf(team.leadId) : team.name}
            size={26}
          />
          <span className='min-w-0 flex-1'>
            <span className='block font-medium'>{team.doing}</span>
            <span className={cn('block text-[12px]', QUIET)}>
              {[team.name, team.leadId && nameOf(team.leadId), team.office].filter(Boolean).join(', ')}
            </span>
          </span>
          <span className={cn('shrink-0 tabular-nums', QUIET)}>{team.count.toLocaleString('en-US')}</span>
        </Row>
      ))}
      {!more && teams.length > 5 && (
        <div className='px-2 py-1.5'>
          <Button look='ghost' onClick={() => setMore(true)}>
            All {teams.length} teams
          </Button>
        </div>
      )}
    </Block>
  );
}
