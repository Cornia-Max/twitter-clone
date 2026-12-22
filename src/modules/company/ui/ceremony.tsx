import { useEffect } from 'react';
import cn from 'clsx';
import { Check } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { Spinner } from '@/ui/spinner';
import { usd } from '@/world/money';
import { register } from '../engine';
import { desk } from '../engine/state';
import { LookContext, QUIET, SURFACE, useLook } from './look';
import { CertificateCard } from './paper';
import { Primary, Quiet } from './parts';
import { faceOf } from './face';
import type { Company } from '@/contracts/company';

/** From the signature to the stamp. What it shows is the state of the filing, so it goes on after a reload. */
export function Ceremony({
  company,
  onDone,
  onAgain
}: {
  company: Company;
  onDone: () => void;
  onAgain: () => void;
}): React.JSX.Element {
  const now = useNow(200);
  const { logos, strokes } = desk.use((s) => ({ logos: s.logos, strokes: s.strokes }));
  const face = faceOf(company, logos[company.id]);
  const look = useLook(face.name, face.colour);
  const filing = register()
    ?.filings(company.id)
    .find(({ kind }) => kind === 'formation');
  const founded = company.status !== 'filing' && !!company.fileNumber;
  const refused = filing?.status === 'rejected';
  const took = filing
    ? Math.max(0, Math.min(1, (now - filing.submittedAt) / (filing.decidesAt - filing.submittedAt)))
    : 1;
  const steps = [
    { text: 'Name checked', at: 0.12 },
    { text: `${usd(filing?.costCents ?? 0)} paid`, at: 0.32 },
    { text: 'Certificate signed and sent to Delaware', at: 0.58 },
    { text: founded ? `Approved, file number ${company.fileNumber}` : 'Waiting for the approval', at: 2 }
  ].map((step) => ({ ...step, done: founded || (!refused && took >= step.at) }));
  const current = steps.findIndex(({ done }) => !done);

  useEffect(() => {
    if (founded) navigator.vibrate?.(30);
  }, [founded]);

  return (
    <LookContext value={look}>
      <div
        style={look}
        className='@container/company flex h-full flex-col bg-(--desk) font-google text-[#15181d] dark:text-[#eceef2]'
      >
        <style>{PRESS_IN}</style>
        <div className='no-scrollbar grid min-h-0 flex-1 place-items-center overflow-y-auto px-6 pt-8 pb-5'>
          <CertificateCard
            key={founded ? 'stamped' : 'plain'}
            face={face}
            width={322}
            kind={company.type === 'LLC' ? 'LLC' : 'C Corporation'}
            number={company.fileNumber}
            at={company.incorporatedAt ?? company.filedAt}
            signature={company.holders[0]?.name ?? ''}
            strokes={strokes[company.id]}
            stamp={founded ? 'press' : 'none'}
            className={founded ? 'company-hit' : 'company-lay'}
          />
        </div>
        <div className={cn('rounded-t-[32px] px-6 pt-6 pb-5', SURFACE)}>
          <div className='mx-auto max-w-[440px]'>
            {refused ? (
              <>
                <h1 className='text-[24px] font-semibold tracking-[-0.02em]'>Delaware sent it back</h1>
                <p className={cn('mt-1 text-[15px] leading-[22px]', QUIET)}>{filing.reason}</p>
              </>
            ) : (
              <>
                <h1
                  aria-live='polite'
                  className='text-[24px] leading-8 font-semibold tracking-[-0.02em] text-balance'
                >
                  {founded ? `${company.name} exists` : `Filing ${company.legalName}`}
                </h1>
                <ol className='mt-3 space-y-2.5'>
                  {steps.map(({ text, done }, index) => (
                    <li
                      key={index}
                      className={cn(
                        'flex items-center gap-3 text-[15px] leading-5 transition-opacity',
                        !done && index !== current && 'opacity-45'
                      )}
                    >
                      <span
                        className={cn(
                          'grid size-6 shrink-0 place-items-center rounded-full',
                          done ? 'bg-(--go) text-(--go-on)' : 'text-(--co-text)'
                        )}
                      >
                        {done ? (
                          <Check size={15} strokeWidth={3} aria-hidden />
                        ) : index === current ? (
                          <Spinner size={20} />
                        ) : (
                          <span className='size-2 rounded-full bg-current' />
                        )}
                      </span>
                      <span className='tabular-nums'>{text}</span>
                    </li>
                  ))}
                  <li
                    className={cn('flex items-center gap-3 text-[15px] leading-5', !founded && 'opacity-45')}
                  >
                    <span
                      className={cn(
                        'grid size-6 shrink-0 place-items-center rounded-full',
                        founded ? 'bg-(--go) text-(--go-on)' : 'text-(--co-text)'
                      )}
                    >
                      {founded ? (
                        <Check size={15} strokeWidth={3} aria-hidden />
                      ) : (
                        <span className='size-2 rounded-full bg-current' />
                      )}
                    </span>
                    <span className='tabular-nums'>
                      {founded && company.ein ? `Tax number ${company.ein}` : 'Tax number from the IRS'}
                    </span>
                  </li>
                </ol>
              </>
            )}
            <div className='mt-5 h-14'>
              {founded && (
                <Primary className='w-full' onClick={onDone}>
                  Open {company.name.length > 22 ? 'your company' : company.name}
                </Primary>
              )}
              {refused && (
                <Quiet className='w-full' onClick={onAgain}>
                  Choose another name
                </Quiet>
              )}
            </div>
          </div>
        </div>
      </div>
    </LookContext>
  );
}

/** The one moment that moves: the stamp comes down, and the paper gives a little. */
const PRESS_IN = `
@media (prefers-reduced-motion: no-preference) {
  .company-lay { animation: company-lay 420ms cubic-bezier(.2,.8,.2,1) both }
  .company-press { animation: company-press 460ms cubic-bezier(.5,0,.9,.6) 120ms both }
  .company-hit { animation: company-hit 260ms ease-out 560ms both }
}
@keyframes company-lay { from { opacity: 0; transform: translateY(26px) rotate(1.6deg) } }
@keyframes company-press {
  from { opacity: 0; transform: rotate(8deg) scale(2.5) }
  40% { opacity: 1 }
  to { opacity: 1; transform: rotate(-9deg) scale(1) }
}
@keyframes company-hit { 30% { transform: scale(.985) } }
`;
