import { useMemo, useState } from 'react';
import { clock, DAY } from '@/kernel/clock';
import { companies as companyState } from '@/world/company';
import { readJournal } from '@/world/journal';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { pickFiles } from '@/ui/file-picker';
import { filePaper, sendDemand, startClaim } from '../engine/actions';
import { feeOf } from '../engine/money';
import { courtTitle, termsOf } from '../engine/courts';
import { openDeadlines } from '../engine/docket';
import { objection } from '../engine/filing';
import { findDefendant } from '../engine/find';
import { day } from '../engine/minds';
import { pickCourt } from '../engine/open';
import type { Actor } from '@/contracts/actors';
import type { LegalCase } from '@/contracts/law';
import type { PaySource } from '@/contracts/money';
import { courtOf } from '../engine/state';
import type { FilingType } from '../engine/state';
import type { ReactNode } from 'react';

/** What a form looks like in one court's website. The questions and the rules are the same in all of them. */
export interface Skin {
  form: string;
  label: string;
  field: string;
  area: string;
  button: string;
  second: string;
  error: string;
  note: string;
  /** One question with its label. */
  row: string;
}

/** Papers a party can file, in the order people need them. */
const PAPERS: { type: FilingType; name: string; titles: string[] }[] = [
  { type: 'answer', name: 'Answer to Complaint', titles: [] },
  { type: 'response', name: 'Opposition or response to a motion', titles: [] },
  { type: 'documents', name: 'Response to a request for documents', titles: [] },
  {
    type: 'motion',
    name: 'Motion',
    titles: [
      'Motion to Dismiss',
      'Motion for Extension of Time',
      'Motion for Summary Judgment',
      'Motion for Preliminary Injunction',
      'Motion to Compel',
      'Motion to Set Aside Default Judgment',
      'Motion to Stay Enforcement'
    ]
  },
  { type: 'evidence', name: 'Declaration and exhibits', titles: [] },
  { type: 'request', name: 'Request for production of documents', titles: [] },
  { type: 'appeal', name: 'Notice of Appeal', titles: [] },
  { type: 'dismissal', name: 'Notice of voluntary dismissal', titles: [] }
];

export const openPapers = (file: LegalCase): typeof PAPERS =>
  PAPERS.filter(({ type }) => !objection(file, file.playerIs, type)).map((paper) =>
    paper.type === 'answer' ? { ...paper, name: termsOf(courtOf(file).country).answer } : paper
  );

