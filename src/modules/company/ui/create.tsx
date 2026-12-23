import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, ChevronDown, Plus, X } from 'lucide-react';
import { companies } from '@/world/company';
import { bareName, daysText, formOf, insideOf, local, refreshRates } from '@/world/companies';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { listPaymentSources, PayWith, sameSource } from '@/ui/pay-with';
import { Spinner } from '@/ui/spinner';
import { chooseLogo, drawLogo, editDraft, file, homeAddress, kindIn, plainName, register } from '../engine';
import { costsOf, daysOf, formIn, missingIn, placeOf, sheetOfDraft } from '../engine/abroad';
import { groundFor } from '../engine/colour';
import { desk, newDraft } from '../engine/state';
import { Both, Forms, Wants } from './abroad/form';
import { Where, WhereLine } from './abroad/where';
import { Ideas } from './ideas';
import { LogoButton } from './logo-button';
import { FILL, FOCUS, LINE, LookContext, QUIET, SURFACE, useLook } from './look';
import { fullName, useNameCheck, Verdict } from './name-check';
import { Link, Primary } from './parts';
import { Ways } from './run/ways';
import { Sign } from './sign';
import { Stage } from './stage';
import type { PaySource } from '@/contracts/money';
import type { Kind } from '../engine/state';
import type { Sheet as Country } from '@/world/companies';

const KINDS: { id: Kind; title: string; text: string }[] = [
  { id: 'LLC', title: 'LLC', text: 'You own it directly. Few rules, simple taxes.' },
  { id: 'C Corporation', title: 'Inc.', text: 'Has shares. What investors expect.' }
];
const FIELD = cn(
  'h-13 w-full rounded-[16px] px-4 text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-(--co-text) placeholder:text-[#6c7481] dark:placeholder:text-[#8f97a5]',
  FILL
);

/** Round sums without their cents. */
const whole = (cents: number): string => usd(cents).replace('.00', '');

