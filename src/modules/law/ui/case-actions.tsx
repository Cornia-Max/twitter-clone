import { useState } from 'react';
import { useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { usd } from '@/world/money';
import { applyForEnforcement, chooseHearing, payJudgment } from '../engine/actions';
import { termsOf } from '../engine/courts';
import { openDeadlines } from '../engine/docket';
import { day } from '../engine/minds';
import { debtorOf, outstanding } from '../engine/money';
import { courtOf } from '../engine/state';
import { Fee } from './forms';
import { courtTime } from './route';
import type { LegalCase } from '@/contracts/law';
import type { PaySource } from '@/contracts/money';
import type { Skin } from './forms';

const MODES = { person: 'In person', video: 'By video', papers: 'On the papers, without a hearing' } as const;

/** What a party can do about the case besides filing papers: how to be heard, paying, enforcing. */
export function CaseActions({ file, skin }: { file: LegalCase; skin: Skin }): React.JSX.Element | null {
  const now = useNow(60_000);
  const [source, setSource] = useState<PaySource | null>(null);
  const [message, setMessage] = useState('');
  const owed = outstanding(file);
  const mine = debtorOf(file) === file.playerIs;
  const running = openDeadlines(file).some(({ kind }) => kind === 'payment');
  const upcoming = file.stage !== 'closed' && !!file.hearingAt && file.hearingAt > now;
  const due = openDeadlines(file, file.playerIs);
  if (!upcoming && !owed && !due.length && !message) return null;
  return (
    <section className={skin.form}>
      {due.map((d) => (
        <p key={d.id} className={skin.note}>
          <b>{d.what}</b>: due {day(d.dueAt)}
        </p>
      ))}
      {upcoming && file.hearingAt && file.kind === 'criminal' && (
        <p className={skin.note}>
          <b>Hearing: {courtTime(file.hearingAt)}</b>.{' '}
          {tryService('justice')?.held() ? 'You will be brought there.' : 'You have to come yourself.'}
        </p>
      )}
      {upcoming && file.hearingAt && file.kind !== 'criminal' && (
        <div className={skin.row}>
          <label className={skin.label} htmlFor='law-mode'>
            Hearing: {courtTime(file.hearingAt)}
          </label>
          <select
            id='law-mode'
            className={skin.field}
            value={file.hearing?.mode ?? 'person'}
            onChange={async ({ target }) => {
              const result = await chooseHearing(file.id, target.value as keyof typeof MODES);
              setMessage(result.ok ? 'The court has been told.' : result.message);
            }}
          >
            {Object.entries(MODES).map(([mode, name]) => (
              <option key={mode} value={mode}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
      {owed > 0 && mine && (
        <>
          <Fee skin={skin} what='Judgment, still to pay' cents={owed} source={source} onChange={setSource} />
          <button
            className={skin.button}
            disabled={!source}
            onClick={() => {
              if (!source) return;
              const result = payJudgment(file.id, source);
              setMessage(result.ok ? 'Paid. The court has recorded the payment.' : result.message);
            }}
          >
            Pay {usd(owed)}
          </button>
        </>
      )}
      {owed > 0 && !mine && (
        <>
          <p className={skin.note}>
            {file[file.playerIs === 'plaintiff' ? 'defendant' : 'plaintiff'].name} still owes you {usd(owed)}.
            {running && ` They can pay until ${day(file.judgment?.payBy ?? now)}.`}
          </p>
          {!running && (
            <>
              <Fee
                skin={skin}
                what={termsOf(courtOf(file).country).writ}
                cents={4000}
                source={source}
                onChange={setSource}
              />
              <button
                className={skin.button}
                disabled={!source}
                onClick={() => {
                  if (!source) return;
                  const result = applyForEnforcement(file.id, source);
                  setMessage(result.ok ? 'The application has been filed.' : result.message);
                }}
              >
                Apply for enforcement
              </button>
            </>
          )}
        </>
      )}
      {message && (
        <p role='status' className={skin.note}>
          {message}
        </p>
      )}
    </section>
  );
}
