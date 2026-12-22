import { useEffect, useState } from 'react';
import { Download, Flag, MapPin, MessageSquare, Phone } from 'lucide-react';
import { openUrl, toast } from '@/os/api';
import { mirror } from '@/mirror';
import { MapView } from '@/ui/map';
import { usd } from '@/world/money';
import { getPlayer } from '@/world/player';
import { accountOf, txnsOf } from '../../engine/accounts';
import {
  canDispute,
  disputeOf,
  DISPUTE_REASONS,
  openDispute,
  TRANSFER_REASONS,
  transferBehind,
  withdrawDispute
} from '../../engine/disputes';
import { receiptPdf, saveDocument } from '../../engine/documents';
import { CATEGORY_NAMES } from '../../engine/insights';
import { merchantDomain } from '../../engine/merchant';
import { longDate, slashDate } from '../../engine/notice';
import { postedOn } from '../../engine/settle';
import { bank } from '../../engine/state';
import { useMoney } from '../kit/hooks';
import { MerchantIcon } from '../kit/merchant-icon';
import {
  Button,
  Card,
  Choice,
  Done,
  Empty,
  Facts,
  Field,
  Heading,
  Note,
  Row,
  Screen,
  title,
  useNav
} from './kit';
import { TxnRow } from './txn-list';
import type { Txn } from '@/contracts/money';

/** Where the company behind a charge really is, when the map knows it. */
function Place({ txn }: { txn: Txn }): React.JSX.Element | null {
  const [place, setPlace] = useState<{ lat: number; lon: number; name: string } | null>(null);
  const domain = merchantDomain(txn);
  const home = getPlayer()?.home;
  useEffect(() => {
    let gone = false;
    if (domain && home)
      void mirror
        .searchPlace(`${txn.merchant} headquarters`)
        .then((found) => {
          const [best] = found ?? [];
          if (!gone && best)
            setPlace({
              lat: best.lat,
              lon: best.lon,
              name: [best.city, best.region].filter(Boolean).join(', ')
            });
        })
        .catch(() => undefined);
    return () => void (gone = true);
  }, [domain, home, txn.merchant]);
  if (!place) return null;
  return (
    <>
      <div className='h-40 border-y border-[#e3e6e8]'>
        <MapView
          className='size-full'
          center={place}
          zoom={12}
          interactive={false}
          theme='light'
          markers={[{ id: 'm', ...place, look: 'pin' }]}
          label={`Map: ${place.name}`}
        />
      </div>
      <p className='flex items-center gap-1.5 px-4 pt-2 text-[13px] text-[#5c5f61]'>
        <MapPin className='size-3.5' /> {place.name}. Purchases online are shown at the seat of the company.
      </p>
    </>
  );
}

