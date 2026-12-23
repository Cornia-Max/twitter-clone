import { useState } from 'react';
import { openApp } from '@/os/api';
import { timeAgo } from '@/ui/format';
import { RuleField, useAsleep } from '@/ui/helper';
import { answerEverybody, APP_ID, helper, placeOf, stopAnswering } from '@/world/helper';
import { Cell, Group, Page, Row, SwitchRow } from '../kit';
import type { HelperApp } from '@/world/helper';

const NAMES: Record<HelperApp, string> = {
  gmail: 'Gmail',
  messages: 'Messages',
  slack: 'Slack',
  x: 'X',
  x_dm: 'X messages',
  linkedin: 'LinkedIn',
  discord: 'Discord',
  console: 'Console'
};

/** The assistant that writes for the player: on or off, in which manner, and what it may answer alone. */
export function HelperPage(): React.JSX.Element {
  const { on, raw, all, standing, sent } = helper.use();
  const [rule, setRule] = useState(all.rule);
  const asleep = useAsleep();
  const alone = Object.values(standing).filter((one) => one.on);
  const go = (app: HelperApp, ref: string) => () => openApp(APP_ID[app], placeOf(app)?.path(ref));
  return (
    <Page title='Writing help'>
      <Group note='Answers in Gmail, Messages, Slack, X, LinkedIn, Discord and the console, written the way you write. Nothing is sent without your tap.'>
        <SwitchRow
          title='Help me answer'
          detail='Suggestions, "Help me write" and "What should I do?"'
          on={on}
          onChange={(next) => helper.set((s) => void (s.on = next))}
        />
        <SwitchRow
          title='Keep my spelling'
          detail='Leaves lower case and slips as you type them'
          on={raw}
          disabled={!on}
          onChange={(next) => helper.set((s) => void (s.raw = next))}
        />
      </Group>
      <Group
        title='Answer for me'
        note='It answers what is routine and shows you what it sent. Money above your limit, law, press and anything odd stays with you. Where the autopilot of your company is on, the autopilot answers instead.'
      >
        <SwitchRow
          title='Everybody who writes'
          detail={asleep ?? (all.on ? 'New messages are answered for you' : 'Off')}
          on={all.on}
          disabled={!on || (!!asleep && !all.on)}
          onChange={(next) => answerEverybody(next, rule)}
        />
        <Cell>
          <div className='[--ai:var(--m-accent)]'>
            <RuleField
              rule={rule}
              setRule={(next) => {
                setRule(next);
                helper.set((s) => void (s.all.rule = next));
              }}
            />
          </div>
        </Cell>
        {alone.map((one) => (
          <SwitchRow
            key={`${one.app}:${one.ref}`}
            title={one.with || NAMES[one.app]}
            detail={`${NAMES[one.app]}. ${one.waits ?? (one.rule || 'Only what is routine')}`}
            on
            onChange={() => stopAnswering(one.app, one.ref)}
          />
        ))}
      </Group>
      {!!sent.length && (
        <Group title='Sent for you'>
          {sent.slice(0, 20).map((one) => (
            <Row
              key={one.id}
              title={`${one.with}, ${NAMES[one.app]}`}
              detail={one.text}
              end={timeAgo(one.at)}
              onClick={go(one.app, one.ref)}
            />
          ))}
        </Group>
      )}
    </Page>
  );
}
