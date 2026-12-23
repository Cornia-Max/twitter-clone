import { useState } from 'react';
import cn from 'clsx';
import { fits, nameOf, needsGb, perHour } from '../../engine/endpoints/hardware';
import { btn, input, line, link, mono, Pills } from '../kit';
import { Go, sheet } from './kit';
import type { ReactNode } from 'react';
import type { Compute } from '../../engine/endpoints/hardware';
import type { Answerer } from '../../engine/endpoints/kinds';
import type { Access, Setup } from '../../engine/endpoints/state';

/** Everything a deployment is made of. The form for a new one and the settings of an old one ask the same things. */
export type Draft = Omit<Setup, 'compute' | 'env' | 'secrets'> & {
  compute: Compute | null;
  env: Pair[];
  secrets: Pair[];
};
export type Pair = [name: string, value: string];

export const Section = ({
  title,
  hint,
  children
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}): React.JSX.Element => (
  <section className={cn(sheet, 'mb-4 p-4')}>
    <h2 className='font-semibold'>{title}</h2>
    {hint && <p className='mt-0.5 text-sm text-gray-500'>{hint}</p>}
    <div className='mt-3'>{children}</div>
  </section>
);

const ACCELERATORS = [
  { id: 'cpu', label: 'CPU' },
  { id: 'gpu', label: 'GPU' },
  { id: 'neuron', label: 'INF2' }
] as const;
const CLOUDS: Record<string, string> = {
  aws: 'Amazon Web Services',
  azure: 'Microsoft Azure',
  gcp: 'Google Cloud'
};
const SLEEP: [number | null, string][] = [
  [null, 'Never automatically scale to zero'],
  [15, 'After 15 minutes with no activity'],
  [30, 'After 30 minutes with no activity'],
  [60, 'After 1 hour with no activity'],
  [120, 'After 2 hours with no activity'],
  [480, 'After 8 hours with no activity'],
  [1440, 'After 1 day with no activity']
];
const ACCESS: { id: Access; label: string; text: ReactNode }[] = [
  {
    id: 'protected',
    label: 'Private',
    text: (
      <>
        Only you, or your organization, can call it, with a{' '}
        <Go to='https://huggingface.co/settings/tokens' className={link}>
          Hugging Face token
        </Go>
        .
      </>
    )
  },
  {
    id: 'public',
    label: 'Public',
    text: 'Anybody who knows the address can call it, without a token. You pay for the time it runs.'
  },
  { id: 'authenticated', label: 'HF Auth.', text: 'Anybody with a valid Hugging Face token can call it.' }
];
const IMAGES: [Setup['image'], string][] = [
  ['default', 'Default'],
  ['vllm', 'vLLM'],
  ['tgi', 'Text Generation Inference'],
  ['llamacpp', 'llama.cpp'],
  ['custom', 'Custom container']
];

