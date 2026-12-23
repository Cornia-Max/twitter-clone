import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, ArrowUp, ChevronDown, Clock, FileText, Mic, Square } from 'lucide-react';
import { clock, useNow } from '@/kernel/clock';
import { BrainError } from '@/brain';
import { openApp } from '@/os/api';
import { Spinner } from '@/ui/spinner';
import { usd } from '@/world/money';
import { cabinet, dropOrder, GROUPS, kindsFor, isOrganisation, lineOf, planPaper, requests, waitText } from '@/world/papers';
import { closeEar, earState, openEar, takeWords } from '@/world/voice/ear';
import { desk } from '../../engine/state';
import { faceOf } from '../face';
import { FILL, FOCUS, LookContext, QUIET, SURFACE, useLook } from '../look';
import { Link, Row } from '../parts';
import { PaperSheet } from './sheet';
import type { Company } from '@/contracts/company';
import type { Line, Paper, PaperOrder, Plan } from '@/world/papers';

const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });
const whole = (cents: number): string => usd(cents).replace('.00', '');

export type Chosen =
  { line: Line } | { plan: Exclude<Plan, { by: 'exists' }>; request: string } | { paper: Paper };

const detailOf = ({ state, stale, paper, order, costCents, kind, cannot }: Line): string =>
  state === 'ready'
    ? `Ready${paper ? `, ${day(paper.at)}` : ''}`
    : state === 'ordered' && order
      ? `On its way, ${order.dueAt > clock.now() ? waitText(order.dueAt - clock.now()) : 'any moment'}`
      : state === 'cannot'
        ? (cannot?.text ?? 'Not possible right now')
        : stale
          ? `${stale}, ${costCents ? `new for ${whole(costCents)}` : 'make it new'}`
          : state === 'order'
            ? `${costCents ? whole(costCents) : 'Free'}, ${waitText(kind.waits ?? 0)}`
            : kind.why;

function PaperRow({ line, onOpen }: { line: Line; onOpen: () => void }): React.JSX.Element {
  const ready = line.state === 'ready';
  return (
    <Row
      icon={
        line.state === 'ordered' ? (
          <Clock size={21} strokeWidth={1.8} className={cn('shrink-0', QUIET)} aria-hidden />
        ) : (
          <FileText
            size={21}
            strokeWidth={1.8}
            className={cn('shrink-0', ready ? 'text-(--co-text)' : QUIET)}
            aria-hidden
          />
        )
      }
      title={line.title}
      detail={detailOf(line)}
      onClick={onOpen}
    />
  );
}

