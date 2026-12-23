import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { nameProblem, planLaunch, productOfLab, shelve, suggestion } from '../../engine/inside/launch';
import { priceField } from '../../engine/race/price';
import { liveModels, modelById } from '../../engine/race/state';
import { productOf } from '../../engine/chat/rules';
import { FIELD, Main, Outline, Switch, TextLink } from '../chat/kit';
import { Problem, Select } from '../console/kit';
import { Body, Labelled, Part, useLab } from './kit';
import type { InternalModel, Launch as Decision } from '../../engine/inside/state';

const two = (n: number): string => String(n).padStart(2, '0');
/** The value of a date-and-time field, in the player's own time. */
const toField = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
};
const LENGTHS = [32_000, 128_000, 200_000, 400_000, 1_000_000, 2_000_000];
const tokens = (n: number): string => (n >= 1e6 ? `${n / 1e6} million` : `${Math.round(n / 1000)},000`);

export function LaunchForm({ model }: { model: InternalModel }): React.JSX.Element {
  const { lab, go } = useLab();
  const app = productOfLab(lab.id);
  const product = app && productOf(app.id);
  const [form, setForm] = useState<Omit<Decision, 'decidedAt' | 'against'>>(
    () => model.launch ?? suggestion(model)
  );
  const [now, setNow] = useState(!model.launch && model.candidate.readyAt < clock.now() + DAY);
  const [input, setInput] = useState(priceField(form.inputPerMUsd));
  const [output, setOutput] = useState(priceField(form.outputPerMUsd));
  const [problem, setProblem] = useState<string | null>(null);
  const change = (patch: Partial<typeof form>): void => {
    setForm({ ...form, ...patch });
    setProblem(null);
  };
  const back = `/models/${encodeURIComponent(model.id)}`;
  const base = modelById(model.candidate.basedOn);
  const own = liveModels()
    .filter(({ labId }) => labId === lab.id)
    .slice(0, 12);
  const against = model.voices?.filter(({ stance }) => stance === 'against') ?? [];
  const wrongName = form.name.trim() ? nameProblem(form.name, lab.id) : null;
  const lengths = [...new Set([...LENGTHS, form.contextLength])].sort((a, b) => a - b);
  const submit = (): void => {
    const wrong = planLaunch(model.id, {
      ...form,
      at: now ? clock.now() : form.at,
      inputPerMUsd: Number(input.replace(',', '.')),
      outputPerMUsd: Number(output.replace(',', '.'))
    });
    if (wrong) return setProblem(wrong);
    go(back, { replace: true });
  };
  return (
    <Body
      title={`Let ${model.codename} out`}
      aside={
        <TextLink className='flex items-center gap-1 text-[14px]' onClick={() => go(back)}>
          <ArrowLeft size={15} /> {model.codename}
        </TextLink>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Part title='Name and day'>
          <div className='grid gap-5 py-5'>
            <Labelled
              label='Public name'
              hint={wrongName ?? (base ? `The one it is built on is called ${base.name}.` : undefined)}
            >
              <input
                value={form.name}
                maxLength={48}
                autoComplete='off'
                aria-invalid={!!wrongName}
                onChange={(event) => change({ name: event.target.value })}
                className={FIELD}
              />
            </Labelled>
            <div className='flex items-center justify-between gap-4'>
              <span className='font-medium'>As soon as I say so</span>
              <Switch on={now} onChange={setNow} label='Release at once' />
            </div>
            {!now && (
              <Labelled
                label='Day and time'
                hint={
                  form.at < model.candidate.readyAt - DAY
                    ? `The teams want until ${new Date(model.candidate.readyAt).toLocaleDateString('en-US', { dateStyle: 'long' })}. Before that it goes out unfinished.`
                    : undefined
                }
              >
                <input
                  type='datetime-local'
                  value={toField(form.at)}
                  min={toField(clock.now())}
                  onChange={(event) => {
                    const at = new Date(event.target.value).getTime();
                    if (Number.isFinite(at)) change({ at });
                  }}
                  className={FIELD}
                />
              </Labelled>
            )}
            {now && clock.now() < model.candidate.readyAt - DAY && (
              <p className='text-[13px] leading-5 text-(--danger)'>
                The teams want until{' '}
                {new Date(model.candidate.readyAt).toLocaleDateString('en-US', { dateStyle: 'long' })}. Today
                it goes out unfinished.
              </p>
            )}
          </div>
        </Part>
        <Part title='Who gets it'>
          <div className='grid gap-4 py-5'>
            <div className='flex items-center justify-between gap-4'>
              <span>
                <span className='font-medium'>As a preview</span>
                <span className='block text-[13px] text-(--soft)'>Marked as one wherever it is offered.</span>
              </span>
              <Switch
                on={form.audience === 'preview'}
                onChange={(on) => change({ audience: on ? 'preview' : 'all' })}
                label='As a preview'
              />
            </div>
            {product && (
              <fieldset>
                <legend className='mb-2 font-medium'>Plans of {product.name}</legend>
                <div className='grid gap-x-6 gap-y-1 @lg/app:grid-cols-2'>
                  {product.plans.map(({ id, name }) => (
                    <label key={id} className='flex min-h-9 cursor-pointer items-center gap-2.5 text-[15px]'>
                      <input
                        type='checkbox'
                        checked={form.planIds.includes(id)}
                        onChange={(event) =>
                          change({
                            planIds: event.target.checked
                              ? [...form.planIds, id]
                              : form.planIds.filter((plan) => plan !== id)
                          })
                        }
                        className='size-4.5 accent-(--button)'
                      />
                      {name}
                    </label>
                  ))}
                </div>
                {!form.planIds.length && (
                  <p className='mt-1 text-[13px] text-(--soft)'>With none of them it is in the API only.</p>
                )}
              </fieldset>
            )}
            <Labelled label='Takes the place of'>
              <Select
                label='Takes the place of'
                value={form.replaces ?? ''}
                options={[
                  ['', 'No other model'],
                  ...own.map(({ id, name }) => [id, name] as [string, string])
                ]}
                onChange={(id) => change({ replaces: id || undefined })}
              />
            </Labelled>
          </div>
        </Part>
        <Part title='Price and limits'>
          <div className='grid grid-cols-2 gap-4 py-5'>
            <Labelled label='Input' hint='$ per million tokens'>
              <input
                inputMode='decimal'
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                  setProblem(null);
                }}
                className={FIELD}
              />
            </Labelled>
            <Labelled label='Output' hint='$ per million tokens'>
              <input
                inputMode='decimal'
                value={output}
                onChange={(event) => {
                  setOutput(event.target.value);
                  setProblem(null);
                }}
                className={FIELD}
              />
            </Labelled>
            <Labelled label='Context window' className='col-span-2'>
              <Select
                label='Context window'
                value={String(form.contextLength)}
                options={lengths.map((n) => [String(n), `${tokens(n)} tokens`])}
                onChange={(n) => change({ contextLength: Number(n) })}
              />
            </Labelled>
            <div className='col-span-2 flex items-center justify-between gap-4'>
              <span>
                <span className='font-medium'>Give the weights away</span>
                <span className='block text-[13px] text-(--soft)'>
                  Everybody can download it. That cannot be undone.
                </span>
              </span>
              <Switch
                on={form.openWeights}
                onChange={(openWeights) => change({ openWeights })}
                label='Give the weights away'
              />
            </div>
          </div>
        </Part>
        <Part title='The announcement'>
          <Labelled label='What it should be about' className='py-5'>
            <textarea
              rows={3}
              value={form.stress}
              maxLength={600}
              onChange={(event) => change({ stress: event.target.value })}
              placeholder='What people should remember about it'
              className={FIELD}
            />
          </Labelled>
        </Part>
        {against.length > 0 && (
          <p className='mb-4 rounded-lg bg-(--danger-bg) px-3.5 py-2.5 text-[14px] leading-5 text-(--danger)'>
            {against.map(({ who }) => `${who.name} (${who.title})`).join(' and ')} advised against it. They
            will know that you went ahead.
          </p>
        )}
        {problem && (
          <div className='mb-4'>
            <Problem>{problem}</Problem>
          </div>
        )}
        <div className='flex flex-wrap gap-2'>
          <Main type='submit' disabled={!form.name.trim() || !!wrongName}>
            {now ? `Release ${form.name.trim() || 'it'} now` : 'Plan the release'}
          </Main>
          <Outline onClick={() => go(back)}>Not yet</Outline>
        </div>
      </form>
    </Body>
  );
}

export function NeverForm({ model }: { model: InternalModel }): React.JSX.Element {
  const { go } = useLab();
  const [why, setWhy] = useState('');
  const back = `/models/${encodeURIComponent(model.id)}`;
  return (
    <Body
      title={`${model.codename} is never released`}
      text={`${model.keeper.name} and everybody who worked on it will hear it today. The lab goes on with something else.`}
    >
      <Labelled label='What you tell them' className='mt-6'>
        <textarea
          rows={4}
          value={why}
          maxLength={600}
          onChange={(event) => setWhy(event.target.value)}
          className={FIELD}
        />
      </Labelled>
      <div className='mt-4 flex flex-wrap gap-2'>
        <Main
          onClick={() => {
            shelve(model.id, why);
            go(back, { replace: true });
          }}
        >
          Never release it
        </Main>
        <Outline onClick={() => go(back)}>Go back</Outline>
      </div>
    </Body>
  );
}
