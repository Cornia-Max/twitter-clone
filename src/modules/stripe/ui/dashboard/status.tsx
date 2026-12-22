import { useState } from 'react';
import { Check, Clock3 } from 'lucide-react';
import { usd } from '@/world/money';
import { answerQuestion, missingSteps } from '../../engine/account';
import { balance } from '../../engine/ledger';
import { answerHold } from '../../engine/risk';
import { Badge, Button, Field, TextArea } from '../kit/controls';
import { dayTime } from '../kit/format';
import { Banner, CopyId, Details, PageHead, Panel } from '../kit/layout';
import { useNav } from '../kit/nav';
import { useDashboard } from './live';
import type { Merchant } from '../../engine/types';

const NAMES: Record<
  Merchant['status'],
  { label: string; tone: 'grey' | 'amber' | 'green' | 'red' | 'blue' }
> = {
  new: { label: 'Not activated', tone: 'grey' },
  review: { label: 'In review', tone: 'blue' },
  question: { label: 'Action required', tone: 'amber' },
  active: { label: 'Active', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' }
};

function Answer({
  question,
  onSend
}: {
  question: string;
  onSend: (text: string) => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  return (
    <Panel title='We need more information'>
      <p className='py-3 text-[14px] leading-5'>{question}</p>
      <Field label='Your answer'>
        <TextArea rows={5} maxLength={4000} value={text} onChange={setText} />
      </Field>
      <Button
        kind='primary'
        size='medium'
        className='mt-3'
        disabled={text.trim().length < 3}
        onClick={() => onSend(text)}
      >
        Submit
      </Button>
    </Panel>
  );
}

/** Account status: what Stripe checks, asks for, or has paused. */
export default function Status(): React.JSX.Element {
  const { merchant } = useDashboard();
  const { go } = useNav();
  const { hold } = merchant;
  const state = hold
    ? {
        label: hold.answer ? 'In review' : 'Action required',
        tone: hold.answer ? ('blue' as const) : ('amber' as const)
      }
    : NAMES[merchant.status];
  const works = (on: boolean): React.JSX.Element =>
    on ? <Badge tone='green'>Enabled</Badge> : <Badge tone='red'>Paused</Badge>;
  const missing = missingSteps(merchant.activation);
  return (
    <>
      <PageHead title='Account status' badge={<Badge tone={state.tone}>{state.label}</Badge>} />
      <div className='max-w-[720px]'>
        {merchant.status === 'new' && (
          <Banner
            title='Activate your account'
            action={
              <Button kind='primary' onClick={() => go('/account/onboarding')}>
                {missing.length < 6 ? 'Continue' : 'Start'}
              </Button>
            }
          >
            Tell us about your business to accept real payments. You can explore everything in test mode until
            then.
          </Banner>
        )}
        {merchant.status === 'review' && (
          <Banner title='We’re reviewing your information'>
            Submitted {merchant.submittedAt && dayTime(merchant.submittedAt)}. This usually takes minutes to
            hours. We’ll email you when it’s done, or if we need anything else.
          </Banner>
        )}
        {merchant.status === 'question' && merchant.question && (
          <Answer question={merchant.question} onSend={answerQuestion} />
        )}
        {merchant.status === 'rejected' && (
          <Banner
            tone='red'
            title='We can’t support your business'
            action={<Button onClick={() => go('/support')}>Contact support</Button>}
          >
            {merchant.rejection}
          </Banner>
        )}
        {merchant.status === 'active' && !hold && (
          <Banner title='Your account is in good standing'>There is nothing for you to do.</Banner>
        )}
        {hold && (
          <>
            <Banner tone='amber' title={hold.payouts ? 'Payouts are paused' : 'Charges are paused'}>
              {hold.reason} Since {dayTime(hold.since)}.{' '}
              {hold.payouts && `Your balance of ${usd(balance(true).totalCents)} stays in your account.`}
            </Banner>
            {hold.question && !hold.answer && <Answer question={hold.question} onSend={answerHold} />}
            {hold.answer && (
              <Panel title='Your answer'>
                <p className='py-3 text-[14px] whitespace-pre-wrap'>{hold.answer}</p>
                <p className='flex items-center gap-1.5 text-[13px] text-[#6a7383]'>
                  <Clock3 size={13} /> Our team is reviewing it.
                </p>
              </Panel>
            )}
          </>
        )}
        <Panel title='Capabilities'>
          <Details
            rows={[
              ['Charges', works(merchant.status === 'active' && !hold?.charges)],
              ['Payouts', works(merchant.status === 'active' && !hold?.payouts)],
              ['Account ID', <CopyId key='i' id={merchant.id} />]
            ]}
          />
        </Panel>
        {merchant.answers.filter((a) => a.question !== 'review').length > 0 && (
          <Panel title='Previously provided'>
            {merchant.answers
              .filter((a) => a.question !== 'review')
              .map((a) => (
                <div key={a.at} className='border-b border-[#ebeef1] py-3 text-[14px] leading-5'>
                  <p className='flex gap-2 font-medium'>
                    <Check size={15} className='mt-0.5 shrink-0 text-[#217005]' /> {a.question}
                  </p>
                  <p className='mt-1 pl-6 whitespace-pre-wrap text-[#596171]'>{a.answer}</p>
                </div>
              ))}
          </Panel>
        )}
      </div>
    </>
  );
}
