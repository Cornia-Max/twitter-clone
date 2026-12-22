import { useState } from 'react';
import { CircleAlert, CirclePause, CirclePlay, History } from 'lucide-react';
import { brainAvailable, brainState, usage } from '@/brain';
import { backgroundMay } from '@/brain/background';
import { useRealNow } from '@/kernel/clock';
import { world } from '@/kernel/world';
import { secrets, settings } from '@/world/settings';
import { compact, fullDate, timeAgo } from '@/ui/format';
import { explain } from '../../engine/connect';
import { dayKey, money, taskLabel } from '../../engine/spend';
import { callLog } from '../../engine/state';
import { Button } from '../../shared/controls';
import { Cell, Empty, Group, Line, Page, Row } from '../kit';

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

const PAGE = 25;

export function ActivityPage(): React.JSX.Element {
  const now = useRealNow(10_000);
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
