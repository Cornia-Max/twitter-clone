import { useState } from 'react';
import {
  Activity,
  Archive,
  Banknote,
  BookOpen,
  FastForward,
  KeyRound,
  RefreshCw,
  Trash2
} from 'lucide-react';
import { brainState, usage } from '@/brain';
import { MINUTE, useRealNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { replyTimeInWords, useMessagesOnTheWay, useReplyTime } from '@/world/pace';
import { inDollars } from '@/world/capital';
import { secrets, settings } from '@/world/settings';
import { BarChart } from '@/ui/charts';
import { BrandLogo } from '@/ui/brand-logo';
import { plural } from '@/ui/format';
import { connectAndTest, explain, maskKey, removeKey } from '../../engine/connect';
import {
  ambientCallUsd,
  breakdown,
  BUDGETS,
  budgetInWords,
  dayKey,
  hourlyUsd,
  lastDays,
  money,
  monthUsd,
  nearestBudget,
  priceLine
} from '../../engine/spend';
import { Button, MaterialDialog, RangeSlider, TextField } from '../../shared/controls';
import { KeyField, RealLink, TroubleNote, useConnect } from '../../shared/key-form';
import { Cell, Group, Line, Meter, Page, RadioRow, Row, SwitchRow } from '../kit';
import { useCash } from './cash';
import { BrainError } from '@/brain';
import type { Activity as Level } from '@/world/settings';
import type { Trouble } from '../../engine/connect';

/* -------------------------------------------------------- key ------------------------------------------------------ */

function KeySection(): React.JSX.Element {
  const key = secrets.use((s) => s.anthropicKey);
  const model = settings.use((s) => s.model?.name);
  const problem = brainState.use((s) => ({ problem: s.problem })).problem;
  const connect = useConnect();
  const [replacing, setReplacing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [checking, setChecking] = useState(false);

  const check = async (): Promise<void> => {
    setChecking(true);
    try {
      const found = await connectAndTest(key);
      toast(`Connected. Using ${found.name}`);
    } catch (error) {
      const trouble: Trouble =
        error instanceof BrainError
          ? explain(error.problem, error.message)
          : { title: 'That did not work', text: String(error) };
      brainState.set(
        (s) =>
          void (s.problem = {
            kind: error instanceof BrainError ? error.problem : 'network',
            message: trouble.text,
            at: Date.now()
          })
      );
    } finally {
      setChecking(false);
    }
  };

  if (!key || replacing)
    return (
      <Group title={replacing ? 'Replace key' : 'Connect Claude'}>
        <Cell className='[--field-bg:var(--m-card)]'>
          <form
            noValidate
            className='flex flex-col gap-5 py-1'
            onSubmit={async (event) => {
              event.preventDefault();
              if (connect.busy) return;
              if (await connect.submit()) {
                setReplacing(false);
                toast('Claude is connected');
              }
            }}
          >
            {!replacing && (
              <p className='text-[14px] leading-5 text-(--m-sub)'>
                Claude plays everyone in this world with your own API key. Without one you see real posts,
                news and prices, but nobody answers.
              </p>
            )}
            <KeyField connect={connect} />
            <div className='flex justify-end gap-2'>
              {replacing && (
                <Button look='text' size='s' disabled={connect.busy} onClick={() => setReplacing(false)}>
                  Cancel
                </Button>
              )}
              <Button type='submit' size='s' busy={connect.busy}>
                {connect.busy ? 'Checking' : 'Connect'}
              </Button>
            </div>
          </form>
        </Cell>
      </Group>
    );
  return (
    <>
      {problem && <TroubleNote trouble={explain(problem.kind, problem.message)} />}
      <Group title='Claude API key'>
        <Row
          icon={<BrandLogo brand='claude' size={40} variant='tile' className='rounded-full!' />}
          title={model ?? 'Claude'}
          detail={
            <>
              <span className='font-mono text-[13px]'>{maskKey(key)}</span>
              {problem ? ' · Not working' : ' · Connected'}
            </>
          }
        />
        <Row
          icon={<Line>{<RefreshCw className={checking ? 'animate-spin' : ''} />}</Line>}
          title='Check again'
          detail='Looks for new models and tests the key'
          disabled={checking}
          onClick={() => void check()}
        />
        <Row icon={<Line>{<KeyRound />}</Line>} title='Replace key' onClick={() => setReplacing(true)} />
        <Row icon={<Line>{<Trash2 />}</Line>} title='Remove key' danger onClick={() => setRemoving(true)} />
      </Group>
      <MaterialDialog
        open={removing}
        onClose={() => setRemoving(false)}
        title='Remove your key?'
        actions={
          <>
            <Button look='text' size='s' onClick={() => setRemoving(false)}>
              Cancel
            </Button>
            <Button
              size='s'
              data-autofocus
              onClick={() => {
                removeKey();
                setRemoving(false);
              }}
            >
              Remove
            </Button>
          </>
        }
      >
        Everyone in the world falls silent until you add a key again. Your world, money and messages stay. To
        disable the key everywhere, delete it in the{' '}
        <RealLink href='https://platform.claude.com/settings/keys'>Claude Console</RealLink>.
      </MaterialDialog>
    </>
  );
}

/* ------------------------------------------------------- model ----------------------------------------------------- */

function ModelSection(): React.JSX.Element | null {
  const { automatic, models, current } = settings.use((s) => ({
    automatic: s.autoCheapest,
    models: s.availableModels,
    current: s.model?.id
  }));
  if (!models.length) return null;
  return (
    <Group
      title='Model'
      note={
        automatic
          ? undefined
          : 'Larger models write better and cost far more. The daily budget still applies.'
      }
    >
      <SwitchRow
        title='Always use the cheapest'
        detail={automatic ? `${models[0].name}. ${priceLine(models[0].price)}.` : 'Choose a model yourself'}
        on={automatic}
        onChange={(on) =>
          settings.set((s) => {
            s.autoCheapest = on;
            if (on) s.model = s.availableModels[0];
          })
        }
      />
      {!automatic && (
        <div role='radiogroup' aria-label='Model' className='contents'>
          {models.map((model) => (
            <RadioRow
              key={model.id}
              title={model.name}
              detail={priceLine(model.price)}
              on={model.id === current}
              onSelect={() => settings.set((s) => void (s.model = model))}
            />
          ))}
        </div>
      )}
    </Group>
  );
}

/* ------------------------------------------------------ budget ----------------------------------------------------- */

function BudgetSection(): React.JSX.Element {
  const now = useRealNow(MINUTE);
  const { budget, price } = settings.use((s) => ({ budget: s.dailyBudgetUsd, price: s.model?.price }));
  const paidSearch = settings.use((s) => s.allowWebSearch);
  const days = usage.use((s) => s.days);
  const today = days[dayKey(now)]?.usd ?? 0;
  const over = today >= budget;
  return (
    <Group title='Daily budget'>
      <Cell>
        <div className='flex items-baseline justify-between gap-4'>
          <p className='text-[32px] leading-10 tabular-nums'>{money(budget)}</p>
          <p className='text-[14px] text-(--m-sub)'>a day, then the world goes quiet</p>
        </div>
        <div className='mt-3'>
          <RangeSlider
            label='Daily budget'
            valueText={`${money(budget)} a day`}
            value={nearestBudget(budget)}
            min={0}
            max={BUDGETS.length - 1}
            stops={BUDGETS.length}
            onChange={(i) => settings.set((s) => void (s.dailyBudgetUsd = BUDGETS[i]))}
          />
        </div>
        {price && <p className='mt-3 text-[14px] leading-5 text-(--m-sub)'>{budgetInWords(budget, price)}</p>}
      </Cell>
      <Cell>
        <div className='mb-3 flex justify-between text-[15px]'>
          <span>Spent today</span>
          <span className='tabular-nums'>
            {money(today)} of {money(budget)}
          </span>
        </div>
        <Meter share={budget ? today / budget : 1} label='Spent today' over={over} />
        {over && (
          <p className='mt-3 text-[14px] leading-5 text-(--m-error)'>
            Used up. The world continues at midnight, or when you raise the budget.
          </p>
        )}
      </Cell>
      <SwitchRow
        title='Paid web search'
        detail='When the free search finds nothing: for lawyers, reporters and other experts, and in Chrome. About 1 cent each time'
        on={paidSearch}
        onChange={(on) => settings.set((s) => void (s.allowWebSearch = on))}
      />
    </Group>
  );
}

function SpendingSection(): React.JSX.Element {
  const now = useRealNow(MINUTE);
  const days = usage.use((s) => s.days);
  const recent = lastDays(days, 30, now);
  const parts = breakdown(recent.map(({ at }) => days[dayKey(at)]).filter(Boolean));
  const total = recent.reduce((sum, day) => sum + day.usd, 0);
  const most = parts[0]?.usd ?? 0;
  const short = (x: string | number): string =>
    new Date(Number(x)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return (
    <Group
      title='Spending'
      note='Counted in this browser from Anthropic’s prices. Your bill in the Claude Console is what counts.'
    >
      <Cell>
        <div className='flex gap-8'>
          <div>
            <p className='text-[13px] text-(--m-sub)'>This month</p>
            <p className='text-[24px] leading-8 tabular-nums'>{money(monthUsd(days, now))}</p>
          </div>
          <div>
            <p className='text-[13px] text-(--m-sub)'>Last 30 days</p>
            <p className='text-[24px] leading-8 tabular-nums'>{money(total)}</p>
          </div>
        </div>
        {total > 0 && (
          <BarChart
            className='mt-4 [--chart-surface:var(--m-card)]'
            height={150}
            label='Spending per day in the last 30 days'
            color='var(--m-accent)'
            xType='time'
            showValues={false}
            series={[{ name: 'Spent', points: recent.map((day) => ({ x: day.at, y: day.usd })) }]}
            formatX={short}
            formatY={money}
          />
        )}
      </Cell>
      {parts.length > 0 ? (
        <Cell>
          <h3 className='mb-3 text-[15px]'>What it went to</h3>
          <ul className='flex flex-col gap-3.5'>
            {parts.slice(0, 8).map(({ label, usd, calls }) => (
              <li key={label}>
                <div className='flex justify-between gap-4 text-[14px]'>
                  <span className='min-w-0 truncate'>{label}</span>
                  <span className='shrink-0 text-(--m-sub) tabular-nums'>
                    {calls.toLocaleString('en-US')} {calls === 1 ? 'call' : 'calls'} · {money(usd)}
                  </span>
                </div>
                <div
                  aria-hidden
                  className='mt-1.5 h-1.5 min-w-1.5 rounded-full bg-(--m-accent)'
                  style={{ width: `${(usd / most) * 100}%` }}
                />
              </li>
            ))}
          </ul>
        </Cell>
      ) : (
        <Cell className='text-[14px] text-(--m-sub)'>Nothing spent yet.</Cell>
      )}
    </Group>
  );
}

/* ----------------------------------------------------- behaviour --------------------------------------------------- */

const LEVELS: { id: Level; title: string; detail: string }[] = [
  { id: 'calm', title: 'Calm', detail: 'New posts now and then' },
  { id: 'normal', title: 'Normal', detail: 'Something new every few minutes' },
  { id: 'busy', title: 'Busy', detail: 'The timeline hardly stands still' }
];

function LifeSection(): React.JSX.Element {
  const { level, price } = settings.use((s) => ({ level: s.activity, price: s.model?.price }));
  const replyTime = useReplyTime();
  const onTheWay = useMessagesOnTheWay();
  const days = usage.use((s) => s.days);
  const perCall = price ? ambientCallUsd(days, price) : null;
  return (
    <>
      <Group
        title='How lively is the world?'
        note='Estimates for an hour with X open while you only watch. What you set in motion yourself, and people answering you, comes on top.'
        role='radiogroup'
        label='Activity level'
      >
        {LEVELS.map(({ id, title, detail }) => (
          <RadioRow
            key={id}
            title={title}
            detail={detail}
            end={perCall ? `about ${money(hourlyUsd(id, perCall))}/h` : undefined}
            on={level === id}
            onSelect={() => settings.set((s) => void (s.activity = id))}
          />
        ))}
      </Group>
      <Group title='Answers'>
        <Row
          to='/time'
          icon={<Line>{<FastForward />}</Line>}
          title='How fast others reply'
          detail={
            onTheWay
              ? `${replyTimeInWords(replyTime)} · ${plural(onTheWay, 'message')} on the way`
              : replyTimeInWords(replyTime)
          }
        />
      </Group>
      <Group title='Outside world'>
        <TokenRow />
      </Group>
    </>
  );
}

function TokenRow(): React.JSX.Element {
  const saved = secrets.use((s) => Boolean(s.xBearerToken));
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const close = (): void => {
    setOpen(false);
    setToken('');
    setError(null);
  };
  const save = (): void => {
    const value = token.trim().replace(/^Bearer\s+/i, '');
    if (value.length < 40 || /\s/.test(value))
      return setError('That is not a bearer token. It is one long line of letters, digits and %.');
    secrets.set((s) => void (s.xBearerToken = value));
    toast('X API token saved');
    close();
  };
  return (
    <>
      <Row
        icon={<BrandLogo brand='x' size={24} mono />}
        title='X API token'
        detail={
          saved ? 'Saved. Search on X shows real posts too.' : 'Optional. Adds real posts to the search on X.'
        }
        onClick={() => setOpen(true)}
      />
      <MaterialDialog
        open={open}
        onClose={close}
        title='X API token'
        actions={
          <>
            {saved && (
              <Button
                look='text'
                size='s'
                className='mr-auto text-(--m-error)!'
                onClick={() => {
                  secrets.set((s) => void (s.xBearerToken = ''));
                  close();
                }}
              >
                Remove
              </Button>
            )}
            <Button look='text' size='s' onClick={close}>
              Cancel
            </Button>
            <Button size='s' onClick={save}>
              Save
            </Button>
          </>
        }
      >
        <p>
          Real profiles and posts are shown without it. Searching X only works with a token from your own
          developer account, and X may charge you for it.
        </p>
        <p className='mt-3'>
          X does not answer browsers directly, so unlike your Claude key this token passes through the server
          of this app on its way to X. It is not stored there.
        </p>
        <form
          noValidate
          className='mt-5'
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <TextField
            label={saved ? 'New bearer token' : 'Bearer token'}
            type='password'
            autoComplete='off'
            data-1p-ignore
            data-lpignore='true'
            spellCheck={false}
            value={token}
            error={error}
            onChange={(event) => {
              setToken(event.target.value);
              setError(null);
            }}
          />
        </form>
        <p className='mt-4'>
          <RealLink href='https://console.x.com'>X developer console</RealLink>
        </p>
      </MaterialDialog>
    </>
  );
}

export function ClaudePage(): React.JSX.Element {
  const connected = secrets.use((s) => Boolean(s.anthropicKey));
  const cash = useCash();
  return (
    <Page title='Claude & world'>
      <KeySection />
      <Group title='Your money'>
        <Row
          to='/cash'
          icon={<Line>{<Banknote />}</Line>}
          title='Cash'
          detail={`${inDollars(cash)} in your accounts. Bring it up to $140,000,000 or any amount`}
        />
      </Group>
      {connected && <ModelSection />}
      <BudgetSection />
      <SpendingSection />
      <LifeSection />
      <Group>
        <Row
          to='/activity'
          icon={<Line>{<Activity />}</Line>}
          title='What the world is doing'
          detail='Its pace, recent calls and problems'
        />
        <Row
          to='/memory'
          icon={<Line>{<BookOpen />}</Line>}
          title='Memory of the world'
          detail='What has happened, as people will remember it'
        />
        <Row
          to='/data'
          icon={<Line>{<Archive />}</Line>}
          title='Backup & erase'
          detail='Export, import, start over'
        />
      </Group>
    </Page>
  );
}
