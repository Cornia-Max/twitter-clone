import { useState } from 'react';
import cn from 'clsx';
import { shortDate, timeAgo, timeOfDay } from '@/ui/format';
import { handleIncident, resolveIncident } from '../../engine/money';
import { Area, Badge, Block, Button, Empty, LINE, Page, QUIET, Row, Tabs, useConsole } from '../kit';
import type { Incident } from '../../engine/state';

const TONE = { low: 'plain', medium: 'warn', high: 'bad' } as const;

function OneIncident({ incident }: { incident: Incident }): React.JSX.Element {
  const { firm, go } = useConsole();
  const [text, setText] = useState('');
  return (
    <div className={cn('border-b px-3.5 py-3 last:border-b-0', LINE)}>
      <div className='flex items-start gap-2'>
        <h3 className='min-w-0 flex-1 font-semibold'>{incident.title}</h3>
        <Badge tone={incident.status === 'open' ? TONE[incident.severity] : 'plain'}>
          {incident.status === 'open'
            ? { low: 'Low', medium: 'Medium', high: 'High' }[incident.severity]
            : 'Closed'}
        </Badge>
      </div>
      <p className='mt-1 leading-[1.5] whitespace-pre-wrap'>{incident.detail}</p>
      <p className={cn('mt-1 text-[12px]', QUIET)}>{timeAgo(incident.at, { style: 'long' })}</p>
      {incident.status === 'open' && (
        <div className='mt-2.5'>
          {incident.threadId ? (
            <div className='flex gap-2'>
              <Button onClick={() => go(`/requests/${incident.threadId}`)}>See what is being done</Button>
              <Button onClick={() => resolveIncident(firm.id, incident.id)}>Close incident</Button>
            </div>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                handleIncident(firm.id, incident.id, text);
              }}
            >
              <Area
                label='What should happen'
                hidden
                value={text}
                rows={2}
                onChange={(e) => setText(e.target.value)}
                placeholder='What should happen: who is told, what is fixed first, what you say outside'
              />
              <div className='mt-2 flex gap-2'>
                <Button type='submit' look='main' disabled={!text.trim()}>
                  Give the order
                </Button>
                <Button onClick={() => resolveIncident(firm.id, incident.id)}>Close incident</Button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

export function Security(): React.JSX.Element {
  const { firm } = useConsole();
  const [tab, setTab] = useState('incidents');
  const open = firm.incidents.filter(({ status }) => status === 'open').length;
  return (
    <Page title='Security' sub='What broke or went wrong, and who opened what.'>
      <Tabs
        label='Security'
        value={tab}
        onChange={setTab}
        items={[
          { id: 'incidents', label: 'Incidents', count: open },
          { id: 'log', label: 'Access log' }
        ]}
      />
      {tab === 'incidents' ? (
        <Block flush>
          {firm.incidents.map((i) => (
            <OneIncident key={i.id} incident={i} />
          ))}
          {!firm.incidents.length && <Empty>No incident since you came.</Empty>}
        </Block>
      ) : (
        <Block flush>
          {firm.log.map((l) => (
            <Row key={l.id} className='items-start py-1.5'>
              <span className={cn('w-[104px] shrink-0 tabular-nums', QUIET)}>
                {shortDate(l.at)}, {timeOfDay(l.at)}
              </span>
              <span className='min-w-0 flex-1 break-words'>
                {l.what} <span className={QUIET}>· {l.by}</span>
              </span>
              {l.sensitive && <Badge tone='bad'>Private data</Badge>}
            </Row>
          ))}
          {!firm.log.length && <Empty>The log is empty.</Empty>}
        </Block>
      )}
    </Page>
  );
}
