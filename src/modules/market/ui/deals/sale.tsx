import { useState } from 'react';
import { useAgreement } from '@/world/agreements';
import { sendEmail } from '@/world/comms';
import { useCompany } from '@/world/company';
import { usd } from '@/world/money';
import { Avatar } from '@/ui/avatar';
import { getActor } from '@/world/actors';
import { timeAgo } from '@/ui/format';
import { buyerAddress, closeOffer, closeSale, offers, openForSale, playerPart } from '../../deals/own';
import { percent } from '../../deals/state';
import { Area, Btn, Card, Chip, Fact, Field, Label, readMoney } from './look';
import { openAgreement } from './room';
import type { Offer } from '../../deals/own';

/** The player's own company: put it on the market, and the offers of others for it. */
export function Sale(): React.JSX.Element {
  const company = useCompany();
  const { items, open } = offers.use((s) => s);
  const [note, setNote] = useState(open?.note ?? '');
  const [ask, setAsk] = useState('');
  if (!company)
    return (
      <Card title='You have no company to sell'>
        <p>As soon as you have founded one you can list it here, and buyers can write to you.</p>
      </Card>
    );
  const cents = readMoney(ask);
  const mine = items.filter(({ companyId }) => companyId === company.id).sort((a, b) => b.at - a.at);
  return (
    <div className='space-y-5 text-[14px] leading-[22px] text-(--d-body)'>
      <Card
        title={company.name}
        aside={<Chip tone={open ? 'good' : 'plain'}>{open ? 'Listed' : 'Not listed'}</Chip>}
      >
        <p className='mb-5'>{company.description}</p>
        <dl className='mb-6 grid grid-cols-2 gap-5 @lg:grid-cols-4'>
          <Fact label='You own' value={percent(playerPart(company))} />
          <Fact label='Sector' value={company.sector} />
          {company.valuationCents ? (
            <Fact label='Last valuation' value={usd(company.valuationCents)} />
          ) : null}
          {open?.askCents ? <Fact label='Asking price' value={usd(open.askCents)} /> : null}
        </dl>
        {open ? (
          <>
            <p className='mb-5 whitespace-pre-wrap'>{open.note}</p>
            <Btn tone='line' onClick={closeSale}>
              Take the listing down
            </Btn>
          </>
        ) : (
          <form
            className='space-y-4'
            onSubmit={(e) => {
              e.preventDefault();
              if (note.trim() && (!ask || cents)) openForSale(note, cents || undefined);
            }}
          >
            <Label text='What should a buyer know?'>
              <Area
                name='sale-note'
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder='What it does, for whom, revenue and profit of the last twelve months, why you sell'
              />
            </Label>
            <Label
              text='Asking price for the whole company (optional)'
              hint={ask && !cents ? 'Write it like 250,000 or 2.5M.' : cents ? usd(cents) : undefined}
            >
              <Field name='sale-ask' value={ask} onChange={(e) => setAsk(e.target.value)} placeholder='$' />
            </Label>
            <Btn type='submit' disabled={!note.trim() || (!!ask && !cents)}>
              List it
            </Btn>
          </form>
        )}
      </Card>
      <h2 className='pt-2 text-[20px] leading-7 font-bold text-(--d-ink)'>Offers</h2>
      {mine.map((offer) => (
        <OfferCard key={offer.id} offer={offer} />
      ))}
      {!mine.length && (
        <p className='text-(--d-muted)'>
          {open
            ? 'Nobody has made an offer yet.'
            : 'No offers. Some buyers write even when nothing is listed.'}
        </p>
      )}
    </div>
  );
}

const STATUS: Record<Offer['status'], string> = {
  open: 'Open',
  contract: 'Contract sent',
  sold: 'Sold',
  refused: 'Refused',
  withdrawn: 'Withdrawn',
  expired: 'Expired'
};

function OfferCard({ offer }: { offer: Offer }): React.JSX.Element {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const contract = useAgreement(offer.agreementId ?? '');
  const live = offer.status === 'open' || offer.status === 'contract';
  const reply = (): void => {
    const sent = sendEmail({
      to: [{ name: offer.name, email: buyerAddress(offer) }],
      subject: `Re: Your offer for ${offer.company}`,
      text: text.trim(),
      threadId: `offer:${offer.id}`
    });
    setNote(sent ? 'Sent. They answer by mail.' : 'You need a Google account to write mail.');
    if (sent) setText('');
  };
  return (
    <Card>
      <header className='flex items-center gap-3'>
        <Avatar name={offer.name} src={getActor(offer.actorId)?.avatarUrl} size={44} />
        <div className='min-w-0 flex-1'>
          <b className='block truncate text-[16px] text-(--d-ink)'>{offer.name}</b>
          <span className='text-[12px] text-(--d-muted)'>{timeAgo(offer.at)}</span>
        </div>
        <Chip tone={offer.status === 'sold' ? 'good' : live ? 'accent' : 'plain'}>
          {STATUS[offer.status]}
        </Chip>
      </header>
      <dl className='mt-5 grid grid-cols-2 gap-5 @lg:grid-cols-3'>
        <Fact label='Offer' value={usd(offer.cents)} />
        <Fact label='For' value={offer.share >= 0.999 ? 'The whole company' : percent(offer.share)} />
        {live && (
          <Fact
            label='Open until'
            value={new Date(offer.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
          />
        )}
      </dl>
      {offer.history.length > 1 && (
        <p className='mt-3 text-[13px] text-(--d-muted)'>
          Before:{' '}
          {offer.history
            .slice(0, -1)
            .map((h) => usd(h.cents))
            .join(', ')}
        </p>
      )}
      <p className='mt-4 whitespace-pre-wrap'>{offer.words}</p>
      {live && (
        <div className='mt-5 space-y-3 border-t border-(--d-line) pt-5'>
          {contract?.status === 'offered' && (
            <Btn onClick={() => openAgreement(contract.id)}>Review and sign the contract</Btn>
          )}
          <Area
            rows={2}
            aria-label='Reply'
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder='Say yes, ask for more, or ask who they are'
          />
          <div className='flex flex-wrap items-center gap-4'>
            <Btn disabled={!text.trim()} onClick={reply}>
              Reply
            </Btn>
            <Btn tone='text' onClick={() => closeOffer(offer.id, 'refused')}>
              Refuse the offer
            </Btn>
          </div>
          {note && (
            <p role='status' className='text-[13px] text-(--d-muted)'>
              {note}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
