import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { castInside, castKey, needsCast, working } from '../../engine/inside/cast';
import { nameProblem, productOfLab } from '../../engine/inside/launch';
import { LICENSES } from '../../engine/inside/open';
import { inside, wanted } from '../../engine/inside/state';
import {
  cardsOf,
  emptyPlan,
  namesFor,
  planById,
  putOnLineup,
  startsOf,
  talkOver
} from '../../engine/inside/wanted';
import { dollars, priceField } from '../../engine/race/price';
import { liveModels } from '../../engine/race/state';
import { productOf } from '../../engine/chat/rules';
import { FIELD, Main, Outline, RING, Switch, TextLink } from '../chat/kit';
import { Problem, Select } from '../console/kit';
import { Body, Labelled, longDay, useLab } from './kit';
import type { OpenLicense } from '@/contracts/race';
import type { Plan, Start } from '../../engine/inside/wanted';
import type { WantedDraft } from '../../engine/inside/state';

const two = (n: number): string => String(n).padStart(2, '0');
const toField = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
/** Nine in the morning, or in ten minutes when that has passed today. */
const toDay = (value: string): number => {
  const at = new Date(`${value}T09:00`).getTime();
  const now = clock.now();
  return at < now && toField(now) === value ? now + 10 * 60_000 : at;
};
const number = (text: string): number => Number(text.trim().replace(',', '.') || NaN);

