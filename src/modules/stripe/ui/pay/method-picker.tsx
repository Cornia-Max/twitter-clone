import { useState } from 'react';
import { clock } from '@/kernel/clock';
import { PayWith } from '@/ui/pay-with';
import { BRAND_NAMES, sourceFacts, TEST_CARDS, testCardFacts } from '../../engine/cards';
import { flows } from '../../engine/state';
import { Radio, Select } from '../kit/controls';
import type { Id } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { CardFacts, TestOutcome } from '../../engine/types';

export interface Chosen {
  card: CardFacts;
  source?: PaySource;
  outcome?: TestOutcome;
  methodId?: Id;
}
const year = (): number => new Date(clock.now()).getFullYear();

/** Stripe's test cards, by name. Test mode takes nothing else. */
export function TestCards({
  value,
  onChange,
  className
}: {
  value: string;
  onChange: (token: string) => void;
  className?: string;
}): React.JSX.Element {
  return (
    <Select
      aria-label='Test card'
      value={value}
      onChange={onChange}
      className={className}
      options={TEST_CARDS.map((c) => ({
        value: c.token,
        label: `${c.number.replace(/(\d{4})(?=\d)/g, '$1 ')}  ${c.label}`
      }))}
    />
  );
}
export const testChoice = (token: string): Chosen => {
  const card = TEST_CARDS.find((c) => c.token === token) ?? TEST_CARDS[0];
  return { card: testCardFacts(card, year()), outcome: card.outcome };
};

/** How a payment made in the dashboard is collected: a saved card of the customer, a test card or one's own. */
export function MethodPicker({
  live,
  customerId,
  onChange
}: {
  live: boolean;
  customerId?: Id;
  onChange: (chosen: Chosen | null) => void;
}): React.JSX.Element {
  const { methods } = flows.use((s) => ({ methods: s.methods }));
  const saved = Object.values(methods).filter(
    (m) => m.live === live && customerId && m.customerId === customerId
  );
  const [picked, setPicked] = useState<string>('new');
  const [token, setToken] = useState(TEST_CARDS[0].token);
  const [source, setSource] = useState<PaySource | null>(null);
  const choose = (key: string, nextToken = token, nextSource = source): void => {
    setPicked(key);
    const method = saved.find((m) => m.id === key);
    if (method)
      onChange({ card: method.card, source: method.source, outcome: method.outcome, methodId: method.id });
    else if (!live) onChange(testChoice(nextToken));
    else onChange(nextSource ? { card: sourceFacts(nextSource, year()), source: nextSource } : null);
  };
  const fresh = live ? (
    <PayWith
      value={source}
      autoSelect
      allowAccounts={false}
      onChange={(next) => {
        setSource(next);
        choose('new', token, next);
      }}
    />
  ) : (
    <TestCards
      value={token}
      onChange={(next) => {
        setToken(next);
        choose('new', next);
      }}
    />
  );
  if (!saved.length) return fresh;
  return (
    <div className='space-y-2.5'>
      {saved.map((m) => (
        <Radio
          key={m.id}
          name='method'
          checked={picked === m.id}
          onSelect={() => choose(m.id)}
          label={`${BRAND_NAMES[m.card.brand]} •••• ${m.card.last4}`}
          description={`Expires ${String(m.card.expMonth).padStart(2, '0')}/${m.card.expYear}`}
        />
      ))}
      <Radio
        name='method'
        checked={picked === 'new'}
        onSelect={() => choose('new')}
        label={live ? 'Enter a card' : 'Test card'}
      />
      {picked === 'new' && <div className='pl-6'>{fresh}</div>}
    </div>
  );
}
