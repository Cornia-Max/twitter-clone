import { useRef } from 'react';
import { clock } from '@/kernel/clock';
import { CardForm } from '@/ui/card-form';
import { sourceFacts, TEST_CARDS } from '../../engine/cards';
import { testChoice } from '../pay/method-picker';
import { NetworkMark } from '../kit/card-mark';
import type { CardFormHandle } from '@/ui/card-form';
import type { Chosen } from '../pay/method-picker';

const CELL =
  'h-11 w-full bg-white px-3 text-[16px] text-[#1a1a1a]/90 outline-none placeholder:text-[#1a1a1a]/50';
export const BOX = 'rounded-md border border-[#e0e0e0] shadow-[0_1px_1px_#00000008,0_2px_4px_#00000008]';
export const LABEL = 'mb-2 block text-[13px] leading-4 font-medium text-[#1a1a1a]/70';

/** Card number, expiry and code. Test mode offers Stripe's own test cards by name instead. */
export function CardBox({
  live,
  token,
  onToken,
  onChosen
}: {
  live: boolean;
  token: string;
  onToken: (token: string) => void;
  onChosen: (chosen: Chosen | null) => void;
}): React.JSX.Element {
  const form = useRef<CardFormHandle>(null);
  if (live)
    return (
      <CardForm
        ref={form}
        layout='joined'
        showName={false}
        showZip={false}
        onCard={(card) =>
          onChosen({
            card: sourceFacts({ cardId: card.id }, new Date(clock.now()).getFullYear()),
            source: { cardId: card.id }
          })
        }
        onIncomplete={() => onChosen(null)}
        appearance={{
          root: 'flex flex-col gap-1.5 text-left',
          label: LABEL,
          input: `${CELL} border border-[#e0e0e0] rounded-md focus:border-[#96b8dd] focus:shadow-[0_0_0_3px_#0096d633]`,
          inputError: 'border-[#df1b41]!',
          error: 'mt-1.5 text-[13px] text-[#df1b41]',
          note: 'text-[12px] text-[#1a1a1a]/55'
        }}
      />
    );
  const card = TEST_CARDS.find((c) => c.token === token) ?? TEST_CARDS[0];
  return (
    <div>
      <label className='block'>
        <span className={LABEL}>Card information</span>
        <span className={`relative block ${BOX}`}>
          <select
            value={token}
            onChange={(event) => {
              onToken(event.target.value);
              onChosen(testChoice(event.target.value));
            }}
            className={`${CELL} appearance-none truncate rounded-t-md pr-12`}
          >
            {TEST_CARDS.map((c) => (
              <option key={c.token} value={c.token}>
                {c.number.replace(/(\d{4})(?=\d)/g, '$1 ')} · {c.label}
              </option>
            ))}
          </select>
          <span className='pointer-events-none absolute top-3 right-3'>
            <NetworkMark brand={card.brand} width={30} />
          </span>
          <span className='flex border-t border-[#e0e0e0]'>
            <span className='flex h-11 w-1/2 items-center border-r border-[#e0e0e0] px-3 text-[16px] text-[#1a1a1a]/90'>
              12 / 34
            </span>
            <span className='flex h-11 w-1/2 items-center px-3 text-[16px] text-[#1a1a1a]/90'>
              {card.brand === 'amex' ? '1234' : '123'}
            </span>
          </span>
        </span>
      </label>
      <p className='mt-1.5 text-[12px] text-[#1a1a1a]/55'>
        Test mode: choose one of Stripe’s test cards. No money moves.
      </p>
    </div>
  );
}