export function Transaction({ accountId, id }: { accountId: string; id: string }): React.JSX.Element {
  const { navigate } = useNav();
  const txn = useMoney((s) => s.txns.find((t) => t.id === id));
  bank.use((s) => s.disputes);
  const account = accountOf(accountId);
  if (!txn || !account)
    return (
      <Screen title='Transaction details'>
        <Empty title='This transaction is no longer available' />
      </Screen>
    );
  const dispute = disputeOf(id);
  const card = txn.cardId ? account && txn.cardId : undefined;
  const others = txnsOf(accountId).filter((t) => t.merchant === txn.merchant && t.id !== id);
  const domain = merchantDomain(txn);
  const disputable = canDispute(id) === true;
  const aboutPath = `/support/chat?about=${encodeURIComponent(`About ${usd(Math.abs(txn.amountCents))}, ${txn.merchant}, ${slashDate(txn.at)}: `)}`;
  const receipt = async (): Promise<void> => {
    const path = await saveDocument(
      `Receipt ${txn.merchant} ${slashDate(txn.at).replaceAll('/', '-')}.pdf`,
      receiptPdf(txn)
    );
    toast(`Saved as ${path.split('/').at(-1)} in Downloads`);
  };
  return (
    <Screen title='Transaction details'>
      <div className='flex flex-col items-center px-4 pt-6 pb-4 text-center'>
        <MerchantIcon txn={txn} size={56} />
        <p className='mt-3 text-base'>{txn.merchant.toUpperCase()}</p>
        <p className='text-[36px] leading-tight font-light'>{usd(txn.amountCents, { sign: true })}</p>
        <p className='text-[13px] text-[#5c5f61]'>
          {txn.status === 'pending'
            ? 'Pending'
            : txn.status === 'declined'
              ? 'Declined'
              : txn.status === 'refunded'
                ? 'Refunded'
                : `Posted ${longDate(postedOn(txn))}`}
        </p>
      </div>
      <Place txn={txn} />
      <Facts
        rows={[
          ['Transaction date', longDate(txn.at)],
          ['Account', title(account)],
          card && ['Card', <CardName key='card' id={card} />],
          ['Category', CATEGORY_NAMES[txn.category]],
          txn.memo && ['Description', txn.memo],
          [
            'Method',
            txn.cardId
              ? 'Online, card number on file'
              : txn.category === 'transfer'
                ? 'Electronic transfer'
                : 'Electronic payment'
          ]
        ]}
      />
      {txn.status === 'pending' && (
        <p className='px-4 pt-3 text-[13px] text-[#5c5f61]'>
          Pending charges normally post within one or two banking days. The amount is already taken off your
          available balance.
        </p>
      )}
      {dispute && (
        <Note tone={dispute.status === 'lost' ? 'warning' : 'info'}>
          <p className='font-semibold'>
            {
              (dispute.transfer
                ? {
                    open: 'We are looking into this',
                    won: 'You got this money back',
                    lost: 'Report closed',
                    withdrawn: 'You withdrew this report'
                  }
                : {
                    open: 'Dispute in progress',
                    won: 'Dispute decided in your favor',
                    lost: 'Dispute closed',
                    withdrawn: 'You withdrew this dispute'
                  })[dispute.status]
            }
          </p>
          <p>
            {dispute.letter ??
              `Opened ${longDate(dispute.openedAt)}: ${dispute.reason}. ${dispute.provisional ? 'A temporary credit is on your account until we decide.' : `We asked the bank of ${dispute.merchant} to talk to them.`}`}
          </p>
          {dispute.status === 'open' && (
            <button
              type='button'
              className='mt-1 text-[#0060f0] underline'
              onClick={() => {
                withdrawDispute(dispute.id);
                toast(
                  dispute.provisional
                    ? 'Your dispute was withdrawn and the temporary credit taken back.'
                    : 'Your report was withdrawn.'
                );
              }}
            >
              Withdraw {dispute.transfer ? 'report' : 'dispute'}
            </button>
          )}
        </Note>
      )}
      <div className='mt-4 border-t border-[#e3e6e8]'>
        <Row icon={<Download strokeWidth={1.4} />} onClick={() => void receipt()}>
          Save receipt
        </Row>
        {disputable && (
          <Row icon={<Flag strokeWidth={1.4} />} onClick={() => navigate(`/dispute/${id}`)}>
            Report a problem
          </Row>
        )}
        {domain && (
          <Row
            icon={<Phone strokeWidth={1.4} />}
            detail={domain}
            onClick={() => openUrl(`https://${domain}`)}
          >
            Contact merchant
          </Row>
        )}
        <Row icon={<MessageSquare strokeWidth={1.4} />} onClick={() => navigate(aboutPath)}>
          Ask us about this
        </Row>
      </div>
      {others.length > 0 && (
        <>
          <Heading>More from {txn.merchant}</Heading>
          {others.slice(0, 6).map((t) => (
            <TxnRow key={t.id} txn={t} onOpen={() => navigate(`/account/${accountId}/txn/${t.id}`)} />
          ))}
        </>
      )}
    </Screen>
  );
}
function CardName({ id }: { id: string }): React.JSX.Element {
  const card = useMoney((s) => s.cards[id]);
  return <>{card ? `${card.label} (...${card.last4})` : 'Closed card'}</>;
}

