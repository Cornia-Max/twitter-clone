import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Download, EllipsisVertical, FileText } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, openUrl, toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { SimMark } from '@/ui/sim-mark';
import { useActor } from '@/world/actors';
import { closeOwed, dueToPlayer, isOpen, payClaim, paysFromBooks, useAgreement } from '@/world/agreements';
import { usd } from '@/world/money';
import {
  acceptSettlement,
  canClaim,
  demandLetter,
  sue,
  terminateForBreach,
  terminateWithNotice
} from '../engine/claims';
import { partyName } from '../engine/parties';
import { deals } from '../engine/state';
import { span } from '../engine/terms';
import { Duty, PayDialog } from './duty';
import { downloadPdf } from './files';
import { LetterDialog } from './letter';
import { Button, Empty, longDate, Menu, ROOT, Tag, usTime } from './parts';
import { STATUS, statusOf } from './rows';
import { HistoryDialog } from './sign';
import type { ReactNode } from 'react';
import type { Tone } from './parts';
import type { Agreement, Claim } from '@/contracts/agreements';

/** What became of a signed contract, in the words of the agreement list. */
export function lifeOf(agreement: Agreement): { label: string; tone: Tone } {
  const { status, brokenBy } = agreement;
  if (status === 'signed') {
    const late = agreement.obligations.some((o) => o.status === 'missed');
    return late ? { label: 'Overdue', tone: 'orange' } : { label: 'Active', tone: 'green' };
  }
  if (status === 'completed') return { label: 'Fulfilled', tone: 'grey' };
  if (status === 'terminated') return { label: 'Ended', tone: 'grey' };
  if (status === 'breached')
    return { label: brokenBy === 'counterparty' ? 'Broken by them' : 'Broken by you', tone: 'magenta' };
  const own = statusOf(agreement);
  return { label: STATUS[own], tone: own === 'sign' || own === 'waiting' ? 'teal' : 'grey' };
}

const CLAIM: Record<Claim['status'], string> = {
  open: 'Open',
  sued: 'In court',
  paid: 'Paid',
  settled: 'Settled',
  dismissed: 'Dropped',
  levied: 'Collected by judgment'
};

const Row = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <div className='flex justify-between gap-6 border-t border-[#19182326] py-2.5 text-[14px] first:border-0'>
    <dt className='shrink-0 text-[#130032b3]'>{label}</dt>
    <dd className='min-w-0 text-right break-words'>{children}</dd>
  </div>
);

const Card = ({ title, children }: { title: string; children: ReactNode }): React.JSX.Element => (
  <section className='rounded-[8px] border border-[#19182326] bg-white px-5 pt-4 pb-3'>
    <h2 className='mb-1 text-[18px] leading-7'>{title}</h2>
    {children}
  </section>
);

type Open = 'history' | 'breach' | 'notice' | 'claim' | 'sue' | null;

