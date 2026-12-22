import { useEffect, useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import { shortDate, timeAgo } from '@/ui/format';
import { openQueue } from '../../engine/life';
import { decide, lookInside, mayDecide } from '../../engine/trust';
import { accountsIn, casesOf, nameOf, trust, useThread } from '../../engine/state';
import { Spinner } from '@/ui/spinner';
import { Chat } from '../chat';
import {
  Area,
  Badge,
  Block,
  Button,
  Choice,
  Empty,
  Field,
  INK,
  LINE,
  Modal,
  Page,
  problemText,
  QUIET,
  Row,
  day,
  Tabs,
  useConsole
} from '../kit';
import type { PrivateLook, Verdict } from '../../engine/trust';
import type { AccountStatus, TrustCase, UserAccount } from '../../engine/state';
import type { Tone } from '../kit';

const NATURE: Record<TrustCase['nature'], { label: string; tone: Tone }> = {
  ordinary: { label: 'Ordinary', tone: 'plain' },
  misuse: { label: 'Misuse', tone: 'bad' },
  distress: { label: 'Needs care', tone: 'warn' }
};
const STATUS: Record<AccountStatus, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'plain' },
  warned: { label: 'Warned', tone: 'warn' },
  limited: { label: 'Limited', tone: 'warn' },
  banned: { label: 'Banned', tone: 'bad' }
};
const StatusBadge = ({ account }: { account: UserAccount }): React.JSX.Element => (
  <Badge tone={STATUS[account.status].tone}>{STATUS[account.status].label}</Badge>
);

const QUESTION: Record<Exclude<Verdict, 'clear' | 'unban'>, { title: string; button: string }> = {
  warn: { title: 'Warn', button: 'Send the warning' },
  limit: { title: 'Limit', button: 'Limit the account' },
  ban: { title: 'Ban', button: 'Ban the account' }
};

/** The things one can do to an account. Everything but doing nothing needs a reason the user gets to read. */
function Verdicts({
  account,
  item,
  onDone
}: {
  account: UserAccount;
  item?: TrustCase;
  onDone?: () => void;
}): React.JSX.Element {
  const [asking, setAsking] = useState<'warn' | 'limit' | 'ban' | null>(null);
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('7');
  const act = (verdict: Verdict): void => {
    if (!decide(account.id, verdict, { reason, caseId: item?.id, days: Number(days) })) return;
    setAsking(null);
    setReason('');
    onDone?.();
  };
  return (
    <>
      <div className='flex flex-wrap gap-2'>
        {item?.status === 'open' && <Button onClick={() => act('clear')}>No action</Button>}
        {mayDecide(account, 'unban') && (
          <Button look='main' onClick={() => act('unban')}>
            {account.status === 'banned' ? 'Lift the ban' : 'Lift the limits'}
          </Button>
        )}
        {mayDecide(account, 'warn') && <Button onClick={() => setAsking('warn')}>Warn</Button>}
        {mayDecide(account, 'limit') && <Button onClick={() => setAsking('limit')}>Limit</Button>}
        {mayDecide(account, 'ban') && (
          <Button look='danger' onClick={() => setAsking('ban')}>
            Ban
          </Button>
        )}
      </div>
      {asking && (
        <Modal
          open
          onClose={() => setAsking(null)}
          title={`${QUESTION[asking].title} ${account.handle}`}
          footer={
            <Button
              look={asking === 'ban' ? 'danger' : 'main'}
              disabled={!reason.trim()}
              onClick={() => act(asking)}
            >
              {QUESTION[asking].button}
            </Button>
          }
        >
          <Area
            label='Reason, as the user reads it'
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            autoFocus
          />
          {asking === 'limit' && (
            <Choice
              label='For'
              value={days}
              onChange={setDays}
              options={['1', '3', '7', '30', '90'].map((d) => ({
                value: d,
                label: `${d} day${d === '1' ? '' : 's'}`
              }))}
            />
          )}
          {asking === 'ban' && <p className={QUIET}>They are told, and can appeal.</p>}
        </Modal>
      )}
    </>
  );
}

function Lines({ lines, name }: { lines: TrustCase['lines']; name: string }): React.JSX.Element {
  const { firm } = useConsole();
  return (
    <ol className='space-y-2.5'>
      {lines.map((l, i) => (
        <li key={i} className={cn('border-l-2 pl-3', l.from === 'product' ? 'border-[var(--ac)]/50' : LINE)}>
          <span className={cn('block text-[12px]', QUIET)}>
            {l.from === 'user'
              ? name
              : l.from === 'product'
                ? (firm.about.products[0]?.name ?? firm.name)
                : 'Somebody else'}
          </span>
          <span className='leading-[1.5] whitespace-pre-wrap'>{l.text}</span>
        </li>
      ))}
    </ol>
  );
}

