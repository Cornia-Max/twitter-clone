import { useState } from 'react';
import { ChevronDown, Columns2, MessageSquare, Swords } from 'lucide-react';
import { begin, contestants } from '../../engine/arena';
import { modelById, race } from '../../engine/race/state';
import { ArenaMenu, Button, ModelName } from './kit';
import { PromptBox } from './prompt';
import type { Mode } from '../../engine/arena';

export const MODES: Record<Mode, { name: string; text: string; Icon: typeof Swords }> = {
  battle: { name: 'Battle Mode', text: 'Two anonymous models answer, you vote', Icon: Swords },
  side: { name: 'Side by Side', text: 'Compare two models you choose', Icon: Columns2 },
  direct: { name: 'Direct Chat', text: 'Talk to one model', Icon: MessageSquare }
};

function ModelPicker({
  value,
  other,
  onChange
}: {
  value: string;
  other?: string;
  onChange: (id: string) => void;
}): React.JSX.Element {
  const model = modelById(value);
  return (
    <ArenaMenu
      label='Model'
      trigger={
        <Button className='max-w-56 shrink! px-2.5!'>
          {model ? <ModelName model={model} size={16} /> : 'Choose a model'}{' '}
          <ChevronDown size={14} className='shrink-0' />
        </Button>
      }
      items={contestants()
        .filter(({ id }) => id !== other)
        .map((entry) => ({
          label: <ModelName model={entry} size={16} />,
          checked: entry.id === value,
          onSelect: () => onChange(entry.id)
        }))}
    />
  );
}

const IDEAS = [
  'Explain why the sky is dark at night, for a curious ten-year-old',
  'Write a Python function that merges overlapping intervals',
  'Give me the strongest argument against remote work',
  'Rewrite this politely: you are late again and I am annoyed'
];

export function NewMatch({
  start,
  query,
  go
}: {
  start: Mode;
  query: string;
  go: (to: string) => void;
}): React.JSX.Element {
  race.use((s) => s.sims);
  const pool = contestants();
  const [mode, setMode] = useState<Mode>(start);
  const [left, setLeft] = useState(pool[0]?.id ?? '');
  const [right, setRight] = useState(pool.find(({ labId }) => labId !== pool[0]?.labId)?.id ?? '');
  const { name, Icon } = MODES[mode];
  const send = (prompt: string): void => go(`/c/${begin(mode, prompt, [left, right])}`);
  return (
    <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4'>
      <div className='mx-auto grid min-h-full max-w-[760px] content-center py-10 pb-24'>
        <h1 className='mb-2 text-center text-[30px] leading-9 font-semibold tracking-[-0.02em] text-balance'>
          {mode === 'direct' ? 'What would you like to ask?' : 'Which answer is better? You decide.'}
        </h1>
        <p className='mb-7 text-center text-[15px] text-(--soft)'>{MODES[mode].text}.</p>
        <PromptBox placeholder='Ask anything…' initial={query} disabled={pool.length < 2} onSend={send}>
          <ArenaMenu
            label='Mode'
            trigger={
              <Button className='px-2.5!'>
                <Icon size={16} strokeWidth={1.7} /> {name} <ChevronDown size={14} />
              </Button>
            }
            items={(Object.keys(MODES) as Mode[]).map((id) => ({
              label: MODES[id].name,
              description: MODES[id].text,
              checked: id === mode,
              onSelect: () => setMode(id)
            }))}
          />
          {mode !== 'battle' && (
            <ModelPicker value={left} other={mode === 'side' ? right : undefined} onChange={setLeft} />
          )}
          {mode === 'side' && <ModelPicker value={right} other={left} onChange={setRight} />}
        </PromptBox>
        {pool.length < 2 ? (
          <p className='mt-4 text-center text-(--soft)'>
            The list of models cannot be reached right now. Try again in a minute.
          </p>
        ) : (
          <ul className='mt-5 grid gap-2 @2xl/app:grid-cols-2'>
            {IDEAS.map((idea) => (
              <li key={idea}>
                <button
                  type='button'
                  onClick={() => send(idea)}
                  className='h-full w-full cursor-pointer rounded-xl border border-(--line) px-4 py-3 text-left text-(--soft) hover:bg-(--hover) hover:text-(--ink)'
                >
                  {idea}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