export function Legal({
  company,
  wish,
  back,
  home
}: {
  company: Company;
  /** What somebody was sent here for, in words. */
  wish: string;
  back: () => void;
  home: () => void;
}): React.JSX.Element {
  useNow(15_000);
  const { items, orders } = cabinet.use((s) => s);
  const { logos } = desk.use((s) => ({ logos: s.logos }));
  const { all: asked } = requests.use((s) => ({ all: s.byId }));
  const look = useLook(company.name, faceOf(company, logos[company.id]).colour);
  const [open, setOpen] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [need, setNeed] = useState(wish);
  const [thinking, setThinking] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [listening, setListening] = useState(false);
  const { words, status } = earState.use((s) => ({ words: s.words, status: s.status }));

  const kinds = kindsFor(company);
  const lines = kinds.map((kind) => lineOf(company, kind));
  const waiting = Object.values(asked)
    .filter(({ companyId, none, done, warning }) => companyId === company.id && !none && !done && !warning)
    .sort((a, b) => b.at - a.at)
    .slice(0, 3);
  const others = Object.values(items)
    .filter(({ companyId, kind }) => companyId === company.id && kind === 'other')
    .sort((a, b) => b.at - a.at);
  const deals = Object.values(items)
    .filter(
      ({ companyId, kind }) =>
        companyId === company.id && kinds.some(({ id, group }) => id === kind && group === 'deals')
    )
    .sort((a, b) => b.at - a.at);
  const underway = Object.values(orders)
    .filter(({ companyId }) => companyId === company.id)
    .sort((a, b) => b.at - a.at);
  const stale = lines.filter((line) => line.stale);

  const plan = async (text: string): Promise<void> => {
    const request = text.trim();
    if (!request || thinking) return;
    setTrouble('');
    setThinking(true);
    try {
      const found = await planPaper(
        company,
        request,
        lines.map(({ kind, title }) => ({ id: kind.id, title }))
      );
      if (found.by === 'exists') setChosen({ line: lines.find(({ kind }) => kind.id === found.kind)! });
      else setChosen({ plan: found, request });
      setNeed('');
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      setTrouble(error.message);
    } finally {
      setThinking(false);
    }
  };
  const stop = (): void => {
    const heard = takeWords();
    closeEar();
    setListening(false);
    if (heard) void plan(heard);
  };
  const listen = (): void => {
    setListening(true);
    openEar({
      onTurn: (text) => {
        closeEar();
        setListening(false);
        setNeed(text);
        void plan(text);
      }
    });
  };

  return (
    <LookContext value={look}>
      <div
        style={look}
        className='@container/legal no-scrollbar relative h-full overflow-y-auto bg-(--desk) font-google text-[#15181d] dark:text-[#eceef2]'
      >
        <div className='sticky top-0 z-10 flex items-center gap-1 bg-(--desk) px-2 py-1.5'>
          <button
            type='button'
            aria-label='Back'
            onClick={back}
            className={cn('grid size-12 place-items-center rounded-full', FOCUS)}
          >
            <ArrowLeft size={22} aria-hidden />
          </button>
          <button
            type='button'
            onClick={home}
            className={cn('truncate rounded-md px-1 text-[15px] font-medium', QUIET, FOCUS)}
          >
            {company.legalName}
          </button>
        </div>
        <div className='mx-auto max-w-[640px] space-y-3 pb-10'>
          <h1 className='px-6 pt-1 pb-1 text-[32px] leading-9 font-semibold tracking-[-0.03em]'>Legal</h1>

          {isOrganisation(company) && (
            <p className={cn('px-6 pb-1 text-[14px] leading-5', QUIET)}>
              Papers of {company.name} for this game. Every page is marked as simulated.
            </p>
          )}
          <form
            className={cn('mx-3 rounded-[28px] p-2.5', SURFACE)}
            onSubmit={(event) => {
              event.preventDefault();
              void plan(need);
            }}
          >
            <div className={cn('flex items-center gap-1 rounded-[20px] pl-4', FILL)}>
              <input
                aria-label='What paper do you need?'
                placeholder={listening ? 'Listening' : 'Any paper, in your words'}
                value={listening ? words : need}
                readOnly={listening}
                maxLength={600}
                onChange={(event) => setNeed(event.target.value)}
                className='h-13 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#6c7481] dark:placeholder:text-[#8f97a5]'
              />
              {need.trim() || thinking ? (
                <button
                  type='submit'
                  aria-label='Make it'
                  disabled={thinking}
                  className={cn(
                    'm-1 grid size-11 place-items-center rounded-full bg-(--go) text-(--go-on)',
                    FOCUS
                  )}
                >
                  {thinking ? <Spinner size={20} /> : <ArrowUp size={21} aria-hidden />}
                </button>
              ) : (
                status !== 'missing' && (
                  <button
                    type='button'
                    aria-label={listening ? 'Done speaking' : 'Say it'}
                    onClick={listening ? stop : listen}
                    className={cn(
                      'm-1 grid size-11 place-items-center rounded-full',
                      listening && 'bg-(--go) text-(--go-on)',
                      FOCUS
                    )}
                  >
                    {listening ? (
                      <Square size={15} fill='currentColor' aria-hidden />
                    ) : (
                      <Mic size={21} aria-hidden />
                    )}
                  </button>
                )
              )}
            </div>
            {(trouble || (listening && ['denied', 'silent', 'missing'].includes(status))) && (
              <p
                role='alert'
                className='px-4 pt-2.5 pb-1 text-[14px] leading-5 text-[#b3261e] dark:text-[#ffb4ab]'
              >
                {trouble ||
                  (status === 'denied'
                    ? 'The microphone is switched off for this page. Type it instead.'
                    : 'This device cannot listen right now. Type it instead.')}
              </p>
            )}
          </form>

          {(waiting.length > 0 || underway.length > 0 || stale.length > 0) && (
            <Group title='Needed now'>
              {waiting.map((one) => (
                <Row
                  key={one.id}
                  title={`${one.who} needs ${one.needs.length} ${one.needs.length === 1 ? 'thing' : 'things'}`}
                  detail={one.needs
                    .slice(0, 3)
                    .map(({ text }) => text)
                    .join(', ')}
                  onClick={() => openApp(one.app, one.path)}
                />
              ))}
              {underway.map((order) => (
                <Underway key={order.id} order={order} />
              ))}
              {stale.map((line) => (
                <PaperRow key={line.kind.id} line={line} onOpen={() => setChosen({ line })} />
              ))}
            </Group>
          )}

          {GROUPS.map(({ id, title, hint }) => {
            const mine = lines.filter(({ kind }) => kind.group === id);
            const shown = open === id;
            const ready = mine.filter(({ state }) => state === 'ready').length;
            return (
              <section key={id} className={cn('mx-3 overflow-hidden rounded-[28px]', SURFACE)}>
                <button
                  type='button'
                  aria-expanded={shown}
                  onClick={() => setOpen(shown ? null : id)}
                  className={cn(
                    'flex w-full items-center gap-3 px-5 py-4 text-left focus-visible:ring-inset active:bg-black/4 dark:active:bg-white/5',
                    FOCUS
                  )}
                >
                  <span className='min-w-0 flex-1'>
                    <span className='block text-[18px] font-semibold tracking-[-0.01em]'>{title}</span>
                    <span className={cn('block text-[14px] leading-5', QUIET)}>
                      {ready && !shown ? `${ready} of ${mine.length} ready` : hint}
                    </span>
                  </span>
                  <ChevronDown
                    size={20}
                    className={cn('shrink-0 transition-transform', QUIET, shown && 'rotate-180')}
                    aria-hidden
                  />
                </button>
                {shown && (
                  <div className='pb-2'>
                    {mine.map((line) => (
                      <PaperRow key={line.kind.id} line={line} onOpen={() => setChosen({ line })} />
                    ))}
                  </div>
                )}
              </section>
            );
          })}

          {others.length + deals.length > 0 && (
            <Group title='Made for somebody'>
              {[...deals, ...others]
                .sort((a, b) => b.at - a.at)
                .slice(0, 30)
                .map((paper) => (
                  <Row
                    key={paper.id}
                    icon={
                      <FileText
                        size={21}
                        strokeWidth={1.8}
                        className='shrink-0 text-(--co-text)'
                        aria-hidden
                      />
                    }
                    title={paper.title}
                    detail={`${paper.issuer ? `${paper.issuer}, ` : ''}${day(paper.at)}`}
                    onClick={() => setChosen({ paper })}
                  />
                ))}
            </Group>
          )}
        </div>
      </div>
      {chosen && <PaperSheet company={company} chosen={chosen} onClose={() => setChosen(null)} />}
    </LookContext>
  );
}

function Underway({ order }: { order: PaperOrder }): React.JSX.Element {
  return (
    <Row
      icon={<Clock size={21} strokeWidth={1.8} className={cn('shrink-0', QUIET)} aria-hidden />}
      title={order.title}
      detail={
        order.refused
          ? `${order.issuer} said no: ${order.refused}`
          : `From ${order.issuer}, ${order.dueAt > clock.now() ? waitText(order.dueAt - clock.now()) : 'any moment'}`
      }
      end={order.refused ? <Link onClick={() => dropOrder(order.id)}>OK</Link> : <span />}
    />
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className={cn('mx-3 overflow-hidden rounded-[28px] pt-4 pb-2', SURFACE)}>
      <h2 className='px-5 pb-1 text-[18px] font-semibold tracking-[-0.01em]'>{title}</h2>
      {children}
    </section>
  );
}
