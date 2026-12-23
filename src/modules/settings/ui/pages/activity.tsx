import { useState } from 'react';
import { CircleAlert, CirclePause, CirclePlay, Footprints, History, ShieldCheck } from 'lucide-react';
import { brainAvailable, brainState, usage } from '@/brain';
import { backgroundMay } from '@/brain/background';
import { HOUR, MINUTE, useNow, useRealNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { world } from '@/kernel/world';
import { secrets, settings } from '@/world/settings';
import { compact, fullDate, plural, timeAgo } from '@/ui/format';
import { explain } from '../../engine/connect';
import { dayKey, money, taskLabel } from '../../engine/spend';
import { callLog } from '../../engine/state';
import { Button } from '../../shared/controls';
import { Cell, Empty, Group, Line, Meter, Page, Row, SwitchRow } from '../kit';
import type { Ms } from '@/contracts/common';
import type { CrimeService } from '@/contracts/crime';

function useStatus(): { live: boolean; title: string; detail: string } {
  const { active, queued, problem } = brainState.use((s) => ({
    active: s.active,
    queued: s.queued,
    problem: s.problem
  }));
  const key = secrets.use((s) => Boolean(s.anthropicKey));
  // Budget and spending decide too; reading them here keeps the line current.
  settings.use((s) => s.dailyBudgetUsd);
  usage.use((s) => s.totalUsd);
  if (!key) return { live: false, ...status('no_key') };
  if (!brainAvailable('live')) return { live: false, ...status('budget') };
  if (problem) return { live: false, ...status(problem.kind, problem.message) };
  if (backgroundMay() && !brainAvailable('ambient'))
    return {
      live: true,
      title: 'Saving the rest of the budget for you',
      detail: 'Background life has stopped for today. People still answer you.'
    };
  if (active || queued)
    return {
      live: true,
      title: active === 1 ? 'One answer is being written' : `${active} answers are being written`,
      detail: queued ? `${queued} more in line` : 'Nobody is waiting in line'
    };
  return {
    live: true,
    title: 'Everything is up to date',
    detail: 'The next posts and answers come by themselves.'
  };
}
const status = (...args: Parameters<typeof explain>): { title: string; detail: string } => {
  const { title, text } = explain(...args);
  return { title, detail: text };
};

/** 'every 12 minutes', 'every 2 hours'. */
const rhythm = (ms: Ms): string =>
  ms < 90 * MINUTE
    ? `every ${plural(Math.max(1, Math.round(ms / MINUTE)), 'minute')}`
    : `every ${plural(Math.round(ms / HOUR), 'hour')}`;

/** How fast people and organisations act on their own, and what that costs. */
function PaceGroup({ now }: { now: Ms }): React.JSX.Element | null {
  const pace = tryService('agency')?.pace();
  if (!pace) return null;
  const { nextAt, everyMs, because, waiting, spentUsd, shareUsd, usdPerHour } = pace;
  const soon = nextAt !== null && nextAt - now < MINUTE;
  return (
    <Group
      title='Life of its own'
      note='People and companies who act without being asked. It slows down when you are away, and stops before it touches the part of the budget kept for answering you.'
    >
      <Row
        icon={<Line>{<Footprints />}</Line>}
        title={
          nextAt === null
            ? 'Nobody acts on their own right now'
            : `Somebody gets a chance to act about ${rhythm(everyMs)}`
        }
        detail={
          nextAt === null
            ? `Because ${because}.`
            : `Because ${because}. Next ${soon ? 'within a minute' : `around ${new Date(nextAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}.${
                waiting ? ` ${waiting} ${waiting === 1 ? 'has' : 'have'} heard something and may react.` : ''
              }`
        }
      />
      <Cell>
        <div className='mb-3 flex justify-between gap-4 text-[15px]'>
          <span>Spent on this today</span>
          <span className='tabular-nums'>
            {money(spentUsd)} of at most {money(shareUsd)}
          </span>
        </div>
        <Meter share={shareUsd ? spentUsd / shareUsd : 1} label='Spent on life of its own today' />
        {usdPerHour > 0 && (
          <p className='mt-3 text-[13px] text-(--m-sub)'>About {money(usdPerHour)} an hour lately.</p>
        )}
      </Cell>
    </Group>
  );
}

/** Thieves and stolen cable are part of life. Somebody who has had enough of it turns them off. */
function TroubleGroup({ crime }: { crime: CrimeService }): React.JSX.Element {
  const quiet = crime.useQuiet();
  return (
    <Group>
      <SwitchRow
        icon={<Line>{<ShieldCheck />}</Line>}
        title='Quiet'
        detail='No thieves and no stolen cables'
        on={quiet}
        onChange={crime.setQuiet}
      />
    </Group>
  );
}

const PAGE = 25;

export function ActivityPage(): React.JSX.Element {
  const now = useRealNow(10_000);
  const crime = tryService('crime');
  const here = useNow(10_000);
  const { calls, problems } = callLog.use();
  const today = usage.use((s) => s.days[dayKey(now)]);
  const bornAt = world.use((s) => s.bornAt);
  const { live, title, detail } = useStatus();
  const [shown, setShown] = useState(PAGE);
  return (
    <Page title='What the world is doing'>
      <Group note={bornAt ? `This world began on ${fullDate(bornAt)}.` : undefined}>
        <Row icon={<Line>{live ? <CirclePlay /> : <CirclePause />}</Line>} title={title} detail={detail} />
        <Cell>
          <dl className='flex justify-between gap-4 text-[13px] text-(--m-sub)'>
            {[
              ['Calls today', (today?.calls ?? 0).toLocaleString('en-US')],
              ['Tokens read', compact(today?.tokensIn ?? 0)],
              ['Written', compact(today?.tokensOut ?? 0)],
              ['Cost', money(today?.usd ?? 0)]
            ].map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd className='mt-0.5 text-[16px] text-(--m-text) tabular-nums'>{value}</dd>
              </div>
            ))}
          </dl>
        </Cell>
      </Group>

      <PaceGroup now={here} />
      {crime && <TroubleGroup crime={crime} />}

      {problems.length > 0 && (
        <Group title='Problems'>
          {problems.slice(0, 5).map((problem) => {
            const { title: name, text } = explain(problem.kind, problem.message);
            return (
              <Row
                key={problem.at}
                icon={
                  <span className='text-(--m-error)'>
                    <CircleAlert size={24} strokeWidth={1.75} />
                  </span>
                }
                title={name}
                detail={text}
                end={timeAgo(problem.at, { now })}
              />
            );
          })}
        </Group>
      )}

      {calls.length ? (
        <Group title='Latest calls to Claude'>
          {calls.slice(0, shown).map((call) => (
            <Row
              key={call.id}
              title={taskLabel(call.task)}
              detail={`${compact(call.tokensIn)} read, ${compact(call.tokensOut)} written · ${call.model}`}
              end={
                <span className='block text-right tabular-nums'>
                  <span className='block text-(--m-text)'>{money(call.usd)}</span>
                  {timeAgo(call.at, { now })}
                </span>
              }
            />
          ))}
          {calls.length > shown && (
            <div className='flex justify-center pt-3'>
              <Button look='text' size='s' onClick={() => setShown(shown + PAGE)}>
                Show more
              </Button>
            </div>
          )}
        </Group>
      ) : (
        <Empty icon={<History />} title='No calls yet'>
          Everything Claude is asked shows up here, with its cost.
        </Empty>
      )}
    </Page>
  );
}
