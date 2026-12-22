import { useState } from 'react';
import { Check } from 'lucide-react';
import { brainState } from '@/brain';
import { secrets, settings } from '@/world/settings';
import { BrandLogo } from '@/ui/brand-logo';
import { explain } from '@/modules/settings/engine/connect';
import { BUDGETS, budgetInWords, money, nearestBudget, priceLine } from '@/modules/settings/engine/spend';
import { Button, MaterialDialog, RangeSlider } from '@/modules/settings/shared/controls';
import { KeyField, TroubleNote, useConnect } from '@/modules/settings/shared/key-form';
import { Frame } from '../frame';
import type { StepProps } from '../frame';
import type { BrainModel } from '@/world/settings';

function Connected({ model }: { model: BrainModel }): React.JSX.Element {
  const { budget, choices } = settings.use((s) => ({
    budget: s.dailyBudgetUsd,
    choices: s.availableModels.length
  }));
  const problem = brainState.use((s) => s.problem);
  return (
    <div className='flex flex-col gap-7'>
      {problem?.kind === 'no_credit' && <TroubleNote trouble={explain('no_credit')} />}
      <div className='flex items-center gap-4 rounded-[24px] bg-(--m-card) p-4'>
        <BrandLogo brand='claude' size={48} variant='tile' className='rounded-full!' />
        <div className='min-w-0 flex-1'>
          <p className='text-[18px]'>{model.name}</p>
          <p className='text-[14px] leading-5 text-(--m-sub)'>
            {choices > 1 ? `The cheapest of ${choices} models your key can use. ` : ''}
            {priceLine(model.price)}.
          </p>
        </div>
        <span className='grid h-7 w-7 shrink-0 place-items-center rounded-full bg-(--m-accent) text-(--m-on-accent)'>
          <Check size={18} strokeWidth={3} />
        </span>
      </div>
      <div>
        <div className='flex items-baseline justify-between'>
          <h2 className='text-[16px] font-medium'>Daily limit</h2>
          <p className='text-[28px] tabular-nums' aria-live='polite'>
            {money(budget)}
          </p>
        </div>
        <div className='mt-3'>
          <RangeSlider
            label='Daily limit'
            valueText={`${money(budget)} a day`}
            value={nearestBudget(budget)}
            min={0}
            max={BUDGETS.length - 1}
            stops={BUDGETS.length}
            onChange={(i) => settings.set((s) => void (s.dailyBudgetUsd = BUDGETS[i]))}
          />
        </div>
        <p className='mt-3 text-[14px] leading-5 text-(--m-sub)'>
          {budgetInWords(budget, model.price)} This is real money on your Anthropic bill, and the world stops
          asking Claude when the limit is reached.
        </p>
      </div>
    </div>
  );
}

export function ClaudeKey({ next, back }: StepProps): React.JSX.Element {
  const connect = useConnect();
  const [replacing, setReplacing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const hasKey = secrets.use((s) => Boolean(s.anthropicKey));
  const model = settings.use((s) => ({ model: s.model })).model;
  const unpaid = brainState.use((s) => s.problem?.kind === 'no_credit');

  if (hasKey && model && !replacing && !connect.busy)
    return (
      <Frame
        key='connected'
        icon={<BrandLogo brand='claude' size={40} />}
        title='Claude is connected'
        lead={unpaid ? 'People answer as soon as there is credit.' : 'The world now has people in it.'}
        onBack={back}
        secondary={{ label: 'Use another key', onClick: () => setReplacing(true) }}
        primary={{ label: 'Next' }}
        onSubmit={next}
      >
        <Connected model={model} />
      </Frame>
    );
  return (
    <>
      <Frame
        key='key'
        icon={<BrandLogo brand='claude' size={40} />}
        title='Bring the world to life'
        lead='Claude plays everyone you will meet, with your own API key. The cheapest model your key can use is picked for you.'
        onBack={replacing ? () => setReplacing(false) : back}
        secondary={
          replacing
            ? undefined
            : { label: 'Skip for now', onClick: () => setLeaving(true), disabled: connect.busy }
        }
        primary={{ label: connect.busy ? 'Checking' : 'Connect', busy: connect.busy }}
        onSubmit={async () => {
          if (await connect.submit()) setReplacing(false);
        }}
      >
        <KeyField connect={connect} />
      </Frame>
      <MaterialDialog
        open={leaving}
        onClose={() => setLeaving(false)}
        title='Start with a quiet world?'
        actions={
          <>
            <Button look='text' size='s' onClick={() => setLeaving(false)}>
              Go back
            </Button>
            <Button size='s' data-autofocus onClick={next}>
              Skip
            </Button>
          </>
        }
      >
        You will see real posts, news, prices and weather, and every app works. But nobody replies, applies
        for a job or buys anything until you add a key in Settings, under Claude &amp; world.
      </MaterialDialog>
    </>
  );
}