export function DisputeForm({ id }: { id: string }): React.JSX.Element {
  const { navigate, back } = useNav();
  const txn = useMoney((s) => s.txns.find((t) => t.id === id));
  const [reason, setReason] = useState<string>();
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const allowed = txn ? canDispute(id) : 'This transaction is no longer available.';
  if (!txn || (!sent && allowed !== true))
    return (
      <Screen title='Report a problem'>
        <Empty title={String(allowed)}>
          <Button kind='secondary' className='mt-4' onClick={back}>
            Go back
          </Button>
        </Empty>
      </Screen>
    );
  const transfer = transferBehind(txn);
  const reasons = transfer ? TRANSFER_REASONS : DISPUTE_REASONS;
  const summary = (
    <Card>
      <Facts
        rows={[
          transfer ? ['Paid to', transfer.payee] : ['Merchant', txn.merchant],
          ['Transaction amount', usd(0 - txn.amountCents)],
          ['Transaction date', longDate(txn.at)],
          sent && [transfer ? 'Reason' : 'Dispute reason', reason]
        ]}
      />
    </Card>
  );
  if (sent)
    return (
      <Screen title='Report a problem'>
        <Done
          title={transfer ? 'We got your report.' : 'You opened a dispute.'}
          actions={
            <>
              <Button onClick={() => navigate(`/account/${txn.accountId}`, { replace: true })}>
                Go to account
              </Button>
              {reason === DISPUTE_REASONS[0] && txn.cardId && (
                <Button kind='secondary' onClick={() => navigate(`/cards/${txn.cardId}`)}>
                  Lock or replace your card
                </Button>
              )}
            </>
          }
        >
          <p className='mb-4 text-center text-[15px] text-[#414042]'>
            {transfer
              ? `We ask the bank of ${transfer.payee} whether they give the ${usd(0 - txn.amountCents)} back. You will hear from us within about two weeks.`
              : `We gave you a temporary credit of ${usd(0 - txn.amountCents)} while we ask the merchant. You will hear from us within about two weeks.`}
          </p>
          {summary}
        </Done>
      </Screen>
    );
  const submit = (): void => {
    if (reason && openDispute({ txnId: id, rail: 'chase', reason, text: text.trim() })) setSent(true);
    else toast('This dispute could not be opened.');
  };
  return (
    <Screen
      title='Report a problem'
      footer={
        <Button
          disabled={!reason || (reason !== DISPUTE_REASONS[0] && text.trim().length < 10)}
          onClick={submit}
        >
          {transfer ? 'Submit report' : 'Submit dispute'}
        </Button>
      }
    >
      <div className='p-4'>{summary}</div>
      <Choice
        label='What went wrong?'
        value={reason}
        options={reasons.map((r) => ({ value: r, label: r }))}
        onChange={setReason}
      />
      <Field
        label='Tell us what happened'
        value={text}
        onChange={setText}
        multiline
        maxLength={1000}
        hint={
          transfer
            ? 'What was the money for, what did they say, and what happened after you sent it?'
            : 'What did you order, what did the merchant say, when did you cancel or return it?'
        }
      />
      <p className='px-4 pt-4 text-[13px] text-[#5c5f61]'>
        {transfer
          ? `A ${transfer.kind === 'zelle' ? 'Zelle payment' : 'wire'} goes straight to the other person's bank and cannot be canceled. We can ask for it back, but a payment you sent yourself is normally final. Have you asked ${transfer.payee}?`
          : 'Have you talked to the merchant? They can often solve it faster. We send them what you write here, and they can answer with evidence.'}
      </p>
    </Screen>
  );
}
