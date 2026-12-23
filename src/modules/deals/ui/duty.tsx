import { useState } from 'react';
import cn from 'clsx';
import { Check, Circle, CircleAlert, Clock3 } from 'lucide-react';
import { openApp, openUrl, toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { PayWith } from '@/ui/pay-with';
import { payObligation, paysFromBooks } from '@/world/agreements';
import { usd } from '@/world/money';
import { useNow } from '@/kernel/clock';
import { defaultLetter, demand } from '../engine/claims';
import { providerName } from '../engine/parties';
import { deals } from '../engine/state';
import { scheduleText, span } from '../engine/terms';
import { checkSites, issueShares } from '../engine/watch';
import { Button, longDate, ROOT } from './parts';
import { LetterDialog } from './letter';
import type { Agreement, Obligation } from '@/contracts/agreements';
import type { PaySource } from '@/contracts/money';

const inWords = (ms: number): string => (ms < 3_600_000 ? 'less than an hour' : span(ms));

/** "3 days left", "2 days late" */
function deadline(duty: Obligation, now: number, running: boolean): { text: string; late: boolean } | null {
  if (duty.check?.kind === 'exclusivity') return { text: 'While the agreement runs', late: false };
  if (duty.status === 'met' || duty.status === 'waived') return null;
  if (!duty.dueAt) return null;
  if (!running)
    return { text: duty.dueAt < now ? `Was due ${longDate(duty.dueAt)}` : 'No longer due', late: false };
  const left = duty.dueAt - now;
  if (duty.status === 'missed' && duty.cureBy && duty.cureBy > now)
    return { text: `Overdue. Time to cure ends ${longDate(duty.cureBy)}`, late: true };
  return left >= 0
    ? {
        text: `Due ${longDate(duty.dueAt)} (${inWords(left)} left)`,
        late: duty.by === 'player' && left < 2 * 86_400_000
      }
    : { text: `Due ${longDate(duty.dueAt)} (${inWords(-left)} late)`, late: true };
}

/** One duty with its deadline, its proof, and whatever the player can do about it. */
export function Duty({ agreement, duty }: { agreement: Agreement; duty: Obligation }): React.JSX.Element {
  const now = useNow(5_000);
  const [dialog, setDialog] = useState<'pay' | 'demand' | null>(null);
  const [looking, setLooking] = useState(false);
  const { id, obligations, counterpartyEmail, title, status } = agreement;
  const running = status === 'signed';
  const mine = duty.by === 'player';
  const open = running && (duty.status === 'open' || duty.status === 'missed');
  const kind = duty.check?.kind;
  const when = deadline(duty, now, running);
  const waitsFor = duty.after && !duty.dueAt ? obligations.findIndex((o) => o.id === duty.after?.id) + 1 : 0;

  const icon =
    duty.status === 'met' ? (
      <span className='grid size-6 place-items-center rounded-full bg-[#00805a] text-white'>
        <Check size={15} strokeWidth={3} />
      </span>
    ) : duty.status === 'missed' ? (
      <CircleAlert size={24} className='text-[#c70547]' />
    ) : duty.status === 'waived' ? (
      <Circle size={24} className='text-[#13003240]' />
    ) : (
      <Clock3 size={24} className='text-[#130032b3]' />
    );

  const evidence = duty.evidence?.startsWith('post:')
    ? { label: 'View post', run: () => openApp('x', `/i/status/${duty.evidence?.slice(5)}`) }
    : duty.evidence?.startsWith('http')
      ? { label: 'View page', run: () => openUrl(duty.evidence ?? '') }
      : null;

  const act = (label: string, run: () => void, disabled = false): React.JSX.Element => (
    <Button small look='outline' onClick={run} disabled={disabled}>
      {label}
    </Button>
  );
  const issue = (): void => {
    const { ok, message } = issueShares(id, duty.id);
    toast(ok ? 'The shares were issued' : (message ?? 'The shares could not be issued'));
  };
  const look = async (): Promise<void> => {
    setLooking(true);
    await checkSites();
    setLooking(false);
  };

  return (
    <li className='flex gap-4 border-t border-[#19182326] py-4 first:border-0'>
      <span className='shrink-0 pt-0.5'>{icon}</span>
      <div className='min-w-0 flex-1'>
        <p
          className={cn('text-[15px] leading-[22px]', duty.status === 'waived' && 'line-through opacity-60')}
        >
          {duty.text}
        </p>
        <p className='mt-1 text-[13px] leading-5 text-[#130032b3]'>
          {when && <span className={cn(when.late && 'font-medium text-[#c70547]')}>{when.text}</span>}
          {waitsFor > 0 && `Starts when this is done: ${obligations[waitsFor - 1]?.text}`}
          {!when && !waitsFor && duty.status === 'open' && `Due ${scheduleText(duty, () => 0)}`}
          {duty.status === 'met' && `Done${duty.metAt ? ` ${longDate(duty.metAt)}` : ''}`}
          {duty.status === 'waived' && 'Waived'}
          {!!duty.everyMs && ` \u00b7 ${duty.done ?? 0}${duty.times ? ` of ${duty.times}` : ''} done`}
          {duty.check?.kind === 'credits' && ` \u00b7 at ${providerName(duty.check.provider)}`}
        </p>
        <div className='mt-2 flex flex-wrap gap-2 empty:hidden'>
          {evidence && act(evidence.label, evidence.run)}
          {open && mine && duty.check?.kind === 'payment' && (!duty.after || duty.dueAt)
            ? act(`Pay ${usd(duty.check.amountCents)}`, () => setDialog('pay'))
            : null}
          {open && mine && kind === 'shares' && act('Issue Shares', issue)}
          {open &&
            mine &&
            kind === 'website' &&
            act(looking ? 'Checking' : 'Check Now', () => void look(), looking)}
          {open && mine && kind === 'x_post' && act('Write Post', () => openApp('x', '/compose/post'))}
          {open &&
            mine &&
            (!kind || kind === 'report' || kind === 'introduction') &&
            !!counterpartyEmail &&
            act('Send Proof', () =>
              openApp(
                'gmail',
                `/compose?to=${encodeURIComponent(counterpartyEmail)}&subject=${encodeURIComponent(`${title}: done`)}&body=${encodeURIComponent(`${duty.text}\n\n`)}`
              )
            )}
          {running &&
            !mine &&
            duty.status === 'missed' &&
            !duty.cureBy &&
            act('Send Notice', () => setDialog('demand'))}
        </div>
      </div>
      <LetterDialog
        open={dialog === 'demand'}
        heading='Notice of default'
        action='Send Notice'
        letter={() => defaultLetter(agreement, duty.id)}
        onClose={() => setDialog(null)}
        onSend={(letter) => {
          demand(id, duty.id, letter);
          setDialog(null);
          toast('Notice sent');
        }}
      />
      {duty.check?.kind === 'payment' && (
        <PayDialog
          open={dialog === 'pay'}
          heading={duty.text}
          amountCents={duty.check.amountCents}
          books={paysFromBooks(agreement)}
          autopayId={duty.everyMs ? id : undefined}
          onClose={() => setDialog(null)}
          pay={(source) => payObligation(id, duty.id, source)}
        />
      )}
    </li>
  );
}

export function PayDialog({
  open,
  heading,
  amountCents,
  books,
  autopayId,
  onClose,
  pay
}: {
  open: boolean;
  heading: string;
  amountCents: number;
  /** The company that pays, when the player signed as its head. */
  books?: string;
  /** Offers to pay the following instalments of this agreement by itself. */
  autopayId?: string;
  onClose: () => void;
  pay: (source: PaySource) => { ok: true } | { ok: false; message: string };
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(books ? { accountId: 'books' } : null);
  const [auto, setAuto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (): void => {
    if (!source) return;
    const result = pay(source);
    if (!result.ok) return setError(result.message);
    if (autopayId && auto) deals.set((s) => void (s.autopay[autopayId] = source));
    setError(null);
    onClose();
    toast(`Paid ${usd(amountCents)}`);
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Payment'
      className={cn(ROOT, 'w-[460px] overflow-y-auto rounded-[8px] bg-white p-6')}
    >
      <h2 className='text-[20px] leading-7'>Pay {usd(amountCents)}</h2>
      <p className='mt-1 text-[14px] leading-5 text-[#130032b3]'>{heading}</p>
      <div className='mt-5'>
        {books ? (
          <p className='text-[15px]'>From the books of {books}</p>
        ) : (
          <PayWith value={source} onChange={setSource} allowAccounts autoSelect showBalance />
        )}
      </div>
      {autopayId && (
        <label className='mt-4 flex items-center gap-3 text-[14px]'>
          <input
            type='checkbox'
            checked={auto}
            onChange={({ target }) => setAuto(target.checked)}
            className='size-[18px] accent-[#4c00ff]'
          />
          Pay the next ones automatically
        </label>
      )}
      {error && (
        <p role='alert' className='mt-4 text-[14px] text-[#c70547]'>
          {error}
        </p>
      )}
      <div className='mt-6 flex gap-3'>
        <Button disabled={!source} onClick={submit}>
          Pay
        </Button>
        <Button look='soft' onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Dialog>
  );
}