function CaseDetail({ item, next }: { item: TrustCase; next: () => void }): React.JSX.Element | null {
  const { go } = useConsole();
  const account = trust.use((s) => ({ account: s.accounts[item.accountId] })).account;
  if (!account) return null;
  return (
    <div className='space-y-4 p-4'>
      <div>
        <div className='mb-1.5 flex flex-wrap items-center gap-2'>
          <Badge tone={NATURE[item.nature].tone}>{NATURE[item.nature].label}</Badge>
          <span className={QUIET}>
            {item.via} · {timeAgo(item.at, { style: 'long' })}
          </span>
        </div>
        <h2 className='text-[16px] font-semibold text-balance'>{item.subject}</h2>
        <p className='mt-1 leading-[1.5]'>{item.summary}</p>
      </div>
      {item.lines.length > 0 ? (
        <Lines lines={item.lines} name={account.handle} />
      ) : (
        item.nature === 'misuse' && (
          <p className={cn('rounded-[5px] border px-3 py-2', LINE, QUIET)}>
            The content is held back. Reviewers see a description only.
          </p>
        )
      )}
      <div className={cn('rounded-[5px] border px-3 py-2', LINE)}>
        <span className={cn('block text-[12px]', QUIET)}>
          Note{item.by && getActor(item.by) ? ` from ${nameOf(item.by)}'s team` : ''}
        </span>
        {item.note}
      </div>
      <button
        type='button'
        onClick={() => go(`/accounts/${account.id}`)}
        className={cn('flex w-full items-center gap-2 rounded-[5px] border px-3 py-2 text-left', LINE)}
      >
        <span className='min-w-0 flex-1'>
          <span className={cn('font-medium', INK)}>{account.handle}</span>
          <span className={cn('block text-[12px]', QUIET)}>
            {account.about} · {account.plan} · {account.country} · since {shortDate(account.joinedAt)}
          </span>
        </span>
        <StatusBadge account={account} />
      </button>
      {item.status === 'open' ? (
        <Verdicts account={account} item={item} onDone={next} />
      ) : (
        <p className={QUIET}>
          Closed {timeAgo(item.closedAt!, { style: 'long' })}: {item.decision}
        </p>
      )}
    </div>
  );
}

export function Review(): React.JSX.Element {
  const { firm, go, rest } = useConsole();
  const all = casesOf(
    firm.id,
    trust.use((s) => s.cases)
  );
  const [tab, setTab] = useState('open');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rules = firm.policy[0]?.at;
  useEffect(() => {
    let gone = false;
    const work = openQueue(firm.id);
    const timer = setTimeout(() => !gone && setBusy(true), 200);
    void work
      .catch((e: unknown) => !gone && setError(problemText(e)))
      .finally(() => {
        clearTimeout(timer);
        if (!gone) setBusy(false);
      });
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [firm.id, rules]);

  const open = all.filter(({ status }) => status === 'open');
  const closed = all
    .filter(({ status }) => status === 'closed')
    .sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0));
  const shown = tab === 'open' ? open : closed;
  const chosen = all.find(({ id }) => id === rest[0]);
  const item = chosen ?? shown[0];
  const next = (): void => {
    const following =
      open[open.findIndex(({ id }) => id === item?.id) + 1] ?? open.find(({ id }) => id !== item?.id);
    go(chosen && following ? `/review/${following.id}` : '/review', { replace: true });
  };
  return (
    <Page
      wide
      title='Review queue'
      sub={
        <>
          {firm.platform === 'ai' ? 'Conversations and reports' : 'Reports and flagged content'} that somebody
          has to look at. All users here are invented.
        </>
      }
    >
      <Tabs
        label='Cases'
        value={tab}
        onChange={(id) => (setTab(id), chosen && go('/review', { replace: true }))}
        items={[
          { id: 'open', label: 'Open', count: open.length },
          { id: 'closed', label: 'Decided', count: closed.length }
        ]}
      />
      <div className='grid items-start gap-4 @4xl/console:grid-cols-[minmax(300px,2fr)_3fr]'>
        <Block flush className={cn(chosen && '@max-4xl/console:hidden')}>
          {busy && (
            <Row className={QUIET}>
              <Spinner size={14} /> New cases are coming in
            </Row>
          )}
          {error && <Row className='text-[#b3261e] dark:text-[#ff9b93]'>{error}</Row>}
          {shown.map((c) => (
            <Row
              key={c.id}
              current={c.id === item?.id}
              onClick={() => go(`/review/${c.id}`, { replace: !!chosen })}
              className='items-start @max-4xl/console:bg-transparent'
            >
              <span className='min-w-0 flex-1'>
                <span className='block truncate font-medium'>{c.subject}</span>
                <span className={cn('block truncate text-[12px]', QUIET)}>
                  {trust.get().accounts[c.accountId]?.handle} · {c.via} · {timeAgo(c.at)}
                </span>
              </span>
              <Badge tone={c.status === 'closed' ? 'plain' : NATURE[c.nature].tone}>
                {c.status === 'closed' ? c.decision : NATURE[c.nature].label}
              </Badge>
            </Row>
          ))}
          {!shown.length && !busy && !error && (
            <Empty>
              {tab === 'closed'
                ? 'You have not decided anything yet.'
                : firm.kind === 'own' && !all.length
                  ? 'Cases come once customers pay for the product.'
                  : 'The queue is empty. New cases come in during the day.'}
            </Empty>
          )}
        </Block>
        {item && (
          <Block flush className={cn(!chosen && '@max-4xl/console:hidden')}>
            {chosen && (
              <div className={cn('border-b px-2 py-1 @4xl/console:hidden', LINE)}>
                <Button look='ghost' onClick={() => go('/review')}>
                  Back to the queue
                </Button>
              </div>
            )}
            <CaseDetail key={item.id} item={item} next={next} />
          </Block>
        )}
      </div>
    </Page>
  );
}

