import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Check, FileText, Paperclip, PenLine, Quote, ShieldAlert, X } from 'lucide-react';
import { BrainError } from '@/brain';
import { openApp } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { PayWith } from '@/ui/pay-with';
import { Signature } from '@/ui/signature';
import { Spinner } from '@/ui/spinner';
import {
  cabinet,
  companyById,
  gather,
  outgrown,
  piecesOf,
  putAway,
  questionsOf,
  requests,
  signatureOf,
  waitText
} from '@/world/papers';
import { money, usd } from '@/world/money';
import { draftFor, filling, guessesFor } from '../engine/autofill';
import { attach, createDraft, discardDraft } from '../engine/compose';
import { writtenFor } from '../engine/own-words';
import { messageOf, readMail, worthReading } from '../engine/requests';
import { HOVER, IconButton, INK, LINE, LINK, Pill, QUIET, snack } from './shared';
import type { Id } from '@/contracts/common';
import type { Email } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { PaySource } from '@/contracts/money';
import type { Asked, Need, Piece } from '@/world/papers';

const whole = (cents: number): string => usd(cents).replace('.00', '');

const about = ({ state, costCents, waits, why, signs }: Piece): string =>
  state === 'ready'
    ? ''
    : state === 'order'
      ? [costCents ? whole(costCents) : 'free', waitText(waits)].join(', ')
      : state === 'wait'
        ? 'on its way'
        : state === 'cannot'
          ? (why ?? 'not possible right now')
          : signs
            ? 'you sign it'
            : 'made for you';

