import { useState } from 'react';
import { MINUTE, useNow } from '@/kernel/clock';
import { openUrl, toast } from '@/os/api';
import { shortDate } from '@/ui/format';
import { useCompany, useEmployees } from '@/world/company';
import { money, usd } from '@/world/money';
import { changeSetup, PLANS, settleSuspension } from '../../engine/payroll';
import { payroll } from '../../engine/state';
import { Btn, Card, Facts, Note, Page, Pick, Problem, Title } from './kit';

/** The way out after a debit of Gusto itself has bounced. */
export function SettleNote(): React.JSX.Element | null {
  const suspended = payroll.use((s) => s.setup?.suspended);
  const [problem, setProblem] = useState('');
  if (!suspended) return null;
  return (
    <Note
      tone='bad'
      action={
        <Btn
          onClick={() => {
            const result = settleSuspension();
            if (result.ok) toast('Thank you. Payroll works again.');
            else setProblem(result.message);
          }}
        >
          Pay {usd(suspended.owedCents)}
        </Btn>
      }
    >
      <b className='font-semibold'>Payroll is suspended.</b> {suspended.reason}
      <Problem>{problem}</Problem>
    </Note>
  );
}

export function Preferences(): React.JSX.Element {
  const setup = payroll.use((s) => s.setup)!;
  const company = useCompany();
  const heads = useEmployees().length;
  useNow(MINUTE);
  const accounts = money.use((s) =>
    Object.values(s.accounts).filter(
      (a) => a.owner === 'business' && a.kind === 'checking' && a.status === 'active'
    )
  );
  return (
    <Page title='Settings'>
      <SettleNote />
      <Title>Company</Title>
      <Facts
        rows={[
          ['Legal name', company?.legalName ?? 'No company'],
          ['EIN', company?.ein ?? 'None'],
          ['Address', company?.address ?? 'Not given'],
          ['With Gusto since', shortDate(setup.since)]
        ]}
      />
      <Title>Bank account</Title>
      {accounts.length ? (
        <Pick
          label='Wages, taxes and fees are taken from'
          value={setup.accountId}
          onChange={({ target }) => (
            changeSetup({ accountId: target.value }),
            toast('The next payroll uses this account.')
          )}
        >
          {!accounts.some((a) => a.id === setup.accountId) && (
            <option value={setup.accountId}>Closed account</option>
          )}
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ··{a.number.slice(-4)} ({usd(a.balanceCents)})
            </option>
          ))}
        </Pick>
      ) : (
        <Note
          tone='bad'
          action={
            <Btn onClick={() => openUrl('https://mercury.com', { preferApp: true })}>Open an account</Btn>
          }
        >
          Your company has no checking account. Payroll cannot run.
        </Note>
      )}
      <Title>Plan</Title>
      <div className='grid gap-3 @2xl:grid-cols-2'>
        {(Object.keys(PLANS) as (keyof typeof PLANS)[]).map((key) => (
          <Card key={key} className={`p-5 ${setup.plan === key ? 'border-(--g-teal)! bg-(--g-tint)' : ''}`}>
            <h3 className='text-[17px] font-semibold'>{PLANS[key].name}</h3>
            <p className='mt-1 text-[15px] leading-6 text-(--g-soft)'>
              {usd(PLANS[key].baseCents)} a month plus {usd(PLANS[key].personCents)} per person. With{' '}
              {heads === 1 ? 'one person' : `${heads} people`}:{' '}
              {usd(PLANS[key].baseCents + heads * PLANS[key].personCents)}.
            </p>
            <p className='mt-1 text-[14px] leading-5 text-(--g-soft)'>
              {key === 'plus'
                ? 'With the org chart and performance reviews'
                : 'Payroll, taxes, benefits and time off'}
            </p>
            <Btn
              look={setup.plan === key ? 'line' : 'fill'}
              className='mt-3'
              disabled={setup.plan === key}
              onClick={() => changeSetup({ plan: key })}
            >
              {setup.plan === key ? 'Your plan' : `Switch to ${PLANS[key].name}`}
            </Btn>
          </Card>
        ))}
      </div>
    </Page>
  );
}