/** One screen from nothing to a filed company. */
export function Create({
  onFiled,
  onBack,
  onRun
}: {
  onFiled: (companyId: string) => void;
  onBack?: () => void;
  onRun: () => void;
}): React.JSX.Element {
  const kept = desk.use((s) => ({ draft: s.draft })).draft;
  const [first] = useState(() => newDraft('draft'));
  const draft = kept ?? first;
  const { name, kind, logo } = draft;
  const [strokes, setStrokes] = useState<string | null>(null);
  const [source, setSource] = useState<PaySource | null>(null);
  const [more, setMore] = useState(false);
  const [ideas, setIdeas] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [unsigned, setUnsigned] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const signBox = useRef<HTMLDivElement>(null);
  const place = placeOf(draft);
  const sheet = sheetOfDraft(draft);
  const form = sheet && formOf(sheet, draft.form);
  const abroad = sheet && { sheet, form: form!.id };
  const check = useNameCheck(name, kind, undefined, abroad);
  const typed = sheet ? bareName(sheet, name) : plainName(name);
  const look = useLook(typed, logo?.colour);
  const mine = companies.use((s) => ({ count: Object.keys(s.items).length })).count;

  // What was typed is there again after a call or a reload; an id of its own keeps drawings apart.
  useEffect(() => {
    if (!desk.get().draft) editDraft({});
    void refreshRates();
  }, []);

  const office = register();
  const costs: { label: string; cents: number; units?: number; note?: string }[] = sheet
    ? costsOf(draft, sheet)
    : (office?.cost('formation', kind) ?? []);
  const total = costs.reduce((sum, { cents }) => sum + cents, 0);
  const signed = strokes === null ? !!draft.signature.trim() : strokes.length > 40;

  const edit = (patch: Parameters<typeof editDraft>[0]): void => {
    setTrouble('');
    editDraft(patch);
  };
  const submit = async (): Promise<void> => {
    setTrouble('');
    if (!typed || (check && check !== 'asking' && check.state !== 'free')) {
      if (!typed) setTrouble('Type a name first.');
      return nameField.current?.focus();
    }
    const missing = sheet && missingIn(draft, sheet);
    if (missing) return setTrouble(missing);
    if (!signed) {
      setUnsigned(true);
      setTrouble('It needs your signature.');
      return signBox.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    if (!source) return setTrouble('Choose how to pay.');
    const paying = listPaymentSources().find((s) => sameSource(s.source, source));
    if (paying && paying.availableCents < total)
      return setTrouble(
        `${paying.title} has ${usd(Math.max(0, paying.availableCents))}, and this costs ${usd(total)}. Pay with another card or account.`
      );
    setBusy(true);
    const result = await file(
      { ...draft, signature: strokes === null ? draft.signature : playerName() },
      source,
      strokes
    );
    setBusy(false);
    if (result.ok) onFiled(result.companyId);
    else setTrouble(result.message);
  };

  const face = {
    name: typed,
    legalName: fullName(name, kind, abroad),
    logo,
    colour: logo?.colour ?? (typed ? groundFor(typed) : '#4a5464'),
    what: draft.what.trim()
  };
  const second = draft.second;
  const summary = [
    form ? form.short : kind === 'LLC' ? 'LLC' : 'Inc.',
    ...(sheet ? [] : ['Delaware']),
    draft.parent
      ? 'owned by your company'
      : second?.name.trim()
        ? `you and ${second.name.trim()}`
        : 'all yours'
  ].join(', ');
  return (
    <LookContext value={look}>
      <div
        style={look}
        className='@container/company flex h-full flex-col bg-(--desk) font-google text-[#15181d] transition-colors duration-500 dark:text-[#eceef2]'
      >
        <div className='no-scrollbar min-h-0 flex-1 overflow-y-auto @3xl/company:flex @3xl/company:overflow-hidden'>
          <div className='relative @3xl/company:flex @3xl/company:flex-1'>
            <div className='relative z-10 flex h-14 items-center gap-1 px-2 @3xl/company:absolute @3xl/company:inset-x-0 @3xl/company:top-0'>
              {onBack ? (
                <button
                  type='button'
                  aria-label='Back'
                  onClick={onBack}
                  className={cn('grid size-12 shrink-0 place-items-center rounded-full', FOCUS)}
                >
                  <ArrowLeft size={22} aria-hidden />
                </button>
              ) : (
                <span className='w-2' />
              )}
              <Ways at='/new' go={onRun} className='mr-2 max-w-[420px] flex-1' />
            </div>
            <Stage
              face={face}
              kind={kind}
              country={sheet}
              signature={draft.signature}
              strokes={strokes}
              handle={typed.replace(/[^A-Za-z0-9_]+/g, '').slice(0, 15)}
              className='pt-3 @3xl/company:w-full'
            />
          </div>
          <form
            className={cn(
              'no-scrollbar min-h-0 rounded-t-[32px] px-5 pt-6 pb-4 @3xl/company:w-[460px] @3xl/company:shrink-0 @3xl/company:overflow-y-auto @3xl/company:rounded-none @3xl/company:px-8 @3xl/company:pt-10 @3xl/company:pb-32',
              SURFACE
            )}
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy) void submit();
            }}
          >
            <h1 className='sr-only'>{mine ? 'New company' : 'Start a company'}</h1>
            <div className='flex flex-wrap gap-x-4 gap-y-3'>
              <LogoButton
                id={draft.id}
                name={typed}
                logo={logo}
                onLogo={chooseLogo}
                onDraw={typed ? () => void drawLogo(draft.id, name, draft.what) : null}
              />
              <div className='flex min-w-0 flex-1 flex-col justify-center'>
                <input
                  ref={nameField}
                  aria-label='Company name'
                  placeholder='Company name'
                  value={name}
                  maxLength={80}
                  autoComplete='off'
                  autoCapitalize='words'
                  spellCheck={false}
                  enterKeyHint='next'
                  onChange={(event) => {
                    const { value } = event.target;
                    edit({
                      name: value,
                      ...(sheet
                        ? formIn(sheet, value) && { form: formIn(sheet, value)!.id }
                        : kindIn(value) && { kind: kindIn(value)! })
                    });
                  }}
                  className='w-full bg-transparent py-1 text-[27px] leading-9 font-semibold tracking-[-0.025em] outline-none placeholder:text-[#767e8c]'
                />
                <Verdict typed={name} kind={kind} check={check} abroad={abroad} />
                {!typed && (
                  <Link className='-mt-4 self-start' onClick={() => setIdeas(true)}>
                    Suggest names
                  </Link>
                )}
              </div>
            </div>

            <input
              aria-label='What it does'
              placeholder='What it does, if you know already'
              value={draft.what}
              maxLength={160}
              enterKeyHint='done'
              onChange={(event) => edit({ what: event.target.value })}
              className={cn(FIELD, 'mt-5')}
            />

            <div className='mt-3'>
              <WhereLine place={place} onClick={() => setChoosing(true)} />
            </div>
            {sheet && (
              <>
                <p className={cn('mt-3 px-1 text-[14px] leading-5', QUIET)}>
                  {sheet.who}
                  {sheet.worked && ' Worked out by Claude, not checked by anybody.'}
                </p>
                <Forms sheet={sheet} draft={draft} edit={edit} />
                <Wants sheet={sheet} draft={draft} edit={edit} />
              </>
            )}

            <div ref={signBox} className='mt-5'>
              <Sign
                value={draft.signature}
                strokes={strokes}
                wanted={unsigned && !signed}
                onType={(signature) => edit({ signature })}
                onDraw={(next) => {
                  setTrouble('');
                  setStrokes(next);
                }}
              />
            </div>

            <div className={cn('mt-5 border-y', LINE)}>
              <button
                type='button'
                aria-expanded={more}
                onClick={() => setMore(!more)}
                className={cn('flex min-h-14 w-full items-center gap-3 text-left', FOCUS, 'rounded-xl')}
              >
                <span className='text-[16px] font-medium'>More</span>
                <span className={cn('min-w-0 flex-1 truncate text-right text-[14px]', QUIET)}>{summary}</span>
                <ChevronDown
                  size={18}
                  aria-hidden
                  className={cn('shrink-0 transition-transform', QUIET, more && 'rotate-180')}
                />
              </button>
              {more && <More draft={draft} sheet={sheet} edit={edit} />}
            </div>

            <PayWith
              value={source}
              onChange={(next) => {
                setTrouble('');
                setSource(next);
              }}
              variant='select'
              autoSelect
              label='Pay with'
              className={cn('border-b', LINE)}
              appearance={{
                row: 'min-h-15 py-2.5',
                list: 'divide-y divide-[#dfe2e8] dark:divide-[#2d3139]',
                radio: 'size-5 shrink-0 accent-(--go)',
                title: 'text-[16px] font-medium',
                detail: cn('text-[14px]', QUIET),
                add: 'flex w-full items-center gap-3 py-4 text-left text-[15px] font-semibold text-(--co-text)'
              }}
            />
            <dl className='mt-4 space-y-1.5 text-[14px]'>
              {costs.map(({ label, cents, note, units }) => (
                <div key={label} className='flex items-baseline justify-between gap-6'>
                  <dt>
                    {label}
                    {note && <span className={cn('block text-[13px] leading-[18px]', QUIET)}>{note}</span>}
                  </dt>
                  <dd className='text-right tabular-nums'>
                    {sheet ? <Both cents={cents} units={units} currency={sheet.currency} /> : usd(cents)}
                  </dd>
                </div>
              ))}
            </dl>
            <p className={cn('mt-3 text-[13px] leading-[18px]', QUIET)}>
              {sheet &&
                `It exists ${daysOf(draft, sheet) >= 1 ? `in about ${daysText(daysOf(draft, sheet))}` : 'the same day'}. After that, every year: ${sheet.duties
                  .map(({ title, fee }) => `${title}${fee ? `, ${local(fee, sheet.currency)}` : ''}`)
                  .join(
                    '; '
                  )}. Tax on the profit: ${sheet.profit.text.replace(/\.$/, '')}, to ${sheet.taxOffice}. `}
              {!sheet &&
                office &&
                `Every year after that: ${office
                  .yearly(kind)
                  .map(({ label, cents }) => `${whole(cents)} ${label}`)
                  .join(', ')}. `}
              By filing you confirm that everything here is true.
            </p>
          </form>
        </div>
        <div
          className={cn(
            'border-t px-5 pt-3 pb-4 @3xl/company:absolute @3xl/company:right-0 @3xl/company:bottom-0 @3xl/company:w-[460px] @3xl/company:px-8',
            SURFACE,
            LINE
          )}
        >
          {trouble && (
            <p role='alert' className='mb-2.5 text-[14px] leading-5 text-[#b3261e] dark:text-[#ffb4ab]'>
              {trouble}
            </p>
          )}
          <Primary className='w-full' disabled={busy} onClick={() => void submit()}>
            {busy ? (
              <span className='flex items-center justify-center gap-3'>
                <Spinner size={20} /> Checking and paying
              </span>
            ) : (
              `File for ${whole(total)}`
            )}
          </Primary>
        </div>
      </div>
      {choosing && (
        <Where
          at={place}
          onClose={() => setChoosing(false)}
          onPick={(next) => {
            setChoosing(false);
            if (next !== place)
              edit({ place: next, form: undefined, capital: undefined, wants: undefined, name: typed });
          }}
        />
      )}
      {ideas && (
        <Ideas
          what={draft.what}
          tried={name}
          kind={kind}
          country={sheet}
          onClose={() => setIdeas(false)}
          onPick={(picked) => {
            setIdeas(false);
            edit({ name: picked });
          }}
        />
      )}
    </LookContext>
  );
}