const Tap = ({
  on,
  onClick,
  children
}: {
  on?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.JSX.Element => (
  <button
    type='button'
    aria-pressed={on}
    onClick={onClick}
    className={cn(
      'min-h-11 shrink-0 cursor-pointer rounded-full border border-(--line) px-4 text-[15px]',
      RING,
      on ? 'border-transparent bg-(--ink) text-(--page)' : 'hover:bg-(--hover)'
    )}
  >
    {children}
  </button>
);
const Row = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div className='no-scrollbar -mx-4 mt-2.5 flex gap-2 overflow-x-auto px-4 @2xl/app:flex-wrap'>
    {children}
  </div>
);

/** A new model, by what can be decided about it: name, purpose, who gets it, price, day. */
export function NewModel({ about }: { about?: string }): React.JSX.Element {
  const { lab, go } = useLab();
  const app = productOfLab(lab.id);
  const product = app && productOf(app.id);
  const { draft } = wanted.use((s) => ({ draft: s.drafts[lab.id] }));
  const { models } = inside.use((s) => ({ models: s.models }));
  const mine = draft && draft.about === about ? draft : undefined;
  // Read again when the plan finds its model while the form is open: it goes on as the same plan.
  const first = useMemo((): WantedDraft => {
    const form = (about ? planById(about) : undefined) ?? emptyPlan(lab.id);
    return { about, form, input: priceField(form.inputPerMUsd), output: priceField(form.outputPerMUsd) };
  }, [about, lab.id]);
  const { form, input, output } = mine ?? first;
  const [problem, setProblem] = useState<string | null>(null);
  const starts = startsOf(lab.id);
  const [start, setStart] = useState<Start | undefined>(() =>
    starts.find(({ purpose }) => purpose === form.purpose)
  );
  const { state } = working.use((s) => ({ state: s.by[castKey(lab.id)] }));
  // What lies in the drawer is found out while the form is filled in, so the answer comes faster.
  const missing = !state && needsCast(lab.id);
  useEffect(() => {
    if (missing) void castInside(lab.id);
  }, [missing, lab.id]);
  const save = (patch: Partial<Plan>, prices: { input?: string; output?: string } = {}): void => {
    setProblem(null);
    wanted.set((s) => {
      const before = s.drafts[lab.id]?.about === about ? s.drafts[lab.id] : undefined;
      const old = before ?? first;
      s.drafts[lab.id] = { ...old, ...prices, about, form: { ...old.form, ...patch } };
    });
  };
  const drop = (): void => wanted.set((s) => void delete s.drafts[lab.id]);
  const choose = (one: Start): void => {
    setStart(one);
    const names = namesFor(lab.id, one, about);
    const wasSuggested =
      !form.name || starts.some((other) => namesFor(lab.id, other, about).includes(form.name));
    save(
      {
        purpose: one.purpose,
        ...(wasSuggested && names[0] && !about && { name: names[0] }),
        contextLength: one.next.contextLength
      },
      about ? {} : { input: priceField(one.inputPerMUsd), output: priceField(one.outputPerMUsd) }
    );
  };
  const names = namesFor(lab.id, start ?? starts.find(({ id }) => id === 'everyday') ?? starts[0], about);
  const wrongName = form.name.trim() ? nameProblem(form.name, lab.id, about) : null;
  const next = start?.next;
  const others = cardsOf(lab.id, models).filter(({ id, standing }) => id !== about && standing !== 'out');
  const same = others.find(({ at }) => new Date(at).toDateString() === new Date(form.at).toDateString());
  const own = liveModels()
    .filter(({ labId }) => labId === lab.id)
    .slice(0, 12);
  const submit = (): void => {
    const wrong = putOnLineup(
      lab.id,
      { ...form, inputPerMUsd: number(input), outputPerMUsd: number(output) },
      about
    );
    if (wrong) return setProblem(wrong);
    const id =
      about ??
      wanted
        .get()
        .plans.find(({ labId, name }) => labId === lab.id && name === form.name.trim().replace(/\s+/g, ' '))
        ?.id;
    drop();
    if (id) void talkOver(lab.id, id);
    go('/lineup', { replace: true });
  };
  if (!starts.length)
    return (
      <Body
        title='New model'
        text={`The list of ${lab.name}'s models has not arrived yet. It needs a connection once.`}
      >
        <Outline className='mt-4 h-11!' onClick={() => go('/lineup')}>
          Back to the line-up
        </Outline>
      </Body>
    );
  return (
    <Body
      title={about ? 'Change the plan' : 'New model'}
      aside={
        <TextLink
          className='flex items-center gap-1 py-2 text-[14px]'
          onClick={() => {
            if (about) drop();
            go('/lineup');
          }}
        >
          <ArrowLeft size={15} /> Line-up
        </TextLink>
      }
    >
      <form
        // What is wrong is said on the page, not in a bubble of the browser.
        noValidate
        className='mt-5 grid grid-cols-[minmax(0,1fr)] gap-6'
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div>
          <Labelled label='What it is for'>
            <textarea
              rows={2}
              value={form.purpose}
              maxLength={240}
              placeholder='One sentence'
              onChange={(event) => save({ purpose: event.target.value })}
              className={cn(FIELD, 'text-[16px]!')}
            />
          </Labelled>
          <Row>
            {starts.map((one) => (
              <Tap
                key={one.id}
                on={start?.id === one.id && form.purpose === one.purpose}
                onClick={() => choose(one)}
              >
                {one.label}
              </Tap>
            ))}
          </Row>
        </div>
        <div>
          <Labelled label='Name'>
            <input
              value={form.name}
              maxLength={80}
              autoComplete='off'
              aria-invalid={!!wrongName}
              onChange={(event) => save({ name: event.target.value })}
              className={cn(FIELD, 'text-[16px]!')}
            />
          </Labelled>
          {wrongName && (
            <p role='alert' className='mt-1.5 text-[14px] text-(--danger)'>
              {wrongName}
            </p>
          )}
          <Row>
            {names.map((name) => (
              <Tap key={name} on={form.name === name} onClick={() => save({ name })}>
                {name}
              </Tap>
            ))}
          </Row>
        </div>
        <fieldset className='min-w-0'>
          <legend className='text-[14px] font-medium'>Who gets it</legend>
          <div className='mt-1.5 grid grid-cols-2 gap-1 rounded-xl bg-(--hover) p-1'>
            {(['all', 'preview'] as const).map((audience) => (
              <button
                key={audience}
                type='button'
                aria-pressed={form.audience === audience}
                onClick={() => save({ audience })}
                className={cn(
                  'h-10 cursor-pointer rounded-lg text-[15px]',
                  RING,
                  form.audience === audience ? 'bg-(--page) font-medium shadow-sm' : 'text-(--soft)'
                )}
              >
                {audience === 'all' ? 'Everybody' : 'A preview'}
              </button>
            ))}
          </div>
          {product && (
            <>
              <p className='mt-3 text-[13px] text-(--soft)'>
                {form.planIds.length
                  ? `In ${product.name} on these plans`
                  : `Not in ${product.name}, only through the API`}
              </p>
              <Row>
                {product.plans.map(({ id, name }) => {
                  const on = form.planIds.includes(id);
                  return (
                    <Tap
                      key={id}
                      on={on}
                      onClick={() =>
                        save({
                          planIds: on ? form.planIds.filter((plan) => plan !== id) : [...form.planIds, id]
                        })
                      }
                    >
                      {name}
                    </Tap>
                  );
                })}
              </Row>
            </>
          )}
        </fieldset>
        <div>
          <div className='grid grid-cols-2 gap-3'>
            <Labelled label='Price in, $'>
              <input
                inputMode='decimal'
                value={input}
                onChange={(event) => save({}, { input: event.target.value })}
                className={cn(FIELD, 'text-[16px]!')}
              />
            </Labelled>
            <Labelled label='Price out, $'>
              <input
                inputMode='decimal'
                value={output}
                onChange={(event) => save({}, { output: event.target.value })}
                className={cn(FIELD, 'text-[16px]!')}
              />
            </Labelled>
          </div>
          <p className='mt-1.5 text-[13px] leading-5 text-(--soft)'>
            For a million tokens.
            {next
              ? ` ${next.name} costs ${dollars(next.inputPerMUsd)} in, ${dollars(next.outputPerMUsd)} out.`
              : ''}
          </p>
        </div>
        <div>
          <Labelled label='Day'>
            <input
              type='date'
              value={toField(form.at)}
              min={toField(clock.now())}
              onChange={(event) => {
                const at = toDay(event.target.value);
                if (Number.isFinite(at)) save({ at });
              }}
              className={cn(FIELD, 'text-[16px]!')}
            />
          </Labelled>
          <Row>
            {[
              [3, 'In 3 days'],
              [14, 'In 2 weeks'],
              [30, 'In a month'],
              [91, 'In 3 months']
            ].map(([days, label]) => {
              const at = toDay(toField(clock.now() + Number(days) * DAY));
              return (
                <Tap key={days} on={toField(form.at) === toField(at)} onClick={() => save({ at })}>
                  {label}
                </Tap>
              );
            })}
          </Row>
          {same && <p className='mt-2 text-[14px] text-(--soft)'>{same.name} comes out on that day too.</p>}
        </div>
        <div>
          <div className='flex min-h-11 items-center justify-between gap-4'>
            <span className='text-[15px] font-medium'>Open weights</span>
            <Switch
              on={form.openWeights}
              onChange={(openWeights) =>
                save({ openWeights, license: openWeights ? (form.license ?? 'own') : undefined })
              }
              label='Open weights'
            />
          </div>
          {form.openWeights && (
            <div className='mt-2'>
              <Select
                label='Licence'
                value={form.license ?? 'own'}
                options={Object.entries(LICENSES).map(([id, { name }]) => [id, name] as [string, string])}
                onChange={(license) => save({ license: license as OpenLicense })}
              />
              <p className='mt-1.5 text-[13px] leading-5 text-(--soft)'>
                Everybody can download it. That cannot be undone.
              </p>
            </div>
          )}
        </div>
        <Labelled label='What people should talk about'>
          <textarea
            rows={2}
            value={form.stress}
            maxLength={600}
            onChange={(event) => save({ stress: event.target.value })}
            className={cn(FIELD, 'text-[16px]!')}
          />
        </Labelled>
        {own.length > 0 && (
          <Labelled label='Takes the place of'>
            <Select
              label='Takes the place of'
              value={form.replaces ?? ''}
              options={[['', 'No other model'], ...own.map(({ id, name }) => [id, name] as [string, string])]}
              onChange={(id) => save({ replaces: id || undefined })}
            />
          </Labelled>
        )}
        {problem && <Problem>{problem}</Problem>}
        <Main type='submit' className='h-12! w-full text-[16px]!' disabled={!form.name.trim() || !!wrongName}>
          {about ? 'Change it' : 'Put it on the line-up'}
        </Main>
        <p className='-mt-3 text-center text-[13px] text-(--soft)'>
          {form.name.trim() || 'It'} comes out on {longDay(form.at)}.
        </p>
      </form>
    </Body>
  );
}