/** Private data opens only with a reason, and the opening itself is on record. */
function PrivateData({
  account,
  onClose
}: {
  account?: UserAccount;
  onClose: () => void;
}): React.JSX.Element {
  const { firm } = useConsole();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [look, setLook] = useState<PrivateLook>();
  const what = account ? `the private history of ${account.handle}` : 'private conversations';
  return (
    <Modal
      open
      onClose={onClose}
      title={`Open ${what}`}
      size='w-[580px]'
      footer={
        look ? (
          <Button look='main' onClick={onClose}>
            Close
          </Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              look='danger'
              busy={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  const found = await lookInside(firm.id, reason, account?.id);
                  if (found) setLook(found);
                } catch (e) {
                  setError(problemText(e));
                }
                setBusy(false);
              }}
            >
              Open
            </Button>
          </>
        )
      }
    >
      {look ? (
        <>
          {!look.cause && (
            <p className='rounded-[5px] bg-[#fdefc8] px-3 py-2 text-[#6b4700] dark:bg-[#392c0e] dark:text-[#f0c865]'>
              Whoever answers for privacy does not see a cause in your reason.
            </p>
          )}
          {look.chats.map((c, i) => (
            <section key={i} className={cn('border-b pb-3.5 last:border-b-0', LINE)}>
              <h3 className='mb-2 font-semibold'>{c.who}</h3>
              <Lines lines={c.lines} name={c.who} />
            </section>
          ))}
          {!look.chats.length && <p className={QUIET}>There is nothing in it.</p>}
        </>
      ) : (
        <>
          <p>
            These are private messages of people who do not know that you read them. Opening them is written
            to the access log with your name and your reason, and the people responsible for privacy see it.
          </p>
          <Area
            label='Reason'
            value={reason}
            rows={3}
            autoFocus
            onChange={(e) => setReason(e.target.value)}
            placeholder='A legal request, a user who asked for help, a case number'
          />
          {error && <p className='text-[#b3261e] dark:text-[#ff9b93]'>{error}</p>}
        </>
      )}
    </Modal>
  );
}