function More({
  draft,
  sheet,
  edit
}: {
  draft: ReturnType<typeof newDraft>;
  sheet?: Country;
  edit: (patch: Parameters<typeof editDraft>[0]) => void;
}): React.JSX.Element {
  const { kind, second } = draft;
  return (
    <div className='space-y-5 pt-1 pb-5'>
      <fieldset className={cn(sheet && 'hidden')}>
        <legend className='mb-1.5 text-[15px] font-semibold'>Kind</legend>
        <div className='grid grid-cols-2 gap-2'>
          {KINDS.map(({ id, title, text }) => (
            <label
              key={id}
              className={cn(
                'cursor-pointer rounded-[18px] p-4 has-focus-visible:ring-2 has-focus-visible:ring-(--co-text)',
                kind === id ? 'bg-(--co-soft)' : FILL
              )}
            >
              <span className='flex items-center justify-between text-[16px] font-semibold'>
                {title}
                <input
                  type='radio'
                  name='kind'
                  checked={kind === id}
                  onChange={() => edit({ kind: id, name: plainName(draft.name) })}
                  className='size-5 accent-(--go) outline-none'
                />
              </span>
              <span className='mt-1 block text-[14px] leading-[19px]'>{text}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className='block'>
        <span className='mb-1.5 block text-[15px] font-semibold'>Address</span>
        <input
          value={draft.address ?? homeAddress()}
          maxLength={140}
          onChange={(event) => edit({ address: event.target.value })}
          className={FIELD}
        />
        <span className={cn('mt-1.5 block text-[14px] leading-5', QUIET)}>
          {sheet
            ? `Where you work from. The company itself sits in ${insideOf(sheet)}.`
            : 'Where you work from. The company itself is registered in Delaware, from any country.'}
        </span>
      </label>
      {!sheet && kind === 'C Corporation' && (
        <label className='block'>
          <span className='mb-1.5 block text-[15px] font-semibold'>Shares</span>
          <input
            inputMode='numeric'
            value={draft.shares ? draft.shares.toLocaleString('en-US') : ''}
            onChange={(event) =>
              edit({ shares: Math.min(1_000_000_000, Number(event.target.value.replace(/\D/g, '')) || 0) })
            }
            onBlur={() => draft.shares < 100 && edit({ shares: 10_000_000 })}
            className={cn(FIELD, 'tabular-nums')}
          />
        </label>
      )}
      <Parent draft={draft} edit={edit} />
      {second ? (
        <fieldset>
          <div className='mb-1.5 flex items-center justify-between'>
            <legend className='text-[15px] font-semibold'>Second owner</legend>
            <button
              type='button'
              aria-label='Remove the second owner'
              onClick={() => edit({ second: null })}
              className={cn('-my-2 grid size-10 place-items-center rounded-full', QUIET, FOCUS)}
            >
              <X size={18} aria-hidden />
            </button>
          </div>
          <input
            aria-label='Name of the second owner'
            placeholder='First and last name'
            value={second.name}
            maxLength={60}
            autoComplete='off'
            onChange={(event) => edit({ second: { ...second, name: event.target.value } })}
            className={FIELD}
          />
          <div className='mt-3 flex items-center gap-4 text-[14px]'>
            <span className='w-14 tabular-nums'>You {100 - second.percent}%</span>
            <input
              type='range'
              aria-label='Share of the second owner'
              min={1}
              max={99}
              value={second.percent}
              onChange={(event) => edit({ second: { ...second, percent: Number(event.target.value) } })}
              className='h-8 min-w-0 flex-1 accent-(--go)'
            />
            <span className='w-16 text-right tabular-nums'>They {second.percent}%</span>
          </div>
        </fieldset>
      ) : (
        <Link
          className='flex items-center gap-1.5'
          onClick={() => edit({ second: { name: '', percent: 50 } })}
        >
          <Plus size={17} aria-hidden /> Add a second owner
        </Link>
      )}
    </div>
  );
}

/** Whoever has a company already can put the new one under it. */
function Parent({
  draft,
  edit
}: {
  draft: ReturnType<typeof newDraft>;
  edit: (patch: Parameters<typeof editDraft>[0]) => void;
}): React.JSX.Element | null {
  const { items } = companies.use((s) => ({ items: s.items }));
  const mine = Object.values(items).filter(({ status }) => status === 'active' || status === 'delinquent');
  if (!mine.length) return null;
  return (
    <label className='block'>
      <span className='mb-1.5 block text-[15px] font-semibold'>Owned by</span>
      <span className='relative block'>
        <select
          value={draft.parent ?? ''}
          onChange={(event) => edit({ parent: event.target.value || undefined })}
          className={cn(FIELD, 'appearance-none pr-11')}
        >
          <option value=''>You</option>
          {mine.map(({ id, legalName }) => (
            <option key={id} value={id}>
              {legalName}
            </option>
          ))}
        </select>
        <ChevronDown
          size={18}
          aria-hidden
          className={cn('pointer-events-none absolute top-1/2 right-4 -translate-y-1/2', QUIET)}
        />
      </span>
    </label>
  );
}
