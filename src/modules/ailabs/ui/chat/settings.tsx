import { useState } from 'react';
import cn from 'clsx';
import { CircleUserRound, CreditCard, Settings2, SlidersHorizontal, X } from 'lucide-react';
import { toast } from '@/os/api';
import { signOut, updateAccount } from '@/world/accounts';
import { usd } from '@/world/money';
import { describeSource } from '@/ui/payment-sources';
import { STYLES } from '../../engine/chat/persona';
import { editDesk, setPrefs } from '../../engine/chat/store';
import { AddedSwitches } from './added';
import { useApp } from './app';
import { AppDialog, FIELD, IconButton, Main, Outline, Switch } from './kit';
import { useInvoices, usePlan, whenFree } from './money';
import { CancelPlan } from './plans';
import type { ReactNode } from 'react';
import type { SettingsTab } from './app';
import type { Prefs } from '../../engine/chat/store';

const Row = ({
  title,
  text,
  children
}: {
  title: string;
  text?: ReactNode;
  children?: ReactNode;
}): React.JSX.Element => (
  <div className='flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-(--line) py-4 last:border-0'>
    <div className='min-w-0 flex-1 basis-52'>
      <p className='text-[14px] font-medium'>{title}</p>
      {text && <p className='mt-0.5 text-[13px] leading-5 text-(--soft)'>{text}</p>}
    </div>
    {children}
  </div>
);

