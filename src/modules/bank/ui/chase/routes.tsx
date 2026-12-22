import { Account } from './account';
import { Benefits, Redeem } from './benefits';
import { Cards, CardScreen, NewVirtualCard } from './cards';
import { Statements, StatementScreen } from './docs';
import { Investments } from './investments';
import { Button, Empty, Screen, useNav } from './kit';
import { Application, LoanApply, LoanScreen } from './loans';
import { OpenHub, OpenProduct } from './open';
import { Asked, Bills, OwnTransfer, PayCard, PayHub, PaymentActivity, Sent, Wire, Zelle } from './pay';
import { CashFlow, CreditJourney, Debts, PlanHub, Spending } from './plan';
import { Alerts, Profile } from './settings';
import { Branches, Chat, Fees, Messages, Support, Thread } from './support';
import { DisputeForm, Transaction } from './transaction';

/** Every screen below the list of accounts. */
export function Routes(): React.JSX.Element {
  const { path, navigate } = useNav();
  const [, first, second, third, fourth] = path
    .split('?')[0]
    .split('/')
    .map((part) => decodeURIComponent(part));
  switch (first) {
    case 'account':
      if (third === 'txn' && fourth) return <Transaction key={fourth} accountId={second} id={fourth} />;
      return <Account key={second} id={second} />;
    case 'dispute':
      return <DisputeForm key={second} id={second} />;
    case 'transfer':
      if (second === 'zelle') return <Zelle key={path} />;
      if (second === 'own') return <OwnTransfer />;
      if (second === 'wire') return <Wire key={path} />;
      if (second === 'bills') return <Bills key={third} settles={third} />;
      if (second === 'card' && third) return <PayCard key={third} id={third} />;
      if (second === 'sent' && third) return <Sent key={third} id={third} />;
      if (second === 'asked' && third) return <Asked key={third} id={third} />;
      if (second === 'activity') return <PaymentActivity key={third} id={third} />;
      return <PayHub />;
    case 'cards':
      if (second === 'new') return <NewVirtualCard />;
      return second ? <CardScreen key={second} id={second} /> : <Cards />;
    case 'plan':
      if (second === 'spending') return <Spending />;
      if (second === 'credit') return <CreditJourney />;
      if (second === 'cashflow') return <CashFlow />;
      if (second === 'debts') return <Debts />;
      return <PlanHub />;
    case 'benefits':
      return second === 'redeem' && third ? <Redeem key={third} id={third} /> : <Benefits />;
    case 'investments':
      return <Investments />;
    case 'open':
      return second ? <OpenProduct key={second} id={second} /> : <OpenHub />;
    case 'loans':
      return second && second !== 'apply' ? <LoanScreen key={second} id={second} /> : <LoanApply />;
    case 'applications':
      return <Application key={second} id={second} />;
    case 'statements':
      return second ? <StatementScreen key={second} id={second} /> : <Statements />;
    case 'messages':
      return second ? <Thread key={second} id={second} /> : <Messages />;
    case 'support':
      if (second === 'chat') return <Chat />;
      if (second === 'branches') return <Branches />;
      if (second === 'fees') return <Fees />;
      return <Support />;
    case 'profile':
      return second === 'alerts' ? <Alerts /> : <Profile />;
    default:
      return (
        <Screen title='Chase'>
          <Empty title='We cannot find that page'>
            <Button className='mt-5' onClick={() => navigate('/', { replace: true })}>
              Go to your accounts
            </Button>
          </Empty>
        </Screen>
      );
  }
}
