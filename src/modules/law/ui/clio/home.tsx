import { useState } from 'react';
import cn from 'clsx';
import { ChevronRight } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { Dialog } from '@/ui/dialog';
import { billDue, endEngagement } from '../../engine/counsel';
import { day } from '../../engine/minds';
import { acceptOffer, refuseOffer } from '../../engine/settle';
import { law } from '../../engine/state';
import { visit } from '../route';
import styles from '../law.module.css';
import { Button, Card, date, INK, openTasks, SOFT } from './parts';
import { TaskRow } from './lists';
import type { LegalCase } from '@/contracts/law';
import type { Engagement } from '../../engine/state';

type Go = (to: string) => void;

const STAGES: { stage: LegalCase['stage'][]; name: string; what: string }[] = [
  {
    stage: ['demand'],
    name: 'Before court',
    what: 'Letters go back and forth. Nothing has been filed, and most disputes end here.'
  },
  {
    stage: ['filed'],
    name: 'Pleadings',
    what: 'The complaint is with the court. The defendant has to answer it in time or loses by default.'
  },
  {
    stage: ['answered', 'discovery'],
    name: 'Discovery',
    what: 'Both sides ask each other for documents and file motions. Settling is possible on any day.'
  },
  { stage: ['hearing'], name: 'Hearing', what: 'The judge hears both sides and their witnesses.' },
  {
    stage: ['judgment', 'appeal', 'closed'],
    name: 'Judgment',
    what: 'The court has decided. What follows is payment, an appeal, or enforcement.'
  }
];

