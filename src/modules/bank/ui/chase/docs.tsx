import { useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { isInstalled, openApp, toast } from '@/os/api';
import { usd } from '@/world/money';
import { saveTaxForm, taxForms } from '@/world/tax-forms';
import { saveDocument, statementPdf, statementTxns } from '../../engine/documents';
import { longDate, midDate, slashDate } from '../../engine/notice';
import { bank } from '../../engine/state';
import { useMoney } from '../kit/hooks';
import { Button, Choice, Empty, Facts, Heading, Row, Screen, title, useNav } from './kit';
import { TxnRow } from './txn-list';

const saved = (path: string): void =>
  toast(
    `Saved as ${path.split('/').at(-1)} in Downloads`,
    isInstalled('files') ? { label: 'Open', run: () => openApp('files', path) } : undefined
  );

export function Statements(): React.JSX.Element {
  const { navigate, path } = useNav();
  const accounts = useMoney((s) =>
    Object.values(s.accounts).filter((a) => a.institution === 'chase' && a.kind !== 'loan')
  );
  const statements = bank.use((s) => s.statements);
  const [account, setAccount] = useState(
    new URLSearchParams(path.split('?')[1]).get('account') ??
      (accounts.find((a) => a.status !== 'closed') ?? accounts[0])?.id
  );
  useMoney((s) => s.txns.length);
  const forms = taxForms('chase');
  const list = statements.filter((s) => s.accountId === account).sort((a, b) => b.to - a.to);
  return (
    <Screen title='Statements & documents'>
      <Choice
        label='Account'
        value={account}
        options={accounts.map((a) => ({
          value: a.id,
          label: title(a),
          detail: a.status === 'closed' ? 'Closed' : undefined
        }))}
        onChange={setAccount}
      />
      <div className='pt-4'>
        {list.map((s, i) => {
          const y = new Date(s.to).getUTCFullYear();
          const head = !i || y !== new Date(list[i - 1].to).getUTCFullYear();
          return (
            <div key={s.id}>
              {head && <Heading>{y}</Heading>}
              <Row
                icon={<FileText strokeWidth={1.4} />}
                value={usd(s.closingCents)}
                detail={`${midDate(s.from)} to ${midDate(s.to)}`}
                onClick={() => navigate(`/statements/${s.id}`)}
              >
                {longDate(s.to)}
              </Row>
            </div>
          );
        })}
        {forms.length > 0 && <Heading>Tax documents</Heading>}
        {forms.map((form) => (
          <Row
            key={form.id}
            icon={<FileText strokeWidth={1.4} />}
            detail={form.title}
            onClick={() => void saveTaxForm(form).then(saved)}
          >
            {form.year} Form {form.form}
          </Row>
        ))}
        {!list.length && (
          <Empty title='No statements yet'>The first one is made at the end of the first full month.</Empty>
        )}
      </div>
    </Screen>
  );
}

export function StatementScreen({ id }: { id: string }): React.JSX.Element {
  const { navigate } = useNav();
  const s = bank.use((b) => b.statements.find((x) => x.id === id));
  const account = useMoney((m) => (s ? m.accounts[s.accountId] : undefined));
  useMoney((m) => m.txns.length);
  if (!s || !account)
    return (
      <Screen title='Statement'>
        <Empty title='This statement is no longer available' />
      </Screen>
    );
  const txns = statementTxns(s);
  const save = async (): Promise<void> => {
    const path = await saveDocument(
      `${slashDate(s.to).replaceAll('/', '-')} statement ${account.number.slice(-4)}.pdf`,
      statementPdf(s)
    );
    saved(path);
  };
  return (
    <Screen
      title='Statement'
      footer={
        <Button onClick={() => void save()}>
          <Download className='mr-2 size-5' /> Save as PDF
        </Button>
      }
    >
      <div className='px-4 pt-5'>
        <p className='text-lg'>{title(account)}</p>
        <p className='text-[13px] text-[#5c5f61]'>
          {longDate(s.from)} to {longDate(s.to)}
        </p>
      </div>
      <Facts
        rows={
          s.kind === 'credit'
            ? [
                ['Previous balance', usd(s.openingCents)],
                ['Payments and credits', usd(0 - s.inCents)],
                ['Purchases', usd(s.outCents)],
                ['Fees charged', usd(s.feesCents)],
                ['Interest charged', usd(s.interestCents)],
                ['New balance', <b key='b'>{usd(s.closingCents)}</b>],
                ['Minimum payment due', usd(s.minimumCents ?? 0)],
                !!s.dueAt && ['Payment due date', longDate(s.dueAt)],
                s.late && ['Late', 'The minimum was not paid in time']
              ]
            : [
                ['Beginning balance', usd(s.openingCents)],
                ['Deposits and additions', usd(s.inCents)],
                ['Withdrawals', usd(0 - s.outCents)],
                s.feesCents > 0 && ['Fees', usd(0 - s.feesCents)],
                s.interestCents > 0 && ['Interest paid', usd(s.interestCents)],
                ['Ending balance', <b key='b'>{usd(s.closingCents)}</b>]
              ]
        }
      />
      <Heading>Transactions</Heading>
      {txns.length ? (
        txns.map((t) => (
          <TxnRow key={t.id} txn={t} onOpen={() => navigate(`/account/${account.id}/txn/${t.id}`)} />
        ))
      ) : (
        <p className='px-4 text-[14px] text-[#5c5f61]'>There was no activity in this period.</p>
      )}
    </Screen>
  );
}
