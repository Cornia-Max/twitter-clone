import { useState } from 'react';
import cn from 'clsx';
import { Download, EllipsisVertical, Key } from 'lucide-react';
import { DAY, HOUR, useNow } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { BarChart } from '@/ui/charts';
import { compact, count, timeAgo } from '@/ui/format';
import { Menu } from '@/ui/menu';
import { PayWith } from '@/ui/pay-with';
import { freePath, PHONE } from '@/ui/phone-files';
import { SupportChat } from '../shared/chat';
import { buyCredits, feeFor, LEAST, MOST, SUPPORT } from './engine/credits';
import { fullName, useModels } from './engine/models';
import {
  changeKey,
  createKey,
  deleteKey,
  openrouter,
  SERVICE,
  useGenerations,
  useKeys,
  useLimitLeft,
  useWallet
} from './engine/state';
import {
  Button,
  Card,
  CopyButton,
  day,
  ErrorNote,
  Field,
  focus,
  Input,
  Modal,
  payLook,
  Select,
  spent,
  useTheme
} from './kit';
import { AccountPage } from './shell';
import type { PaySource } from '@/contracts/money';
import type { ApiKey, Generation } from './engine/state';
import type { Go } from './kit';

interface Props {
  path: string;
  go: Go;
}

/* -------------------------------------------------------- keys ----------------------------------------------------- */

