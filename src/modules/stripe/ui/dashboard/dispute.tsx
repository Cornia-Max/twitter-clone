import { useState } from 'react';
import { useNow, HOUR, DAY } from '@/kernel/clock';
import { usd } from '@/world/money';
import {
  acceptDispute,
  EVIDENCE,
  evidenceFor,
  REASONS,
  saveEvidence,
  submitEvidence
} from '../../engine/disputes';
import { RATES } from '../../engine/fees';
import { flows } from '../../engine/state';
import { Button, Checkbox, Field, TextArea } from '../kit/controls';
import { CardLabel, day, dayTime, DisputeBadge } from '../kit/format';
import { Banner, CopyId, Details, Empty, Modal, PageHead, Panel } from '../kit/layout';
import { A } from '../kit/nav';
import type { Dispute } from '../../engine/types';

function EvidenceForm({ dispute }: { dispute: Dispute }): React.JSX.Element {
  const [texts, setTexts] = useState<Record<string, string>>(dispute.evidence);
  const [sure, setSure] = useState(false);
  const [saved, setSaved] = useState(false);
  const written = Object.values(texts).some((t) => t.trim());
  return (
    <Panel title='Counter dispute' className='mt-2'>
      <p className='py-3 text-[14px] text-[#596171]'>
        Provide evidence that shows this payment was legitimate. The customer’s bank reads it and decides. You
        can submit only once.
      </p>
      <div className='space-y-5'>
        {evidenceFor(dispute.reason).map((key) => (
          <Field key={key} label={EVIDENCE[key].label} hint={EVIDENCE[key].hint}>
            <TextArea
              rows={4}
              maxLength={6000}
              value={texts[key] ?? ''}
              onChange={(text) => {
                setTexts({ ...texts, [key]: text });
                setSaved(false);
              }}
            />
          </Field>
        ))}
        <Checkbox
          checked={sure}
          onChange={setSure}
          label='I understand that I can’t edit or add evidence after submitting it.'
        />
        <div className='flex flex-wrap gap-2'>
          <Button
            kind='primary'
            size='medium'
            disabled={!written || !sure}
            onClick={() => {
              saveEvidence(dispute.id, texts);
              submitEvidence(dispute.id);
            }}
          >
            Submit evidence
          </Button>
          <Button
            size='medium'
            disabled={!written}
            onClick={() => (saveEvidence(dispute.id, texts), setSaved(true))}
          >
            {saved ? 'Saved' : 'Save for later'}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

export default function DisputePage({ id }: { id: string }): React.JSX.Element {
  const now = useNow(60_000);
  const { disputes, payments } = flows.use((s) => ({ disputes: s.disputes, payments: s.payments }));
  const [countering, setCountering] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const dispute = disputes.find((d) => d.id === id);
  const crumb = { label: 'Disputes', to: '/disputes' };
  if (!dispute)
    return (
      <>
        <PageHead title='Dispute' crumb={crumb} />
        <Empty title='We couldn’t find that dispute'>It may belong to the other mode.</Empty>
      </>
    );
  const payment = payments.find((p) => p.id === dispute.paymentId);
  const left = dispute.dueAt - now;
  const open = dispute.status === 'needs_response';
  const written = Object.entries(dispute.evidence);
  return (
    <>
      <PageHead
        crumb={crumb}
        title={
          <span className='tabular-nums'>
            {usd(dispute.amountCents)} <span className='font-normal text-[#6a7383]'>USD</span>
          </span>
        }
        badge={<DisputeBadge dispute={dispute} />}
        meta={<p className='mt-0.5 text-[14px] text-[#596171]'>{payment?.email ?? 'Unknown customer'}</p>}
      />
      {open && (
        <Banner
          tone='amber'
          title={`${payment?.name || payment?.email || 'The customer'} disputed this payment: ${REASONS[dispute.reason].label.toLowerCase()}`}
          action={
            !countering && (
              <>
                <Button kind='primary' onClick={() => setCountering(true)}>
                  Counter dispute
                </Button>
                <Button onClick={() => setAccepting(true)}>Accept dispute</Button>
              </>
            )
          }
        >
          {REASONS[dispute.reason].meaning} Respond by {dayTime(dispute.dueAt)} (
          {left > 2 * DAY
            ? `${Math.floor(left / DAY)} days left`
            : `${Math.max(0, Math.floor(left / HOUR))} hours left`}
          ). Without a response you lose the dispute.
        </Banner>
      )}
      {dispute.status === 'under_review' && (
        <Banner title='The bank is reviewing your evidence'>
          Submitted {dayTime(dispute.submittedAt!)}. Banks usually decide within 60 to 75 days; many answer
          sooner. We’ll email you the decision.
        </Banner>
      )}
      {(dispute.status === 'won' || dispute.status === 'lost') && (
        <Banner
          tone={dispute.status === 'won' ? 'violet' : 'red'}
          title={dispute.status === 'won' ? 'You won this dispute' : 'You lost this dispute'}
        >
          {dispute.ruling}{' '}
          {dispute.status === 'won'
            ? `${usd(dispute.amountCents)} was returned to your balance.`
            : 'The amount stays with the customer.'}
        </Banner>
      )}
      <div className='grid gap-x-12 @4xl/page:grid-cols-[1fr_300px]'>
        <div className='min-w-0'>
          <Panel title='What the cardholder told their bank'>
            <blockquote className='my-3 border-l-2 border-[#d8dee4] pl-4 text-[14px] leading-6'>
              {dispute.claim}
            </blockquote>
          </Panel>
          {open && countering && <EvidenceForm dispute={dispute} />}
          {!open && written.length > 0 && (
            <Panel title='Your evidence'>
              <Details
                stacked
                rows={written.map(([key, text]) => [
                  EVIDENCE[key]?.label ?? key,
                  <span key={key} className='whitespace-pre-wrap'>
                    {text}
                  </span>
                ])}
              />
            </Panel>
          )}
        </div>
        <Panel title='Details'>
          <Details
            stacked
            rows={[
              ['Dispute ID', <CopyId key='i' id={dispute.id} />],
              [
                'Payment',
                <A key='p' to={`/payments/${dispute.paymentId}`}>
                  {payment ? `${usd(payment.amountCents)} on ${day(payment.at)}` : dispute.paymentId}
                </A>
              ],
              ['Payment method', <CardLabel key='c' card={payment?.card} />],
              ['Reason', REASONS[dispute.reason].label],
              ['Disputed on', dayTime(dispute.openedAt)],
              ['Dispute fee', usd(RATES.disputeCents)]
            ]}
          />
        </Panel>
      </div>
      <Modal
        open={accepting}
        onClose={() => setAccepting(false)}
        title='Accept dispute'
        footer={
          <>
            <Button onClick={() => setAccepting(false)}>Cancel</Button>
            <Button kind='danger' onClick={() => (acceptDispute(id), setAccepting(false))}>
              Accept dispute
            </Button>
          </>
        }
      >
        <p className='text-[14px] leading-5 text-[#596171]'>
          Accepting means the customer keeps {usd(dispute.amountCents)} and you pay the{' '}
          {usd(RATES.disputeCents)} dispute fee, which was already deducted. This can’t be undone.
        </p>
      </Modal>
    </>
  );
}
