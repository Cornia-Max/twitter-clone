import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import {
  Check,
  ChevronDown,
  Download,
  EllipsisVertical,
  FileText,
  MessageSquarePlus,
  Printer,
  Sparkle,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { openApp, toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { useActor } from '@/world/actors';
import { useAgreement } from '@/world/agreements';
import { consent, decline, finishSigning, markViewed } from '../engine/envelopes';
import { deals } from '../engine/state';
import { AdoptDialog } from './adopt';
import { historyOf } from '../engine/document';
import { downloadPdf, printPaper } from './files';
import { OverviewPanel } from './overview-panel';
import { fieldsOf, Paper } from './paper';
import { Button, Empty, INPUT, Logo, longDate, Menu, Out, ROOT, usDate, usTime } from './parts';
import { STATUS, statusOf } from './rows';
import css from './deals.module.css';
import type { Agreement } from '@/contracts/agreements';
import type { MenuEntry } from '@/ui/menu';
import type { SignatureStyle } from '../engine/state';

interface SignProps {
  id: string;
  go: (to: string) => void;
}

const DISCLOSURE =
  'By ticking the box you agree to receive this document and all notices about it electronically and to sign it electronically. You can withdraw this at any time by declining to sign, and ask the sender for a paper copy. You need a current browser and an email address.';

export function SignPage({ id, go }: SignProps): React.JSX.Element {
  const agreement = useAgreement(id);
  if (!agreement)
    return (
      <div className='flex h-full flex-col bg-[#f7f6f7]'>
        <header className='flex h-16 items-center bg-white px-6'>
          <Logo />
        </header>
        <Empty title='We could not find this document'>
          The link may be old, or the envelope was sent to somebody else.
        </Empty>
      </div>
    );
  return <Ceremony key={id} agreement={agreement} go={go} />;
}

function Ceremony({ agreement, go }: { agreement: Agreement; go: SignProps['go'] }): React.JSX.Element {
  const { id, title, counterpartyName: them, counterpartyEmail, message } = agreement;
  const { envelope, known } = deals.use((s) => ({ envelope: s.envelopes[id], known: s.signature }));
  const actor = useActor(agreement.counterpartyId);
  const status = statusOf(agreement);
  const mayAct = status === 'sign';
  const [agreed, setAgreed] = useState(!!envelope?.consentedAt);
  const active = mayAct && !!envelope?.consentedAt;

  const [style, setStyle] = useState<SignatureStyle | null>(null);
  const [filled, setFilled] = useState<Set<string>>(new Set());
  const [started, setStarted] = useState(false);
  const [wanted, setWanted] = useState<string | null>(null);
  const [panel, setPanel] = useState<'overview' | 'pages' | null>(null);
  const [dialog, setDialog] = useState<'decline' | 'history' | 'disclosure' | 'done' | null>(null);
  const [zoom, setZoom] = useState(1);
  const [tagTop, setTagTop] = useState<number | null>(null);
  const [finishing, setFinishing] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);

  const fields = fieldsOf(agreement.text);
  const next = fields.find((key) => !filled.has(key));

  useEffect(() => {
    if (mayAct) markViewed(id);
  }, [id, mayAct]);

  // The yellow tag at the left edge stands beside the next field, or at the top before starting.
  useEffect(() => {
    if (!active || !next) return;
    const place = (): void => {
      const field = paper.current?.querySelector(`[data-field="${next}"]`);
      const box = scroller.current;
      if (!field || !box) return;
      const top = field.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      setTagTop(started ? top : 24);
    };
    place();
    const observer = new ResizeObserver(place);
    if (paper.current) observer.observe(paper.current);
    return () => observer.disconnect();
  }, [active, next, started, zoom, panel]);

  const show = (key: string): void =>
    paper.current
      ?.querySelector(`[data-field="${key}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });

  const fill = (key: string): void => {
    if (!active) return;
    if (!style) return setWanted(key);
    const now = new Set(filled).add(key);
    setFilled(now);
    setStarted(true);
    const following = fields.find((other) => !now.has(other));
    if (following) setTimeout(() => show(following), 250);
  };

  const finish = (): void => {
    if (!style || next) {
      setStarted(true);
      if (next) show(next);
      toast('Complete the required fields first');
      return;
    }
    setFinishing(true);
    // Long enough to see that something happens; the signature itself is instant.
    setTimeout(() => {
      setFinishing(false);
      if (finishSigning(id, style)) setDialog('done');
      else toast('This document can no longer be signed');
    }, 700);
  };

  const askChanges = (): void => {
    if (counterpartyEmail)
      openApp(
        'gmail',
        `/compose?to=${encodeURIComponent(counterpartyEmail)}&subject=${encodeURIComponent(`Changes to ${title}`)}`
      );
  };

  const choices: MenuEntry[] = [
    mayAct && { label: 'Finish Later', onSelect: () => go('/') },
    mayAct && { label: 'Decline to Sign', onSelect: () => setDialog('decline') },
    !!counterpartyEmail && { label: 'Ask for Changes', onSelect: askChanges }
  ];
  const history: MenuEntry = { label: 'View History', onSelect: () => setDialog('history') };
  const toggle = (name: 'overview' | 'pages'): void => setPanel(panel === name ? null : name);

  return (
    <div className='flex h-full flex-col bg-[#eeedef]'>
      <header className='flex h-14 shrink-0 items-center gap-2 bg-[#181721] pr-2 pl-4 text-white @2xl:pl-6'>
        <h1 className='min-w-0 flex-1 truncate text-[16px]'>
          {mayAct ? 'Review and complete' : status === 'completed' ? 'Completed document' : STATUS[status]}
        </h1>
        {active && (
          <div className='flex'>
            <button
              type='button'
              onClick={finish}
              disabled={finishing}
              className={cn(
                'flex h-[34px] items-center gap-2 rounded-l-[4px] border px-4 text-[15px] font-medium',
                next ? 'border-white/70 hover:bg-white/10' : 'border-[#ffd65b] bg-[#ffd65b] text-[#130032]'
              )}
            >
              {finishing && <Spinner size={14} />}
              Finish
            </button>
            <Menu
              items={choices}
              trigger={
                <button
                  type='button'
                  aria-label='More ways to finish'
                  className='grid h-[34px] w-9 place-items-center rounded-r-[4px] border border-l-0 border-white/70 hover:bg-white/10'
                >
                  <ChevronDown size={16} />
                </button>
              }
            />
          </div>
        )}
        {!mayAct && (
          <Button
            small
            look='soft'
            className='!bg-white/10 text-white'
            onClick={() => go(`/agreements/${id}`)}
          >
            Close
          </Button>
        )}
        <Menu
          items={[
            ...choices,
            'divider',
            history,
            {
              label: 'View Electronic Record and Signature Disclosure',
              onSelect: () => setDialog('disclosure')
            },
            { label: 'Download', onSelect: () => void downloadPdf(agreement) },
            { label: 'Print', onSelect: () => printPaper(paper.current) }
          ]}
          className='max-w-[300px]'
          trigger={
            <button type='button' aria-label='Other actions' className='rounded p-2 hover:bg-white/10'>
              <EllipsisVertical size={20} />
            </button>
          }
        />
      </header>

      <div className='relative flex min-h-0 flex-1'>
        <div ref={scroller} className='relative min-w-0 flex-1 overflow-y-auto'>
          {mayAct && !envelope?.consentedAt && (
            <section className='border-b border-[#19182326] bg-white px-5 py-5 @2xl:px-8'>
              <div className='mx-auto max-w-[816px]'>
                <h2 className='text-[20px] leading-7'>Please review the documents below</h2>
                <p className='mt-3 flex items-center gap-2 text-[14px] font-semibold'>
                  {them}
                  {actor?.real && <SimMark provenance='simulated' />}
                </p>
                {counterpartyEmail && <p className='text-[13px] text-[#130032b3]'>{counterpartyEmail}</p>}
                {message && <p className='mt-2 text-[14px] leading-5 whitespace-pre-line'>{message}</p>}
                <label className='mt-4 flex items-start gap-3 text-[14px] leading-5'>
                  <input
                    type='checkbox'
                    checked={agreed}
                    onChange={({ target }) => setAgreed(target.checked)}
                    className='mt-0.5 size-[18px] accent-[#4c00ff]'
                  />
                  <span>
                    I agree to use{' '}
                    <button
                      type='button'
                      className='text-[#4100ca] underline'
                      onClick={() => setDialog('disclosure')}
                    >
                      electronic records and signatures
                    </button>
                    .
                  </span>
                </label>
                <div className='mt-4 flex gap-3'>
                  <Button disabled={!agreed} onClick={() => consent(id)}>
                    Continue
                  </Button>
                  <Menu
                    items={[...choices, 'divider', history]}
                    align='start'
                    trigger={
                      <Button look='soft'>
                        Other Actions <ChevronDown size={16} />
                      </Button>
                    }
                  />
                </div>
              </div>
            </section>
          )}
          {!mayAct && status !== 'completed' && (
            <p className='bg-[#fce1c2] px-5 py-3 text-center text-[14px]'>
              {status === 'waiting'
                ? `Waiting for ${them} to sign.`
                : (agreement.log[1]?.text ?? STATUS[status])}
            </p>
          )}
          <div className='px-2 py-4 @2xl:px-20 @2xl:py-6'>
            <Paper
              ref={paper}
              agreement={agreement}
              envelope={envelope}
              zoom={zoom}
              signing={active ? { filled, style, onField: fill } : undefined}
            />
          </div>
          {active && next && tagTop !== null && (
            <button
              type='button'
              onClick={() => {
                if (!started) {
                  setStarted(true);
                  show(next);
                } else fill(next);
              }}
              style={{ top: tagTop, transition: 'top 300ms' }}
              className={cn(
                css.pulse,
                'absolute left-0 flex h-9 items-center bg-[#ffd65b] pr-7 pl-3 text-[13px] font-bold text-[#130032] [clip-path:polygon(0_0,calc(100%-16px)_0,100%_50%,calc(100%-16px)_100%,0_100%)] @2xl:left-3'
              )}
            >
              {!started ? 'Start' : next === 'sign' ? 'Sign' : 'Initial'}
            </button>
          )}
          {active && !next && (
            <div className='flex flex-col items-center gap-3 px-5 pb-10 text-center'>
              <p className='text-[15px]'>Ready to finish? You have completed the required fields.</p>
              <Button look='yellow' onClick={finish} disabled={finishing}>
                Finish
              </Button>
            </div>
          )}
        </div>

        {panel === 'overview' && (
          <div className='absolute inset-0 z-10 @4xl:static @4xl:w-[340px] @4xl:border-l @4xl:border-[#19182326]'>
            <OverviewPanel agreement={agreement} onClose={() => setPanel(null)} />
          </div>
        )}
        {panel === 'pages' && (
          <nav aria-label='Pages' className='hidden w-[150px] overflow-y-auto bg-[#f7f6f7] p-4 @2xl:block'>
            {fields.map((key, i) => (
              <button
                key={key}
                type='button'
                onClick={() =>
                  paper.current?.querySelector(`[data-sheet="${i}"]`)?.scrollIntoView({ behavior: 'smooth' })
                }
                className='mb-4 block w-full text-[12px]'
              >
                <span className='grid aspect-[8.5/11] w-full place-items-center border border-[#19182326] bg-white text-[#13003266] hover:border-[#4c00ff]'>
                  <FileText size={28} strokeWidth={1} />
                </span>
                {i + 1}
              </button>
            ))}
          </nav>
        )}
        <div className='hidden w-[52px] shrink-0 flex-col items-center gap-1.5 bg-[#f7f6f7] py-3 @2xl:flex'>
          <Tool label='Agreement overview' on={panel === 'overview'} onClick={() => toggle('overview')}>
            <Sparkle size={20} />
          </Tool>
          <Tool label='Pages' on={panel === 'pages'} onClick={() => toggle('pages')}>
            <FileText size={20} />
          </Tool>
          {counterpartyEmail && (
            <Tool label='Ask for changes' onClick={askChanges}>
              <MessageSquarePlus size={20} />
            </Tool>
          )}
          <Tool label='Download' onClick={() => void downloadPdf(agreement)}>
            <Download size={20} />
          </Tool>
          <Tool label='Print' onClick={() => printPaper(paper.current)}>
            <Printer size={20} />
          </Tool>
          <span className='flex-1' />
          <Tool label='Zoom in' onClick={() => setZoom(Math.min(1.5, zoom + 0.1))}>
            <ZoomIn size={20} />
          </Tool>
          <button
            type='button'
            aria-label='Reset zoom'
            onClick={() => setZoom(1)}
            className='h-7 w-10 border border-[#13003280] bg-white text-[11px]'
          >
            {Math.round(zoom * 100)}%
          </button>
          <Tool label='Zoom out' onClick={() => setZoom(Math.max(0.6, zoom - 0.1))}>
            <ZoomOut size={20} />
          </Tool>
        </div>
      </div>

      {!panel && (
        <button
          type='button'
          onClick={() => setPanel('overview')}
          aria-label='Agreement overview'
          className='absolute right-4 bottom-12 grid size-12 place-items-center rounded-full bg-[#260559] text-white shadow-lg @2xl:hidden'
        >
          <Sparkle size={22} />
        </button>
      )}
      <footer className='flex h-8 shrink-0 items-center gap-4 border-t border-[#19182326] bg-white px-4 text-[10px]'>
        <span className='hidden @2xl:inline'>English (US)</span>
        <Out href='https://www.docusign.com/legal/terms-and-conditions'>Terms of Use</Out>
        <Out href='https://www.docusign.com/privacy'>Privacy</Out>
        <span className='ml-auto truncate'>Copyright &copy; 2026 Docusign Inc | V2R</span>
      </footer>

      <AdoptDialog
        open={wanted !== null}
        onClose={() => setWanted(null)}
        onAdopt={(adopted) => {
          const key = wanted;
          setStyle(adopted);
          setWanted(null);
          if (!key) return;
          const now = new Set(filled).add(key);
          setFilled(now);
          setStarted(true);
          const following = fields.find((other) => !now.has(other));
          if (following) setTimeout(() => show(following), 250);
        }}
        action={known || wanted === 'sign' ? 'Adopt and Sign' : 'Adopt and Initial'}
      />
      <DeclineDialog
        open={dialog === 'decline'}
        them={them}
        onClose={() => setDialog(null)}
        onDecline={(reason) => {
          decline(id, reason);
          setDialog(null);
          toast(`${them} was told that you declined`);
        }}
      />
      <Dialog
        open={dialog === 'disclosure'}
        onClose={() => setDialog(null)}
        label='Electronic Record and Signature Disclosure'
        className={cn(ROOT, 'w-[520px] rounded-[8px] bg-white p-6')}
      >
        <h2 className='text-[20px] leading-7'>Electronic Record and Signature Disclosure</h2>
        <p className='mt-3 text-[14px] leading-[22px]'>{DISCLOSURE}</p>
        <Button className='mt-5' onClick={() => setDialog(null)}>
          Close
        </Button>
      </Dialog>
      <HistoryDialog open={dialog === 'history'} agreement={agreement} onClose={() => setDialog(null)} />
      <Dialog
        open={dialog === 'done'}
        onClose={() => setDialog(null)}
        label='Completed'
        className={cn(ROOT, 'w-[460px] rounded-[8px] bg-white p-7 text-center')}
      >
        <span className='mx-auto grid size-12 place-items-center rounded-full bg-[#00805a] text-white'>
          <Check size={28} strokeWidth={3} />
        </span>
        <h2 className='mt-4 text-[22px] leading-8'>You&apos;re done signing</h2>
        <p className='mt-1 text-[14px] leading-[21px]'>
          You will receive a copy in your inbox. What you both have to do now, and by when, is listed with the
          agreement.
        </p>
        <div className='mt-6 flex flex-col gap-2'>
          <Button onClick={() => go(`/agreements/${id}`)}>View Agreement</Button>
          <Button look='soft' onClick={() => void downloadPdf(agreement)}>
            <Download size={18} /> Download
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

const Tool = ({
  label,
  on,
  onClick,
  children
}: {
  label: string;
  on?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.JSX.Element => (
  <button
    type='button'
    title={label}
    aria-label={label}
    aria-pressed={on}
    onClick={onClick}
    className={cn(
      'grid size-9 place-items-center rounded-[4px]',
      on ? 'bg-[#260559] text-white' : 'text-[#130032] hover:bg-[#13003214]'
    )}
  >
    {children}
  </button>
);

function DeclineDialog({
  open,
  them,
  onClose,
  onDecline
}: {
  open: boolean;
  them: string;
  onClose: () => void;
  onDecline: (reason: string) => void;
}): React.JSX.Element {
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Decline to Sign'
      className={cn(ROOT, 'w-[520px] rounded-[8px] bg-white p-6')}
    >
      <div className='flex items-start justify-between'>
        <h2 className='text-[20px] leading-7'>Decline to Sign</h2>
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className='-mt-1 rounded p-2 hover:bg-[#1300320d]'
        >
          <X size={18} />
        </button>
      </div>
      <p className='mt-2 text-[14px] leading-[21px]'>
        If you decline, this envelope is voided and nobody can sign it any more. {them} will see your reason.
      </p>
      <label className='mt-4 block text-[14px] font-medium'>
        Please provide your reason
        <textarea
          rows={4}
          value={reason}
          maxLength={500}
          onChange={({ target }) => setReason(target.value)}
          className={cn(INPUT, 'mt-1 resize-none py-2 font-normal')}
        />
      </label>
      <p className='mt-1 text-[12px] text-[#130032b3]'>{500 - reason.length} characters remaining</p>
      <div className='mt-5 flex gap-3'>
        <Button onClick={() => onDecline(reason)}>Decline to Sign</Button>
        <Button look='soft' onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Dialog>
  );
}

export function HistoryDialog({
  open,
  agreement,
  onClose
}: {
  open: boolean;
  agreement: Agreement;
  onClose: () => void;
}): React.JSX.Element {
  const { number } = deals.use((s) => ({ number: s.envelopes[agreement.id]?.number }));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Envelope History'
      className={cn(ROOT, 'flex w-[620px] flex-col rounded-[8px] bg-white')}
    >
      <header className='flex items-start justify-between px-6 pt-6'>
        <div className='min-w-0'>
          <h2 className='text-[20px] leading-7'>Envelope History</h2>
          <p className='mt-1 text-[12px] break-all text-[#130032b3]'>Envelope ID: {number}</p>
          <p className='text-[12px] text-[#130032b3]'>Sent {longDate(agreement.offeredAt)}</p>
        </div>
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className='rounded p-2 hover:bg-[#1300320d]'
        >
          <X size={18} />
        </button>
      </header>
      <div className='mt-4 min-h-0 overflow-y-auto px-6 pb-6'>
        {historyOf(agreement).map(({ at, who, text }, i) => (
          <div
            key={i}
            className='grid grid-cols-[104px_1fr] gap-3 border-t border-[#19182326] py-3 text-[13px] leading-5'
          >
            <span className='text-[#130032b3]'>
              {usDate(at)}
              <br />
              {usTime(at)}
            </span>
            <span className='min-w-0'>
              <b className='font-semibold'>{who}</b>
              <br />
              {text}
            </span>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
