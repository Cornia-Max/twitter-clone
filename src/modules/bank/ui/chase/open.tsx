import { useState } from 'react';
import { Check, FileUp } from 'lucide-react';
import { vfs } from '@/kernel/vfs';
import { insideOf, isAmerican, sheetFor } from '@/world/companies';
import { useCompany } from '@/world/company';
import { playerEmail } from '@/world/comms';
import { money, transfer, usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { pickFile } from '@/ui/file-picker';
import {
  CARD_PRODUCTS,
  DEPOSIT_PRODUCTS,
  fundingAccounts,
  openCardAccount,
  openDeposit
} from '../../engine/accounts';
import { openDebts } from '../../engine/collections';
import { decideCard } from '../../engine/loans';
import { secureMessage } from '../../engine/notice';
import { addScoreEvent } from '../../engine/score';
import { bank } from '../../engine/state';
import { clock } from '@/kernel/clock';
import { useMoney } from '../kit/hooks';
import {
  accountOptions,
  Button,
  Card,
  Choice,
  Done,
  Empty,
  Facts,
  Field,
  Heading,
  LinkButton,
  Note,
  parseCents,
  Row,
  Screen,
  title,
  useNav,
  useProblem
} from './kit';
import { applicationStatus } from './loans';
import type { CardProduct, DepositProduct } from '../../engine/accounts';
import type { CardDecision } from '../../engine/loans';
import type { MoneyAccount } from '@/contracts/money';

const plainCard = (product: CardProduct): React.JSX.Element => (
  <span
    aria-hidden
    className='flex aspect-[1.586] w-24 shrink-0 flex-col justify-between rounded-md p-2 text-white shadow'
    style={{ background: `linear-gradient(125deg, ${product.colours[0]}, ${product.colours[1]})` }}
  >
    <span className='text-[9px] font-bold tracking-wide'>CHASE</span>
    <span className='text-[8px] leading-tight'>{product.name}</span>
  </span>
);

export function OpenHub(): React.JSX.Element {
  const { navigate } = useNav();
  const applications = bank.use((s) => s.applications);
  return (
    <Screen title='Open an account' tone='band'>
      <div className='space-y-4 p-4'>
        {applications.length > 0 && (
          <Card>
            <Heading>Your applications</Heading>
            {applications.slice(0, 3).map((a) => (
              <Row
                key={a.id}
                value={applicationStatus(a)}
                detail={a.kind === 'line' ? 'Line of credit' : 'Business loan'}
                onClick={() => navigate(`/applications/${a.id}`)}
              >
                {usd(a.amountCents)}
              </Row>
            ))}
          </Card>
        )}
        <Card>
          <Heading>Checking &amp; savings</Heading>
          {DEPOSIT_PRODUCTS.map((p) => (
            <Row
              key={p.id}
              detail={`${p.about} ${usd(p.monthlyFeeCents)} a month, or $0 with the usual balance or deposits.`}
              onClick={() => navigate(`/open/${p.id}`)}
            >
              {p.name}
            </Row>
          ))}
        </Card>
        <Card>
          <Heading>Credit cards</Heading>
          {CARD_PRODUCTS.map((p) => (
            <button
              key={p.id}
              type='button'
              onClick={() => navigate(`/open/${p.id}`)}
              className='flex w-full items-center gap-4 border-b border-[#e3e6e8] px-4 py-4 text-left last:border-0 hover:bg-[#f7fafd]'
            >
              {plainCard(p)}
              <span>
                <span className='block text-[15px] font-semibold'>{p.name}</span>
                <span className='block text-[13px] text-[#414042]'>{p.tagline}</span>
                <span className='block text-[13px] text-[#5c5f61]'>
                  {(p.apr[0] / 100).toFixed(2)}% to {(p.apr[1] / 100).toFixed(2)}% APR,{' '}
                  {p.annualFeeCents ? `${usd(p.annualFeeCents)} a year` : 'no annual fee'}
                </span>
              </span>
            </button>
          ))}
        </Card>
        <Card>
          <Heading>Business financing</Heading>
          <Row
            detail='From $5,000. A loan officer reads every application.'
            onClick={() => navigate('/loans/apply')}
          >
            Loan or line of credit
          </Row>
        </Card>
      </div>
    </Screen>
  );
}

export function OpenProduct({ id }: { id: string }): React.JSX.Element {
  const deposit = DEPOSIT_PRODUCTS.find((p) => p.id === id);
  const card = CARD_PRODUCTS.find((p) => p.id === id);
  if (deposit) return <OpenDeposit product={deposit} />;
  if (card) return <ApplyCard product={card} />;
  return (
    <Screen title='Open an account'>
      <Empty title='We no longer offer this account' />
    </Screen>
  );
}

const Consent = ({
  on,
  onChange,
  children
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: React.ReactNode;
}): React.JSX.Element => (
  <label className='flex cursor-pointer gap-3 px-4 pt-6 text-[14px] leading-snug'>
    <input
      type='checkbox'
      checked={on}
      onChange={(e) => onChange(e.target.checked)}
      className='mt-0.5 size-5 shrink-0 accent-[#0060f0]'
    />
    <span>{children}</span>
  </label>
);

function OpenDeposit({ product }: { product: DepositProduct }): React.JSX.Element {
  const { navigate } = useNav();
  const company = useCompany();
  const funding = useMoney((s) => fundingAccounts(undefined, s as never));
  const business = product.owner === 'business';
  const [ein, setEin] = useState('');
  const [letter, setLetter] = useState<{ name: string; ok: boolean }>();
  const [from, setFrom] = useState(funding[0]?.id ?? 'none');
  const [amount, setAmount] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useProblem();
  const [made, setMade] = useState<MoneyAccount>();
  const me = getPlayer();
  const owesUs = openDebts().some((d) => /chase/i.test(d.original));
  if (made)
    return (
      <Screen title={product.name}>
        <Done
          title={`${title(made)} is open.`}
          actions={
            <>
              <Button onClick={() => navigate(`/account/${made.id}`, { replace: true })}>
                Go to account
              </Button>
              {made.kind === 'checking' && (
                <Button kind='secondary' onClick={() => navigate('/cards')}>
                  See your debit card
                </Button>
              )}
            </>
          }
        >
          <Card>
            <Facts
              rows={[
                ['Account number', made.number],
                ['Routing number', made.routing],
                ['Balance', usd(made.balanceCents)]
              ]}
            />
          </Card>
        </Done>
      </Screen>
    );
  const blocked =
    owesUs && !product.noOverdraft
      ? 'You still owe us money on a closed account. Until that is settled we can only offer Secure Banking.'
      : business && !company
        ? 'You need a registered company for this account. Incorporate first, then come back with the EIN.'
        : business && company!.status !== 'active'
          ? `${company!.legalName} is not active in the state register${company!.status === 'filing' ? ' yet' : ''}.`
          : business && !isAmerican(company!)
            ? `We open business accounts only for companies formed in the United States. ${company!.legalName} is registered in ${insideOf(sheetFor(company!)!)}. Banks there take it: the Company app lists them.`
            : business && !company!.ein
              ? 'Your company needs an EIN from the IRS before we can open this account.'
              : null;
  if (blocked)
    return (
      <Screen title={product.name}>
        <Empty title='We cannot open this account now'>
          {blocked}
          <Button className='mt-5' onClick={() => navigate('/open')}>
            See other accounts
          </Button>
        </Empty>
      </Screen>
    );
  const digits = (text: string): string => text.replace(/\D/g, '');
  const attach = async (): Promise<void> => {
    const file = await pickFile({ accept: '.pdf', title: 'Choose the IRS notice CP 575' });
    if (!file) return;
    const bytes = await vfs.read(file.volume, file.path);
    const text = new TextDecoder('latin1').decode(bytes);
    setLetter({
      name: file.name,
      ok: text.includes(company!.ein!) || digits(text).includes(digits(company!.ein!))
    });
  };
  const open = (): void => {
    if (business && digits(ein) !== digits(company!.ein!))
      return setProblem('This EIN does not belong to your company. Check the letter from the IRS.');
    const account = openDeposit(product, business ? company!.legalName : undefined);
    const cents = parseCents(amount);
    if (cents && from !== 'none') transfer(from, account.id, cents, 'Opening deposit');
    secureMessage({
      subject: `Welcome to ${product.name}`,
      text: `Your new account ending in ${account.number.slice(-4)} is open. The monthly fee of ${usd(product.monthlyFeeCents)} is waived ${product.waiverDailyCents ? `when you keep at least ${usd(product.waiverDailyCents)} every day` : ''}${product.waiverDailyCents && product.waiverDepositsCents ? ' or ' : ''}${product.waiverDepositsCents ? `when at least ${usd(product.waiverDepositsCents)} arrives electronically each month` : ''}.`,
      mail: true
    });
    setMade(money.get().accounts[account.id]);
  };
  const source = funding.find((a) => a.id === from);
  const tooMuch = !!source && parseCents(amount) > source.balanceCents;
  return (
    <Screen
      title={product.name}
      cancel='/open'
      footer={
        <Button
          disabled={!agreed || tooMuch || (business && (!letter?.ok || digits(ein).length !== 9))}
          onClick={open}
        >
          Open account
        </Button>
      }
    >
      <p className='px-4 pt-4 text-[15px]'>{product.about}</p>
      <Facts
        rows={[
          ['Monthly fee', usd(product.monthlyFeeCents)],
          product.waiverDailyCents ? ['Waived with a daily balance of', usd(product.waiverDailyCents)] : null,
          product.waiverDepositsCents
            ? ['Waived with monthly deposits of', usd(product.waiverDepositsCents)]
            : null,
          ['Interest', `${(product.rateBps / 100).toFixed(2)}% APY`],
          product.kind === 'savings'
            ? null
            : [
                'Overdrafts',
                product.noOverdraft ? 'Not possible, no fees' : '$34 when more than $50 overdrawn'
              ]
        ]}
      />
      <Heading>{business ? 'Your business' : 'Your information'}</Heading>
      <Facts
        rows={
          business
            ? [
                ['Legal name', company!.legalName],
                ['Type', company!.type],
                ['State', company!.state],
                !!company!.fileNumber && ['File number', company!.fileNumber],
                ['Signer', playerName()]
              ]
            : [
                ['Name', playerName()],
                ['Phone', me?.phone],
                ['Email', playerEmail()?.email ?? 'None yet'],
                ['Address', me ? [...new Set([me.home.city, me.home.region])].join(', ') : '']
              ]
        }
      />
      {business && (
        <>
          <Field
            label='Employer Identification Number (EIN)'
            value={ein}
            onChange={(v) => (
              setEin(
                digits(v)
                  .replace(/^(\d{2})(\d)/, '$1-$2')
                  .slice(0, 10)
              ),
              setProblem(null)
            )}
            placeholder='12-3456789'
            inputMode='numeric'
            error={problem}
          />
          <button
            type='button'
            onClick={() => void attach()}
            className='mx-4 mt-5 flex w-[calc(100%-2rem)] items-center gap-3 rounded border border-dashed border-[#8c8e90] p-4 text-left text-[15px] hover:bg-[#f7fafd]'
          >
            {letter?.ok ? (
              <Check className='size-6 text-[#128842]' />
            ) : (
              <FileUp className='size-6 text-[#0060f0]' strokeWidth={1.5} />
            )}
            <span>
              {letter ? letter.name : 'Add the EIN letter from the IRS'}
              <span className='block text-[13px] text-[#5c5f61]'>
                {letter?.ok
                  ? 'Your EIN is on this letter'
                  : 'Notice CP 575, as PDF. It came by email with the number.'}
              </span>
            </span>
          </button>
          {letter && !letter.ok && (
            <Note tone='error'>We cannot find the EIN of {company!.legalName} in this file.</Note>
          )}
        </>
      )}
      {funding.length > 0 && (
        <>
          <Heading>Opening deposit (optional)</Heading>
          <Choice label='From' value={from} options={accountOptions(funding)} onChange={setFrom} />
          <Field
            label='Amount in dollars'
            value={amount}
            onChange={(v) => setAmount(v.replace(/[^\d.]/g, ''))}
            inputMode='decimal'
            error={tooMuch ? 'That is more than this account has.' : null}
          />
        </>
      )}
      <Consent on={agreed} onChange={setAgreed}>
        I agree to the Deposit Account Agreement and to get statements electronically.
      </Consent>
    </Screen>
  );
}

function ApplyCard({ product }: { product: CardProduct }): React.JSX.Element {
  const { navigate } = useNav();
  const company = useCompany();
  const owned = useMoney((s) =>
    Object.values(s.accounts).find(
      (a) => a.kind === 'credit' && a.name === product.name && a.status !== 'closed'
    )
  );
  const [income, setIncome] = useState('');
  const [work, setWork] = useState<'employed' | 'self' | 'student' | 'none'>('self');
  const [agreed, setAgreed] = useState(false);
  const [result, setResult] = useState<CardDecision & { accountId?: string }>();
  if (owned && !result)
    return (
      <Screen title={product.name}>
        <Empty title='You already have this card'>
          <Button className='mt-5' onClick={() => navigate(`/account/${owned.id}`)}>
            Go to account
          </Button>
        </Empty>
      </Screen>
    );
  if (product.business && company?.status !== 'active')
    return (
      <Screen title={product.name}>
        <Empty title='This card is for businesses'>
          You need an active company to apply.
          <Button className='mt-5' onClick={() => navigate('/open')}>
            See other cards
          </Button>
        </Empty>
      </Screen>
    );
  const apply = (): void => {
    const incomeCents = parseCents(income);
    const decision = decideCard({ minimumScore: product.minimumScore, apr: product.apr, incomeCents });
    addScoreEvent({ at: clock.now(), kind: 'inquiry', text: `JPMCB Card Services, ${product.name}` });
    if (!decision.ok) {
      secureMessage({
        subject: `Your application for ${product.name}`,
        text: `Thank you for your interest. We cannot approve your application now. The main reasons were:\n\n${decision.reasons.map((r) => `- ${r}`).join('\n')}\n\nYou can apply again when this has changed.`,
        mail: true
      });
      return setResult(decision);
    }
    const account = openCardAccount(product, {
      limitCents: decision.limitCents,
      aprBps: decision.aprBps,
      holder: product.business ? company?.legalName : undefined
    });
    setResult({ ...decision, accountId: account.id });
  };
  if (result?.ok)
    return (
      <Screen title={product.name}>
        <Done
          title="You're approved."
          actions={
            <>
              <Button onClick={() => navigate('/cards', { replace: true })}>See your card</Button>
              <Button
                kind='secondary'
                onClick={() => navigate(`/account/${result.accountId}`, { replace: true })}
              >
                Go to account
              </Button>
            </>
          }
        >
          <Card>
            <Facts
              rows={[
                ['Credit limit', usd(result.limitCents)],
                ['Purchase APR', `${(result.aprBps / 100).toFixed(2)}%`],
                ['Annual fee', usd(product.annualFeeCents)]
              ]}
            />
          </Card>
          <p className='pt-4 text-[14px] text-[#414042]'>
            The card is ready now. You can use its number online and in Google Wallet right away.
          </p>
        </Done>
      </Screen>
    );
  if (result && !result.ok)
    return (
      <Screen title={product.name}>
        <div className='px-4 pt-8'>
          <h2 className='text-[22px] leading-snug font-light'>We cannot approve this card right now.</h2>
          <ul className='mt-4 list-disc space-y-2 pl-5 text-[15px]'>
            {result.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <Button className='mt-8' onClick={() => navigate('/plan/credit')}>
            See what is on your credit report
          </Button>
          <div className='pt-4 text-center'>
            <LinkButton onClick={() => navigate('/open')}>See other cards</LinkButton>
          </div>
        </div>
      </Screen>
    );
  return (
    <Screen
      title={product.name}
      cancel='/open'
      footer={
        <Button disabled={!agreed || !income} onClick={apply}>
          Submit application
        </Button>
      }
    >
      <div className='flex items-center gap-4 px-4 pt-5'>
        {plainCard(product)}
        <p className='text-[15px]'>{product.tagline}</p>
      </div>
      <Heading>Pricing &amp; terms</Heading>
      <Facts
        rows={[
          ['Purchase APR', `${(product.apr[0] / 100).toFixed(2)}% to ${(product.apr[1] / 100).toFixed(2)}%`],
          ['Annual fee', usd(product.annualFeeCents)],
          ['Late payment', 'Up to $40'],
          ['Interest', 'None when you pay the statement balance in full']
        ]}
      />
      <Heading>About you</Heading>
      <Facts rows={[['Name', playerName()], product.business && ['Business', company!.legalName]]} />
      <Choice
        label='Work'
        value={work}
        options={[
          { value: 'employed', label: 'Employed' },
          { value: 'self', label: 'Self-employed' },
          { value: 'student', label: 'Student' },
          { value: 'none', label: 'Not working' }
        ]}
        onChange={setWork}
      />
      <Field
        label='Total gross income a year, in dollars'
        value={income}
        onChange={(v) => setIncome(v.replace(/[^\d.]/g, ''))}
        inputMode='decimal'
        hint='We compare it with the money in your accounts.'
      />
      <Consent on={agreed} onChange={setAgreed}>
        I agree to the pricing and terms. Chase may check my credit report, which can lower my score by a few
        points.
      </Consent>
    </Screen>
  );
}
