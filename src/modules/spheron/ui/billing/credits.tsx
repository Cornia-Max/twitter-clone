import { useState } from 'react';
import cn from 'clsx';
import {
  Coins,
  CreditCard,
  DollarSign,
  Plus,
  RefreshCw,
  Sparkles,
  WalletMinimal,
  X,
  Zap
} from 'lucide-react';
import { service } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { describeSource, PayWith } from '@/ui/pay-with';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { DOCS, SERVICE } from '../../engine/account';
import { PACKAGES, THRESHOLD } from '../../engine/billing';
import { Badge, IconButton, LinkButton, Modal, Note, Outline, Primary, Switch } from '../kit/controls';
import { Box, Caps, IconBox, Panel, Square } from '../kit/panel';
import { css } from '../kit/theme';
import { rate } from '../labels';
import type { ReactNode } from 'react';
import type { PaySource } from '@/contracts/money';

const Lead = ({ title, hint }: { title: string; hint: string }): React.JSX.Element => (
  <p className='mb-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 pl-1'>
    <Square />
    <Caps className='text-[11px] text-(--ink)'>{title}</Caps>
    <span className='text-[11px] text-(--muted)'>{hint}</span>
  </p>
);
const Sub = ({ icon, title, hint }: { icon: ReactNode; title: string; hint: string }): React.JSX.Element => (
  <p className='flex flex-wrap items-center gap-x-2.5 gap-y-1'>
    <span aria-hidden>{icon}</span>
    <Caps className='text-[11px] text-(--ink)'>{title}</Caps>
    <span className='text-[11px] text-(--muted)'>{hint}</span>
  </p>
);

const whole = (text: string): number => (/^\d+(\.\d{1,2})?$/.test(text.trim()) ? Number(text) : NaN);

function MoneyInput({
  label,
  range,
  value,
  onChange,
  onCommit,
  disabled
}: {
  label: string;
  range?: string;
  value: string;
  onChange: (value: string) => void;
  onCommit?: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <label className='grid min-w-0 gap-2.5'>
      <Caps>{label}</Caps>
      <span className='flex h-11 items-center gap-2 border border-(--hair) bg-(--inner) px-3 font-mono text-sm focus-within:border-(--accent)'>
        <span className='text-(--muted)'>$</span>
        <input
          value={value}
          disabled={disabled}
          inputMode='decimal'
          autoComplete='off'
          className='w-full min-w-0 bg-transparent outline-none placeholder:text-(--faint) disabled:opacity-60'
          onChange={(event) => onChange(event.target.value)}
          onBlur={onCommit}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        />
      </span>
      {range && <span className='text-[11px] text-(--muted)'>{range}</span>}
    </label>
  );
}