/** One agreement after signing: who owes what by when, what was done, and what a broken promise costs. */
export function Detail({
  id,
  go,
  back
}: {
  id: string;
  go: (to: string) => void;
  back: () => void;
}): React.JSX.Element {
  const agreement = useAgreement(id);
  const actor = useActor(agreement?.counterpartyId);
  const now = useNow(5_000);
  const { autopay } = deals.use((s) => ({ autopay: !!s.autopay[id] }));
  const [dialog, setDialog] = useState<Open>(null);
  const close = (): void => setDialog(null);
  if (!agreement)
    return (
      <Empty title='This agreement does not exist'>
        <button type='button' className='text-[#4100ca] hover:underline' onClick={() => go('/agreements')}>
          All Agreements
        </button>
      </Empty>
    );

  const { title, counterpartyName: them, obligations, status, claim, owed, log, paid } = agreement;
  const life = lifeOf(agreement);
  const running = status === 'signed';
  const due = dueToPlayer(agreement);
  const envelope = statusOf(agreement);
  const goToCourt = (): void => {
    const { ok, message } = sue(id);
    close();
    toast(ok ? 'The case was filed' : (message ?? 'The case could not be filed'));
  };

  const duties = (side: 'player' | 'counterparty', heading: string): React.JSX.Element | null => {
    const list = obligations.filter(({ by }) => by === side);
    return list.length ? (
      <Card title={heading}>
        <ul>
          {list.map((duty) => (
            <Duty key={duty.id} agreement={agreement} duty={duty} />
          ))}
        </ul>
      </Card>
    ) : null;
  };

  return (
    <div className='mx-auto w-full max-w-[1120px] px-4 py-5 @4xl:px-8 @4xl:py-8'>
      <button
        type='button'
        onClick={back}
        className='-ml-2 hidden items-center gap-2 rounded px-2 py-1 text-[14px] font-medium hover:bg-[#1300320d] @4xl:flex'
      >
        <ArrowLeft size={18} /> Agreements
      </button>
      <div className='flex flex-wrap items-start justify-between gap-4 @4xl:mt-3'>
        <div className='min-w-0 flex-1 basis-[260px]'>
          <h1 className='text-[24px] leading-[30px] break-words @4xl:text-[28px] @4xl:leading-9'>{title}</h1>
          <p className='mt-1.5 flex flex-wrap items-center gap-2 text-[14px]'>
            {them}
            {actor?.real && <SimMark provenance='simulated' />}
            <Tag tone={life.tone}>{life.label}</Tag>
          </p>
        </div>
        <div className='flex gap-2'>
          {envelope === 'sign' ? (
            <Button onClick={() => go(`/sign/${id}`)}>Sign</Button>
          ) : (
            <Button look='outline' onClick={() => go(`/sign/${id}`)}>
              <FileText size={18} /> View
            </Button>
          )}
          <Menu
            className='max-w-[280px]'
            items={[
              {
                label: 'Download',
                icon: <Download size={16} />,
                onSelect: () => void downloadPdf(agreement)
              },
              { label: 'History', onSelect: () => setDialog('history') },
              !!agreement.counterpartyEmail && {
                label: `Write to ${them}`,
                onSelect: () =>
                  openApp(
                    'gmail',
                    `/compose?to=${encodeURIComponent(agreement.counterpartyEmail ?? '')}&subject=${encodeURIComponent(title)}`
                  )
              },
              running &&
                agreement.noticeMs !== undefined &&
                !agreement.noticeBy && {
                  label: 'End Agreement',
                  danger: true,
                  onSelect: () => setDialog('notice')
                }
            ]}
            trigger={
              <Button look='outline' aria-label='More actions' className='px-2.5!'>
                <EllipsisVertical size={18} />
              </Button>
            }
          />
        </div>
      </div>

      {claim && (
        <Dispute
          title={
            isOpen(claim)
              ? `${them} demands ${usd(claim.amountCents)}`
              : `Their claim: ${CLAIM[claim.status]}`
          }
          claim={claim}
          agreementId={id}
        >
          {isOpen(claim) && (
            <Button look='dark' small onClick={() => setDialog('claim')}>
              Pay {usd(claim.settleForCents ?? claim.amountCents)}
            </Button>
          )}
        </Dispute>
      )}
      {owed && (
        <Dispute
          title={
            isOpen(owed) ? `${them} owes you ${usd(owed.amountCents)}` : `Your claim: ${CLAIM[owed.status]}`
          }
          claim={owed}
          agreementId={id}
        >
          {isOpen(owed) && (
            <>
              {owed.settleForCents ? (
                <Button
                  look='dark'
                  small
                  onClick={() => {
                    if (acceptSettlement(id)) toast(`${them} paid`);
                    else toast('You need a bank account to receive the money');
                  }}
                >
                  Accept {usd(owed.settleForCents)}
                </Button>
              ) : null}
              {owed.status === 'open' && (
                <Button look='outline' small onClick={() => setDialog('sue')}>
                  Take to Court
                </Button>
              )}
              <Button look='soft' small onClick={() => closeOwed(id, 'dismissed', 'You dropped the claim')}>
                Drop Claim
              </Button>
            </>
          )}
        </Dispute>
      )}
      {canClaim(agreement, now) && (
        <div className='mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[8px] bg-[#fce1c2] px-5 py-4'>
          <p className='min-w-0 flex-1 basis-[260px] text-[14px] leading-[21px]'>
            {them} did not put it right in time. You can end the agreement for breach
            {due.total ? ` and claim ${usd(due.total)}` : ''}.
          </p>
          <Button small look='dark' onClick={() => setDialog('breach')}>
            End for Breach
          </Button>
        </div>
      )}

      <div className='mt-6 grid items-start gap-5 @4xl:grid-cols-[1fr_340px]'>
        <div className='grid min-w-0 gap-5'>
          {duties('player', 'What you have to do')}
          {duties('counterparty', `What ${them} has to do`)}
          {!obligations.length && (
            <Card title='Duties'>
              <p className='py-3 text-[14px] leading-[21px] text-[#130032b3]'>
                {status === 'offered'
                  ? `Deadlines are listed here once ${agreement.sentBy === 'player' ? them : 'you'} signed.`
                  : 'There is nothing in this agreement with a deadline. Read the document for what was agreed.'}
              </p>
            </Card>
          )}
        </div>
        <div className='grid min-w-0 gap-5'>
          <Card title='Details'>
            <dl>
              <Row label='Parties'>
                {partyName(agreement.companyId)}
                <br />
                {them}
              </Row>
              {agreement.signedAt ? (
                <Row label='Effective'>{longDate(agreement.signedAt)}</Row>
              ) : (
                <Row label='Sent'>{longDate(agreement.offeredAt)}</Row>
              )}
              {!agreement.signedAt && agreement.expiresAt && (
                <Row label='Sign by'>{longDate(agreement.expiresAt)}</Row>
              )}
              {agreement.endedAt ? (
                <Row label='Ended'>{longDate(agreement.endedAt)}</Row>
              ) : (
                agreement.endsAt && (
                  <Row label={agreement.noticeBy ? 'Ends (notice given)' : 'Expires'}>
                    {longDate(agreement.endsAt)}
                  </Row>
                )
              )}
              {agreement.valueCents ? <Row label='Value to you'>{usd(agreement.valueCents)}</Row> : null}
              {paid?.byPlayer ? <Row label='You paid'>{usd(paid.byPlayer)}</Row> : null}
              {paid?.byCounterparty ? <Row label='They paid'>{usd(paid.byCounterparty)}</Row> : null}
              <Row label='Notice period'>
                {agreement.noticeMs === undefined ? 'Only for cause' : span(agreement.noticeMs)}
              </Row>
              {agreement.penaltyCents ? (
                <Row label='If you break it'>{usd(agreement.penaltyCents)}</Row>
              ) : null}
              {agreement.counterPenaltyCents ? (
                <Row label='If they break it'>{usd(agreement.counterPenaltyCents)}</Row>
              ) : null}
              {agreement.confidential && <Row label='Confidential'>Yes</Row>}
              {running && autopay && (
                <Row label='Automatic payment'>
                  <button
                    type='button'
                    className='text-[#4100ca] hover:underline'
                    onClick={() => deals.set((s) => void delete s.autopay[id])}
                  >
                    Turn off
                  </button>
                </Row>
              )}
            </dl>
          </Card>
          <Card title='Activity'>
            <ol className='pb-2'>
              {[...log].reverse().map(({ at, text }, i) => (
                <li
                  key={i}
                  className='border-t border-[#19182326] py-2.5 text-[13px] leading-5 first:border-0'
                >
                  {text}
                  <span className='block text-[12px] text-[#130032b3]'>
                    {longDate(at)} {usTime(at)}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <HistoryDialog open={dialog === 'history'} agreement={agreement} onClose={close} />
      <LetterDialog
        open={dialog === 'breach'}
        heading='End for breach'
        action='Send and End'
        letter={() => demandLetter(agreement)}
        onClose={close}
        onSend={(letter) => {
          terminateForBreach(id, letter);
          close();
        }}
      />
      {claim && (
        <PayDialog
          open={dialog === 'claim'}
          heading={claim.reason}
          amountCents={claim.settleForCents ?? claim.amountCents}
          books={paysFromBooks(agreement)}
          onClose={close}
          pay={(source) => payClaim(id, source)}
        />
      )}
      <Ask
        open={dialog === 'notice'}
        title='End this agreement?'
        text={`It ends after a notice period of ${span(agreement.noticeMs ?? 0)}. What falls due until then remains due.`}
        action='Give Notice'
        onClose={close}
        onYes={() => {
          terminateWithNotice(id);
          close();
        }}
      />
      <Ask
        open={dialog === 'sue'}
        title={`Take ${them} to court?`}
        text={`You claim ${usd(owed?.amountCents ?? 0)}. A judge decides, and both sides are heard. Letters about the case arrive by email.`}
        action='File Case'
        onClose={close}
        onYes={goToCourt}
      />
    </div>
  );
}

/** Where the case about this contract stands, as the court has it. */
function inCourt(agreementId: string): { text: string; url?: string } {
  const file = tryService('law')
    ?.cases()
    .find((c) => c.agreementId === agreementId && c.stage !== 'closed');
  if (!file) return { text: 'Before the court' };
  return {
    text: `${file.docket ? `${file.court}, ${file.docket}` : file.court}${file.next ? `. ${file.next.what}: ${longDate(file.next.dueAt)}` : ''}`,
    url: file.host && file.filedAt ? `https://${file.host}/case/${file.id}` : undefined
  };
}

function Dispute({
  title,
  claim,
  agreementId,
  children
}: {
  title: string;
  claim: Claim;
  agreementId: string;
  children: ReactNode;
}): React.JSX.Element {
  const court = claim.status === 'sued' ? inCourt(agreementId) : undefined;
  return (
    <section
      className={cn(
        'mt-5 rounded-[8px] border px-5 py-4',
        isOpen(claim) ? 'border-[#c70547] bg-[#fef0f7]' : 'border-[#19182326] bg-white'
      )}
    >
      <h2 className='text-[18px] leading-6'>{title}</h2>
      <p className='mt-1 text-[14px] leading-[21px]'>{claim.reason}</p>
      {isOpen(claim) && (
        <p className='mt-1 text-[13px] text-[#130032b3]'>
          {court ? court.text : `Payment due ${longDate(claim.dueAt)}`}
          {claim.settleForCents ? `. Settlement offered: ${usd(claim.settleForCents)}` : ''}
        </p>
      )}
      <div className='mt-3 flex flex-wrap gap-2 empty:hidden'>
        {children}
        {court?.url && (
          <Button look='outline' small onClick={() => openUrl(court.url ?? '')}>
            Court Record
          </Button>
        )}
      </div>
    </section>
  );
}

export const Ask = ({
  open,
  title,
  text,
  action,
  onYes,
  onClose
}: {
  open: boolean;
  title: string;
  text: string;
  action: string;
  onYes: () => void;
  onClose: () => void;
}): React.JSX.Element => (
  <Dialog
    open={open}
    onClose={onClose}
    label={title}
    className={cn(ROOT, 'w-[460px] rounded-[8px] bg-white p-6')}
  >
    <h2 className='text-[20px] leading-7'>{title}</h2>
    <p className='mt-2 text-[14px] leading-[21px]'>{text}</p>
    <div className='mt-6 flex gap-3'>
      <Button onClick={onYes}>{action}</Button>
      <Button look='soft' onClick={onClose}>
        Cancel
      </Button>
    </div>
  </Dialog>
);