export function Hardware({
  model,
  computes,
  value,
  onChange
}: {
  model: Answerer | null;
  computes: Compute[];
  value: Compute | null;
  onChange: (compute: Compute) => void;
}): React.JSX.Element {
  const [kind, setKind] = useState<Compute['accelerator']>(value?.accelerator ?? 'cpu');
  const [seen, setSeen] = useState(value);
  // Another model brings another machine.
  if (value !== seen) {
    setSeen(value);
    if (value) setKind(value.accelerator);
  }
  const vendor = value?.vendor ?? 'aws';
  const region = value?.region ?? 'us-east-1';
  const places = [...new Map(computes.map((one) => [`${one.vendor}/${one.region}`, one])).values()];
  const here = computes.filter(
    (one) => one.vendor === vendor && one.region === region && one.accelerator === kind
  );
  const elsewhere = places.filter((place) =>
    computes.some(
      (one) => one.vendor === place.vendor && one.region === place.region && one.accelerator === kind
    )
  );
  const go = (place: Compute, accelerator = kind): void => {
    const list = computes.filter(
      (one) =>
        one.vendor === place.vendor &&
        one.region === place.region &&
        one.accelerator === accelerator &&
        one.status !== 'not_available'
    );
    const same = list.find((one) => one.type === value?.type && one.size === value.size);
    const next = same ?? list.find((one) => fits(one, model?.bytes ?? 0)) ?? list[0];
    if (next) onChange(next);
  };
  return (
    <>
      <div className='mb-3 flex flex-wrap items-center gap-2'>
        <Pills
          options={ACCELERATORS}
          value={kind}
          small
          onChange={(next) => {
            setKind(next);
            const place =
              places.find(
                (one) =>
                  one.vendor === vendor &&
                  one.region === region &&
                  computes.some((c) => c.vendor === vendor && c.region === region && c.accelerator === next)
              ) ?? computes.find((one) => one.accelerator === next);
            if (place) go(place, next);
          }}
        />
        <select
          aria-label='Cloud and region'
          className={cn(input, 'h-8! w-auto! max-w-full border! px-2! text-sm!')}
          value={`${vendor}/${region}`}
          onChange={(event) => {
            const place = places.find((one) => `${one.vendor}/${one.region}` === event.target.value);
            if (place) go(place);
          }}
        >
          {elsewhere.map((one) => (
            <option key={`${one.vendor}/${one.region}`} value={`${one.vendor}/${one.region}`}>
              {`${CLOUDS[one.vendor] ?? one.vendor}: ${one.regionLabel} (${one.region})`}
            </option>
          ))}
        </select>
      </div>
      <div role='radiogroup' aria-label='Hardware' className='grid gap-2 @2xl:grid-cols-2'>
        {here.map((one) => {
          const room = !model || fits(one, model.bytes);
          const gone = one.status === 'not_available';
          return (
            <button
              key={one.id}
              type='button'
              role='radio'
              aria-checked={one.id === value?.id}
              disabled={gone}
              onClick={() => onChange(one)}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-left disabled:cursor-default disabled:opacity-45',
                one.id === value?.id ? 'border-blue-500 ring-1 ring-blue-500' : [line, 'hover:shadow-inner']
              )}
            >
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-[.95rem] font-medium'>{one.architecture}</span>
                <span className='block text-sm text-gray-500'>{nameOf(one)}</span>
                {!room && !gone && (
                  <span className='block text-xs text-amber-600 dark:text-amber-500'>
                    {`Too small: the model needs about ${Math.ceil(needsGb(model?.bytes ?? 0))} GB`}
                  </span>
                )}
                {gone && <span className='block text-xs text-gray-500'>Not available right now</span>}
                {one.status === 'low_availability' && (
                  <span className='block text-xs text-gray-500'>Low availability</span>
                )}
                {one.status === 'deprecated' && (
                  <span className='block text-xs text-gray-500'>Deprecated</span>
                )}
              </span>
              <span className={cn(mono, 'shrink-0 text-sm')}>{`${perHour(one.usdPerHour)} / h`}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

export function Pairs({
  list,
  onChange,
  secret,
  label
}: {
  list: Pair[];
  onChange: (list: Pair[]) => void;
  secret?: boolean;
  label: string;
}): React.JSX.Element {
  const set = (i: number, pair: Pair): void => onChange(list.map((old, at) => (at === i ? pair : old)));
  const field = cn(input, mono, 'h-9! min-w-0 border! text-sm!');
  return (
    <div className='mb-3'>
      {list.map(([name, value], i) => (
        <div key={i} className='mb-2 flex gap-2'>
          <input
            aria-label={`Name of ${label} ${i + 1}`}
            placeholder='NAME'
            value={name}
            className={field}
            onChange={(event) => set(i, [event.target.value.replace(/\W/g, '_'), value])}
          />
          <input
            aria-label={`Value of ${label} ${i + 1}`}
            placeholder='value'
            type={secret ? 'password' : 'text'}
            autoComplete='off'
            value={value}
            className={field}
            onChange={(event) => set(i, [name, event.target.value])}
          />
          <button
            type='button'
            aria-label={`Remove ${label} ${i + 1}`}
            className={cn(btn, 'px-2')}
            onClick={() => onChange(list.filter((_, at) => at !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <button type='button' className={cn(btn, 'text-sm')} onClick={() => onChange([...list, ['', '']])}>
        {`Add ${label}`}
      </button>
    </div>
  );
}

/** The parts below the hardware. */
export function Options({
  draft,
  onChange
}: {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
}): React.JSX.Element {
  return (
    <>
      <Section title='Authentication'>
        <div role='radiogroup' aria-label='Authentication' className='flex flex-wrap gap-2'>
          {ACCESS.map(({ id, label }) => (
            <button
              key={id}
              type='button'
              role='radio'
              aria-checked={draft.access === id}
              onClick={() => onChange({ access: id })}
              className={cn(
                'cursor-pointer rounded-lg border px-3 py-1.5 text-sm',
                draft.access === id ? 'border-blue-500 ring-1 ring-blue-500' : [line, 'hover:shadow-inner']
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <p className='mt-2 text-sm text-gray-500'>{ACCESS.find(({ id }) => id === draft.access)?.text}</p>
      </Section>
      <Section
        title='Autoscaling'
        hint='Asleep it costs nothing. The next call wakes it, and answers 503 until it is up.'
      >
        <select
          aria-label='Automatic Scale-to-Zero'
          className={cn(input, 'border!')}
          value={String(draft.scaleToZero)}
          onChange={(event) =>
            onChange({ scaleToZero: event.target.value === 'null' ? null : Number(event.target.value) })
          }
        >
          {SLEEP.map(([minutes, label]) => (
            <option key={String(minutes)} value={String(minutes)}>
              {label}
            </option>
          ))}
        </select>
      </Section>
      <details className={cn(sheet, 'mb-4 p-4')}>
        <summary className='cursor-pointer font-semibold'>Container and variables</summary>
        <label className='mt-4 block text-sm font-medium'>
          Inference engine
          <select
            className={cn(input, 'mt-1 border!')}
            value={draft.image}
            onChange={(event) => onChange({ image: event.target.value as Setup['image'] })}
          >
            {IMAGES.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {draft.image === 'custom' && (
          <label className='mt-3 block text-sm font-medium'>
            Container URL
            <input
              className={cn(input, 'mt-1 border!')}
              placeholder='docker.io/you/image:tag'
              value={draft.imageUrl ?? ''}
              onChange={(event) => onChange({ imageUrl: event.target.value })}
            />
          </label>
        )}
        <label className='mt-3 block text-sm font-medium'>
          Arguments
          <input
            className={cn(input, mono, 'mt-1 border! text-sm!')}
            placeholder='--max-model-len 8192'
            value={draft.args}
            onChange={(event) => onChange({ args: event.target.value })}
          />
        </label>
        <p className='mt-1 mb-4 text-xs text-gray-500'>
          They are kept with the endpoint. Every model here is served by the same server, which reads the
          variables below and no arguments.
        </p>
        <h3 className='mb-2 text-sm font-medium'>Environment variables</h3>
        <Pairs label='variable' list={draft.env} onChange={(env) => onChange({ env })} />
        <h3 className='mb-2 text-sm font-medium'>Secrets</h3>
        <Pairs label='secret' secret list={draft.secrets} onChange={(secrets) => onChange({ secrets })} />
      </details>
    </>
  );
}
export const asRecord = (pairs: Pair[]): Record<string, string> =>
  Object.fromEntries(pairs.filter(([name]) => name));