function KeyDialog({
  edited,
  onClose,
  onMade
}: {
  edited?: ApiKey;
  onClose: () => void;
  onMade: (key: string) => void;
}): React.JSX.Element {
  const account = useAccount(SERVICE)!;
  const [name, setName] = useState(edited?.name ?? '');
  const [limit, setLimit] = useState(edited?.limitUsd === null || !edited ? '' : String(edited.limitUsd));
  const [reset, setReset] = useState<NonNullable<ApiKey['reset']> | ''>(edited?.reset ?? '');
  const amount = limit.trim() ? Number(limit) : null;
  const wrong = amount !== null && !(amount > 0 && amount < 1e6);
  return (
    <Modal
      title={edited ? 'Edit key' : 'Create a key'}
      onClose={onClose}
      action={edited ? 'Save' : 'Create'}
      disabled={!name.trim() || wrong}
      onAction={() => {
        const input = { name: name.trim(), limitUsd: amount, reset: amount === null ? null : reset || null };
        if (edited) {
          changeKey(edited.id, input);
          return onClose();
        }
        void createKey(account.id, input).then(onMade);
      }}
    >
      <Field label='Name'>
        {(id) => (
          <Input
            id={id}
            autoFocus
            maxLength={60}
            placeholder='e.g. "Chatbot Key"'
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      <Field
        label='Credit limit (optional)'
        error={wrong ? 'Enter an amount above 0.' : null}
        hint='In US dollars. Leave it blank for unlimited.'
      >
        {(id) => (
          <Input
            id={id}
            inputMode='decimal'
            placeholder='Leave blank for unlimited'
            value={limit}
            invalid={wrong}
            onChange={(e) => setLimit(e.target.value.replace(/[^\d.]/g, ''))}
          />
        )}
      </Field>
      {amount !== null && (
        <Field label='Reset limit every'>
          {(id) => (
            <Select id={id} value={reset} onChange={(e) => setReset(e.target.value as typeof reset)}>
              <option value=''>Never</option>
              <option value='daily'>Day</option>
              <option value='weekly'>Week</option>
              <option value='monthly'>Month</option>
            </Select>
          )}
        </Field>
      )}
    </Modal>
  );
}

function KeyRow({
  record,
  onEdit,
  onDelete
}: {
  record: ApiKey;
  onEdit: () => void;
  onDelete: () => void;
}): React.JSX.Element {
  const theme = useTheme();
  const left = useLimitLeft(record);
  return (
    <li className='flex items-center gap-4 border-b border-(--line) px-4 py-3 last:border-0'>
      <span className='min-w-0 flex-1'>
        <span className='flex items-center gap-2 font-medium'>
          <span className='truncate'>{record.name}</span>
          {record.disabled && (
            <span className='rounded bg-(--hover) px-1.5 text-xs font-normal text-(--soft)'>Disabled</span>
          )}
        </span>
        <span className='block truncate font-(family-name:--mono) text-xs text-(--soft)'>{record.label}</span>
      </span>
      <span className='hidden w-28 text-(--soft) @2xl:block'>
        {record.lastUsedAt ? timeAgo(record.lastUsedAt, { style: 'long' }) : 'Never used'}
      </span>
      <span className='w-24 text-right tabular-nums'>
        {spent(record.usedUsd)}
        <span className='block text-xs text-(--muted)'>
          {left === null ? 'unlimited' : `${spent(left)} left`}
        </span>
      </span>
      <Menu
        label={`Options for ${record.name}`}
        align='end'
        className={cn(theme, 'min-w-36 rounded-lg border border-(--line) bg-(--page) p-1 text-sm shadow-xl')}
        itemClassName='rounded-md px-3 py-2 focus:bg-(--hover)'
        items={[
          { label: 'Edit', onSelect: onEdit },
          {
            label: record.disabled ? 'Enable' : 'Disable',
            onSelect: () => changeKey(record.id, { disabled: !record.disabled })
          },
          { label: 'Delete', onSelect: onDelete }
        ]}
        trigger={
          <button
            type='button'
            aria-label={`Options for ${record.name}`}
            className={cn(focus, 'rounded-md p-1.5 hover:bg-(--hover)')}
          >
            <EllipsisVertical size={16} />
          </button>
        }
      />
    </li>
  );
}

export function KeysPage({ path, go }: Props): React.JSX.Element {
  const keys = useKeys();
  const [editing, setEditing] = useState<ApiKey | 'new' | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ApiKey | null>(null);
  return (
    <AccountPage
      path={path}
      go={go}
      title='API Keys'
      text='Create a key to call every model with one API.'
      side={
        <Button look='primary' className='h-9' onClick={() => setEditing('new')}>
          Create API key
        </Button>
      }
    >
      <Card>
        {keys.length ? (
          <ul>
            {keys.map((k) => (
              <KeyRow key={k.id} record={k} onEdit={() => setEditing(k)} onDelete={() => setDeleting(k)} />
            ))}
          </ul>
        ) : (
          <div className='px-5 py-14 text-center'>
            <Key size={26} strokeWidth={1.5} className='mx-auto text-(--muted)' />
            <p className='mt-3 font-medium'>No API keys yet</p>
          </div>
        )}
      </Card>
      {editing && (
        <KeyDialog
          edited={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onMade={(key) => {
            setEditing(null);
            setMade(key);
          }}
        />
      )}
      {made && (
        <Modal title='Your new key' onClose={() => setMade(null)} closeLabel='Done'>
          <span className='flex items-center gap-2'>
            <code className='min-w-0 flex-1 rounded-md bg-(--hover) px-3 py-2 font-(family-name:--mono) text-xs break-all'>
              {made}
            </code>
            <CopyButton text={made} label='Copy key' />
          </span>
          <p className='text-(--soft)'>
            Please copy it now and write it down somewhere safe.{' '}
            <b className='text-(--ink)'>You will not be able to see it again.</b>
          </p>
        </Modal>
      )}
      {deleting && (
        <Modal
          title='Delete key'
          danger
          action='Delete'
          onClose={() => setDeleting(null)}
          onAction={() => {
            deleteKey(deleting.id);
            setDeleting(null);
            toast('Key deleted');
          }}
        >
          Programs that use “{deleting.name}” stop working at once.
        </Modal>
      )}
    </AccountPage>
  );
}

/* ------------------------------------------------------- credits --------------------------------------------------- */

function BuyDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [amount, setAmount] = useState('10');
  const [error, setError] = useState<string | null>(null);
  const credits = Number(amount);
  const fits = credits >= LEAST && credits <= MOST;
  const fee = fits ? feeFor(credits) : 0;
  const total = Math.round(credits * 100) + fee;
  return (
    <Modal
      title='Purchase credits'
      onClose={onClose}
      action={fits ? `Purchase for ${usd(total)}` : 'Purchase'}
      disabled={!fits || !source}
      onAction={() => {
        if (!source) return;
        const problem = buyCredits(credits, source);
        setError(problem);
        if (problem) return;
        toast(`${usd(Math.round(credits * 100))} in credits added`);
        onClose();
      }}
    >
      <Field label='Amount' error={amount && !fits ? `Between $${LEAST} and $${count(MOST)}.` : null}>
        {(id) => (
          <Input
            id={id}
            inputMode='decimal'
            value={amount}
            invalid={!!amount && !fits}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
          />
        )}
      </Field>
      <div className='flex flex-wrap gap-2'>
        {[5, 10, 25, 50, 100].map((n) => (
          <Button
            key={n}
            aria-pressed={credits === n}
            className='aria-pressed:border-(--violet)'
            onClick={() => setAmount(String(n))}
          >
            ${n}
          </Button>
        ))}
      </div>
      <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
      {fits && (
        <dl className='grid grid-cols-2 gap-y-1 border-t border-(--line) pt-3 [&>dd]:text-right [&>dd]:tabular-nums'>
          <dt className='text-(--soft)'>Credits</dt>
          <dd>{usd(Math.round(credits * 100))}</dd>
          <dt className='text-(--soft)'>Service fee</dt>
          <dd>{usd(fee)}</dd>
          <dt className='font-medium'>Total</dt>
          <dd className='font-medium'>{usd(total)}</dd>
        </dl>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </Modal>
  );
}

export function CreditsPage({ path, go }: Props): React.JSX.Element {
  const account = useAccount(SERVICE);
  const { bought, used, left } = useWallet();
  const purchases = openrouter.use((s) => s.purchases.filter((p) => p.owner === account?.id));
  const [buying, setBuying] = useState(false);
  return (
    <AccountPage path={path} go={go} title='Credits'>
      <Card className='p-6'>
        <p className='text-(--soft)'>Balance</p>
        <p className='mt-1 font-(family-name:--head) text-4xl font-bold tabular-nums'>
          ${left.toFixed(left && left < 1 ? 4 : 2)}
        </p>
        <p className='mt-2 text-(--soft)'>
          {usd(Math.round(bought * 100))} bought, {spent(used)} used
        </p>
        <Button look='primary' className='mt-5 h-9' onClick={() => setBuying(true)}>
          Add credits
        </Button>
      </Card>
      <Card>
        <h2 className='border-b border-(--line) px-4 py-3 font-medium'>Recent transactions</h2>
        <ul>
          {purchases.map((p) => (
            <li
              key={p.txnId}
              className='flex justify-between border-b border-(--line) px-4 py-3 last:border-0'
            >
              <span className='text-(--soft)'>{day(p.at)}</span>
              <span className='tabular-nums'>{usd(Math.round(p.usd * 100))}</span>
            </li>
          ))}
          {!purchases.length && <li className='px-4 py-8 text-center text-(--muted)'>No transactions yet</li>}
        </ul>
      </Card>
      <p className='text-xs text-(--muted)'>
        Unused credits can be refunded within 24 hours through support. The service fee cannot.
      </p>
      {buying && <BuyDialog onClose={() => setBuying(false)} />}
    </AccountPage>
  );
}

/* ------------------------------------------------------- activity -------------------------------------------------- */

const RANGES = {
  day: { label: '1 Day', ms: DAY, step: HOUR, unit: 'Avg hour', past: 'Past day' },
  week: { label: '1 Week', ms: 7 * DAY, step: DAY, unit: 'Avg day', past: 'Past week' },
  month: { label: '1 Month', ms: 30 * DAY, step: DAY, unit: 'Avg day', past: 'Past month' }
} as const;
const COLOURS = ['#00c49a', '#0088fe', '#ffbb28', '#ff6b4a', '#a78bfa', '#94a3b8'];

export function ActivityPage({ path, go }: Props): React.JSX.Element {
  const theme = useTheme();
  const now = useNow(60_000);
  const all = useGenerations();
  const keys = useKeys();
  const { data: models = [] } = useModels();
  const [range, setRange] = useState<keyof typeof RANGES>('week');
  const [by, setBy] = useState<'model' | 'key'>('model');
  const { ms, step, unit, past } = RANGES[range];
  const slots = Math.round(ms / step);
  // Whole hours, or whole days of the player's own calendar, up to the one that is running.
  const end = step === DAY ? new Date(now).setHours(24, 0, 0, 0) : Math.ceil(now / step) * step;
  const list = all.filter((g) => g.at >= end - ms);
  const nameOf = (g: Generation): string =>
    by === 'key'
      ? g.keyId
        ? (keys.find((k) => k.id === g.keyId)?.name ?? 'Deleted key')
        : 'Chat'
      : (models.find((m) => m.id === g.modelId)?.name ?? g.modelId);
  const sums = new Map<string, number>();
  for (const g of list) sums.set(nameOf(g), (sums.get(nameOf(g)) ?? 0) + 1);
  const ranked = [...sums].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const top = ranked.slice(0, 5);
  const label = (at: number): string =>
    range === 'day'
      ? new Date(at).toLocaleTimeString('en-US', { hour: 'numeric' })
      : new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const chart = (
    title: string,
    value: (g: Generation) => number,
    format: (n: number) => string
  ): React.JSX.Element => {
    const total = list.reduce((sum, g) => sum + value(g), 0);
    return (
      <Card className='p-4'>
        <h2 className='text-(--soft)'>{title}</h2>
        <BarChart
          label={title}
          stacked
          height={170}
          legend={false}
          showValues={false}
          formatY={format}
          empty='No activity yet'
          series={(total ? [...top, ...(ranked.length > 5 ? ['Others'] : [])] : []).map((name, i) => ({
            name,
            color: COLOURS[i],
            points: Array.from({ length: slots }, (_, slot) => {
              const from = end - (slots - slot) * step;
              const inside = list.filter(
                (g) =>
                  g.at >= from &&
                  g.at < from + step &&
                  (name === 'Others' ? !top.includes(nameOf(g)) : nameOf(g) === name)
              );
              return { x: label(from), y: inside.reduce((sum, g) => sum + value(g), 0) };
            })
          }))}
        />
        <p className='mt-3 flex flex-wrap justify-around gap-x-3 text-(--soft)'>
          <span>
            {unit} <b className='ml-1 font-semibold text-(--ink)'>{format(total / slots)}</b>
          </span>
          <span>
            {past} <b className='ml-1 font-semibold text-(--ink)'>{format(total)}</b>
          </span>
        </p>
      </Card>
    );
  };
  const save = async (): Promise<void> => {
    const cell = (value: string | number): string =>
      /[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value);
    const rows = [
      [
        'generation_id',
        'created_at',
        'model',
        'provider',
        'api_key',
        'app',
        'tokens_prompt',
        'tokens_completion',
        'cost_usd'
      ],
      ...list.map((g) => [
        g.id,
        new Date(g.at).toISOString(),
        g.modelId,
        g.provider,
        g.keyId ? (keys.find((k) => k.id === g.keyId)?.name ?? '') : 'Chat',
        g.app ?? '',
        g.tokensIn,
        g.tokensOut,
        g.costUsd
      ])
    ];
    const target = await freePath(PHONE, '/Download/openrouter_activity.csv');
    await vfs.write(PHONE, target, rows.map((row) => row.map(cell).join(',')).join('\n'));
    toast(`Saved to Downloads as ${target.split('/').at(-1)}`);
  };
  return (
    <AccountPage
      path={path}
      go={go}
      title='Activity'
      text='Your usage across models on OpenRouter.'
      side={
        <span className='flex flex-wrap gap-2'>
          <Select
            aria-label='Time range'
            className='w-auto!'
            value={range}
            onChange={(e) => setRange(e.target.value as keyof typeof RANGES)}
          >
            {Object.entries(RANGES).map(([id, r]) => (
              <option key={id} value={id}>
                {r.label}
              </option>
            ))}
          </Select>
          <Select
            aria-label='Group by'
            className='w-auto!'
            value={by}
            onChange={(e) => setBy(e.target.value as typeof by)}
          >
            <option value='model'>By model</option>
            <option value='key'>By key</option>
          </Select>
          <Button className='h-9' disabled={!list.length} onClick={() => void save()}>
            <Download size={15} /> CSV
          </Button>
        </span>
      }
    >
      <div className='grid gap-4 @5xl:grid-cols-3'>
        {chart('Spend', (g) => g.costUsd, spent)}
        {chart('Tokens', (g) => g.tokensIn + g.tokensOut, compact)}
        {chart('Requests', () => 1, compact)}
      </div>
      <Card className={cn(theme, 'overflow-x-auto bg-(--card)!')}>
        <table className='w-full min-w-[640px] text-[13px]'>
          <thead>
            <tr className='border-b border-(--line) text-left text-(--soft) [&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium'>
              <th>Time</th>
              <th>Model</th>
              <th>App</th>
              <th className='text-right'>Tokens</th>
              <th className='text-right'>Cost</th>
              <th>Finish</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 50).map((g) => {
              const model = models.find((m) => m.id === g.modelId);
              return (
                <tr key={g.id} className='border-b border-(--line) last:border-0 [&>td]:px-4 [&>td]:py-2'>
                  <td className='whitespace-nowrap text-(--soft)'>
                    {new Date(g.at).toLocaleString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit'
                    })}
                  </td>
                  <td>
                    <button
                      type='button'
                      className={cn(focus, 'text-left hover:underline')}
                      onClick={() => go(`/${g.modelId}`)}
                    >
                      {model ? fullName(model) : g.modelId}
                    </button>
                  </td>
                  <td>{g.app ?? (g.keyId ? 'Unknown' : 'OpenRouter: Chat')}</td>
                  <td className='text-right whitespace-nowrap tabular-nums'>
                    {count(g.tokensIn)} → {count(g.tokensOut)}
                  </td>
                  <td className='text-right tabular-nums'>{spent(g.costUsd)}</td>
                  <td className='text-(--soft)'>{g.finish}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!list.length && <p className='py-10 text-center text-(--muted)'>No requests in this time</p>}
      </Card>
    </AccountPage>
  );
}

export function SupportPage({ path, go }: Props): React.JSX.Element {
  return (
    <AccountPage path={path} go={go} title='Support' text='A small team answers, usually within a day.'>
      <SupportChat
        desk={SUPPORT}
        className='h-[500px] rounded-lg border border-(--line) bg-(--card)'
        empty='What can we help with?'
        placeholder='Write a message'
        look={{
          mine: 'bg-(--primary) text-(--primary-ink)',
          theirs: 'bg-(--hover)',
          field: 'rounded-md border border-(--line) bg-(--page) focus:border-(--violet)',
          send: 'rounded-md bg-(--primary) text-(--primary-ink)',
          note: 'text-(--muted)'
        }}
      />
    </AccountPage>
  );
}