function Choice<T extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}): React.JSX.Element {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
      className={cn(FIELD, 'h-9 w-auto! py-0! pr-8 text-[14px]!')}
    >
      {options.map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}

function General(): React.JSX.Element {
  const { product, desk } = useApp();
  const { prefs, key } = desk;
  const [nickname, setNickname] = useState(prefs.nickname);
  const [about, setAbout] = useState(prefs.about);
  const changed = nickname !== prefs.nickname || about !== prefs.about;
  return (
    <>
      <Row title='Appearance'>
        <Choice<Prefs['theme']>
          label='Appearance'
          value={prefs.theme}
          options={[
            ['system', 'System'],
            ['light', 'Light'],
            ['dark', 'Dark']
          ]}
          onChange={(theme) => setPrefs(key, { theme })}
        />
      </Row>
      <form
        className='grid gap-3 border-b border-(--line) py-4'
        onSubmit={(event) => {
          event.preventDefault();
          setPrefs(key, { nickname: nickname.trim().slice(0, 60), about: about.trim().slice(0, 4000) });
          toast('Saved');
        }}
      >
        <label className='grid gap-1.5 font-medium'>
          What should {product.name} call you?
          <input
            value={nickname}
            maxLength={60}
            onChange={(event) => setNickname(event.target.value)}
            className={cn(FIELD, 'font-normal')}
          />
        </label>
        <label className='grid gap-1.5 font-medium'>
          {product.id === 'claude' ? 'Instructions for Claude' : 'Custom instructions'}
          <span className='text-[13px] leading-5 font-normal text-(--soft)'>
            {product.name} keeps these in mind in every chat.
          </span>
          <textarea
            rows={4}
            maxLength={4000}
            value={about}
            placeholder='e.g. I mostly write Python. Keep explanations brief and to the point.'
            onChange={(event) => setAbout(event.target.value)}
            className={cn(FIELD, 'resize-y font-normal')}
          />
        </label>
        <Main type='submit' className='justify-self-end' disabled={!changed}>
          Save
        </Main>
      </form>
      <Row title={product.id === 'claude' ? 'Style' : 'Tone'} text='How answers are written.'>
        <Choice
          label='Style'
          value={prefs.style}
          options={Object.entries(STYLES).map(([id, { name }]) => [id, name])}
          onChange={(style) => setPrefs(key, { style })}
        />
      </Row>
    </>
  );
}

function Capabilities(): React.JSX.Element {
  const { product, desk } = useApp();
  const { prefs, key } = desk;
  return (
    <>
      <Row
        title='Web search'
        text={`${product.name} looks things up when the answer depends on what is new.`}
      >
        <Switch
          label='Web search'
          on={prefs.webSearch}
          onChange={(webSearch) => setPrefs(key, { webSearch })}
        />
      </Row>
      <Row title={`${product.canvas}s`} text='Pages, drawings, code and documents open next to the chat.'>
        <Switch
          label={product.canvas}
          on={prefs.artifacts}
          onChange={(artifacts) => setPrefs(key, { artifacts })}
        />
      </Row>
      <Row title='Thinking' text='More thinking takes longer and is better at hard questions.'>
        <Choice<Prefs['thinking']>
          label='Thinking'
          value={prefs.thinking}
          options={[
            ['instant', 'Instant'],
            ['medium', 'Medium'],
            ['high', 'High']
          ]}
          onChange={(thinking) => setPrefs(key, { thinking })}
        />
      </Row>
      <AddedSwitches />
    </>
  );
}

const Meter = ({ label, share, note }: { label: string; share: number; note: string }): React.JSX.Element => (
  <div className='py-3'>
    <div className='mb-2 flex justify-between gap-4 text-[14px]'>
      <span className='font-medium'>{label}</span>
      <span className='text-(--soft) tabular-nums'>{Math.round(share * 100)}% used</span>
    </div>
    <div
      role='progressbar'
      aria-label={label}
      aria-valuenow={Math.round(share * 100)}
      className='h-2 overflow-hidden rounded-full bg-(--select)'
    >
      <div className='h-full rounded-full bg-(--link)' style={{ width: `${share * 100}%` }} />
    </div>
    <p className='mt-1.5 text-xs text-(--soft)'>{note}</p>
  </div>
);

function Billing(): React.JSX.Element {
  const { go, open, account } = useApp();
  const { plan, subscription, allowance } = usePlan();
  const [leaving, setLeaving] = useState(false);
  const rows = useInvoices();
  const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });
  const active = subscription && subscription.status !== 'canceled';
  const upgrade = (): void => {
    open(null);
    go(account ? 'upgrade' : 'login');
  };
  return (
    <>
      <Row
        title={`${plan.name} plan`}
        text={
          !subscription
            ? plan.tagline
            : active
              ? `${usd(subscription.amountCents)} a ${subscription.interval}, renews on ${day(subscription.nextAt)}`
              : `Ends on ${day(subscription.nextAt)}`
        }
      >
        <Outline onClick={upgrade}>{plan.monthlyCents ? 'Change plan' : 'Upgrade'}</Outline>
      </Row>
      {active && (
        <Row
          title='Payment'
          text={describeSource(subscription.source)?.title ?? 'The card is no longer there'}
        >
          <Outline onClick={() => setLeaving(true)}>Cancel plan</Outline>
        </Row>
      )}
      <div className='border-b border-(--line) py-3'>
        {plan.perWindow !== null && (
          <Meter
            label='Current session'
            share={allowance.window}
            note={
              allowance.blocked ? `Free again: ${whenFree(allowance.freeAt)}` : 'Counts the last five hours.'
            }
          />
        )}
        <Meter label='This week' share={allowance.week} note='All models together, over seven days.' />
      </div>
      <div className='py-4'>
        <p className='mb-2 font-medium'>Invoices</p>
        {rows.length ? (
          <ul className='divide-y divide-(--line) text-[14px]'>
            {rows.map((row) => (
              <li key={row.id} className='flex justify-between gap-4 py-2.5'>
                <span className='w-28 shrink-0 text-(--soft)'>{day(row.at)}</span>
                <span className='min-w-0 flex-1 truncate'>{row.memo ?? row.merchant}</span>
                <span className='tabular-nums'>{usd(-row.amountCents)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-[14px] text-(--soft)'>No invoices yet.</p>
        )}
      </div>
      <CancelPlan open={leaving} onClose={() => setLeaving(false)} />
    </>
  );
}

function Account(): React.JSX.Element {
  const { product, desk, account, open, go } = useApp();
  const [name, setName] = useState(account?.displayName ?? '');
  const [wiping, setWiping] = useState(false);
  const count = Object.keys(desk.chats).length;
  return (
    <>
      {account ? (
        <>
          <form
            className='flex flex-wrap items-end gap-3 border-b border-(--line) py-4'
            onSubmit={(event) => {
              event.preventDefault();
              updateAccount(account.id, { displayName: name.trim() });
              toast('Saved');
            }}
          >
            <label className='grid min-w-0 flex-1 basis-52 gap-1.5 font-medium'>
              Full name
              <input
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
                className={cn(FIELD, 'font-normal')}
              />
            </label>
            <Main
              type='submit'
              className='h-10!'
              disabled={!name.trim() || name.trim() === account.displayName}
            >
              Save
            </Main>
          </form>
          <Row title='Email' text={account.email} />
          <Row title='Log out' text='Your chats stay in your account.'>
            <Outline
              onClick={() => {
                open(null);
                signOut(product.id);
                go('home', '', { replace: true });
              }}
            >
              Log out
            </Outline>
          </Row>
        </>
      ) : (
        <Row title='Not signed in' text='Chats without an account are not kept.'>
          <Main
            onClick={() => {
              open(null);
              go('login');
            }}
          >
            Sign in
          </Main>
        </Row>
      )}
      <Row title='Delete all chats' text={count === 1 ? 'There is 1 chat.' : `There are ${count} chats.`}>
        <Outline className='text-(--danger)!' disabled={!count} onClick={() => setWiping(true)}>
          Delete all
        </Outline>
      </Row>
      <AppDialog
        open={wiping}
        onClose={() => setWiping(false)}
        label='Delete all chats'
        title='Delete all chats?'
      >
        <p className='leading-6 text-(--soft)'>Your projects stay. This cannot be undone.</p>
        <div className='mt-5 flex justify-end gap-2'>
          <Outline onClick={() => setWiping(false)}>Cancel</Outline>
          <Main
            onClick={() => {
              editDesk(desk.key, (state) => void (state.chats = {}));
              setWiping(false);
              open(null);
              go('home');
            }}
          >
            Delete all
          </Main>
        </div>
      </AppDialog>
    </>
  );
}

const TABS: [SettingsTab, string, typeof Settings2, () => React.JSX.Element][] = [
  ['general', 'General', Settings2, General],
  ['account', 'Account', CircleUserRound, Account],
  ['capabilities', 'Capabilities', SlidersHorizontal, Capabilities],
  ['billing', 'Billing', CreditCard, Billing]
];

export function SettingsDialog({
  tab,
  onClose
}: {
  tab: SettingsTab;
  onClose: () => void;
}): React.JSX.Element {
  const { open } = useApp();
  const [, title, , Page] = TABS.find(([id]) => id === tab) ?? TABS[0];
  return (
    <AppDialog
      open
      onClose={onClose}
      label='Settings'
      fullScreenOnNarrow
      className='h-[600px] max-h-full! max-w-[860px]! overflow-hidden! p-0!'
    >
      <div className='flex h-full flex-col @2xl:flex-row'>
        <nav
          aria-label='Settings'
          className='thin-scrollbar flex shrink-0 gap-1 overflow-x-auto border-(--line) bg-(--side) p-3 pr-14 @2xl:w-52 @2xl:flex-col @2xl:border-r @2xl:pr-3'
        >
          <h2 className='hidden px-2.5 pt-1 pb-3 text-base font-semibold @2xl:block'>Settings</h2>
          {TABS.map(([id, name, Icon]) => (
            <button
              key={id}
              type='button'
              aria-current={id === tab ? 'page' : undefined}
              onClick={() => open({ kind: 'settings', tab: id })}
              className={cn(
                'flex h-9 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-[14px]',
                id === tab ? 'bg-(--select) font-medium' : 'text-(--soft) hover:bg-(--hover)'
              )}
            >
              <Icon size={17} strokeWidth={1.6} className='hidden @2xl:block' /> {name}
            </button>
          ))}
        </nav>
        <div className='thin-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto px-5 py-5 @2xl:px-7'>
          <h3 className='pb-1 text-lg font-semibold'>{title}</h3>
          <Page />
        </div>
      </div>
      <IconButton label='Close settings' className='absolute! top-3 right-3' onClick={onClose}>
        <X size={18} />
      </IconButton>
    </AppDialog>
  );
}