/** Quiet card under a mail that asks for something: what it is, what answers it, and one tap that does. */
export function RequestCard({
  item,
  account,
  open
}: {
  item: Email;
  account: SimAccount;
  open: (draftId: Id) => void;
}): React.JSX.Element | null {
  const { kept } = requests.use((s) => ({ kept: s.byId[item.id] }));
  const asked = kept && outgrown(kept) ? undefined : kept;
  const worth = worthReading(item);
  const [reading, setReading] = useState(false);
  useEffect(() => {
    if (asked || !worth) return;
    let on = true;
    // The spinner comes only when it takes a moment: most mail asks for nothing.
    const timer = setTimeout(() => on && setReading(true), 1500);
    void readMail(item)
      .catch((error: unknown) => {
        if (!(error instanceof BrainError)) throw error;
      })
      .finally(() => {
        clearTimeout(timer);
        if (on) setReading(false);
      });
    return () => {
      on = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a mail does not change; its id is enough
  }, [item.id, !!asked, worth]);

  if (!worth || asked?.none || asked?.done) return null;
  if (!asked)
    return reading ? (
      <p role='status' className={cn('mt-5 flex items-center gap-2.5 text-[14px]', QUIET)}>
        <Spinner size={16} /> Looking at what they need
      </p>
    ) : null;
  if (asked.warning)
    return (
      <p className='mt-5 flex items-start gap-3 rounded-2xl bg-[#fce8e6] px-4 py-3 text-[14px] leading-5 text-[#8c1d18] dark:bg-[#601410]/50 dark:text-[#f9dedc]'>
        <ShieldAlert size={19} className='shrink-0' aria-hidden />
        {asked.warning}
      </p>
    );
  return <Card asked={asked} item={item} account={account} open={open} />;
}

function Card({
  asked,
  item,
  account,
  open
}: {
  asked: Asked;
  item: Email;
  account: SimAccount;
  open: (draftId: Id) => void;
}): React.JSX.Element {
  // Papers that arrive and accounts that open change what is possible.
  cabinet.use((s) => s);
  money.use((s) => s.accounts);
  const [without, setWithout] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>(() => guessesFor(asked));
  const [confirm, setConfirm] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [trouble, setTrouble] = useState('');
  const company = asked.companyId ? companyById(asked.companyId) : undefined;
  const pieces = [
    ...new Map(
      asked.needs.flatMap((need) => piecesOf(asked, need)).map((piece) => [piece.id, piece])
    ).values()
  ];
  const chosen = pieces.filter(({ id, state }) => !without.includes(id) && state !== 'cannot');
  const costs = chosen.reduce((sum, { costCents }) => sum + costCents, 0);
  const signs = chosen.filter((piece) => piece.signs);
  const [extra, setExtra] = useState<string[]>([]);
  const questions = [
    ...questionsOf(asked),
    ...extra.map((question) => ({ key: question, question, guess: undefined }))
  ];
  const unanswered = questions.filter(({ key }) => !answers[key]?.trim());

  const go = async (source: PaySource | null): Promise<void> => {
    if (step !== null) return;
    setTrouble('');
    setStep('');
    try {
      const result = await gather(asked, await messageOf(item), {
        without,
        answers,
        source,
        onStep: setStep
      });
      if (!result.ok) {
        const { message, question } = result;
        if (question) {
          setExtra((all) => [...new Set([...all, question])]);
          setConfirm(false);
        }
        return setTrouble(message);
      }
      const { attachments, problem } = await attach(
        result.files.map(({ url, name, mime }) => ({ url, name, mime }))
      );
      const old = draftFor(item.id);
      const filled = createDraft(
        { answers: { mailId: item.id, kind: 'reply' }, text: result.text, attachments },
        account
      );
      if (filled)
        writtenFor(filled.id, result.text, result.files, {
          companyId: asked.companyId,
          recipient: asked.who
        });
      if (problem) snack(problem);
      if (old && filled) discardDraft(old.id);
      if (filled) open(filled.id);
      setConfirm(false);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (!(error instanceof BrainError)) console.error(error);
      setTrouble(error instanceof BrainError ? error.message : 'Something went wrong. Try again.');
    } finally {
      setStep(null);
    }
  };
  const start = (): void => {
    if (unanswered.length) return setTrouble(`Answer first: ${unanswered[0].question}`);
    setTrouble('');
    if (costs || signs.length) setConfirm(true);
    else void go(null);
  };
  /** Gmail is at it by itself, or has already finished. */
  const byItself = filling.use((s) => s.step[item.id]);
  const draft = draftFor(item.id);
  const now = step ?? byItself;
  const busy = now !== undefined && now !== null;
  /** Something was changed on the card after the reply had been filled out. */
  const suggested = guessesFor(asked);
  const changed = !!without.length || Object.entries(answers).some(([key, text]) => text !== suggested[key]);
  const label = busy
    ? now
      ? `Filling out: ${now}`
      : 'One moment'
    : draft
      ? changed
        ? 'Fill it out again'
        : 'Check and send'
      : chosen.length
        ? 'Attach and reply'
        : 'Reply';

  return (
    <section
      aria-label={`What ${asked.who} needs`}
      className={cn('mt-6 overflow-hidden rounded-2xl border', LINE)}
    >
      <div className='flex items-start gap-2 pt-1.5 pr-1.5 pl-4'>
        <h2 className='line-clamp-2 min-w-0 flex-1 py-2 text-[16px] leading-[21px] font-medium'>
          {asked.who} needs {asked.needs.length === 1 ? 'one thing' : `${asked.needs.length} things`}
        </h2>
        <IconButton label='Hide this' onClick={() => putAway(asked.id)}>
          <X size={18} />
        </IconButton>
      </div>
      <ul className='px-4 pb-1'>
        {asked.needs.map((need, i) => (
          <Line
            key={i}
            need={need}
            companyId={asked.companyId}
            pieces={piecesOf(asked, need)}
            without={without}
            toggle={(id) =>
              setWithout((all) => (all.includes(id) ? all.filter((one) => one !== id) : [...all, id]))
            }
          />
        ))}
      </ul>
      {questions.map(({ key, question, guess }) => (
        <label key={key} className='mx-4 mb-3 block'>
          <span className='text-[14px] font-medium'>{question}</span>
          {guess && answers[key] === guess && (
            <span className={cn('ml-2 text-[13px]', QUIET)}>suggested, change it if you like</span>
          )}
          <textarea
            value={answers[key] ?? ''}
            rows={Math.min(6, Math.max(1, Math.ceil((answers[key] ?? '').length / 34)))}
            maxLength={500}
            onChange={(event) => {
              setTrouble('');
              setAnswers((all) => ({ ...all, [key]: event.target.value }));
            }}
            className={cn(
              'mt-1.5 block w-full resize-none rounded-lg border bg-transparent px-3.5 py-3 text-[16px] leading-[22px] outline-none focus:border-[#0b57d0] focus:ring-1 focus:ring-[#0b57d0] dark:focus:border-[#a8c7fa] dark:focus:ring-[#a8c7fa]',
              'border-[#747775] dark:border-[#8e918f]'
            )}
          />
        </label>
      ))}
      {trouble && !confirm && (
        <p role='alert' className='mx-4 mb-3 text-[14px] leading-5 text-[#b3261e] dark:text-[#f2b8b5]'>
          {trouble}
        </p>
      )}
      {draft && !changed && !busy && (
        <p className='mx-4 mb-3 text-[14px] leading-5'>
          {draft.attachments?.length
            ? `Filled out and attached: ${draft.attachments.length} ${draft.attachments.length === 1 ? 'file' : 'files'}. Your reply is written.`
            : 'Your reply is begun.'}
        </p>
      )}
      <div className='px-4 pt-1 pb-4'>
        <button
          type='button'
          onClick={() => (draft && !changed ? open(draft.id) : start())}
          disabled={busy}
          className='flex h-11 max-w-full items-center gap-2.5 rounded-full bg-[#0b57d0] px-6 text-[14px] font-medium text-white hover:shadow-md disabled:opacity-75 dark:bg-[#a8c7fa] dark:text-[#062e6f]'
        >
          {busy ? (
            <Spinner size={16} />
          ) : (
            (draft?.attachments?.length || chosen.length > 0) && <Paperclip size={17} aria-hidden />
          )}
          <span className='truncate'>{label}</span>
        </button>
      </div>
      {confirm && company && (
        <Dialog
          open
          label='Sign and attach'
          placement='sheet'
          onClose={() => !busy && setConfirm(false)}
          className={cn(
            'font-google max-h-[92cqh] w-full max-w-[520px] overflow-y-auto rounded-t-[28px] bg-white px-6 pt-6 pb-6 dark:bg-[#1e1f20]',
            INK
          )}
        >
          <Confirm
            companyId={company.id}
            legalName={company.legalName}
            costs={chosen.filter(({ costCents }) => costCents > 0)}
            signs={signs}
            busy={busy}
            label={label}
            trouble={trouble}
            onGo={(source) => void go(source)}
            onClose={() => setConfirm(false)}
          />
        </Dialog>
      )}
    </section>
  );
}

function Line({
  need,
  companyId,
  pieces,
  without,
  toggle
}: {
  need: Need;
  companyId?: Id;
  pieces: Piece[];
  without: string[];
  toggle: (id: string) => void;
}): React.JSX.Element {
  return (
    <li className={cn('border-b py-2.5 last:border-0', LINE)}>
      <p className={cn('text-[13px] leading-[18px]', QUIET)}>{need.text}</p>
      {need.fact && !pieces.some(({ state }) => state !== 'cannot') && (
        <p className='mt-1 flex items-start gap-2.5 text-[15px] leading-[21px] [overflow-wrap:anywhere]'>
          <Quote size={15} className={cn('mt-[3px] shrink-0', QUIET)} aria-hidden />
          {need.fact}
        </p>
      )}
      {pieces.map((piece) => {
        const out = without.includes(piece.id);
        const detail = about(piece);
        return (
          <button
            key={piece.id}
            type='button'
            role='checkbox'
            aria-checked={!out && piece.state !== 'cannot'}
            disabled={piece.state === 'cannot'}
            onClick={() => toggle(piece.id)}
            className={cn(
              '-mx-2 flex min-h-11 w-[calc(100%+16px)] items-center gap-2.5 rounded-lg px-2 text-left',
              HOVER
            )}
          >
            {piece.signs ? (
              <PenLine size={17} className={cn('shrink-0', QUIET)} aria-hidden />
            ) : (
              <FileText size={17} className={cn('shrink-0', QUIET)} aria-hidden />
            )}
            <span className={cn('min-w-0 flex-1', (out || piece.state === 'cannot') && 'opacity-55')}>
              <span className={cn('block truncate text-[15px]', out && 'line-through')}>{piece.title}</span>
              {detail && <span className={cn('block text-[13px] leading-[17px]', QUIET)}>{detail}</span>}
            </span>
            {piece.state !== 'cannot' && (
              <span
                className={cn(
                  'grid size-[18px] shrink-0 place-items-center rounded-[3px] border-2',
                  out
                    ? 'border-[#444746] dark:border-[#c4c7c5]'
                    : 'border-[#0b57d0] bg-[#0b57d0] text-white dark:border-[#a8c7fa] dark:bg-[#a8c7fa] dark:text-[#062e6f]'
                )}
              >
                {!out && <Check size={14} strokeWidth={3} aria-hidden />}
              </span>
            )}
          </button>
        );
      })}
      {need.lacks && (
        <button
          type='button'
          onClick={() =>
            need.lacks === 'bank'
              ? openApp('bank', '/open/business-complete')
              : openApp('company', companyId ? `/c/${companyId}` : '/')
          }
          className={cn('mt-1 min-h-11 text-left text-[14px] font-medium', LINK)}
        >
          {need.lacks === 'bank' ? 'Open a business account' : 'Get a web address and a website'}
        </button>
      )}
      {need.outside && (
        <button
          type='button'
          onClick={() =>
            openApp(
              'company',
              `/legal?need=${encodeURIComponent(`${need.outside!.title} from ${need.outside!.issuer}`)}`
            )
          }
          className={cn('mt-1 min-h-11 text-left text-[14px] font-medium', LINK)}
        >
          Get {need.outside.title} from {need.outside.issuer}
        </button>
      )}
    </li>
  );
}

/** Once, for everything: what is signed, what it costs, how it is paid. */
function Confirm({
  companyId,
  legalName,
  costs,
  signs,
  busy,
  label,
  trouble,
  onGo,
  onClose
}: {
  companyId: Id;
  legalName: string;
  costs: Piece[];
  signs: Piece[];
  busy: boolean;
  label: string;
  trouble: string;
  onGo: (source: PaySource | null) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const hand = signatureOf(companyId);
  const total = costs.reduce((sum, { costCents }) => sum + costCents, 0);
  return (
    <>
      <h2 className='text-[22px] leading-7'>{signs.length ? 'Sign once for all' : 'Pay and attach'}</h2>
      {signs.length > 0 && (
        <>
          <p className={cn('mt-2 text-[14px] leading-5', QUIET)}>
            For {legalName}: {signs.map(({ title }) => title).join(', ')}
          </p>
          <div className='mt-4 flex h-[76px] items-center justify-center rounded-2xl bg-[#f0f4f9] dark:bg-[#282a2c]'>
            <Signature strokes={hand?.strokes} name={hand?.name} />
          </div>
        </>
      )}
      {total > 0 && (
        <>
          <dl className='mt-4 space-y-1 text-[14px] leading-5'>
            {costs.map(({ id, title, issuer, costCents }) => (
              <div key={id} className='flex justify-between gap-4'>
                <dt>
                  {title}
                  <span className={cn('block text-[13px]', QUIET)}>{issuer}</span>
                </dt>
                <dd className='tabular-nums'>{usd(costCents)}</dd>
              </div>
            ))}
          </dl>
          <PayWith
            value={source}
            onChange={setSource}
            variant='select'
            autoSelect
            label='Pay with'
            className={cn('mt-3 border-y', LINE)}
            appearance={{
              row: 'min-h-14 py-2',
              title: 'text-[15px]',
              detail: cn('text-[13px]', QUIET),
              add: cn('flex w-full items-center gap-3 py-3.5 text-left text-[14px] font-medium', LINK)
            }}
          />
        </>
      )}
      {trouble && (
        <p role='alert' className='mt-3 text-[14px] leading-5 text-[#b3261e] dark:text-[#f2b8b5]'>
          {trouble}
        </p>
      )}
      <div className='mt-6 flex items-center justify-end gap-1'>
        <Pill onClick={onClose} disabled={busy}>
          Cancel
        </Pill>
        <Pill
          primary
          disabled={busy || (total > 0 && !source)}
          onClick={() => onGo(source)}
          className='max-w-[75%]'
        >
          <span className='block truncate'>
            {busy
              ? label
              : total
                ? `${signs.length ? 'Sign, pay' : 'Pay'} ${whole(total)} and attach`
                : 'Sign and attach'}
          </span>
        </Pill>
      </div>
    </>
  );
}