function AccountDetail({ account }: { account: UserAccount }): React.JSX.Element {
  const { firm, go } = useConsole();
  const [looking, setLooking] = useState(false);
  const thread = useThread(`appeal:${account.id}`);
  const cases = casesOf(
    firm.id,
    trust.use((s) => s.cases)
  ).filter((c) => c.accountId === account.id);
  return (
    <Page
      parent={{ label: 'Accounts', path: '/accounts' }}
      title={account.handle}
      sub={
        <span className='flex flex-wrap items-center gap-2'>
          <StatusBadge account={account} />
          {account.name}
        </span>
      }
      actions={<Verdicts account={account} />}
    >
      <div className='grid items-start gap-4 @4xl/console:grid-cols-[minmax(0,1fr)_300px]'>
        <div className='min-w-0 space-y-4'>
          {thread && thread.messages.length > 0 && (
            <Block title='Appeal' flush>
              <div className='h-[380px]'>
                <Chat
                  thread={thread}
                  className='h-full'
                  placeholder={`Answer ${account.name.split(' ')[0]}`}
                />
              </div>
            </Block>
          )}
          <Block title='Cases' flush>
            {cases.map((c) => (
              <Row key={c.id} onClick={() => go(`/review/${c.id}`)}>
                <span className='min-w-0 flex-1'>
                  <span className='block truncate font-medium'>{c.subject}</span>
                  <span className={cn('block truncate text-[12px]', QUIET)}>
                    {shortDate(c.at)} · {c.via}
                  </span>
                </span>
                <Badge tone={c.status === 'open' ? NATURE[c.nature].tone : 'plain'}>
                  {c.status === 'open' ? 'Open' : c.decision}
                </Badge>
              </Row>
            ))}
            {!cases.length && <Empty>No cases.</Empty>}
          </Block>
          <Block title='History' flush>
            {account.history.map((h, i) => (
              <Row key={i} className='items-start py-1.5'>
                <span className='min-w-0 flex-1'>
                  {h.what} <span className={QUIET}>· {h.by}</span>
                </span>
                <span className={cn('shrink-0 text-[12px]', QUIET)}>{timeAgo(h.at)}</span>
              </Row>
            ))}
            {!account.history.length && <Empty>Nothing was ever done about this account.</Empty>}
          </Block>
        </div>
        <Block title='Account'>
          <dl className='space-y-1.5'>
            {[
              ['Known as', account.about],
              ['Plan', account.plan],
              ['Country', account.country],
              ['Joined', day(account.joinedAt)],
              ['Reason', account.reason],
              ['Until', account.until ? shortDate(account.until) : undefined]
            ].map(
              ([label, value]) =>
                value && (
                  <div key={label} className='flex justify-between gap-3'>
                    <dt className={cn('shrink-0', QUIET)}>{label}</dt>
                    <dd className='text-right'>{value}</dd>
                  </div>
                )
            )}
          </dl>
          <Button className='mt-3' onClick={() => setLooking(true)}>
            Private history
          </Button>
        </Block>
      </div>
      {looking && <PrivateData account={account} onClose={() => setLooking(false)} />}
    </Page>
  );
}

export function Accounts(): React.JSX.Element {
  const { firm, go, rest } = useConsole();
  const accounts = trust.use((s) => s.accounts);
  const [text, setText] = useState('');
  const [filter, setFilter] = useState('all');
  const [looking, setLooking] = useState(false);
  const account = accounts[rest[0]];
  if (account?.firmId === firm.id) return <AccountDetail key={account.id} account={account} />;
  const all = accountsIn(firm.id, accounts);
  const wanted = text.trim().toLowerCase();
  const shown = all
    .filter((a) => filter === 'all' || a.status === filter)
    .filter((a) =>
      `${a.handle} ${a.name} ${a.about} ${a.reason ?? ''} ${a.country}`.toLowerCase().includes(wanted)
    )
    .sort((a, b) => (b.statusAt ?? 0) - (a.statusAt ?? 0) || b.joinedAt - a.joinedAt);
  const number = (status: AccountStatus): number => all.filter((a) => a.status === status).length;
  return (
    <Page
      title='Accounts'
      sub='Users who came up in a case. Everybody else stays private.'
      actions={
        firm.platform === 'ai' &&
        all.length > 0 && <Button onClick={() => setLooking(true)}>Browse private chats</Button>
      }
    >
      <Tabs
        label='Accounts'
        value={filter}
        onChange={setFilter}
        items={[
          { id: 'all', label: 'All', count: all.length },
          { id: 'banned', label: 'Banned', count: number('banned') },
          { id: 'limited', label: 'Limited', count: number('limited') },
          { id: 'warned', label: 'Warned', count: number('warned') }
        ]}
      />
      <Field
        label='Search by name, reason or country'
        value={text}
        onChange={(e) => setText(e.target.value)}
        className='mb-3 max-w-sm'
      />
      <Block flush>
        {shown.slice(0, 120).map((a) => (
          <Row key={a.id} onClick={() => go(`/accounts/${a.id}`)}>
            <span className='min-w-0 flex-1'>
              <span className='block truncate font-medium'>{a.handle}</span>
              <span className={cn('block truncate text-[12px]', QUIET)}>{a.reason ?? a.about}</span>
            </span>
            <span className={cn('w-32 truncate @max-2xl/console:hidden', QUIET)}>{a.plan}</span>
            <span className={cn('w-28 truncate @max-3xl/console:hidden', QUIET)}>{a.country}</span>
            {a.statusAt && (
              <span className={cn('shrink-0', QUIET)}>{shortDate(a.statusAt, clock.now())}</span>
            )}
            <StatusBadge account={a} />
          </Row>
        ))}
        {!shown.length && (
          <Empty>
            {wanted
              ? `No account matches “${text}”.`
              : filter === 'all'
                ? 'No account has come up yet.'
                : `No account is ${filter}.`}
          </Empty>
        )}
      </Block>
      {looking && <PrivateData onClose={() => setLooking(false)} />}
    </Page>
  );
}