function TopUp({ onPay }: { onPay: (cents: number) => void }): React.JSX.Element {
  const [method, setMethod] = useState<'card' | 'crypto'>('card');
  const [custom, setCustom] = useState('');
  const { minCents, maxCents } = service('cloud').topUpRange(SERVICE);
  const cents = Math.round(whole(custom) * 100);
  const valid = cents >= minCents && cents <= maxCents;
  const tab = (id: typeof method, icon: ReactNode, label: string): React.JSX.Element => (
    <button
      type='button'
      role='tab'
      aria-selected={method === id}
      onClick={() => setMethod(id)}
      className={cn(
        'flex h-8 flex-1 cursor-pointer items-center justify-center gap-2.5 text-[13.5px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-(--ink)',
        method === id ? cn(css.blue, 'text-white') : 'text-(--muted) hover:text-(--ink)'
      )}
    >
      {icon}
      {label}
    </button>
  );
  return (
    <Panel fill='inner'>
      <div className='border-b border-(--hair) px-5 py-6 @2xl:px-[25px]'>
        <h3 className='font-mono text-[23px] leading-7 font-bold'>Add Credits</h3>
        <p className='mt-1 text-[15px] text-(--muted)'>Choose your payment method and credit package!</p>
      </div>
      <div className='grid gap-6 px-5 py-6 @2xl:px-[25px]'>
        <div role='tablist' aria-label='Payment method' className='flex max-w-[300px] bg-(--raised) p-1'>
          {tab('card', <DollarSign size={14} />, 'Card')}
          {tab('crypto', <Coins size={15} />, 'Crypto')}
        </div>
        {method === 'crypto' ? (
          <Note>
            <p className='text-(--ink)'>Crypto payments are not available here.</p>
            <p className='mt-1'>
              Spheron takes USDC through CopperX, from $50. There is no USDC in this world, so credits can
              only be paid by card.
            </p>
          </Note>
        ) : (
          <>
            <Box mark='blue' className='flex gap-4 bg-(--card) p-4 pl-5'>
              <IconBox className='bg-(--inner)'>
                <DollarSign size={18} />
              </IconBox>
              <div className='min-w-0 flex-1'>
                <p className='flex flex-wrap items-center justify-between gap-x-3 font-mono text-base'>
                  Card Payment <Caps>Via Stripe</Caps>
                </p>
                <p className='mt-1 text-[13.5px] leading-5 text-(--muted)'>
                  Pay with Visa, Mastercard, or other major cards via Stripe. Credits arrive instantly.
                </p>
              </div>
            </Box>
            <div>
              <Sub icon={<Zap size={14} />} title='Quick Purchase' hint='One click to top up' />
              <div className='mt-5 grid gap-3 @xl:grid-cols-3'>
                {PACKAGES.map((usd, i) => (
                  <button
                    key={usd}
                    type='button'
                    aria-label={`Buy ${usd.toLocaleString('en-US')} credits`}
                    onClick={() => onPay(usd * 100)}
                    className='group cursor-pointer text-left outline-none'
                  >
                    <Panel
                      tone={i === 0 ? 'blue' : 'plain'}
                      className='p-6 pb-5 transition-transform group-hover:-translate-y-0.5 group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-(--ink)'
                    >
                      {i === 0 && (
                        <span className='absolute -top-2 left-3 flex h-[19px] items-center gap-1 bg-(--accent) px-2 font-mono text-[10px] tracking-[0.15em] text-white'>
                          <Sparkles aria-hidden size={10} /> POPULAR
                        </span>
                      )}
                      <span className='block font-mono text-[34px] leading-9'>
                        <span className='mr-1.5 text-base text-(--muted)'>$</span>
                        {usd.toLocaleString('en-US')}
                      </span>
                      <span className='mt-3 flex items-center gap-2 text-[13.5px] font-medium'>
                        <Square className='size-1' />
                        {usd.toLocaleString('en-US')} credits
                      </span>
                      <span className='mt-1.5 block text-[11px] text-(--muted)'>$1.00 per credit</span>
                    </Panel>
                  </button>
                ))}
              </div>
            </div>
            <Box className='bg-(--card) p-5 @2xl:p-6'>
              <Sub
                icon={<WalletMinimal size={15} />}
                title='Custom Amount'
                hint='Pick any amount within the limits'
              />
              <form
                className='mt-4 grid gap-3 @xl:grid-cols-[minmax(0,1fr)_190px]'
                onSubmit={(event) => {
                  event.preventDefault();
                  if (valid) onPay(cents);
                }}
              >
                <span className='flex h-11 items-center gap-2 border border-(--hair) bg-(--inner) px-3 font-mono text-sm focus-within:border-(--accent)'>
                  <span className='text-(--muted)'>$</span>
                  <input
                    aria-label='Custom amount in dollars'
                    value={custom}
                    inputMode='decimal'
                    autoComplete='off'
                    placeholder='Enter amount'
                    className='w-full min-w-0 bg-transparent outline-none placeholder:text-(--faint)'
                    onChange={(event) => setCustom(event.target.value)}
                  />
                </span>
                <Primary type='submit' className='h-11' disabled={!valid}>
                  Purchase
                </Primary>
              </form>
              <p className={cn('mt-3 text-[11px]', custom && !valid ? 'text-(--bad)' : 'text-(--muted)')}>
                {custom && Number.isNaN(cents) ? 'Enter an amount in dollars. ' : ''}
                Minimum {rate(minCents)}, maximum {rate(maxCents)} per payment
              </p>
            </Box>
          </>
        )}
      </div>
    </Panel>
  );
}

function SavedCard(): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const [adding, setAdding] = useState(false);
  const [source, setSource] = useState<PaySource | null>(null);
  const card = onFile && describeSource(onFile);
  const remove = (): void => {
    const cloud = service('cloud');
    setMethodOnFile(SERVICE, null);
    if (cloud.autoPay(SERVICE).enabled)
      cloud.setAutoPay({ ...cloud.autoPay(SERVICE), enabled: false }, SERVICE);
    toast('Card removed');
  };
  return (
    <Panel className='p-5 @2xl:p-[25px]'>
      <h3 className='flex items-center gap-2 font-mono text-base font-bold'>
        <CreditCard aria-hidden size={17} /> Saved Card
      </h3>
      <p className='mt-1 text-[13.5px] leading-5 text-(--muted)'>
        Save a card to enable auto top-up. Charges only fire when your balance drops below the threshold.
      </p>
      <Badge tone={card ? 'green' : 'line'} className='mt-3 h-[25px]'>
        {card ? 'Active' : 'Not Set'}
      </Badge>
      <div
        className={cn(
          'mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 border border-(--hair) bg-(--inner) p-4',
          !card && 'border-dashed border-(--line)'
        )}
      >
        <span
          aria-hidden
          className='grid h-9 w-12 shrink-0 place-items-center border border-(--hair) bg-(--card) text-(--muted)'
        >
          <CreditCard size={16} />
        </span>
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-[13.5px]'>{card ? card.title : 'No card on file'}</span>
          <span className='mt-0.5 block text-[11px] text-(--muted)'>
            {card ? 'Used for auto top-up' : 'Add a card to enable automatic top-up'}
          </span>
        </span>
        {card && (
          <IconButton label='Remove card' className='text-(--bad)' onClick={remove}>
            <X size={14} />
          </IconButton>
        )}
        <Outline icon={!card && <Plus size={14} />} onClick={() => setAdding(true)}>
          {card ? 'Change' : 'Add Card'}
        </Outline>
      </div>
      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title='Save a card'
        hint='Stored with Stripe. Nothing is charged now.'
        footer={
          <>
            <Outline className='h-9' onClick={() => setAdding(false)}>
              Cancel
            </Outline>
            <Primary
              disabled={!source}
              onClick={() => {
                setMethodOnFile(SERVICE, source);
                setAdding(false);
                toast('Card saved');
              }}
            >
              Save Card
            </Primary>
          </>
        }
      >
        <PayWith value={source} onChange={setSource} allowAccounts={false} />
      </Modal>
    </Panel>
  );
}

