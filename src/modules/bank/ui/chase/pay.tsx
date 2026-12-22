import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  CalendarDays,
  Clock,
  CreditCard,
  Globe,
  Landmark,
  Plus,
  Receipt,
  Search,
  Trash2,
  UserRound
} from 'lucide-react';
import { toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { clock, DAY, useNow } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { getActor } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { availableCents, usd } from '@/world/money';
import { ownerOf } from '@/world/pay';
import { playerName } from '@/world/player';
import { accountOf, fundingAccounts, isDeposit, mainAccount } from '../../engine/accounts';
import { dayOf, eastern, isBankingDay, wireLeavesAt } from '../../engine/calendar';
import { amountDue, isCreditCard, settingsOf } from '../../engine/credit-card';
import { longDate, midDate } from '../../engine/notice';
import {
  cancelPayment,
  checkPayment,
  dailyLimit,
  LIMITS,
  openBills,
  paidElsewhere,
  sentToday,
  submitPayment,
  WIRE_FEES,
  wireProblem
} from '../../engine/payments';
import { answerHold } from '../../engine/hold';
import {
  acquaintances,
  cancelRequest,
  isEnrolled,
  personBehind,
  remindOf,
  requestMoney
} from '../../engine/people';
import { bank } from '../../engine/state';
import { useMoney } from '../kit/hooks';
import { confirmPin } from '../kit/pin';
import { useChase } from './home';
import {
  accountOptions,
  Amount,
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
  Switch,
  Tabs,
  title,
  useNav,
  useProblem
} from './kit';
import type { Actor } from '@/contracts/actors';
import type { MoneyAccount } from '@/contracts/money';
import type { Payee, Payment, PaymentRepeat } from '../../engine/types';

const param = (path: string, name: string): string | null =>
  new URLSearchParams(path.split('?')[1]).get(name);

/** The purple badge of Zelle. */
const ZelleMark = ({ size = 24 }: { size?: number }): React.JSX.Element => (
  <span
    aria-hidden
    className='flex shrink-0 items-center justify-center rounded-full bg-[#6d1ed4] font-extrabold text-white italic'
    style={{ width: size, height: size, fontSize: size * 0.62 }}
  >
    Z
  </span>
);

const statusOf = (p: Payment): string =>
  ({
    scheduled: p.held ? 'On hold until you confirm it' : `Scheduled for ${midDate(p.sendAt)}`,
    sent: p.problem ?? (p.arrivesAt ? `Sent, arrives ${midDate(p.arrivesAt)}` : 'Sent'),
    delivered: `Completed ${midDate(p.sendAt)}`,
    failed: `Not sent: ${p.problem ?? ''}`,
    returned: p.problem ?? 'Returned',
    canceled: 'Canceled'
  })[p.status];

export function PayHub(): React.JSX.Element {
  const { navigate } = useNav();
  const payments = bank.use((s) => s.payments);
  const requests = bank.use((s) => s.requests);
  const accounts = useChase();
  useMoney((s) => s.txns.length);
  const next = payments.filter((p) => p.status === 'scheduled').sort((a, b) => a.sendAt - b.sendAt);
  const bills = openBills();
  const cards = accounts.filter(isCreditCard).filter((a) => a.balanceCents < 0 && a.status !== 'closed');
  const open = requests.filter((r) => r.rail === 'zelle' && r.status === 'open').length;
  return (
    <div className='h-full overflow-y-auto bg-[#f5f7f8]'>
      <div className='mx-auto max-w-[620px] px-4 pb-8'>
        <h1 className='py-4 text-[21px] font-semibold'>Pay &amp; transfer</h1>
        <Card>
          <Row
            icon={<ZelleMark />}
            detail='Send, request or split with people you know'
            onClick={() => navigate('/transfer/zelle')}
          >
            Send | Request with Zelle
          </Row>
          <Row
            icon={<ArrowLeftRight strokeWidth={1.5} />}
            detail='Between your accounts, here and at other banks'
            onClick={() => navigate('/transfer/own')}
          >
            Transfer
          </Row>
          <Row
            icon={<Receipt strokeWidth={1.5} />}
            detail={
              bills.length
                ? `${bills.length} waiting, ${usd(bills.reduce((s, b) => s + b.amountCents, 0))}`
                : 'Businesses, rent, utilities'
            }
            onClick={() => navigate('/transfer/bills')}
          >
            Pay bills
          </Row>
          <Row
            icon={<Globe strokeWidth={1.5} />}
            detail='To any account, worldwide'
            onClick={() => navigate('/transfer/wire')}
          >
            Wire money
          </Row>
        </Card>
        {cards.length > 0 && (
          <>
            <h2 className='pt-6 pb-2 text-base font-semibold'>Pay your cards</h2>
            <Card>
              {cards.map((a) => {
                const due = amountDue(a);
                return (
                  <Row
                    key={a.id}
                    icon={<CreditCard strokeWidth={1.5} />}
                    value={usd(0 - a.balanceCents)}
                    detail={
                      due.minimumCents && due.dueAt
                        ? `${usd(due.minimumCents)} due ${midDate(due.dueAt)}`
                        : 'Nothing due yet'
                    }
                    onClick={() => navigate(`/transfer/card/${a.id}`)}
                  >
                    {title(a)}
                  </Row>
                );
              })}
            </Card>
          </>
        )}
        <h2 className='flex items-baseline justify-between pt-6 pb-2 text-base font-semibold'>
          Coming up
          <LinkButton onClick={() => navigate('/transfer/activity')}>
            See all activity{open ? ` (${open} open requests)` : ''}
          </LinkButton>
        </h2>
        <Card>
          {next.length ? (
            next.slice(0, 5).map((p) => (
              <Row
                key={p.id}
                icon={<CalendarDays strokeWidth={1.5} />}
                value={usd(p.amountCents)}
                detail={`${midDate(p.sendAt)}${p.repeat ? `, ${p.repeat}` : ''}`}
                onClick={() => navigate(`/transfer/activity/${p.id}`)}
              >
                {p.payee}
              </Row>
            ))
          ) : (
            <p className='px-4 py-6 text-center text-[14px] text-[#5c5f61]'>
              No scheduled payments. What you plan for later appears here.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}

/** Today, or any day of the coming year. */
function When({
  value,
  onChange,
  label: name
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}): React.JSX.Element {
  const now = clock.now();
  const iso = (at: number): string => new Date(at).toISOString().slice(0, 10);
  return (
    <div className='px-4 pt-4'>
      <label className='block text-[13px] text-[#5c5f61]'>
        {name}
        <span className='relative mt-0.5 flex items-center border-b border-[#8c8e90] py-1.5 text-[15px] text-[#0060f0]'>
          <span className='flex-1'>{value ? midDate(eastern(...ymd(value), 12)) : 'Today'}</span>
          <CalendarDays className='size-5' strokeWidth={1.5} />
          <input
            type='date'
            min={iso(now)}
            max={iso(now + 365 * DAY)}
            value={value}
            onChange={(event) => onChange(event.target.value <= iso(now) ? '' : event.target.value)}
            onClick={(event) => event.currentTarget.showPicker?.()}
            className='absolute inset-0 cursor-pointer opacity-0'
          />
        </span>
      </label>
    </div>
  );
}
const ymd = (date: string): [number, number, number] => {
  const [y, m, d] = date.split('-').map(Number);
  return [y, m - 1, d];
};
const sendTime = (date: string): number | undefined => (date ? eastern(...ymd(date), 9) : undefined);

function Repeat({
  value,
  onChange
}: {
  value?: PaymentRepeat;
  onChange: (value?: PaymentRepeat) => void;
}): React.JSX.Element {
  return (
    <>
      <div className='flex items-center justify-between px-4 pt-5'>
        <span className='text-[15px]'>Repeat payment</span>
        <Switch label='Repeat payment' on={!!value} onChange={(on) => onChange(on ? 'monthly' : undefined)} />
      </div>
      {value && (
        <Choice
          label='How often'
          value={value}
          options={[
            { value: 'weekly', label: 'Every week' },
            { value: 'biweekly', label: 'Every two weeks' },
            { value: 'monthly', label: 'Every month' }
          ]}
          onChange={onChange}
        />
      )}
    </>
  );
}

const Memo = ({
  value,
  onChange
}: {
  value: string;
  onChange: (value: string) => void;
}): React.JSX.Element => (
  <Field
    label='Memo (optional)'
    placeholder="What's it for?"
    value={value}
    onChange={onChange}
    maxLength={140}
    hint={`${140 - value.length} of 140 characters remaining`}
  />
);

const useFunding = (institution?: string): MoneyAccount[] =>
  useMoney((s) => fundingAccounts(institution, s as never));

/* --------------------------------------------------- own accounts ------------------------------------------------- */

export function OwnTransfer(): React.JSX.Element {
  const { path, navigate } = useNav();
  const all = useFunding();
  const loans = useMoney((s) =>
    Object.values(s.accounts).filter(
      (a) => a.institution === 'chase' && a.kind === 'loan' && a.status === 'active'
    )
  );
  const wanted = param(path, 'from');
  const [from, setFrom] = useState(wanted ?? all[0]?.id);
  const [to, setTo] = useState<string>();
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [date, setDate] = useState('');
  const [repeat, setRepeat] = useState<PaymentRepeat>();
  const [problem, setProblem] = useProblem();
  const showSent = useSent();
  const source = accountOf(from);
  const target = accountOf(to);
  const outside = source?.institution !== 'chase' || (target && target.institution !== 'chase');
  const submit = (): void => {
    if (!source || !target) return;
    const result = submitPayment({
      kind: target.kind === 'loan' ? 'transfer' : outside ? 'external' : 'transfer',
      fromId: source.id,
      toId: target.id,
      settles: target.kind === 'loan' ? `loan:${target.id}` : undefined,
      payee: title(target),
      amountCents: parseCents(amount),
      memo: memo || undefined,
      sendAt: sendTime(date),
      repeat
    });
    if (typeof result === 'string') setProblem(result);
    else showSent(result);
  };
  if (all.length < 2 && !loans.length)
    return (
      <Screen title='Schedule transfer' cancel='/transfer'>
        <Empty title='You need a second account for a transfer'>
          Savings, a business account, or an account at another bank.
          <Button className='mt-5' onClick={() => navigate('/open')}>
            Open an account
          </Button>
        </Empty>
      </Screen>
    );
  return (
    <Screen
      title='Schedule transfer'
      cancel='/transfer'
      footer={
        <Button disabled={!source || !target || !parseCents(amount)} onClick={submit}>
          {date ? 'Schedule transfer' : 'Transfer'}
        </Button>
      }
    >
      <Amount value={amount} onChange={(v) => (setAmount(v), setProblem(null))} error={problem} autoFocus />
      <Choice
        label='Transfer from'
        value={from}
        options={accountOptions(all)}
        onChange={(v) => (setFrom(v), v === to && setTo(undefined))}
      />
      <Choice
        label='Transfer to'
        value={to}
        options={accountOptions([...all.filter((a) => a.id !== from), ...loans])}
        onChange={setTo}
      />
      <When label='Transfer on' value={date} onChange={setDate} />
      <Repeat value={repeat} onChange={setRepeat} />
      <Memo value={memo} onChange={setMemo} />
      {outside && target && <Note>Money to or from another bank takes one to two banking days.</Note>}
    </Screen>
  );
}

/** The confirmation has an address of its own, so that whoever comes back or reloads does not find the filled in form. */
function useSent(): (payment: Payment) => void {
  const { navigate } = useNav();
  return ({ id }) => navigate(`/transfer/sent/${id}`, { replace: true });
}

/** The bank holds a payment and wants to hear from the player: on the phone, by text, or right here. */
function Held({ payment }: { payment: Payment }): React.JSX.Element {
  return (
    <div className='mx-4 mb-4 rounded-lg border border-[#e3e6e8] bg-white p-4 text-left'>
      <p className='pb-3 text-[14px] leading-5 text-[#414042]'>
        This is your first payment to {payment.payee}, so we hold it until you answer: on the phone, by text
        or here.
      </p>
      <div className='space-y-2'>
        <Button onClick={() => toast(answerHold(payment.id, true))}>Yes, send it</Button>
        <Button kind='danger' onClick={() => toast(answerHold(payment.id, false))}>
          No, stop it
        </Button>
      </div>
    </div>
  );
}

function headingOf(p: Payment): string {
  const own = p.kind === 'transfer' || p.kind === 'external';
  if (p.status === 'failed') return `Your ${own ? 'transfer' : 'payment'} was not made.`;
  if (p.status === 'canceled') return `Your ${own ? 'transfer' : 'payment'} was canceled.`;
  if (p.status === 'returned') return 'Your money came back.';
  if (p.held) return 'Was this you?';
  if (p.status === 'scheduled')
    return p.kind === 'wire'
      ? `Your wire leaves on ${inHomeTime(p.sendAt, { weekday: 'long', month: 'long', day: 'numeric' })}.`
      : p.kind === 'zelle'
        ? `Your payment to ${p.payee} is scheduled.`
        : `Your ${own && !p.settles ? 'transfer' : 'payment'} is scheduled.`;
  if (p.kind === 'wire') return 'Your wire was sent.';
  if (p.kind === 'zelle')
    return p.status === 'delivered'
      ? `${p.payee} has got your money.`
      : p.problem
        ? `Your money for ${p.payee} is waiting.`
        : `We're sending your money now. ${p.payee} will get it in a few moments.`;
  if (p.settles?.startsWith('card:')) return 'Thank you. Your payment was credited today.';
  return own ? 'Your transfer is done.' : 'Your payment is on its way.';
}

export function Sent({ id }: { id: string }): React.JSX.Element {
  const { navigate } = useNav();
  const { live } = bank.use((s) => ({ live: s.payments.find((p) => p.id === id) }));
  if (!live) return <PaymentActivity />;
  const from = accountOf(live.fromId);
  return (
    <Screen title='Confirmation'>
      <Done
        title={headingOf(live)}
        mark={
          live.held ? 'asks' : ['failed', 'canceled', 'returned'].includes(live.status) ? 'stopped' : 'done'
        }
        actions={
          <>
            <Button onClick={() => navigate('/transfer', { replace: true })}>Done</Button>
            {live.status === 'scheduled' && !live.held && (
              <Button
                kind='secondary'
                onClick={() => navigate(`/transfer/activity/${live.id}`, { replace: true })}
              >
                Change or cancel
              </Button>
            )}
          </>
        }
      >
        <p className='pb-4 text-center text-[34px] font-light'>{usd(live.amountCents)}</p>
        {live.held && <Held payment={live} />}
        <Card>
          <Facts
            rows={[
              ['To', live.payee],
              from && ['From', title(from)],
              ['Status', statusOf(live)],
              live.feeCents > 0 && ['Fee', usd(live.feeCents)],
              live.repeat && ['Repeats', live.repeat],
              live.memo && ['Memo', live.memo],
              ['Reference', live.id.slice(-10).toUpperCase()]
            ]}
          />
        </Card>
      </Done>
    </Screen>
  );
}

/** The confirmation of a request for money. */
export function Asked({ id }: { id: string }): React.JSX.Element {
  const { navigate } = useNav();
  const { request } = bank.use((s) => ({ request: s.requests.find((r) => r.id === id) }));
  if (!request) return <PaymentActivity />;
  return (
    <Screen title='Confirmation'>
      <Done
        title={`We asked ${request.name} for ${usd(request.amountCents)}.`}
        actions={
          <Button onClick={() => navigate('/transfer/activity?tab=requests', { replace: true })}>Done</Button>
        }
      >
        <p className='text-center text-[15px] text-[#414042]'>
          They get a message now. The money appears in your checking account when they pay.
        </p>
      </Done>
    </Screen>
  );
}

/** The bank sees only what it carried out itself, but that is enough to notice that somebody's account is another one now. */
function NewDetails({ payment }: { payment: Parameters<typeof paidElsewhere>[0] }): React.JSX.Element | null {
  const last = paidElsewhere(payment);
  if (!last) return null;
  return (
    <Note tone='warning'>
      These are new details. Your last payment to {payment.payee} on {midDate(last.createdAt)} went to{' '}
      {last.detail}. Ask them on a number you already had whether they really changed it.
    </Note>
  );
}

/** Says why there is no account to send from: closed for now by the bank, or the player has none of that kind. */
function NothingToPayFrom({
  title: heading,
  what,
  kinds
}: {
  title: string;
  what: string;
  kinds: MoneyAccount['kind'][];
}): React.JSX.Element {
  const { navigate } = useNav();
  const held = useMoney((s) => Object.values(s.accounts)).filter(
    (a) => a.institution === 'chase' && a.status === 'frozen' && kinds.includes(a.kind)
  );
  return (
    <Screen title={heading} cancel='/transfer'>
      {held.length ? (
        <Empty title={held.length > 1 ? 'Your accounts are restricted' : 'Your account is restricted'}>
          No money can leave {held.map(title).join(' and ')} right now. Money that comes in is still booked.
          Message us and we tell you why and what we need.
          <Button className='mt-5' onClick={() => navigate('/support/chat')}>
            Message us
          </Button>
        </Empty>
      ) : (
        <Empty title={`${what} sent from a Chase checking account`}>
          You do not have one that is open.
          <Button className='mt-5' onClick={() => navigate('/open')}>
            Open an account
          </Button>
        </Empty>
      )}
    </Screen>
  );
}

/* ------------------------------------------------------- Zelle ---------------------------------------------------- */

interface Recipient {
  name: string;
  handle: string;
  actor: Actor;
}

function Recipients({ onPick }: { onPick: (r: Recipient) => void }): React.JSX.Element {
  const payees = bank.use((s) => s.payees.filter((p) => p.kind === 'zelle'));
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const known = useMemo(
    () =>
      acquaintances()
        .filter((a) => !payees.some((p) => p.actorId === a.id))
        .slice(0, 40),
    [payees]
  );
  const wanted = text.trim().toLowerCase();
  const hit = (s: string): boolean => s.toLowerCase().includes(wanted);
  const mine = payees.filter((p) => hit(p.name) || hit(p.handle ?? ''));
  const people = known.filter((a) => hit(a.name) || hit(a.handles.email ?? '') || hit(a.handles.phone ?? ''));
  const remove = (p: Payee): void => bank.set((s) => void (s.payees = s.payees.filter((x) => x.id !== p.id)));
  if (adding) return <AddRecipient initial={text} onCancel={() => setAdding(false)} onPick={onPick} />;
  return (
    <Screen title='Choose recipient' cancel='/transfer'>
      <div className='mx-4 mt-4 flex h-11 items-center gap-2 rounded border border-[#8c8e90] px-3 focus-within:border-[#0060f0]'>
        <Search className='size-4.5 text-[#0060f0]' />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='Name, email or U.S. mobile'
          aria-label='Search people'
          className='min-w-0 flex-1 bg-transparent text-[15px] outline-none'
        />
      </div>
      <div className='mt-3 border-y border-[#e3e6e8]'>
        <Row icon={<Plus strokeWidth={1.6} />} onClick={() => setAdding(true)}>
          Add a new recipient{wanted ? `: ${text}` : ''}
        </Row>
      </div>
      {mine.length > 0 && <Heading>Your recipients</Heading>}
      {mine.map((p) => {
        const actor = p.actorId ? getActor(p.actorId) : undefined;
        return (
          <div key={p.id} className='flex items-center border-b border-[#e3e6e8]'>
            <button
              type='button'
              disabled={!actor}
              className='flex min-h-15 flex-1 items-center gap-3 px-4 text-left hover:bg-[#f7fafd]'
              onClick={() => actor && onPick({ name: p.name, handle: p.handle ?? '', actor })}
            >
              <Avatar src={actor?.avatarUrl} name={p.name} size={38} />
              <span>
                <span className='block text-[15px]'>{p.name}</span>
                <span className='block text-[13px] text-[#5c5f61]'>{p.handle}</span>
              </span>
            </button>
            <button
              type='button'
              aria-label={`Remove ${p.name}`}
              className='flex size-11 items-center justify-center text-[#5c5f61]'
              onClick={() => remove(p)}
            >
              <Trash2 className='size-4.5' strokeWidth={1.5} />
            </button>
          </div>
        );
      })}
      {people.length > 0 && <Heading>People you know</Heading>}
      {people.map((actor) => {
        const handle = actor.handles.email ?? actor.handles.phone ?? '';
        return (
          <button
            key={actor.id}
            type='button'
            className='flex min-h-15 w-full items-center gap-3 border-b border-[#e3e6e8] px-4 text-left hover:bg-[#f7fafd]'
            onClick={() => onPick({ name: actor.name, handle, actor })}
          >
            <Avatar src={actor.avatarUrl} name={actor.name} size={38} />
            <span>
              <span className='block text-[15px]'>{actor.name}</span>
              <span className='block text-[13px] text-[#5c5f61]'>{handle}</span>
            </span>
          </button>
        );
      })}
      {!mine.length && !people.length && (
        <p className='px-8 py-8 text-center text-[14px] text-[#5c5f61]'>
          {wanted
            ? 'Nobody you know has that name.'
            : 'People you talk to appear here. You can send to anybody with a U.S. bank account.'}
        </p>
      )}
    </Screen>
  );
}

function AddRecipient({
  initial,
  onCancel,
  onPick
}: {
  initial: string;
  onCancel: () => void;
  onPick: (r: Recipient) => void;
}): React.JSX.Element {
  const isHandle = /[@\d]/.test(initial);
  const [name, setName] = useState(isHandle ? '' : initial);
  const [handle, setHandle] = useState(isHandle ? initial : '');
  const [problem, setProblem] = useProblem();
  const add = (): void => {
    const actor = personBehind(handle, name);
    if (typeof actor === 'string') return setProblem(actor);
    const payee: Payee = {
      id: newId('payee'),
      kind: 'zelle',
      name: name.trim() || actor.name,
      handle: handle.trim(),
      actorId: actor.id,
      addedAt: clock.now()
    };
    bank.set((s) => {
      if (!s.payees.some((p) => p.kind === 'zelle' && p.actorId === actor.id)) s.payees.unshift(payee);
    });
    onPick({ name: payee.name, handle: payee.handle!, actor });
  };
  return (
    <Screen
      title='Add recipient'
      footer={
        <Button disabled={!name.trim() || !handle.trim()} onClick={add}>
          Next
        </Button>
      }
    >
      <Field label='First and last name' value={name} onChange={setName} autoFocus maxLength={60} />
      <Field
        label='Email or U.S. mobile number'
        value={handle}
        onChange={(v) => (setHandle(v), setProblem(null))}
        error={problem}
        inputMode='email'
        maxLength={80}
      />
      <Note>
        Money sent with Zelle is usually there within minutes and cannot be called back. Only send to people
        you know and trust.
      </Note>
      <div className='px-4 pt-4'>
        <LinkButton onClick={onCancel}>Choose somebody from the list</LinkButton>
      </div>
    </Screen>
  );
}

/** The account the player would rather pay a person from. */
const fullest = (accounts: MoneyAccount[]): MoneyAccount | undefined => {
  const own = accounts.filter((a) => a.owner === 'personal');
  return (own.length ? own : accounts).toSorted((a, b) => availableCents(b) - availableCents(a))[0];
};

export function Zelle(): React.JSX.Element {
  const { path, navigate } = useNav();
  const accounts = useFunding('chase').filter((a) => a.kind === 'checking' || a.kind === 'savings');
  const [who, setWho] = useState<Recipient | undefined>(() => {
    const actor = getActor(param(path, 'to') ?? '');
    const handle = param(path, 'handle');
    return actor && handle ? { actor, handle, name: param(path, 'name') ?? actor.name } : undefined;
  });
  const [mode, setMode] = useState<'send' | 'request'>(
    param(path, 'mode') === 'request' ? 'request' : 'send'
  );
  const [from, setFrom] = useState(param(path, 'from') ?? fullest(accounts)?.id);
  const [amount, setAmount] = useState(param(path, 'amount') ?? '');
  const [memo, setMemo] = useState(param(path, 'memo') ?? '');
  const [date, setDate] = useState('');
  const [repeat, setRepeat] = useState<PaymentRepeat>();
  const [review, setReview] = useState(false);
  const [problem, setProblem] = useProblem();
  const showSent = useSent();
  bank.use((s) => s.payments);
  if (!accounts.length)
    return <NothingToPayFrom title='Zelle' what='Zelle payments are' kinds={['checking', 'savings']} />;
  if (!who) return <Recipients onPick={setWho} />;
  const source = accountOf(from);
  const cents = parseCents(amount);
  const limit = LIMITS.zelle[source?.owner ?? 'personal'];
  const left = Math.max(0, limit - (source ? sentToday('zelle', source.id) : 0));
  const head = (
    <div className='flex items-center justify-center gap-3 px-4 pt-5'>
      <span className='relative'>
        <Avatar src={who.actor.avatarUrl} name={who.name} size={52} />
        <span className='absolute -right-1 -bottom-1'>
          <ZelleMark size={20} />
        </span>
      </span>
      <span>
        <span className='block text-base'>{who.name}</span>
        {isEnrolled(who.actor) && (
          <span className='block text-[13px] text-[#5c5f61]'>
            Registered as {who.actor.name.split(' ')[0].toUpperCase()}
          </span>
        )}
        <span className='block text-[13px] text-[#5c5f61]'>{who.handle}</span>
      </span>
    </div>
  );
  const input = () => ({
    kind: 'zelle' as const,
    fromId: from ?? '',
    payee: who.name,
    detail: who.handle,
    actorId: who.actor.id,
    ask: who.actor.id === param(path, 'to') ? (param(path, 'ask') ?? undefined) : undefined,
    amountCents: cents,
    memo: memo || undefined,
    sendAt: sendTime(date),
    repeat
  });
  const send = (): void => {
    const result = submitPayment(input());
    if (typeof result === 'string') {
      setProblem(result);
      setReview(false);
    } else if (result.status === 'failed') {
      setProblem(result.problem ?? 'This payment was not made.');
      setReview(false);
    } else showSent(result);
  };
  if (review && source)
    return (
      <Screen
        title={mode === 'send' ? 'Review and send' : 'Review request'}
        footer={
          <Button
            onClick={
              mode === 'send'
                ? send
                : () => {
                    const { id } = requestMoney({
                      rail: 'zelle',
                      actorId: who.actor.id,
                      handle: who.handle,
                      amountCents: cents,
                      note: memo
                    });
                    navigate(`/transfer/asked/${id}`, { replace: true });
                  }
            }
          >
            {mode === 'send' ? 'Send money' : 'Send request'}
          </Button>
        }
      >
        {head}
        <p className='py-4 text-center text-[40px] font-light'>{usd(cents)}</p>
        <Facts
          rows={[
            mode === 'send' && ['Pay from', title(source)],
            mode === 'send' && ['Send on', date ? midDate(sendTime(date)!) : 'Today'],
            repeat && ['Repeats', repeat],
            memo && ['Memo', memo]
          ]}
        />
        {mode === 'send' && <NewDetails payment={input()} />}
        {mode === 'send' && !isEnrolled(who.actor) && (
          <Note tone='warning'>
            {who.handle} is not enrolled with Zelle yet. They get a message how to do it and have 14 days.
            After that the money comes back.
          </Note>
        )}
        {mode === 'send' && (
          <Note>
            You cannot cancel this payment once it is sent. Chase will not get it back for you if the person
            turns out to be a stranger.
          </Note>
        )}
        <div className='px-4 pt-4'>
          <LinkButton onClick={() => setReview(false)}>Change something</LinkButton>
        </div>
      </Screen>
    );
  return (
    <Screen
      title='Enter amount'
      cancel='/transfer'
      footer={
        <Button
          disabled={!cents || (mode === 'send' && !source)}
          onClick={() => {
            const trouble =
              mode === 'send'
                ? checkPayment(input())
                : cents > limit
                  ? `You can ask for up to ${usd(limit)}.`
                  : null;
            if (trouble) setProblem(trouble);
            else setReview(true);
          }}
        >
          {mode === 'send' ? 'Review & send' : 'Review request'}
        </Button>
      }
    >
      <Tabs
        value={mode}
        options={[
          { value: 'send', label: 'Send' },
          { value: 'request', label: 'Request' }
        ]}
        onChange={(m) => (setMode(m), setProblem(null))}
      />
      {head}
      <Amount
        autoFocus
        value={amount}
        onChange={(v) => (setAmount(v), setProblem(null))}
        error={problem}
        hint={mode === 'send' ? `Today's limit is ${usd(left)}` : undefined}
      />
      <Memo value={memo} onChange={setMemo} />
      {mode === 'send' && (
        <>
          <Choice label='Pay from' value={from} options={accountOptions(accounts)} onChange={setFrom} />
          <When label='Send on' value={date} onChange={setDate} />
          <Repeat value={repeat} onChange={setRepeat} />
        </>
      )}
      <div className='px-4 pt-5'>
        <LinkButton onClick={() => setWho(undefined)}>Choose somebody else</LinkButton>
      </div>
    </Screen>
  );
}

/* ------------------------------------------------------- wires ---------------------------------------------------- */

const COUNTRIES = [
  'United States',
  'Canada',
  'United Kingdom',
  'Germany',
  'France',
  'Netherlands',
  'Switzerland',
  'Singapore',
  'Japan',
  'India',
  'Australia',
  'United Arab Emirates',
  'Jamaica',
  'Nigeria',
  'Brazil',
  'Mexico',
  'Philippines'
];

export function Wire(): React.JSX.Element {
  const { path } = useNav();
  const accounts = useFunding('chase').filter((a) => a.kind === 'checking');
  const payees = bank.use((s) => s.payees.filter((p) => p.kind === 'wire'));
  const now = useNow(30_000);
  const [form, setForm] = useState({
    name: param(path, 'name') ?? '',
    country: param(path, 'country') ?? 'United States',
    bank: param(path, 'bank') ?? '',
    routing: param(path, 'code') ?? '',
    number: param(path, 'number') ?? '',
    address: ''
  });
  const [step, setStep] = useState<'who' | 'amount' | 'review'>('who');
  const [adding, setAdding] = useState(!payees.length || !!param(path, 'number'));
  const [from, setFrom] = useState(accounts[0]?.id);
  const [amount, setAmount] = useState(param(path, 'amount') ?? '');
  const [memo, setMemo] = useState(param(path, 'memo') ?? '');
  const [problem, setProblem] = useProblem();
  const showSent = useSent();
  const domestic = form.country === 'United States';
  const feeCents = domestic ? WIRE_FEES.domestic : WIRE_FEES.international;
  const cents = parseCents(amount);
  const leaves = wireLeavesAt(now);
  const today = isBankingDay(now) && dayOf(now).hour < 16;
  const source = accountOf(from);
  const set = (key: keyof typeof form) => (value: string) => (
    setForm({ ...form, [key]: value }),
    setProblem(null)
  );

  if (!accounts.length) return <NothingToPayFrom title='Wire money' what='Wires are' kinds={['checking']} />;
  if (step === 'who' && !adding)
    return (
      <Screen title='Wire money' cancel='/transfer'>
        <Row icon={<Plus strokeWidth={1.6} />} onClick={() => setAdding(true)}>
          Add a wire recipient
        </Row>
        <Heading>Your recipients</Heading>
        {payees.map((p) => (
          <Row
            key={p.id}
            icon={<Building2 strokeWidth={1.5} />}
            detail={`${p.bank}, ...${p.number?.slice(-4)}`}
            onClick={() => {
              setForm({
                name: p.name,
                country: p.country ?? 'United States',
                bank: p.bank ?? '',
                routing: p.routing ?? '',
                number: p.number ?? '',
                address: p.address ?? ''
              });
              setStep('amount');
            }}
          >
            {p.name}
          </Row>
        ))}
      </Screen>
    );
  if (step === 'who') {
    const next = (): void => {
      const trouble = wireProblem(form);
      if (trouble) return setProblem(trouble);
      bank.set((s) => {
        if (!s.payees.some((p) => p.kind === 'wire' && p.number === form.number && p.name === form.name))
          s.payees.unshift({
            id: newId('payee'),
            kind: 'wire',
            addedAt: clock.now(),
            actorId: ownerOf('bank', form.number)?.id,
            ...form
          });
      });
      setStep('amount');
    };
    return (
      <Screen
        title='Add wire recipient'
        cancel='/transfer'
        footer={
          <Button
            disabled={!form.name.trim() || !form.bank.trim() || !form.routing || !form.number}
            onClick={next}
          >
            Next
          </Button>
        }
      >
        <Choice
          label='Country of the bank'
          value={form.country}
          options={[...new Set([...COUNTRIES, form.country])].map((c) => ({ value: c, label: c }))}
          onChange={set('country')}
        />
        <Field
          label='Name of the person or business'
          value={form.name}
          onChange={set('name')}
          maxLength={80}
        />
        <Field label='Address' value={form.address} onChange={set('address')} maxLength={120} />
        <Field label='Bank' value={form.bank} onChange={set('bank')} maxLength={60} />
        <Field
          label={domestic ? 'Routing number' : 'SWIFT / BIC'}
          value={form.routing}
          onChange={(v) =>
            set('routing')(domestic ? v.replace(/\D/g, '').slice(0, 9) : v.toUpperCase().slice(0, 11))
          }
          error={problem}
          inputMode={domestic ? 'numeric' : 'text'}
        />
        <Field
          label={domestic ? 'Account number' : 'Account number or IBAN'}
          value={form.number}
          onChange={set('number')}
          maxLength={34}
        />
        {payees.length > 0 && (
          <div className='px-4 pt-5'>
            <LinkButton onClick={() => setAdding(false)}>Choose a saved recipient</LinkButton>
          </div>
        )}
      </Screen>
    );
  }
  const input = () => ({
    kind: 'wire' as const,
    fromId: from ?? '',
    payee: form.name,
    detail: `${form.bank}, ...${form.number.slice(-4)}`,
    actorId: ownerOf('bank', form.number)?.id,
    ask: form.number === param(path, 'number') ? (param(path, 'ask') ?? undefined) : undefined,
    amountCents: cents,
    feeCents,
    memo: memo || undefined
  });
  if (step === 'review' && source) {
    const send = async (): Promise<void> => {
      if (!(await confirmPin(`Send ${usd(cents)} to ${form.name}?`))) return;
      const result = submitPayment(input());
      if (typeof result === 'string') {
        setProblem(result);
        setStep('amount');
        return;
      }
      record({
        text: `${playerName()} ordered a wire of ${usd(cents)} to ${form.name}${memo ? `: ${memo}` : ''}.`,
        weight: 0.15
      });
      showSent(result);
    };
    return (
      <Screen title='Review your wire' footer={<Button onClick={() => void send()}>Schedule wire</Button>}>
        <p className='pt-6 text-center text-[40px] leading-tight font-light'>{usd(cents)}</p>
        <Facts
          rows={[
            ['To', form.name],
            ['Bank', `${form.bank}, ${form.country}`],
            [domestic ? 'Routing number' : 'SWIFT', form.routing],
            ['Account', `...${form.number.slice(-4)}`],
            ['From', title(source)],
            ['Fee', usd(feeCents)],
            ['Total', usd(cents + feeCents)],
            [
              'Leaves',
              leaves <= now ? 'Now' : inHomeTime(leaves, { weekday: 'long', month: 'short', day: 'numeric' })
            ],
            memo && ['Message', memo]
          ]}
        />
        <NewDetails payment={input()} />
        <Note tone='warning'>
          Did somebody ask you for this wire by phone, text or email, or change their account number? Call
          them on a number you already had. A wire cannot be taken back.
        </Note>
        <div className='px-4 pt-4'>
          <LinkButton onClick={() => setStep('amount')}>Change something</LinkButton>
        </div>
      </Screen>
    );
  }
  return (
    <Screen
      title='Wire money'
      cancel='/transfer'
      footer={
        <Button
          disabled={!cents}
          onClick={() => {
            const trouble = checkPayment(input());
            if (trouble) setProblem(trouble);
            else setStep('review');
          }}
        >
          Next
        </Button>
      }
    >
      <p className='px-4 pt-5 text-center text-[15px]'>
        To <b className='font-semibold'>{form.name}</b>, {form.bank}
      </p>
      <Amount
        value={amount}
        onChange={(v) => (setAmount(v), setProblem(null))}
        error={problem}
        autoFocus
        hint={`Fee ${usd(feeCents)}. Online limit ${usd(source ? dailyLimit('wire', source) : LIMITS.wire.personal)} a day.`}
      />
      <Choice label='Wire from' value={from} options={accountOptions(accounts)} onChange={setFrom} />
      <Field label='Message to recipient (optional)' value={memo} onChange={setMemo} maxLength={140} />
      <Note>
        <Clock className='mr-1 inline size-4 align-[-3px]' />
        {today
          ? 'Wires ordered before 4 PM Eastern Time leave the same day.'
          : `The cut-off time (4 PM Eastern Time on banking days) has passed. This wire leaves on ${inHomeTime(leaves, { weekday: 'long', month: 'long', day: 'numeric' })}.`}
      </Note>
    </Screen>
  );
}

/* ------------------------------------------------------- bills ---------------------------------------------------- */

export function Bills({ settles }: { settles?: string }): React.JSX.Element {
  const { navigate } = useNav();
  const payees = bank.use((s) => s.payees.filter((p) => p.kind === 'bill'));
  bank.use((s) => ({ d: s.debts, p: s.payments }));
  useMoney((s) => s.txns.length);
  const bills = openBills();
  const chosen = bills.find((b) => b.settles === settles);
  const payee = payees.find((p) => `payee:${p.id}` === settles);
  if (chosen)
    return (
      <PayBill
        bill={{
          name: chosen.name,
          detail: chosen.detail,
          amountCents: chosen.amountCents,
          exact: chosen.exact,
          settles: chosen.settles,
          dueAt: chosen.dueAt
        }}
      />
    );
  if (payee)
    return (
      <PayBill
        bill={{
          name: payee.name,
          detail: payee.account ? `Account ${payee.account}` : (payee.address ?? ''),
          exact: false
        }}
        payee={payee}
      />
    );
  if (settles === 'new') return <AddPayee />;
  return (
    <Screen title='Pay bills'>
      <Heading>Waiting for payment</Heading>
      {bills.length ? (
        bills.map((b) => (
          <Row
            key={b.settles}
            icon={<Receipt strokeWidth={1.5} />}
            value={<span className={b.overdue ? 'text-[#bf2155]' : ''}>{usd(b.amountCents)}</span>}
            detail={`${b.detail}. ${b.overdue ? 'Overdue' : b.dueAt ? `Due ${midDate(b.dueAt)}` : ''}`}
            onClick={() => navigate(`/transfer/bills/${encodeURIComponent(b.settles)}`)}
          >
            {b.name}
          </Row>
        ))
      ) : (
        <p className='px-4 pb-4 text-[14px] text-[#5c5f61]'>
          Nothing is due. Bills from your utilities, contracts and creditors appear here.
        </p>
      )}
      <Heading>Your payees</Heading>
      <Row icon={<Plus strokeWidth={1.6} />} onClick={() => navigate('/transfer/bills/new')}>
        Add a payee
      </Row>
      {payees.map((p) => (
        <Row
          key={p.id}
          icon={<Landmark strokeWidth={1.5} />}
          detail={p.account ? `Account ${p.account}` : p.address}
          onClick={() => navigate(`/transfer/bills/payee:${p.id}`)}
        >
          {p.name}
        </Row>
      ))}
    </Screen>
  );
}

function AddPayee(): React.JSX.Element {
  const { navigate } = useNav();
  const [name, setName] = useState('');
  const [account, setAccount] = useState('');
  const [address, setAddress] = useState('');
  const add = (): void => {
    const id = newId('payee');
    bank.set(
      (s) =>
        void s.payees.unshift({
          id,
          kind: 'bill',
          name: name.trim(),
          account: account.trim() || undefined,
          address: address.trim() || undefined,
          addedAt: clock.now()
        })
    );
    navigate(`/transfer/bills/payee:${id}`, { replace: true });
  };
  return (
    <Screen
      title='Add a payee'
      footer={
        <Button disabled={name.trim().length < 2 || address.trim().length < 5} onClick={add}>
          Add payee
        </Button>
      }
    >
      <Field label='Person or business' value={name} onChange={setName} autoFocus maxLength={80} />
      <Field
        label='Your account number with them (optional)'
        value={account}
        onChange={setAccount}
        maxLength={40}
      />
      <Field
        label='Mailing address'
        value={address}
        onChange={setAddress}
        maxLength={140}
        hint='Businesses we know get the money electronically the next banking day, others by check.'
      />
    </Screen>
  );
}

function PayBill({
  bill,
  payee
}: {
  bill: {
    name: string;
    detail: string;
    amountCents?: number;
    exact: boolean;
    settles?: string;
    dueAt?: number;
  };
  payee?: Payee;
}): React.JSX.Element {
  const { navigate } = useNav();
  const accounts = useFunding('chase');
  const [from, setFrom] = useState(mainAccount(currentCompany() ? undefined : 'personal')?.id);
  const [amount, setAmount] = useState(bill.amountCents ? (bill.amountCents / 100).toFixed(2) : '');
  const [memo, setMemo] = useState('');
  const [date, setDate] = useState('');
  const [repeat, setRepeat] = useState<PaymentRepeat>();
  const [problem, setProblem] = useProblem();
  const showSent = useSent();
  const pay = (): void => {
    const result = submitPayment({
      kind: 'bill',
      fromId: from ?? '',
      payee: bill.name,
      detail: bill.detail,
      settles: bill.settles,
      amountCents: parseCents(amount),
      memo: memo || undefined,
      sendAt: sendTime(date),
      repeat
    });
    if (typeof result === 'string') setProblem(result);
    else if (result.status === 'failed') setProblem(result.problem ?? 'This payment was not made.');
    else showSent(result);
  };
  return (
    <Screen
      title='Pay a bill'
      cancel='/transfer/bills'
      footer={
        <Button disabled={!parseCents(amount) || !from} onClick={pay}>
          {date ? 'Schedule payment' : 'Pay now'}
        </Button>
      }
    >
      <div className='px-4 pt-5 text-center'>
        <p className='text-lg'>{bill.name}</p>
        <p className='text-[13px] text-[#5c5f61]'>{bill.detail}</p>
      </div>
      {bill.exact ? (
        <>
          <p className='pt-4 text-center text-[40px] leading-tight font-light'>
            {usd(bill.amountCents ?? 0)}
          </p>
          {problem && <Note tone='error'>{problem}</Note>}
          {bill.dueAt && <p className='text-center text-[13px] text-[#5c5f61]'>Due {longDate(bill.dueAt)}</p>}
        </>
      ) : (
        <Amount value={amount} onChange={(v) => (setAmount(v), setProblem(null))} error={problem} autoFocus />
      )}
      <Choice
        label='Pay from'
        value={from}
        options={accountOptions(accounts)}
        onChange={(v) => (setFrom(v), setProblem(null))}
      />
      <When label='Send on' value={date} onChange={setDate} />
      {!bill.exact && <Repeat value={repeat} onChange={setRepeat} />}
      {!bill.exact && <Memo value={memo} onChange={setMemo} />}
      {payee && (
        <div className='px-4 pt-6'>
          <button
            type='button'
            className='text-[14px] text-[#bf2155] hover:underline'
            onClick={() => {
              bank.set((s) => void (s.payees = s.payees.filter((p) => p.id !== payee.id)));
              toast(`${payee.name} was removed.`);
              navigate('/transfer/bills', { replace: true });
            }}
          >
            Remove this payee
          </button>
        </div>
      )}
    </Screen>
  );
}

/* ----------------------------------------------------- card payment ----------------------------------------------- */

export function PayCard({ id }: { id: string }): React.JSX.Element {
  const { path } = useNav();
  const account = useMoney((s) => s.accounts[id]);
  bank.use((s) => ({ s: s.statements, c: s.cards }));
  const accounts = useFunding('chase').filter(isDeposit);
  const [from, setFrom] = useState(mainAccount(account?.owner)?.id);
  const [which, setWhich] = useState<'minimum' | 'statement' | 'current' | 'other'>();
  const [other, setOther] = useState('');
  const [date, setDate] = useState('');
  const [problem, setProblem] = useProblem();
  const showSent = useSent();
  const [auto, setAuto] = useState(!!param(path, 'autopay'));
  const now = useNow(60_000);
  if (!account || !isCreditCard(account))
    return (
      <Screen title='Pay credit card'>
        <Empty title='This card is no longer open' />
      </Screen>
    );
  const due = amountDue(account, now);
  const settings = settingsOf(id);
  const choice = which ?? (due.statementCents ? 'statement' : 'current');
  const cents = {
    minimum: due.minimumCents,
    statement: due.statementCents,
    current: due.owedCents,
    other: parseCents(other)
  }[choice];
  if (auto)
    return (
      <Screen title='Automatic payments' footer={<Button onClick={() => setAuto(false)}>Done</Button>}>
        <p className='px-4 pt-4 text-[15px]'>
          We take the payment on every due date from the account you choose. Enough money has to be there on
          that day.
        </p>
        <Choice
          label='Amount'
          value={settings.autopay}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'minimum', label: 'Minimum payment due' },
            { value: 'statement', label: 'Statement balance', detail: 'No interest on purchases' }
          ]}
          onChange={(autopay) =>
            bank.set((s) => {
              s.cards[id] = { ...settingsOf(id), autopay, autopayFrom: settingsOf(id).autopayFrom ?? from };
            })
          }
        />
        <Choice
          label='Pay from'
          value={settings.autopayFrom ?? from}
          options={accountOptions(accounts)}
          onChange={(autopayFrom) =>
            bank.set((s) => {
              s.cards[id] = { ...settingsOf(id), autopayFrom };
            })
          }
        />
        {settings.autopay !== 'off' && due.dueAt && due.dueAt > now && (
          <Note>The next automatic payment is on {longDate(due.dueAt)}.</Note>
        )}
      </Screen>
    );
  const days = due.dueAt ? Math.ceil((due.dueAt - now) / DAY) : 0;
  const pay = (): void => {
    const result = submitPayment({
      kind: 'transfer',
      fromId: from ?? '',
      payee: title(account),
      settles: `card:${id}`,
      amountCents: cents,
      sendAt: sendTime(date)
    });
    if (typeof result === 'string') setProblem(result);
    else if (result.status === 'failed') setProblem(result.problem ?? 'This payment was not made.');
    else showSent(result);
  };
  const options = [
    due.minimumCents > 0 &&
      ({ value: 'minimum', label: 'Minimum payment due', cents: due.minimumCents } as const),
    due.statementCents > 0 &&
      ({ value: 'statement', label: 'Remaining statement balance', cents: due.statementCents } as const),
    { value: 'current', label: 'Current balance', cents: due.owedCents } as const
  ].filter((o) => !!o);
  return (
    <Screen
      title='Pay credit card'
      cancel='/transfer'
      footer={
        <Button disabled={!cents || !from} onClick={pay}>
          {date ? `Schedule ${usd(cents)}` : `Pay ${usd(cents)} today`}
        </Button>
      }
    >
      {due.minimumCents > 0 && due.dueAt && (
        <Note tone={days < 0 ? 'error' : days <= 3 ? 'warning' : 'info'}>
          {days < 0
            ? `Your payment was due on ${midDate(due.dueAt)}.`
            : days <= 1
              ? 'Your payment due date is in 1 day.'
              : `Your payment due date is in ${days} days.`}
        </Note>
      )}
      <Row
        value={
          <LinkButton onClick={() => setAuto(true)}>
            {settings.autopay === 'off' ? 'Set up' : 'Change'}
          </LinkButton>
        }
        detail={
          settings.autopay === 'off'
            ? 'Off'
            : settings.autopay === 'minimum'
              ? 'Minimum payment'
              : 'Statement balance'
        }
      >
        Automatic payments
      </Row>
      <Heading>{title(account)}</Heading>
      <div role='radiogroup' aria-label='Payment amount'>
        {options.map((o) => (
          <label
            key={o.value}
            className='flex min-h-13 cursor-pointer items-center gap-3 border-b border-[#e3e6e8] px-4 text-[15px]'
          >
            <input
              type='radio'
              name='amount'
              checked={choice === o.value}
              onChange={() => (setWhich(o.value), setProblem(null))}
              className='size-5 accent-[#0060f0]'
            />
            <span className='flex-1'>{o.label}</span>
            {usd(o.cents)}
          </label>
        ))}
        <label className='flex min-h-13 cursor-pointer items-center gap-3 border-b border-[#e3e6e8] px-4 text-[15px]'>
          <input
            type='radio'
            name='amount'
            checked={choice === 'other'}
            onChange={() => setWhich('other')}
            className='size-5 accent-[#0060f0]'
          />
          <span className='flex-1'>Other amount</span>
        </label>
      </div>
      {choice === 'other' && (
        <Amount value={other} onChange={(v) => (setOther(v), setProblem(null))} autoFocus />
      )}
      {problem && <Note tone='error'>{problem}</Note>}
      <Choice
        label='Pay from'
        value={from}
        options={accountOptions(accounts)}
        onChange={(v) => (setFrom(v), setProblem(null))}
      />
      <When label='Pay on' value={date} onChange={setDate} />
      {choice === 'minimum' && (
        <p className='px-4 pt-4 text-[13px] text-[#5c5f61]'>
          If you only pay the minimum, interest of {((account.aprBps ?? 0) / 100).toFixed(2)}% a year is
          charged on the rest and on every new purchase from its first day.
        </p>
      )}
    </Screen>
  );
}

/* ------------------------------------------------------ activity -------------------------------------------------- */

export function PaymentActivity({ id }: { id?: string }): React.JSX.Element {
  const { navigate, path, back } = useNav();
  const payments = bank.use((s) => s.payments);
  const requests = bank.use((s) => s.requests).filter((r) => r.rail === 'zelle');
  const [tab, setTab] = useState<'upcoming' | 'past' | 'requests'>(
    (param(path, 'tab') as 'requests' | null) ??
      (payments.some((p) => p.status === 'scheduled') ? 'upcoming' : 'past')
  );
  const one = id ? payments.find((p) => p.id === id) : undefined;
  if (one) {
    const from = accountOf(one.fromId);
    return (
      <Screen title='Payment details'>
        <p className='pt-6 text-center text-[36px] leading-tight font-light'>{usd(one.amountCents)}</p>
        <p className='px-6 pb-4 text-center text-[14px] text-[#5c5f61]'>{statusOf(one)}</p>
        {one.held && <Held payment={one} />}
        <Facts
          rows={[
            ['To', one.payee],
            one.detail && ['Details', one.detail],
            from && ['From', title(from)],
            one.feeCents > 0 && ['Fee', usd(one.feeCents)],
            ['Created', longDate(one.createdAt)],
            one.repeat && ['Repeats', one.repeat],
            one.memo && ['Memo', one.memo],
            ['Reference', one.id.slice(-10).toUpperCase()]
          ]}
        />
        {one.status === 'scheduled' && !one.held && (
          <div className='p-4'>
            <Button
              kind='danger'
              onClick={() => {
                cancelPayment(one.id);
                toast('Your payment was canceled.');
                back();
              }}
            >
              Cancel {one.repeat ? 'this and all following payments' : 'payment'}
            </Button>
          </div>
        )}
        {one.txnId && (
          <Row
            icon={<Receipt strokeWidth={1.5} />}
            onClick={() => navigate(`/account/${one.fromId}/txn/${one.txnId}`)}
          >
            See the transaction
          </Row>
        )}
      </Screen>
    );
  }
  const list = payments
    .filter((p) => (tab === 'upcoming' ? p.status === 'scheduled' : p.status !== 'scheduled'))
    .sort((a, b) => (tab === 'upcoming' ? a.sendAt - b.sendAt : b.sendAt - a.sendAt));
  return (
    <Screen title='Payment activity'>
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: 'upcoming', label: 'Upcoming' },
          { value: 'past', label: 'Sent' },
          { value: 'requests', label: 'Requests' }
        ]}
      />
      {tab === 'requests' ? (
        requests.length ? (
          requests.map((r) => (
            <div key={r.id} className='border-b border-[#e3e6e8] px-4 py-3'>
              <div className='flex items-center gap-3'>
                <Avatar src={getActor(r.actorId)?.avatarUrl} name={r.name} size={38} />
                <span className='flex-1'>
                  <span className='block text-[15px]'>{r.name}</span>
                  <span className='block text-[13px] text-[#5c5f61]'>
                    {r.status === 'open'
                      ? `Asked ${midDate(r.sentAt)}`
                      : r.status === 'paid'
                        ? `Paid ${usd(r.paidCents ?? 0)} on ${midDate(r.closedAt ?? r.sentAt)}`
                        : r.status === 'declined'
                          ? 'Declined'
                          : 'Canceled'}
                  </span>
                </span>
                <span className='text-[15px]'>{usd(r.amountCents)}</span>
              </div>
              {(r.reply || r.note) && (
                <p className='mt-1 pl-12 text-[14px] text-[#414042]'>{r.reply ? `"${r.reply}"` : r.note}</p>
              )}
              {r.status === 'open' && (
                <div className='mt-2 flex gap-5 pl-12'>
                  <LinkButton
                    onClick={() =>
                      toast(remindOf(r.id) ? `We reminded ${r.name}.` : 'You can remind somebody once a day.')
                    }
                  >
                    Remind
                  </LinkButton>
                  <LinkButton onClick={() => cancelRequest(r.id)}>Cancel request</LinkButton>
                </div>
              )}
            </div>
          ))
        ) : (
          <Empty title='You have not asked anybody for money'>
            <LinkButton onClick={() => navigate('/transfer/zelle?mode=request')}>
              Request with Zelle
            </LinkButton>
          </Empty>
        )
      ) : list.length ? (
        list.map((p) => (
          <Row
            key={p.id}
            icon={
              p.kind === 'zelle' ? (
                <UserRound strokeWidth={1.5} />
              ) : p.kind === 'wire' ? (
                <Globe strokeWidth={1.5} />
              ) : p.kind === 'bill' ? (
                <Receipt strokeWidth={1.5} />
              ) : (
                <ArrowLeftRight strokeWidth={1.5} />
              )
            }
            value={usd(p.amountCents)}
            detail={
              <span className={p.status === 'failed' || p.status === 'returned' ? 'text-[#bf2155]' : ''}>
                {statusOf(p)}
              </span>
            }
            onClick={() => navigate(`/transfer/activity/${p.id}`)}
          >
            {p.payee}
          </Row>
        ))
      ) : (
        <Empty title={tab === 'upcoming' ? 'No scheduled payments' : 'You have not sent anything yet'}>
          <LinkButton onClick={() => navigate('/transfer')}>Pay or transfer</LinkButton>
        </Empty>
      )}
    </Screen>
  );
}
