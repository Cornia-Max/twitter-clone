import { useState } from 'react';
import cn from 'clsx';
import { getActor } from '@/world/actors';
import { usd } from '@/world/money';
import { Avatar } from '@/ui/avatar';
import { timeAgo } from '@/ui/format';
import { closeOpening, offerJob, postOpening, rejectCandidate } from '../../engine/crew';
import { Area, Badge, Block, Button, Empty, Field, LINE, Modal, QUIET, useConsole } from '../kit';
import type { Candidate, Opening } from '../../engine/state';
import type { Tone } from '../kit';

const STATUS: Record<Candidate['status'], { label: string; tone: Tone }> = {
  new: { label: 'Shortlisted', tone: 'plain' },
  offered: { label: 'Has your offer', tone: 'warn' },
  accepted: { label: 'Accepted', tone: 'good' },
  declined: { label: 'Declined', tone: 'bad' },
  rejected: { label: 'Turned down', tone: 'plain' }
};

function OfferForm({
  opening,
  candidate,
  onClose
}: {
  opening: Opening;
  candidate: Candidate;
  onClose: () => void;
}): React.JSX.Element {
  const { firm } = useConsole();
  const [pay, setPay] = useState(String(Math.round(candidate.asksCents / 100)));
  const cents = Number(pay.replace(/[^\d.]/g, '')) * 100;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Offer to ${candidate.name}`}
      footer={
        <Button
          look='main'
          disabled={!(cents > 0)}
          onClick={() => {
            if (offerJob(firm.id, opening.id, candidate.id, cents)) onClose();
          }}
        >
          Send the offer
        </Button>
      }
    >
      <p>
        {opening.title}, {opening.department}
      </p>
      <Field
        label='Pay a year, in US dollars'
        inputMode='numeric'
        value={pay}
        autoFocus
        onChange={(e) => setPay(e.target.value)}
        hint={`Asked for ${usd(candidate.asksCents)}. The answer takes a day or two.`}
      />
    </Modal>
  );
}

export function Hiring(): React.JSX.Element {
  const { firm } = useConsole();
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState(firm.departments[0]?.name ?? '');
  const [brief, setBrief] = useState('');
  const [offer, setOffer] = useState<{ opening: Opening; candidate: Candidate }>();
  return (
    <div className='grid items-start gap-4 @4xl/console:grid-cols-[minmax(0,1fr)_300px]'>
      <div className='space-y-4'>
        {firm.openings.map((o) => (
          <Block
            key={o.id}
            flush
            title={
              <>
                {o.title} <span className={cn('font-normal', QUIET)}>· {o.department}</span>
              </>
            }
            aside={
              o.status === 'open' ? (
                <Button look='ghost' onClick={() => closeOpening(firm.id, o.id)}>
                  Close position
                </Button>
              ) : (
                <Badge tone={o.status === 'filled' ? 'good' : 'plain'}>
                  {o.status === 'filled' ? 'Filled' : 'Closed'}
                </Badge>
              )
            }
          >
            {o.candidates.map((c) => (
              <div key={c.id} className={cn('flex gap-3 border-b px-3.5 py-3 last:border-b-0', LINE)}>
                <Avatar src={getActor(c.actorId)?.avatarUrl} name={c.name} size={34} />
                <div className='min-w-0 flex-1'>
                  <div className='flex flex-wrap items-center gap-x-2 gap-y-1'>
                    <span className='font-semibold'>{c.name}</span>
                    <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
                    <span className={cn('ml-auto', QUIET)}>asks {usd(c.asksCents)} a year</span>
                  </div>
                  <p className='mt-1 leading-[1.45]'>{c.background}</p>
                  {c.words && <p className={cn('mt-1.5 border-l-2 pl-2.5', LINE)}>{c.words}</p>}
                  {o.status === 'open' && c.status === 'new' && (
                    <div className='mt-2 flex gap-2'>
                      <Button look='main' onClick={() => setOffer({ opening: o, candidate: c })}>
                        Make an offer
                      </Button>
                      <Button onClick={() => rejectCandidate(firm.id, o.id, c.id)}>Turn down</Button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {!o.candidates.length && (
              <Empty>
                {o.status === 'open'
                  ? `Posted ${timeAgo(o.at, { style: 'long' })}. A shortlist takes a few days.`
                  : 'Closed without candidates.'}
              </Empty>
            )}
          </Block>
        ))}
        {!firm.openings.length && (
          <Block>
            <Empty>No position is open.</Empty>
          </Block>
        )}
      </div>
      <Block title='Open a position'>
        <form
          className='space-y-3'
          onSubmit={(event) => {
            event.preventDefault();
            if (!postOpening(firm.id, { title, department, brief })) return;
            setTitle('');
            setBrief('');
          }}
        >
          <Field label='Title' value={title} onChange={(e) => setTitle(e.target.value)} />
          <Field label='Department' value={department} onChange={(e) => setDepartment(e.target.value)} />
          <Area
            label='What for'
            value={brief}
            rows={4}
            onChange={(e) => setBrief(e.target.value)}
            placeholder='What they will do, what you pay, whom you do not want'
          />
          <Button type='submit' look='main' disabled={!title.trim()}>
            Start looking
          </Button>
        </form>
      </Block>
      {offer && <OfferForm {...offer} onClose={() => setOffer(undefined)} />}
    </div>
  );
}