function AutoTopUp(): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const cloud = service('cloud');
  const saved = cloud.autoPay(SERVICE);
  const [below, setBelow] = useState(String(saved.thresholdCents / 100));
  const [amount, setAmount] = useState(String(saved.amountCents / 100));
  const [error, setError] = useState<string | null>(null);
  const { minCents, maxCents } = cloud.topUpRange(SERVICE);
  const [, redraw] = useState(0);

  const save = (enabled: boolean): void => {
    const thresholdCents = Math.round(whole(below) * 100);
    const amountCents = Math.round(whole(amount) * 100);
    if (!(thresholdCents >= THRESHOLD.minCents && thresholdCents <= THRESHOLD.maxCents))
      return setError('The threshold must be between $5 and $500.');
    if (!(amountCents >= minCents && amountCents <= maxCents))
      return setError('The amount per top-up must be between $15 and $5,000.');
    setError(null);
    const changed =
      thresholdCents !== saved.thresholdCents ||
      amountCents !== saved.amountCents ||
      enabled !== saved.enabled;
    if (!changed) return;
    cloud.setAutoPay({ enabled, thresholdCents, amountCents }, SERVICE);
    redraw((n) => n + 1);
    toast(enabled ? 'Auto top-up is on' : enabled !== saved.enabled ? 'Auto top-up is off' : 'Saved');
  };
  const on = saved.enabled && !!onFile;
  return (
    <Panel className='p-5 @2xl:p-[25px]'>
      <h3 className='flex items-center gap-2 font-mono text-base font-bold'>
        <RefreshCw aria-hidden size={16} /> Auto Top-Up
      </h3>
      <p className='mt-1 text-[13.5px] leading-5 text-(--muted)'>
        Automatically add credits when your balance drops below a threshold.
      </p>
      <Badge tone={on ? 'green' : 'line'} className='mt-3 h-[25px]'>
        {on ? 'Enabled' : 'Disabled'}
      </Badge>
      <Box className='mt-6 flex items-center gap-3 p-4'>
        <span
          aria-hidden
          className='grid size-8 shrink-0 place-items-center border border-(--hair) text-(--muted)'
        >
          <RefreshCw size={14} />
        </span>
        <span className='min-w-0 flex-1'>
          <span className='block text-[13.5px] font-medium'>Enable auto top-up</span>
          <span className='mt-0.5 block text-[11.5px] text-(--muted)'>
            {onFile
              ? `Charges ${describeSource(onFile)?.title ?? 'your card'}`
              : 'Save a card first to enable auto top-up'}
          </span>
        </span>
        <Switch on={on} disabled={!onFile} label='Enable auto top-up' onChange={save} />
      </Box>
      <div className='mt-7 grid grid-cols-2 gap-4'>
        <MoneyInput
          label='Top up when below'
          range='Range: $5 – $500'
          value={below}
          onChange={setBelow}
          onCommit={() => save(on)}
        />
        <MoneyInput
          label='Amount per top-up'
          range='Range: $15 – $5,000'
          value={amount}
          onChange={setAmount}
          onCommit={() => save(on)}
        />
      </div>
      {error && (
        <p role='alert' className='mt-3 text-xs text-(--bad)'>
          {error}
        </p>
      )}
      <p className='mt-6 border-t border-(--hair) pt-3 text-xs leading-5 text-(--muted)'>
        {onFile
          ? 'It also works while you are away. If a charge fails, auto top-up turns off and you get an email. '
          : 'No card on file. Add a card with the button above. '}
        <LinkButton onClick={() => openUrl(`${DOCS}/billing`)}>How charges work</LinkButton>
      </p>
    </Panel>
  );
}

export const AddCredits = ({ onPay }: { onPay: (cents: number) => void }): React.JSX.Element => (
  <div className='mt-[18px] grid items-start gap-x-4 gap-y-7 @4xl:grid-cols-[minmax(0,722fr)_minmax(0,476fr)]'>
    <div className='min-w-0'>
      <Lead title='One-time top up' hint='Pay now and credit lands in your account instantly.' />
      <TopUp onPay={onPay} />
    </div>
    <div className='grid min-w-0 gap-4'>
      <div>
        <Lead title='Auto-pay' hint='Keep credits topped up automatically.' />
        <SavedCard />
      </div>
      <AutoTopUp />
    </div>
  </div>
);
