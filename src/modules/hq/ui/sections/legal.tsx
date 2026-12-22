import cn from 'clsx';
import { tryService } from '@/kernel/services';
import { clock } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { useAgreements } from '@/world/agreements';
import { usd } from '@/world/money';
import { fullDate, shortDate } from '@/ui/format';
import { getActor } from '@/world/actors';
import { holdingFor, whoLeads } from '../../engine/state';
import { Badge, Block, Button, Empty, openPapers, Page, QUIET, Row, useConsole } from '../kit';

export function Legal(): React.JSX.Element {
  const { firm, go } = useConsole();
  const cases = (tryService('law')?.cases() ?? []).filter(
    (c) =>
      c.companyId === firm.id ||
      c.plaintiff.actorId === firm.id ||
      c.defendant.actorId === firm.id ||
      `${c.title} ${c.facts}`.includes(firm.name)
  );
  const holding = holdingFor(firm);
  const contracts = useAgreements().filter(
    (a) =>
      a.counterpartyId === firm.id ||
      a.companyId === firm.id ||
      a.id === holding?.agreementId ||
      (a.owner === 'hq' && a.ref?.startsWith(firm.id))
  );
  const counsel = whoLeads(firm, /legal|counsel|law|complian/i);
  return (
    <Page
      title='Legal'
      sub='Court cases and contracts that concern the company.'
      actions={
        counsel && (
          <Button onClick={() => go(`/people/${counsel.id}`)}>
            Ask {getActor(counsel.id)?.name.split(' ')[0]}
          </Button>
        )
      }
    >
      <div className='space-y-4'>
        <Block title='Cases' flush>
          {cases.map((c) => (
            <Row
              key={c.id}
              onClick={c.host ? () => openUrl(`https://${c.host}/`) : undefined}
              className='items-start'
            >
              <span className='min-w-0 flex-1'>
                <span className='block font-medium'>{c.title}</span>
                <span className={cn('block text-[12px]', QUIET)}>
                  {[c.docket || 'Not filed yet', c.court, c.cause].filter(Boolean).join(' · ')}
                </span>
                {c.next && c.stage !== 'closed' && (
                  <span
                    className={cn(
                      'mt-0.5 block',
                      c.next.dueAt < clock.now() + 3 * 86_400_000 && 'text-[#b3261e] dark:text-[#ff9b93]'
                    )}
                  >
                    {c.next.what}, by {fullDate(c.next.dueAt)}
                  </span>
                )}
              </span>
              {c.demandCents > 0 && (
                <span className='tabular-nums'>{usd(c.demandCents, { compact: true })}</span>
              )}
              <Badge tone={c.stage === 'closed' ? 'plain' : 'warn'}>{c.stage}</Badge>
            </Row>
          ))}
          {!cases.length && <Empty>No case is open against or by {firm.name}.</Empty>}
        </Block>
        <Block title='Contracts' flush>
          {contracts.map((a) => (
            <Row key={a.id} onClick={() => openPapers(a)}>
              <span className='min-w-0 flex-1'>
                <span className='block truncate font-medium'>{a.title}</span>
                <span className={cn('block truncate text-[12px]', QUIET)}>
                  {a.counterpartyName} · {shortDate(a.signedAt ?? a.offeredAt)}
                </span>
              </span>
              {!!a.valueCents && <span className='tabular-nums'>{usd(a.valueCents, { compact: true })}</span>}
              <Badge tone={a.status === 'signed' || a.status === 'completed' ? 'good' : 'plain'}>
                {a.status}
              </Badge>
            </Row>
          ))}
          {!contracts.length && <Empty>You have signed no contract about {firm.name} here.</Empty>}
        </Block>
      </div>
    </Page>
  );
}
