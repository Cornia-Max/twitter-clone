import { useState } from 'react';
import cn from 'clsx';
import { BrainError } from '@/brain';
import { openApp, share, toast } from '@/os/api';
import { parseVfsUrl } from '@/ui/media-url';
import { Spinner } from '@/ui/spinner';
import { Signature } from '@/ui/signature';
import { usd } from '@/world/money';
import {
  isOrganisation,
  lineOf,
  makePaper,
  orderPaper,
  PaperQuestion,
  signatureOf,
  signerOf,
  tell,
  waitText
} from '@/world/papers';
import { desk } from '../../engine/state';
import { FILL, FOCUS, QUIET } from '../look';
import { Primary, Quiet, Sheet } from '../parts';
import { Paying } from '../paying';
import { Sign } from '../sign';
import type { Company } from '@/contracts/company';
import type { PaySource } from '@/contracts/money';
import type { Paper } from '@/world/papers';
import type { Chosen } from './index';

const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });

export function openPaper(url: string): void {
  const place = parseVfsUrl(url);
  if (place)
    openApp(
      'files',
      `/open?volume=${encodeURIComponent(place.volume)}&path=${encodeURIComponent(place.path)}`
    );
}

/** One paper: what it is for, what it takes, and the one button that gets it. */
export function PaperSheet({
  company,
  chosen,
  onClose
}: {
  company: Company;
  chosen: Chosen;
  onClose: () => void;
}): React.JSX.Element {
  const line = 'line' in chosen ? lineOf(company, chosen.line.kind) : undefined;
  const plan = 'plan' in chosen ? chosen.plan : undefined;
  const [made, setMade] = useState<Paper | null>('paper' in chosen ? chosen.paper : null);
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<string[]>([]);
  const title = made?.title ?? line?.title ?? plan?.title ?? '';
  const questions = [...(line?.asks ?? []), ...extra];
  const signs = line?.signs ?? false;
  /** Issued by somebody else: also when there is one already, nobody writes the next one themselves. */
  const ordering = line?.state === 'order' || (again && line?.kind.by === 'issuer');
  const costs = ordering ? (line?.costCents ?? 0) : plan?.by === 'issued' ? plan.costCents : 0;
  const issuer = ordering ? line?.kind.issuer?.(company) : plan?.by === 'issued' ? plan.issuer : undefined;
  /** The company pays for its papers itself. */
  const itself = isOrganisation(company);
  const waits = ordering ? (line?.kind.waits ?? 0) : plan?.by === 'issued' ? plan.waits : 0;
  const ready = made ?? (line?.state === 'ready' && !again ? (line.paper ?? 'filed') : null);

  const run = async (work: () => Promise<Paper | undefined>): Promise<void> => {
    if (busy) return;
    if (questions.some((question) => !answers[question]?.trim())) return setTrouble('Answer this first.');
    setTrouble('');
    setBusy(true);
    try {
      const paper = await work();
      if (paper) setMade(paper);
    } catch (error) {
      if (error instanceof PaperQuestion) setExtra((all) => [...new Set([...all, error.question])]);
      else if (error instanceof Error) setTrouble(error.message);
      if (!(error instanceof Error)) throw error;
      if (!(error instanceof BrainError || error instanceof PaperQuestion)) console.error(error);
    } finally {
      setBusy(false);
    }
  };
  const make = (): Promise<void> =>
    run(() => {
      const said = questions.map((question) => ({ question, answer: answers[question].trim() }));
      // What is true of the company is asked once. What one contract is about is only for that contract.
      if (line && line.kind.by !== 'words')
        for (const { question, answer } of said) tell(company.id, question, answer);
      return makePaper(
        company.id,
        line
          ? {
              kind: line.kind.id,
              answers: said,
              brief: said.map(({ question, answer }) => `${question} ${answer}`).join('\n')
            }
          : {
              kind: 'other',
              title: plan?.title,
              brief: 'request' in chosen ? chosen.request : undefined,
              answers: said
            }
      );
    });
  const order = (source: PaySource | null): Promise<void> =>
    run(async () => {
      const result = await orderPaper(
        company.id,
        {
          kind: line?.kind.id ?? 'other',
          title,
          issuer: issuer ?? '',
          brief: 'request' in chosen ? chosen.request : '',
          costCents: costs,
          waits
        },
        source
      );
      if (!result.ok) {
        setTrouble(result.message);
        return undefined;
      }
      if (result.paper) return result.paper;
      toast(`${issuer} is on it. You get a notification.`);
      onClose();
      return undefined;
    });
  const show = async (): Promise<void> => {
    const paper =
      ready && ready !== 'filed' ? ready : line && (await makePaper(company.id, { kind: line.kind.id }));
    if (!paper) return;
    openPaper(paper.url);
    onClose();
  };
  const send = async (): Promise<void> => {
    const paper =
      ready && ready !== 'filed' ? ready : line && (await makePaper(company.id, { kind: line.kind.id }));
    if (paper) await share({ title: `${paper.title}, ${company.legalName}`, media: paper.url });
  };

  return (
    <Sheet title={title} onClose={onClose} className='px-6'>
      <p className={cn('text-[15px] leading-[21px]', QUIET)}>
        {line?.kind.why ??
          (plan?.by === 'issued'
            ? plan.check
            : made
              ? itself
                ? 'On file. Gmail attaches it by itself when somebody asks for it.'
                : 'On file, and in Files and Drive too.'
              : 'Written for you from what is true about your company.')}
      </p>

      {ready ? (
        <>
          {ready !== 'filed' && (
            <p className={cn('mt-1 text-[14px] leading-5', QUIET)}>
              {[
                ready.issuer && `From ${ready.issuer}`,
                `${ready.signed ? 'Signed on ' : ''}${day(ready.at)}`,
                ready.until && `good until ${day(ready.until)}`
              ]
                .filter(Boolean)
                .join(', ')}
            </p>
          )}
          <div className='mt-5 grid grid-cols-2 gap-3'>
            <Primary onClick={() => void show()}>Open</Primary>
            <Quiet onClick={() => void send()}>Send</Quiet>
          </div>
          {line && line.kind.by !== 'register' && !made && (
            <Quiet className='mt-3 w-full' onClick={() => setAgain(true)}>
              {line.kind.by === 'issuer' ? 'Get a new one' : 'Make a new one'}
            </Quiet>
          )}
        </>
      ) : line?.state === 'cannot' && line.cannot ? (
        <div className='mt-4'>
          <p className='text-[16px] leading-[22px]'>{line.cannot.text}</p>
          {line.cannot.app && (
            <Primary className='mt-5 w-full' onClick={() => openApp(line.cannot!.app!, line.cannot!.path)}>
              Open an account
            </Primary>
          )}
        </div>
      ) : line?.state === 'ordered' && line.order ? (
        <p className='mt-4 text-[16px] leading-[22px]'>
          {line.order.issuer} is working on it. It comes{' '}
          {waitText(Math.max(0, line.order.dueAt - Date.now()))}.
        </p>
      ) : (
        <>
          {questions.map((question) => (
            <label key={question} className='mt-4 block'>
              <span className='text-[15px] leading-5 font-semibold'>{question}</span>
              <textarea
                value={answers[question] ?? ''}
                rows={2}
                maxLength={800}
                onChange={(event) => {
                  setTrouble('');
                  setAnswers((all) => ({ ...all, [question]: event.target.value }));
                }}
                className={cn(
                  'mt-2 block w-full resize-none rounded-[16px] px-4 py-3 text-[16px] leading-[22px] outline-none focus-visible:ring-2 focus-visible:ring-(--co-text)',
                  FILL
                )}
              />
            </label>
          ))}
          {signs && <MySignature company={company} />}
          {trouble && (
            <p role='alert' className='mt-3 text-[14px] leading-5 text-[#b3261e] dark:text-[#ffb4ab]'>
              {trouble}
            </p>
          )}
          {issuer ? (
            <>
              <dl className='mt-4 space-y-1.5 text-[15px]'>
                {[
                  ['From', issuer],
                  ['Costs', costs ? `${usd(costs)}${itself ? `, paid by ${company.name}` : ''}` : 'Nothing'],
                  ['Comes', waitText(waits)]
                ].map(([label, value]) => (
                  <div key={label} className='flex justify-between gap-6'>
                    <dt className={QUIET}>{label}</dt>
                    <dd className='text-right'>{value}</dd>
                  </div>
                ))}
              </dl>
              {costs > 0 && !itself ? (
                <Paying
                  total={costs}
                  busy={busy}
                  label={`Get it for ${usd(costs).replace('.00', '')}`}
                  onPay={(source) => void order(source)}
                />
              ) : (
                <Primary className='mt-5 w-full' disabled={busy} onClick={() => void order(null)}>
                  {busy ? 'One moment' : 'Get it'}
                </Primary>
              )}
            </>
          ) : (
            <Primary
              className='mt-5 flex w-full items-center justify-center gap-2.5'
              disabled={busy}
              onClick={() => void make()}
            >
              {busy && <Spinner size={18} />}
              {busy ? 'Writing it' : signs ? 'Sign and make it' : 'Make it'}
            </Primary>
          )}
        </>
      )}
    </Sheet>
  );
}

/** What was drawn when the company was founded. Drawn once here if there is none. */
function MySignature({ company }: { company: Company }): React.JSX.Element {
  const { strokes } = desk.use((s) => ({ strokes: s.strokes[company.id] }));
  const [drawing, setDrawing] = useState(false);
  const name = signatureOf(company.id)?.name ?? signerOf(company).name;
  if (drawing)
    return (
      <div className='mt-4'>
        <Sign
          value={name}
          strokes={strokes ?? ''}
          wanted={false}
          onType={() => undefined}
          onDraw={(next) => {
            if (next === null) setDrawing(false);
            desk.set((s) => {
              if (next) s.strokes[company.id] = next;
              else delete s.strokes[company.id];
            });
          }}
        />
      </div>
    );
  return (
    <button
      type='button'
      aria-label='Change your signature'
      onClick={() => setDrawing(true)}
      className={cn('mt-4 flex h-[76px] w-full items-center justify-center rounded-[20px]', FILL, FOCUS)}
    >
      <Signature strokes={strokes} name={name} />
    </button>
  );
}