export function Home({ matter, go }: { matter: Engagement; go: Go }): React.JSX.Element {
  const now = useNow(60_000);
  const file = law.use((s) => s.cases)[matter.caseId ?? ''];
  const lawyer = law.get().lawyers[matter.lawyerId];
  const [ending, setEnding] = useState(false);
  const unpaid = matter.bills.filter((bill) => billDue(bill) > 0);
  const owed = unpaid.reduce((sum, bill) => sum + billDue(bill), 0);
  const tasks = openTasks(matter);
  const letter = matter.documents.find(({ kind }) => kind === 'engagement');
  return (
    <div className='mx-auto max-w-[720px] space-y-3 p-3 @2xl:p-5'>
      {matter.status === 'proposed' && letter && (
        <Card className='border-l-4 border-l-[#0a4a9c] p-4'>
          <p className={cn(SOFT, 'text-[12px] font-medium tracking-wide uppercase')}>Before we start</p>
          <h2 className='mt-1 text-[19px] font-semibold'>Sign the engagement letter</h2>
          <p className='mt-1'>
            {lawyer?.name} works for you once it is signed
            {matter.retainerCents > 0 && ` and the retainer of ${usd(matter.retainerCents)} has been paid`}.
          </p>
          <Button className='mt-4 h-11 w-full' onClick={() => go(`documents/${letter.id}`)}>
            Review and sign
          </Button>
        </Card>
      )}
      {matter.status === 'ended' && (
        <Card>
          <h2 className='font-semibold'>This matter is closed</h2>
          <p className={cn(SOFT, 'mt-1')}>
            Ended {date(matter.endedAt ?? matter.at)}: {matter.endedWhy}.
          </p>
        </Card>
      )}
      {file && <Stage file={file} />}
      {file && <Offers file={file} />}
      {owed > 0 && (
        <Card>
          <button className='flex w-full items-center text-left' onClick={() => go('bills')}>
            <span className='flex-1'>
              <span className='text-[17px] font-semibold'>Balance due</span>{' '}
              <span className={cn(SOFT, 'text-[13px]')}>
                {unpaid.length} {unpaid.length === 1 ? 'bill' : 'bills'}
              </span>
              <span className='mt-0.5 block text-[21px]'>{usd(owed)}</span>
            </span>
            <ChevronRight className='size-4' />
          </button>
          <Button className='mt-3 h-11 w-full' onClick={() => go(`bills/${unpaid[0].id}`)}>
            Pay bills
          </Button>
        </Card>
      )}
      {owed === 0 && matter.bills.length > 0 && (
        <Card className='p-0'>
          <button className='flex w-full items-center p-4 text-left' onClick={() => go('bills')}>
            <span className='flex-1'>
              <span className='font-semibold'>Bills</span>
              <span className={cn(SOFT, 'block text-[13px]')}>
                Nothing due. {usd(matter.trustCents)} held in trust.
              </span>
            </span>
            <ChevronRight className='size-4' />
          </button>
        </Card>
      )}
      {tasks.length > 0 && (
        <Card className='overflow-hidden p-0'>
          <h2 className='p-4 pb-2 text-[17px] font-semibold'>Tasks due soon</h2>
          {tasks.slice(0, 4).map((task) => (
            <TaskRow key={task.id} matter={matter} task={task} now={now} go={go} />
          ))}
        </Card>
      )}
      {matter.status === 'active' && lawyer && (
        <Card>
          <h2 className='text-[17px] font-semibold'>Your legal team</h2>
          <p className='mt-1'>
            {lawyer.name}, {lawyer.title}
          </p>
          <p className={cn(SOFT, 'text-[14px]')}>
            {matter.contingency
              ? `${Math.round(matter.contingency * 100)}% of what is recovered`
              : `${usd(matter.hourlyCents)} per hour, ${usd(matter.trustCents)} held in trust`}
          </p>
          {file && (
            <label className='mt-3 flex items-start gap-2.5 text-[14px]'>
              <input
                type='checkbox'
                className='mt-0.5 size-4 accent-[#006cd8]'
                checked={!!matter.freeHand}
                onChange={({ target }) =>
                  law.set((s) => void (s.engagements[matter.id].freeHand = target.checked))
                }
              />
              File papers without asking me first
            </label>
          )}
          <div className='mt-4 flex gap-2'>
            <Button className='h-10 text-[15px]!' onClick={() => go('messages')}>
              Message
            </Button>
            <Button second className='h-10 text-[15px]!' onClick={() => setEnding(true)}>
              End engagement
            </Button>
          </div>
        </Card>
      )}
      <Dialog open={ending} onClose={() => setEnding(false)} label='End engagement'>
        <div className={cn(styles.clio, INK, 'light rounded-[12px] bg-white p-5')}>
          <h2 className='text-[18px] font-semibold'>End the engagement?</h2>
          <p className='mt-2'>
            Work done so far is billed
            {matter.trustCents > 0 && ', and what is left of the retainer comes back'}.
            {file &&
              file.stage !== 'closed' &&
              ' You are without a lawyer in this case until you hire another one; its deadlines keep running.'}
          </p>
          <div className='mt-5 flex justify-end gap-2'>
            <Button second onClick={() => setEnding(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                endEngagement(matter.id, 'by the client');
                setEnding(false);
              }}
            >
              End engagement
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

const ENDINGS: Record<NonNullable<LegalCase['outcome']>['result'], string> = {
  won: 'The court decided for you, and nothing is left to do.',
  lost: 'The court decided against you, and what it ordered is done.',
  default: 'The court decided without an answer from you, and what it ordered is done.',
  settled: 'Both sides signed a settlement. What it asks of you is in the agreement.',
  dismissed: 'The claim is off the docket without a decision.'
};

function Stage({ file }: { file: LegalCase }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const index = STAGES.findIndex(({ stage }) => stage.includes(file.stage));
  const { name, what } = STAGES[index];
  const closed = file.stage === 'closed';
  return (
    <Card className='border-l-4 border-l-[#0a4a9c] p-4'>
      <div className='flex items-start justify-between'>
        <p className={cn(SOFT, 'text-[12px] font-medium tracking-wide')}>
          STAGE {index + 1} OF {STAGES.length}
        </p>
        <span
          className={cn(
            'flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium',
            closed ? 'border-[#1a8245] text-[#1a8245]' : 'border-[#006cd8] text-[#0a4a9c]'
          )}
        >
          <span className={cn('size-1.5 rounded-full', closed ? 'bg-[#1a8245]' : 'bg-[#0a4a9c]')} />
          {closed ? 'Complete' : 'In progress'}
        </span>
      </div>
      <h2 className='mt-1 text-[19px] font-semibold'>
        {closed && file.outcome
          ? `Closed: ${file.outcome.result === 'default' ? 'lost by default' : file.outcome.result}`
          : name}
      </h2>
      <p className={cn('mt-1', !open && 'line-clamp-2')}>
        {closed && file.outcome ? ENDINGS[file.outcome.result] : what}
      </p>
      {open && (
        <div className='mt-2 space-y-1 text-[14px]'>
          <p>{file.court}</p>
          {file.docket && <p>Case {file.docket}</p>}
          {file.next && !closed && (
            <p>
              Next: {file.next.what}, by {day(file.next.dueAt)}
            </p>
          )}
          {file.host && file.filedAt && (
            <button className='text-[#006cd8]' onClick={() => visit(`https://${file.host}/case/${file.id}`)}>
              Open the court&apos;s record
            </button>
          )}
        </div>
      )}
      <div className='mt-2 flex justify-between text-[13px]'>
        <span className={SOFT}>{date(file.entries.at(-1)?.at ?? file.openedAt)}</span>
        <button className='font-medium text-[#006cd8]' onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Read more'}
        </button>
      </div>
    </Card>
  );
}

function Offers({ file }: { file: LegalCase }): React.JSX.Element | null {
  const offers = file.stage === 'closed' ? [] : file.offers.filter(({ status }) => status === 'open');
  if (!offers.length) return null;
  return (
    <>
      {offers.map((offer) => (
        <Card key={offer.id}>
          <h2 className='text-[17px] font-semibold'>
            {offer.by === file.playerIs
              ? 'Your settlement offer'
              : `Settlement offer from ${file[offer.by].name}`}
          </h2>
          <p className='mt-1 text-[19px]'>
            {offer.amountCents ? `${file.defendant.name} pays ${usd(offer.amountCents)}` : 'No payment'}
          </p>
          {offer.terms && <p className='mt-1'>{offer.terms}</p>}
          <p className={cn(SOFT, 'mt-1 text-[13px]')}>{date(offer.at)}</p>
          {offer.by !== file.playerIs && (
            <div className='mt-3 flex gap-2'>
              <Button
                onClick={() => {
                  const agreement = acceptOffer(file.id, offer.id);
                  if (agreement) visit(`https://app.docusign.com/sign/${agreement.id}`);
                }}
              >
                Review and sign
              </Button>
              <Button second onClick={() => refuseOffer(file.id, offer.id)}>
                Refuse
              </Button>
            </div>
          )}
        </Card>
      ))}
    </>
  );
}