/** Files something in a running case. */
export function FilingForm({
  file,
  skin,
  initial,
  onFiled
}: {
  file: LegalCase;
  skin: Skin;
  initial?: FilingType;
  onFiled: () => void;
}): React.JSX.Element {
  const papers = openPapers(file);
  const due = openDeadlines(file, file.playerIs);
  const [type, setType] = useState<FilingType | undefined>(
    () => papers.find((p) => p.type === (initial ?? due[0]?.kind))?.type ?? papers[0]?.type
  );
  const paper = papers.find((p) => p.type === type);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [files, setFiles] = useState<{ name: string }[]>([]);
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  if (!paper)
    return (
      <p className={skin.note}>{objection(file, file.playerIs, 'motion') ?? 'Nothing can be filed now.'}</p>
    );
  const fee = feeOf(file, paper.type);
  const waiting = due.filter(({ kind }) => kind === paper.type);
  const send = (): void => {
    const result = filePaper(
      file.id,
      {
        type: paper.type,
        title: title || paper.titles[0] || paper.name,
        text,
        replyTo: waiting[0]?.entryId,
        exhibits: files.map(({ name }) => name)
      },
      source ?? undefined
    );
    if (result.ok) onFiled();
    else setError(result.message);
  };
  return (
    <form
      className={skin.form}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <Row skin={skin} label='Document type' name='law-type'>
        <select
          id='law-type'
          className={skin.field}
          value={paper.type}
          onChange={({ target }) => {
            setType(target.value as FilingType);
            setTitle('');
            setError('');
          }}
        >
          {papers.map((p) => (
            <option key={p.type} value={p.type}>
              {p.name}
            </option>
          ))}
        </select>
      </Row>
      {waiting.map((d) => (
        <p key={d.id} className={skin.note}>
          {d.what}: due {day(d.dueAt)}
        </p>
      ))}
      {(paper.titles.length > 0 || paper.type === 'evidence') && (
        <Row skin={skin} label='Title' name='law-title'>
          <input
            id='law-title'
            className={skin.field}
            list='law-titles'
            placeholder={paper.titles[0] ?? paper.name}
            value={title}
            onChange={({ target }) => setTitle(target.value)}
          />
          <datalist id='law-titles'>
            {paper.titles.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </Row>
      )}
      <Row skin={skin} label='Text of the document' name='law-text'>
        <textarea
          id='law-text'
          rows={10}
          className={skin.area}
          value={text}
          onChange={({ target }) => setText(target.value)}
        />
      </Row>
      <Row skin={skin} label='Attachments'>
        <Attachments skin={skin} files={files} onChange={setFiles} />
      </Row>
      {fee > 0 && <Fee skin={skin} what='Filing fee' cents={fee} source={source} onChange={setSource} />}
      {error && (
        <p role='alert' className={skin.error}>
          {error}
        </p>
      )}
      <button type='submit' className={skin.button} disabled={!text.trim()}>
        {fee ? `Pay ${usd(fee)} and file` : 'File document'}
      </button>
    </form>
  );
}

export const Row = ({
  skin,
  label,
  name,
  children
}: {
  skin: Skin;
  label: string;
  name?: string;
  children: ReactNode;
}): React.JSX.Element => (
  <div className={skin.row}>
    <label className={skin.label} htmlFor={name}>
      {label}
    </label>
    <div className='min-w-0'>{children}</div>
  </div>
);

function Attachments({
  skin,
  files,
  onChange
}: {
  skin: Skin;
  files: { name: string }[];
  onChange: (files: { name: string }[]) => void;
}): React.JSX.Element {
  return (
    <div className='flex flex-wrap items-center gap-2'>
      <button
        type='button'
        className={skin.second}
        onClick={async () => onChange([...files, ...(await pickFiles({ multiple: true }))])}
      >
        Browse...
      </button>
      {files.map(({ name }, i) => (
        <span key={`${name}${i}`} className={skin.note}>
          {name}{' '}
          <button
            type='button'
            className='underline'
            onClick={() => onChange(files.filter((_, n) => n !== i))}
          >
            Remove
          </button>
        </span>
      ))}
    </div>
  );
}

export const Fee = ({
  skin,
  what,
  cents,
  source,
  onChange
}: {
  skin: Skin;
  what: string;
  cents: number;
  source: PaySource | null;
  onChange: (source: PaySource | null) => void;
}): React.JSX.Element => (
  <div className={skin.row}>
    <span className={skin.label}>
      {what}: {usd(cents)}
    </span>
    <div className='max-w-md min-w-0'>
      <PayWith value={source} onChange={onChange} variant='select' autoSelect label='Pay with' />
    </div>
  </div>
);

const KINDS: { kind: LegalCase['kind']; name: string }[] = [
  { kind: 'civil', name: 'Contract, debt or other civil matter' },
  { kind: 'ip', name: 'Copyright, patent or trademark' },
  { kind: 'employment', name: 'Employment' }
];

/** The steps of another case prove nothing here; what a court decided in it does. */
function provable(text: string): string | undefined {
  const [, suit, paper] = text.match(/^(.+?) \(.+?\), now at the stage of \w+(?:: (.+?)\.?)?$/) ?? [];
  if (!suit) return text;
  return /judgment|order|decision/i.test(paper ?? '') ? `${paper}, ${suit}` : undefined;
}

/** The player sues somebody of this world, or writes to them first. */
export function ClaimForm({
  skin,
  onFiled
}: {
  skin: Skin;
  onFiled: (file: LegalCase, sued: boolean) => void;
}): React.JSX.Element {
  const companies = Object.values(companyState.use(({ items }) => items));
  const [name, setName] = useState('');
  const [defendant, setDefendant] = useState<Actor | null>(null);
  const [looking, setLooking] = useState(false);
  const [companyId, setCompanyId] = useState('');
  const [kind, setKind] = useState<LegalCase['kind']>('civil');
  const [cause, setCause] = useState('');
  const [facts, setFacts] = useState('');
  const [amount, setAmount] = useState('');
  const [relief, setRelief] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [evidence, setEvidence] = useState<string[]>([]);
  const [source, setSource] = useState<PaySource | null>(null);
  /** Said beside the name, not under the long form: the button that asked is up there. */
  const [unknown, setUnknown] = useState('');
  const [error, setError] = useState('');

  const demandCents = Math.round(Math.max(0, Number(amount.replace(/[^\d.]/g, '')) || 0) * 100);
  const court = useMemo(
    () =>
      pickCourt({
        kind,
        cause,
        demandCents,
        actorId: defendant?.id,
        urgent,
        relief: relief.trim() || undefined
      }).court,
    [kind, cause, demandCents, defendant, urgent, relief]
  );
  const terms = termsOf(court.country);
  const record = useMemo(
    () =>
      defendant
        ? readJournal({ actorId: defendant.id, since: clock.now() - 400 * DAY, limit: 40 })
            .entries.flatMap(({ id, at, text }) => {
              const line = provable(text);
              return line ? [{ id, line: `${day(at)}: ${line}` }] : [];
            })
            .slice(0, 12)
        : [],
    [defendant]
  );
  const claim = defendant && {
    defendant,
    kind: court.small ? ('small_claims' as const) : kind,
    cause,
    facts,
    demandCents,
    relief: relief.trim() || undefined,
    companyId: companyId || undefined,
    urgent
  };

  const find = async (): Promise<void> => {
    setLooking(true);
    setError('');
    setUnknown('');
    const found = await findDefendant(name.trim());
    setLooking(false);
    setDefendant(found);
    if (!found)
      setUnknown(
        `Nobody called "${name.trim()}" could be found. Check the spelling, or use the full legal name.`
      );
  };
  const file = (): void => {
    if (!claim) return setError('Look up the defendant first.');
    if (!source) return setError('Choose how to pay the filing fee.');
    const result = startClaim({ ...claim, evidence }, source);
    if (result.ok) onFiled(result.file, true);
    else setError(result.message);
  };
  const demand = (): void => {
    if (!claim) return setError('Look up the defendant first.');
    if (facts.trim().length < 30) return setError('Describe what happened, with dates and names.');
    onFiled(
      sendDemand(
        claim,
        `${facts.trim()}\n\n${demandCents ? `Pay ${usd(demandCents)} within 14 days.` : relief.trim()}\n\nIf this does not happen, a claim will be filed.`
      ),
      false
    );
  };

  return (
    <form
      className={skin.form}
      onSubmit={(event) => {
        event.preventDefault();
        file();
      }}
    >
      {companies.length > 0 && (
        <Row skin={skin} label={terms.plaintiff} name='law-as'>
          <select
            id='law-as'
            className={skin.field}
            value={companyId}
            onChange={({ target }) => setCompanyId(target.value)}
          >
            <option value=''>Myself</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.legalName}
              </option>
            ))}
          </select>
        </Row>
      )}
      <Row skin={skin} label='Defendant' name='law-defendant'>
        <div className='flex gap-2'>
          <input
            id='law-defendant'
            className={skin.field}
            placeholder='Full name of the person or company'
            value={name}
            onChange={({ target }) => {
              setName(target.value);
              setUnknown('');
              setDefendant(null);
              setEvidence([]);
            }}
          />
          <button
            type='button'
            className={`${skin.second} whitespace-nowrap`}
            disabled={!name.trim() || looking}
            onClick={() => void find()}
          >
            {looking ? 'Searching...' : 'Look up'}
          </button>
        </div>
        {defendant && (
          <p className={skin.note}>
            {defendant.name}
            {defendant.headline ? `, ${defendant.headline}` : ''}
            {defendant.location ? ` (${defendant.location})` : ''}
          </p>
        )}
        {unknown && (
          <p role='alert' className={skin.error}>
            {unknown}
          </p>
        )}
      </Row>
      <Row skin={skin} label='Type of case' name='law-kind'>
        <select
          id='law-kind'
          className={skin.field}
          value={kind}
          onChange={({ target }) => setKind(target.value as LegalCase['kind'])}
        >
          {KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.name}
            </option>
          ))}
        </select>
      </Row>
      <Row skin={skin} label='Cause of action' name='law-cause'>
        <input
          id='law-cause'
          className={skin.field}
          placeholder='breach of contract'
          value={cause}
          onChange={({ target }) => setCause(target.value)}
        />
      </Row>
      <Row skin={skin} label='What happened' name='law-facts'>
        <textarea
          id='law-facts'
          rows={7}
          className={skin.area}
          value={facts}
          onChange={({ target }) => setFacts(target.value)}
        />
      </Row>
      {record.length > 0 && (
        <Row skin={skin} label='Evidence'>
          <ul className='space-y-1'>
            {record.map(({ id, line }) => (
              <li key={id}>
                <label className='flex items-start gap-2'>
                  <input
                    type='checkbox'
                    className='mt-1'
                    checked={evidence.includes(line)}
                    onChange={({ target }) =>
                      setEvidence((list) =>
                        target.checked ? [...list, line] : list.filter((x) => x !== line)
                      )
                    }
                  />
                  <span>{line}</span>
                </label>
              </li>
            ))}
          </ul>
        </Row>
      )}
      <Row skin={skin} label='Amount claimed (USD)' name='law-amount'>
        <input
          id='law-amount'
          inputMode='decimal'
          className={skin.field}
          placeholder='0.00'
          value={amount}
          onChange={({ target }) => setAmount(target.value)}
        />
      </Row>
      <Row skin={skin} label='Other relief' name='law-relief'>
        <input
          id='law-relief'
          className={skin.field}
          placeholder='What the court should order besides money'
          value={relief}
          onChange={({ target }) => setRelief(target.value)}
        />
        <label className={`${skin.note} mt-1 flex items-center gap-2`}>
          <input type='checkbox' checked={urgent} onChange={({ target }) => setUrgent(target.checked)} />
          Request {/^[aeiou]/.test(terms.urgent) ? 'an' : 'a'} {terms.urgent}: the matter cannot wait
        </label>
      </Row>
      <Row skin={skin} label='Court'>
        <p className={skin.note}>{courtTitle(court)}</p>
      </Row>
      <Fee skin={skin} what='Filing fee' cents={court.feeCents} source={source} onChange={setSource} />
      {error && (
        <p role='alert' className={skin.error}>
          {error}
        </p>
      )}
      <div className='flex flex-wrap gap-3'>
        <button type='submit' className={skin.button}>
          Pay and file claim
        </button>
        <button type='button' className={skin.second} onClick={demand}>
          Send a demand letter first
        </button>
      </div>
    </form>
  );
}
