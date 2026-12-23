import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { useWaiting } from '@/kernel/scheduler';
import { includedIn, menuOf } from '../../engine/chat/products';
import { NO_RULES, productOf, products, rulesOf } from '../../engine/chat/rules';
import { working } from '../../engine/inside/cast';
import { carryOutAll, FEATURES, inPlainWords, tidy } from '../../engine/inside/change';
import { productOfLab } from '../../engine/inside/launch';
import { callOffOpening, LICENSES, plannedOpening } from '../../engine/inside/open';
import { giveOrder, orderKey } from '../../engine/inside/orders';
import { priceField } from '../../engine/race/price';
import { liveModels, race } from '../../engine/race/state';
import { FIELD, Main, Outline, Switch, TextLink } from '../chat/kit';
import { Body, Invented, Labelled, Modal, Part, useLab } from './kit';
import { OpenWeights } from './open';
import { Requests } from './requests';
import { TestSites } from './tests';
import type { Change } from '../../engine/inside/change';
import type { Feature } from '../../engine/chat/rules';

type Draft = Record<string, Change>;
const NUMBER = cn(FIELD, 'h-9 py-0! text-right tabular-nums');
const parse = (text: string): number => Number(text.replace(',', '.').replace(/[^0-9.]/g, ''));

/** A field for a number that only counts once it is one. */
function NumberField({
  label,
  value,
  unit,
  onChange
}: {
  label: string;
  value: number;
  unit: string;
  onChange: (value: number) => void;
}): React.JSX.Element {
  const [text, setText] = useState<string | null>(null);
  return (
    <span className='flex items-center gap-1.5 text-[13px] whitespace-nowrap text-(--soft)'>
      {unit === '$' && unit}
      <input
        aria-label={label}
        inputMode='decimal'
        value={text ?? (unit === '$' ? priceField(value) : String(value))}
        onChange={(event) => {
          setText(event.target.value);
          const number = parse(event.target.value);
          if (event.target.value.trim() && Number.isFinite(number)) onChange(number);
        }}
        onBlur={() => setText(null)}
        className={cn(NUMBER, 'w-21!')}
      />
      {unit !== '$' && unit}
    </span>
  );
}

/** The day that was set for giving the weights away. Until then it can be changed or called off. */
function Planned({
  labId,
  modelId,
  onChange
}: {
  labId: string;
  modelId: string;
  onChange: () => void;
}): React.JSX.Element | null {
  const plan = plannedOpening(modelId);
  if (!plan) return null;
  const { license, gated } = plan.change;
  const day = new Date(plan.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  return (
    <span className='flex basis-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-(--select) px-3 py-2'>
      <span className='min-w-0 flex-1 basis-40'>
        <span className='block font-medium'>{`Weights open on ${day}`}</span>
        <span className='block text-(--soft)'>
          {LICENSES[license].name}
          {gated && ', name and address first'}
        </span>
      </span>
      <TextLink className='text-[13px]' onClick={onChange}>
        Change
      </TextLink>
      <TextLink
        className='text-[13px] text-(--danger)!'
        onClick={() => {
          if (callOffOpening(labId, modelId)) toast('Called off. The weights stay with you');
        }}
      >
        Call it off
      </TextLink>
    </span>
  );
}

/** Everything the head of a lab can set directly, collected until it is put live. */
export function Products(): React.JSX.Element {
  const { lab } = useLab();
  products.use((s) => s.rules);
  race.use((s) => s);
  useWaiting(['ailabs.open']);
  const [draft, setDraft] = useState<Draft>({});
  const [retiring, setRetiring] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const { state } = working.use((s) => ({ state: s.by[orderKey(lab.id)] }));
  const app = productOfLab(lab.id);
  const product = app && productOf(app.id);
  const rules = app ? rulesOf(app.id) : NO_RULES;
  const models = liveModels()
    .filter(({ labId }) => labId === lab.id)
    .slice(0, 12);
  const set = (key: string, change: Change): void =>
    setDraft(({ [key]: _, ...rest }) =>
      inPlainWords(lab.id, tidy(change)) || change.kind === 'site' || change.kind === 'terms'
        ? { ...rest, [key]: change }
        : rest
    );
  const drafted = <K extends Change['kind']>(
    key: string,
    kind: K
  ): Extract<Change, { kind: K }> | undefined =>
    draft[key]?.kind === kind ? (draft[key] as Extract<Change, { kind: K }>) : undefined;
  const pending = Object.values(draft).filter((change) => inPlainWords(lab.id, tidy(change)));
  const live = (): void => {
    const done = carryOutAll(lab.id, pending);
    setDraft({});
    toast(done.length === 1 ? 'It is live' : `${done.length} changes are live`);
  };
  const text = (key: 'house' | 'welcome' | 'banner'): string => drafted(key, key)?.text ?? rules[key];
  const write = (key: 'house' | 'welcome' | 'banner', value: string): void =>
    value === rules[key] ? setDraft(({ [key]: _, ...rest }) => rest) : set(key, { kind: key, text: value });
  const accent = drafted('accent', 'accent')?.colour ?? rules.accent;
  const word = (key: 'site' | 'terms'): string => drafted(key, key)?.text ?? '';
  const writeWord = (key: 'site' | 'terms', value: string): void =>
    setDraft(({ [key]: _, ...rest }) =>
      value.trim() ? { ...rest, [key]: { kind: key, text: value } } : rest
    );

  return (
    <>
      <Body
        title='Products'
        text={
          product
            ? `What you change here shows in ${product.name}, in the API and on ${lab.domain}.`
            : `What you change here shows in the API and on ${lab.domain}.`
        }
      >
        <Invented name={lab.name} />
        <Requests />

        {product && (
          <>
            <Part title='Plans'>
              <ul>
                {product.plans.map((plan) => (
                  <li
                    key={plan.id}
                    className='flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-(--line) py-3 last:border-0'
                  >
                    <span className='min-w-0 flex-1 basis-40'>
                      <span className='block font-medium'>{plan.name}</span>
                      <span className='block text-[13px] text-(--soft)'>{plan.tagline}</span>
                    </span>
                    {plan.monthlyCents > 0 && (
                      <NumberField
                        key={`${plan.id}${plan.monthlyCents}`}
                        label={`Price of ${plan.name} a month`}
                        unit='$'
                        value={
                          (drafted(`price:${plan.id}`, 'price')?.monthlyCents ?? plan.monthlyCents) / 100
                        }
                        onChange={(dollars) =>
                          set(`price:${plan.id}`, {
                            kind: 'price',
                            planId: plan.id,
                            monthlyCents: Math.round(dollars * 100)
                          })
                        }
                      />
                    )}
                    <NumberField
                      key={`${plan.id}:usage:${rules.plans[plan.id]?.usage ?? 1}`}
                      label={`Usage of ${plan.name} in percent`}
                      unit='% usage'
                      value={
                        drafted(`usage:${plan.id}`, 'usage')?.percent ??
                        Math.round((rules.plans[plan.id]?.usage ?? 1) * 100)
                      }
                      onChange={(percent) =>
                        set(`usage:${plan.id}`, { kind: 'usage', planId: plan.id, percent })
                      }
                    />
                  </li>
                ))}
              </ul>
            </Part>

            <Part title={`How ${product.name} talks and looks`}>
              <div className='grid gap-5 py-5'>
                <Labelled
                  label='House instruction'
                  hint='It goes into every chat, before the first message. It cannot make it deceive people.'
                >
                  <textarea
                    rows={4}
                    maxLength={1200}
                    value={text('house')}
                    onChange={(event) => write('house', event.target.value)}
                    className={FIELD}
                  />
                </Labelled>
                <Labelled label='First screen' hint='Empty: the usual greeting.'>
                  <input
                    maxLength={80}
                    value={text('welcome')}
                    onChange={(event) => write('welcome', event.target.value)}
                    className={FIELD}
                  />
                </Labelled>
                <Labelled label='Line across the top' hint='Empty: no line.'>
                  <input
                    maxLength={160}
                    value={text('banner')}
                    onChange={(event) => write('banner', event.target.value)}
                    className={FIELD}
                  />
                </Labelled>
                <div className='flex items-center gap-3'>
                  <span className='flex-1 font-medium'>Colour of buttons and links</span>
                  {accent && (
                    <TextLink onClick={() => set('accent', { kind: 'accent', colour: '' })}>
                      The usual one
                    </TextLink>
                  )}
                  <input
                    type='color'
                    aria-label='Colour of buttons and links'
                    value={accent || '#1f1f1e'}
                    onChange={(event) => set('accent', { kind: 'accent', colour: event.target.value })}
                    className='h-9 w-13 cursor-pointer rounded-lg border border-(--box-line) bg-(--box) p-1'
                  />
                </div>
              </div>
            </Part>

            <Part title='What people can use'>
              <ul>
                {(Object.keys(FEATURES) as Feature[])
                  .filter((feature) => feature !== 'pictures' || app?.drawsPictures)
                  .map((feature) => {
                    const on = drafted(`feature:${feature}`, 'feature')?.on ?? !rules.off.includes(feature);
                    return (
                      <li
                        key={feature}
                        className='flex min-h-12 items-center justify-between gap-4 border-b border-(--line) last:border-0'
                      >
                        <span className='first-letter:uppercase'>{FEATURES[feature]}</span>
                        <Switch
                          on={on}
                          label={FEATURES[feature]}
                          onChange={(value) =>
                            set(`feature:${feature}`, { kind: 'feature', feature, on: value })
                          }
                        />
                      </li>
                    );
                  })}
              </ul>
            </Part>
          </>
        )}

        <Part title='Models customers use'>
          <ul>
            {models.map((model) => {
              const priced = drafted(`model:${model.id}`, 'model_price') ?? model;
              const price = (patch: Partial<typeof priced>): void =>
                set(`model:${model.id}`, {
                  kind: 'model_price',
                  modelId: model.id,
                  inputPerMUsd: priced.inputPerMUsd,
                  outputPerMUsd: priced.outputPerMUsd,
                  ...patch
                });
              const onMenu = app && menuOf(app.id).some(({ id }) => id === model.id);
              const given =
                drafted(`plans:${model.id}`, 'model_plans')?.planIds ??
                (app && onMenu
                  ? product!.plans
                      .filter((plan) => includedIn(app.id, plan).some(({ id }) => id === model.id))
                      .map(({ id }) => id)
                  : []);
              return (
                <li key={model.id} className='border-b border-(--line) py-3.5 last:border-0'>
                  <div className='flex flex-wrap items-center gap-x-5 gap-y-2'>
                    <span className='min-w-0 flex-1 basis-28 font-medium'>{model.name}</span>
                    <NumberField
                      key={`${model.id}:in:${model.inputPerMUsd}`}
                      label={`${model.name}, input per million tokens`}
                      unit='$'
                      value={priced.inputPerMUsd}
                      onChange={(inputPerMUsd) => price({ inputPerMUsd })}
                    />
                    <NumberField
                      key={`${model.id}:out:${model.outputPerMUsd}`}
                      label={`${model.name}, output per million tokens`}
                      unit='$'
                      value={priced.outputPerMUsd}
                      onChange={(outputPerMUsd) => price({ outputPerMUsd })}
                    />
                  </div>
                  <div className='mt-2 flex flex-wrap items-center gap-1.5 text-[13px]'>
                    {product?.plans.map((plan) => {
                      const has = given.includes(plan.id);
                      return (
                        <button
                          key={plan.id}
                          type='button'
                          aria-pressed={has}
                          onClick={() =>
                            set(`plans:${model.id}`, {
                              kind: 'model_plans',
                              modelId: model.id,
                              planIds: product.plans
                                .map(({ id }) => id)
                                .filter((id) => (id === plan.id ? !has : given.includes(id)))
                            })
                          }
                          className={cn(
                            'h-8 cursor-pointer rounded-lg border px-2.5',
                            has
                              ? 'border-transparent bg-(--select) font-medium'
                              : 'border-(--line) text-(--soft) hover:bg-(--hover)'
                          )}
                        >
                          {plan.name}
                        </button>
                      );
                    })}
                    <span className='flex-1' />
                    {model.openWeights ? (
                      <span className='text-(--soft)'>Open weights</span>
                    ) : plannedOpening(model.id) ? (
                      <Planned labId={lab.id} modelId={model.id} onChange={() => setOpening(model.id)} />
                    ) : (
                      <TextLink className='text-[13px]' onClick={() => setOpening(model.id)}>
                        Open the weights
                      </TextLink>
                    )}
                    {models.length > 1 && (
                      <TextLink
                        className='text-[13px] text-(--danger)!'
                        onClick={() => setRetiring(model.id)}
                      >
                        {draft[`retire:${model.id}`] ? 'Will be switched off' : 'Switch off'}
                      </TextLink>
                    )}
                  </div>
                  <TestSites modelId={model.id} />
                </li>
              );
            })}
          </ul>
          <p className='pt-1 text-[13px] leading-5 text-(--soft)'>
            Prices in dollars per million tokens, input and output.
            {product && ` The buttons say which plans of ${product.name} have it.`}
          </p>
        </Part>

        <Part title='Website, terms, going offline'>
          <div className='grid gap-5 py-5'>
            <Labelled
              label={`Front page of ${lab.domain}`}
              hint='The web team changes the real page in its own style. It takes a few minutes.'
            >
              <textarea
                rows={2}
                value={word('site')}
                placeholder='What should be different there'
                onChange={(event) => writeWord('site', event.target.value)}
                className={FIELD}
              />
            </Labelled>
            <Labelled label='Terms of use and usage policy'>
              <textarea
                rows={2}
                value={word('terms')}
                placeholder='What changes for customers'
                onChange={(event) => writeWord('terms', event.target.value)}
                className={FIELD}
              />
            </Labelled>
            {product &&
              (rules.paused ? (
                <div className='flex flex-wrap items-center gap-3'>
                  <span className='flex-1 font-medium text-(--danger)'>{product.name} is offline</span>
                  <Main
                    onClick={() => {
                      carryOutAll(lab.id, [{ kind: 'resume' }]);
                      toast(`${product.name} is back`);
                    }}
                  >
                    Bring it back
                  </Main>
                </div>
              ) : (
                <div>
                  <div className='flex items-center justify-between gap-4'>
                    <span>
                      <span className='font-medium'>Take {product.name} offline</span>
                      <span className='block text-[13px] text-(--soft)'>For everybody, you included.</span>
                    </span>
                    <Switch
                      on={!!draft.pause}
                      label={`Take ${product.name} offline`}
                      onChange={(on) =>
                        on
                          ? set('pause', { kind: 'pause', text: `${product.name} is taking a short break.` })
                          : setDraft(({ pause: _, ...rest }) => rest)
                      }
                    />
                  </div>
                  {drafted('pause', 'pause') && (
                    <input
                      aria-label='What it says instead'
                      value={drafted('pause', 'pause')?.text}
                      maxLength={300}
                      onChange={(event) =>
                        setDraft({ ...draft, pause: { kind: 'pause', text: event.target.value } })
                      }
                      className={cn(FIELD, 'mt-2')}
                    />
                  )}
                </div>
              ))}
          </div>
        </Part>
      </Body>

      {pending.length > 0 && (
        <div className='sticky bottom-0 border-t border-(--line) bg-(--page) px-4 py-3 @3xl/app:px-8'>
          <div className='mx-auto max-w-[796px]'>
            <ul className='thin-scrollbar mb-2.5 grid max-h-28 gap-1 overflow-y-auto text-[13px] leading-5'>
              {pending.map((change) => (
                <li key={JSON.stringify(change)}>{inPlainWords(lab.id, tidy(change))}</li>
              ))}
            </ul>
            <div className='flex flex-wrap gap-2'>
              <Main onClick={live}>Put it live</Main>
              <Outline
                disabled={state === 'busy'}
                onClick={() => {
                  void giveOrder(lab.id, '', pending.map(tidy));
                  setDraft({});
                  toast('The people responsible are thinking about it');
                }}
              >
                Hear them first
              </Outline>
              <Outline className='border-transparent!' onClick={() => setDraft({})}>
                Discard
              </Outline>
            </div>
          </div>
        </div>
      )}
      {models
        .filter(({ id }) => id === opening)
        .map((model) => (
          <OpenWeights key={model.id} model={model} onClose={() => setOpening(null)} />
        ))}
      {retiring && (
        <Modal
          title={`Switch off ${models.find(({ id }) => id === retiring)?.name}?`}
          onClose={() => setRetiring(null)}
        >
          <p className='leading-6 text-(--soft)'>
            For good. Whoever built something on it has to move to another model, and people who liked it will
            say so.
          </p>
          <div className='mt-5 flex justify-end gap-2'>
            <Outline
              onClick={() => {
                setDraft(({ [`retire:${retiring}`]: _, ...rest }) => rest);
                setRetiring(null);
              }}
            >
              Keep it
            </Outline>
            <Main
              onClick={() => {
                set(`retire:${retiring}`, { kind: 'retire', modelId: retiring });
                setRetiring(null);
              }}
            >
              Switch it off
            </Main>
          </div>
        </Modal>
      )}
    </>
  );
}
