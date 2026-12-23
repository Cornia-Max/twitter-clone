import { useState } from 'react';
import cn from 'clsx';
import {
  Banknote,
  ChevronRight,
  Handshake,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  Search
} from 'lucide-react';
import { brainAvailable } from '@/brain';
import { DAY, SECOND, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, openUrl, toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { plural, timeAgo } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { useActor } from '@/world/actors';
import { payObligation, paysFromBooks, useAgreements } from '@/world/agreements';
import { companies } from '@/world/company';
import { mail, sms } from '@/world/comms';
import { usd } from '@/world/money';
import { partners as talks } from '@/world/partners';
import { playerName } from '@/world/player';
import {
  Area,
  Badge,
  Block,
  Button,
  Choice,
  day,
  Empty,
  Field,
  LINE,
  Modal,
  Page,
  problemText,
  QUIET,
  Row,
  useConsole,
  openPapers
} from '../kit';
import type { Agreement, Obligation } from '@/contracts/agreements';
import type { Id } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { PartnerHit, PartnerRow, PartnersDesk, WayId } from '@/contracts/partners';
import type { Tone } from '../kit';

const desk = (): PartnersDesk | undefined => tryService('deals')?.partners;

/** Where this page lives: a section of a company's console, or an app of its own for whoever acts in their own name. */
export interface PartnersPlace {
  /** Path of the list. */
  home: string;
  /** Set inside a console: only what concerns this company. */
  firmId?: Id;
}

/** Everybody the player works with, talks to or talked to. Stays up to date by itself. */
export function usePartnerRows(firmId?: Id): PartnerRow[] {
  useAgreements();
  talks.use((s) => s.byId);
  mail.use((s) => s.items);
  sms.use((s) => s.messages);
  // Answers that are on their way arrive at a time of their own.
  useNow(5 * SECOND);
  const all = desk()?.rows() ?? [];
  return firmId ? all.filter(({ companyId }) => companyId === firmId) : all;
}

const STAGE: Record<PartnerRow['stage'], { label: string; tone: Tone }> = {
  partner: { label: 'Partner', tone: 'good' },
  sign: { label: 'Contract to sign', tone: 'warn' },
  answered: { label: 'They answered', tone: 'accent' },
  waiting: { label: 'Waiting for them', tone: 'plain' },
  unsaid: { label: 'Not talked yet', tone: 'plain' },
  drafting: { label: 'Writing the contract', tone: 'plain' },
  sent: { label: 'Contract is with them', tone: 'plain' },
  no: { label: 'They said no', tone: 'bad' },
  over: { label: 'Ended', tone: 'plain' }
};
/** They wrote first, and nobody has answered them yet. */
const stageOf = (row: PartnerRow): { label: string; tone: Tone } =>
  row.stage === 'answered' && row.by === 'them'
    ? { label: 'They asked you', tone: 'accent' }
    : STAGE[row.stage];

/** The date comes first: the line is cut off after two rows, and the date is what one looks for. */
const when = (duty: PartnerRow['theyOwe']): string =>
  duty?.dueAt ? `, ${duty.late ? 'was due' : 'by'} ${day(duty.dueAt)}` : '';

function PartnerLine({ row, onClick }: { row: PartnerRow; onClick: () => void }): React.JSX.Element {
  const { label, tone } = stageOf(row);
  return (
    <Row onClick={onClick} className='!items-start !py-3'>
      <Avatar src={row.avatarUrl} name={row.name} size={34} />
      <span className='min-w-0 flex-1'>
        <span className='flex items-center gap-2'>
          <span className='min-w-0 truncate font-semibold'>{row.name}</span>
          <span className='ml-auto shrink-0'>
            <Badge tone={tone}>{label}</Badge>
          </span>
        </span>
        {row.state === 'now' ? (
          <span className='mt-1 block space-y-0.5 text-[12.5px] leading-[1.4]'>
            <span className={cn('line-clamp-2', row.youOwe?.late && 'text-[#b3261e] dark:text-[#ff9b93]')}>
              <span className={QUIET}>You{when(row.youOwe)}: </span>
              {row.youOwe?.text ?? 'nothing open'}
            </span>
            <span className={cn('line-clamp-2', row.theyOwe?.late && 'text-[#b3261e] dark:text-[#ff9b93]')}>
              <span className={QUIET}>They{when(row.theyOwe)}: </span>
              {row.theyOwe?.text ?? 'nothing open'}
            </span>
          </span>
        ) : (
          <span className={cn('mt-0.5 line-clamp-2 text-[12.5px] leading-[1.4]', QUIET)}>
            {row.why ??
              (row.last ? `${row.last.from === 'player' ? 'You: ' : ''}${row.last.text}` : row.idea)}
          </span>
        )}
        <span className={cn('mt-1 block text-[12px]', QUIET)}>
          {row.state === 'now' && `Since ${day(row.since)} \u00b7 `}
          {row.stage === 'unsaid' ? 'You wanted to talk to them' : 'Last contact'}{' '}
          {timeAgo(row.lastAt, { style: 'long' })}
        </span>
      </span>
    </Row>
  );
}

function List({ place }: { place: PartnersPlace }): React.JSX.Element {
  const { go } = useConsole();
  const rows = usePartnerRows(place.firmId);
  const add = (
    <Button
      look='main'
      icon={<Plus size={15} />}
      onClick={() => go(`${place.home === '/' ? '' : place.home}/new`)}
    >
      New partner
    </Button>
  );
  const groups = [
    { id: 'now', title: 'Partners now' },
    { id: 'talks', title: 'Talks going on' },
    { id: 'ended', title: 'Ended' }
  ] as const;
  return (
    <Page
      title={place.firmId ? 'Partners' : 'Partnerships'}
      sub='Who you work with, what each side owes, and who you are talking to.'
      actions={rows.length ? add : undefined}
    >
      {!rows.length && (
        <Block flush>
          <Empty action={add}>
            Nobody yet. You can ask anybody: a company, a lab, a city, a country, a club, a star or the shop
            around the corner. Each of them decides for itself.
          </Empty>
        </Block>
      )}
      <div className='space-y-4'>
        {groups.map(({ id, title }) => {
          const shown = rows.filter(({ state }) => state === id);
          return (
            !!shown.length && (
              <Block key={id} title={title} flush>
                {shown.map((row) => (
                  <PartnerLine
                    key={row.actorId}
                    row={row}
                    onClick={() =>
                      go(`${place.home === '/' ? '' : place.home}/with/${encodeURIComponent(row.actorId)}`)
                    }
                  />
                ))}
              </Block>
            )
          );
        })}
      </div>
    </Page>
  );
}

/* ---------------------------------------------------------- new --------------------------------------------------- */

const ICONS: Record<WayId, typeof Mail> = {
  email: Mail,
  x: MessageSquare,
  sms: MessageSquare,
  call: Phone,
  visit: MapPin
};

function Finder({ onPick }: { onPick: (id: Id, imageUrl?: string) => void }): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [asked, setAsked] = useState('');
  const [hits, setHits] = useState<PartnerHit[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const search = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const wanted = query.trim();
    if (wanted.length < 2 || busy) return;
    setBusy('search');
    setError('');
    setHits(null);
    try {
      setHits((await desk()?.find(wanted)) ?? []);
      setAsked(wanted);
    } catch (problem) {
      setError(problemText(problem));
    }
    setBusy('');
  };
  const pick = async (hit: PartnerHit): Promise<void> => {
    if (busy) return;
    setBusy(hit.key);
    setError('');
    try {
      const id = await hit.pick();
      if (id) return onPick(id, hit.imageUrl);
      setError(
        `Nothing reliable was found about how to reach ${hit.name}. Try their website or their name on X instead.`
      );
    } catch (problem) {
      setError(problemText(problem));
    }
    setBusy('');
  };

  return (
    <>
      <Block>
        <form onSubmit={(event) => void search(event)} className='flex items-end gap-2'>
          <Field
            className='min-w-0 flex-1'
            label='Who would you like to work with?'
            value={query}
            autoFocus
            enterKeyHint='search'
            autoComplete='off'
            onChange={(event) => setQuery(event.target.value)}
            placeholder='A name, a website, an @name, or \u201cthe bakery at the corner\u201d'
          />
          <Button
            type='submit'
            look='main'
            icon={<Search size={15} />}
            busy={busy === 'search'}
            disabled={query.trim().length < 2}
            className='@max-[40rem]/console:!h-10'
          >
            Search
          </Button>
        </form>
        {error && (
          <p role='alert' className='mt-2 text-[#b3261e] dark:text-[#ff9b93]'>
            {error}
          </p>
        )}
      </Block>
      {hits && (
        <Block className='mt-4' flush>
          {hits.map((hit) => (
            <Row key={hit.key} onClick={hit.blocked ? undefined : () => void pick(hit)} className='!py-2.5'>
              <span className={cn('contents', hit.blocked && 'opacity-60')}>
                <Avatar src={hit.imageUrl} name={hit.name.replace(/\u201c/g, '')} size={34} />
                <span className='min-w-0 flex-1'>
                  <span className='block truncate font-medium'>{hit.name}</span>
                  <span className={cn('block text-[12px]', hit.blocked ? '' : 'truncate', QUIET)}>
                    {hit.blocked ?? hit.detail}
                  </span>
                </span>
              </span>
              {busy === hit.key ? (
                <Spinner size={16} />
              ) : (
                !hit.blocked && <ChevronRight size={16} className={cn('shrink-0', QUIET)} />
              )}
            </Row>
          ))}
          {!hits.length && <Empty>Nobody was found for {asked}.</Empty>}
        </Block>
      )}
    </>
  );
}

function Proposal({
  actorId,
  imageUrl,
  place,
  onOther
}: {
  actorId: Id;
  imageUrl?: string;
  place: PartnersPlace;
  onOther: () => void;
}): React.JSX.Element {
  const { go } = useConsole();
  const actor = useActor(actorId);
  const mine = Object.values(companies.use((s) => s.items)).filter(({ status }) =>
    ['active', 'delinquent', 'chapter11'].includes(status)
  );
  const [companyId, setCompanyId] = useState(place.firmId ?? mine[0]?.id ?? '');
  const ways = desk()?.ways(actorId) ?? [];
  const [way, setWay] = useState<WayId | undefined>(ways.find(({ blocked }) => !blocked)?.id);
  const [text, setText] = useState('');
  const [subject, setSubject] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!actor) return <Empty>Nobody is there any more.</Empty>;
  const chosen = ways.find(({ id }) => id === way);
  const inPerson = way === 'call' || way === 'visit';
  const name = companies.get().items[companyId]?.name ?? playerName();

  const send = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!way || busy) return;
    setBusy(true);
    setError('');
    const result = await desk()?.propose({ actorId, way, text, subject, companyId: companyId || undefined });
    setBusy(false);
    if (!result?.ok) return setError(result?.message ?? 'It could not be sent.');
    if (!inPerson) toast('Sent');
    go(`${place.home === '/' ? '' : place.home}/with/${encodeURIComponent(actorId)}`, { replace: true });
  };

  return (
    <form onSubmit={(event) => void send(event)} className='space-y-4'>
      <Block>
        <div className='flex items-center gap-3'>
          <Avatar src={actor.avatarUrl ?? imageUrl} name={actor.name} size={44} />
          <div className='min-w-0 flex-1'>
            <div className='truncate text-[15px] font-semibold'>{actor.name}</div>
            <div className={cn('line-clamp-2 text-[12.5px]', QUIET)}>{actor.occupation ?? actor.bio}</div>
          </div>
          <Button onClick={onOther}>Change</Button>
        </div>
      </Block>
      <Block>
        <div className='space-y-4'>
          <fieldset>
            <legend className='mb-1 text-[12px] font-medium'>How do you want to reach them?</legend>
            {ways.map(({ id, label, detail, blocked }) => {
              const Icon = ICONS[id];
              return (
                <label
                  key={id}
                  className={cn(
                    'flex min-h-11 items-center gap-2.5 border-b py-1.5 last:border-b-0',
                    LINE,
                    blocked ? 'opacity-60' : 'cursor-pointer'
                  )}
                >
                  <input
                    type='radio'
                    name='way'
                    checked={id === way}
                    disabled={!!blocked}
                    onChange={() => setWay(id)}
                    className='size-[18px] shrink-0 accent-[var(--ac)] dark:[color-scheme:dark]'
                  />
                  <Icon size={16} className={cn('shrink-0', QUIET)} />
                  <span className='min-w-0 flex-1'>
                    <span className='font-medium'>{label}</span>
                    <span className={cn('ml-2 text-[12px] break-words', QUIET)}>{blocked ?? detail}</span>
                  </span>
                </label>
              );
            })}
            {!ways.length && (
              <p className={QUIET}>
                No address of {actor.name} is known. Search for their website or their name on X instead.
              </p>
            )}
          </fieldset>
          {!place.firmId && mine.length > 0 && (
            <Choice
              label='In the name of'
              value={companyId}
              onChange={setCompanyId}
              options={[
                ...mine.map((c) => ({ value: c.id, label: c.name })),
                { value: '', label: `${playerName()}, privately` }
              ]}
            />
          )}
          {way === 'email' && (
            <Field
              label='Subject'
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder={`Working together: ${name}`}
            />
          )}
          <Area
            label={inPerson ? 'What do you want to talk about?' : 'Your message'}
            value={text}
            rows={8}
            onChange={(event) => setText(event.target.value)}
            placeholder='In your own words: who you are, what you bring, what you would like from them and for how long.'
          />
          {error && (
            <p role='alert' className='text-[#b3261e] dark:text-[#ff9b93]'>
              {error}
            </p>
          )}
          <div className='flex items-center justify-between gap-3'>
            <p className={cn('text-[12px] text-pretty', QUIET)}>
              {inPerson
                ? 'You say it yourself. This is what it is about.'
                : 'Goes out exactly as you write it. They decide for themselves.'}
            </p>
            <Button
              type='submit'
              look='main'
              busy={busy}
              disabled={!way || !!chosen?.blocked || text.trim().length < 8}
            >
              {way === 'call' ? 'Call now' : way === 'visit' ? 'Go there' : 'Send'}
            </Button>
          </div>
        </div>
      </Block>
    </form>
  );
}

function NewPartner({ place, actorId }: { place: PartnersPlace; actorId?: Id }): React.JSX.Element {
  const [chosen, setChosen] = useState(actorId);
  const [imageUrl, setImageUrl] = useState<string>();
  return (
    <Page
      title='New partner'
      parent={{ label: place.firmId ? 'Partners' : 'Partnerships', path: place.home }}
      sub={chosen ? undefined : 'Anybody can be asked. Nobody has to say yes.'}
    >
      <div className='max-w-[640px]'>
        {chosen ? (
          <Proposal
            key={chosen}
            actorId={chosen}
            imageUrl={imageUrl}
            place={place}
            onOther={() => setChosen(undefined)}
          />
        ) : (
          <Finder
            onPick={(id, image) => {
              setImageUrl(image);
              setChosen(id);
            }}
          />
        )}
      </div>
    </Page>
  );
}

/* --------------------------------------------------------- one of them -------------------------------------------- */

function Duty({
  agreement,
  duty,
  onTell
}: {
  agreement: Agreement;
  duty: Obligation;
  onTell: () => void;
}): React.JSX.Element {
  const [paying, setPaying] = useState(false);
  const books = paysFromBooks(agreement);
  const [source, setSource] = useState<PaySource | null>(books ? { accountId: 'books' } : null);
  const [error, setError] = useState('');
  const mine = duty.by === 'player';
  const kind = duty.check?.kind;
  const before = duty.after && agreement.obligations.find(({ id }) => id === duty.after?.id);
  const open = agreement.status === 'signed' && (duty.status === 'open' || duty.status === 'missed');
  const late = duty.status === 'missed';
  const pay = (): void => {
    if (!source) return;
    const result = payObligation(agreement.id, duty.id, source);
    if (!result.ok) return setError(result.message);
    setPaying(false);
    toast('Paid');
  };
  return (
    <Row className='!items-start !py-2.5'>
      <span className='min-w-0 flex-1'>
        <span className='block leading-[1.4]'>{duty.text}</span>
        <span className={cn('mt-0.5 block text-[12px]', late ? 'text-[#b3261e] dark:text-[#ff9b93]' : QUIET)}>
          {kind === 'exclusivity'
            ? 'As long as it runs'
            : duty.status === 'met'
              ? `Done${duty.metAt ? ` ${day(duty.metAt)}` : ''}`
              : duty.dueAt
                ? `${late ? 'Was due' : 'By'} ${day(duty.dueAt)}`
                : duty.dueInMs !== undefined
                  ? duty.dueInMs < DAY
                    ? 'On the day of signing'
                    : `Within ${plural(Math.round(duty.dueInMs / DAY), 'day')} of signing`
                  : before
                    ? `Once this is done: ${before.text}`
                    : 'No date was agreed'}
          {!!duty.everyMs &&
            !!duty.done &&
            ` \u00b7 done ${duty.done === 1 ? 'once' : `${duty.done} times`} so far`}
        </span>
      </span>
      {open && mine && (!duty.after || !!duty.dueAt) && (
        <span className='shrink-0'>
          {duty.check?.kind === 'payment' ? (
            <Button onClick={() => setPaying(true)}>Pay {usd(duty.check.amountCents)}</Button>
          ) : kind === 'x_post' ? (
            <Button onClick={() => openApp('x', '/compose/post')}>Write post</Button>
          ) : kind === 'exclusivity' || kind === 'website' ? null : kind === 'shares' ? (
            <Button onClick={() => openPapers(agreement)}>Issue shares</Button>
          ) : (
            <Button onClick={onTell}>Tell them</Button>
          )}
        </span>
      )}
      {!mine && kind === 'website' && duty.status === 'met' && !!duty.evidence?.startsWith('https://') && (
        <Button className='shrink-0' onClick={() => openUrl(duty.evidence!)}>
          See it
        </Button>
      )}
      {duty.check?.kind === 'payment' && (
        <Modal
          open={paying}
          onClose={() => setPaying(false)}
          title={`Pay ${usd(duty.check.amountCents)}`}
          footer={
            <Button look='main' disabled={!source} onClick={pay}>
              Pay
            </Button>
          }
        >
          <p>{duty.text}</p>
          {books ? (
            <p>From the books of {books}</p>
          ) : (
            <PayWith value={source} onChange={setSource} allowAccounts autoSelect showBalance />
          )}
          {error && (
            <p role='alert' className='text-[#b3261e] dark:text-[#ff9b93]'>
              {error}
            </p>
          )}
        </Modal>
      )}
    </Row>
  );
}

function Contract({ agreement, onTell }: { agreement: Agreement; onTell: () => void }): React.JSX.Element {
  const { id, title, handshake, status, obligations, counterpartyName, text, log } = agreement;
  const [ending, setEnding] = useState(false);
  const offered = status === 'offered';
  const running = status === 'signed';
  return (
    <Block
      title={title}
      flush
      aside={
        <Badge tone={running ? 'good' : offered ? 'warn' : 'plain'}>
          {running
            ? handshake
              ? 'Handshake'
              : 'Signed'
            : offered
              ? agreement.sentBy === 'player'
                ? 'With them'
                : 'To sign'
              : 'Ended'}
        </Badge>
      }
    >
      {handshake && (
        <p className={cn('border-b px-3.5 py-3 leading-[1.45] whitespace-pre-wrap', LINE)}>
          {text.split('\n\n1. **')[0]}
        </p>
      )}
      {(['player', 'counterparty'] as const).map((by) => {
        const list = obligations.filter((o) => o.by === by);
        return (
          !!list.length && (
            <div key={by}>
              <div className={cn('border-b px-3.5 pt-2.5 pb-1 text-[12px] font-medium', LINE, QUIET)}>
                {by === 'player' ? 'You do' : `${counterpartyName} does`}
              </div>
              {list.map((duty) => (
                <Duty key={duty.id} agreement={agreement} duty={duty} onTell={onTell} />
              ))}
            </div>
          )
        );
      })}
      {log.length > 1 && (
        <ul className={cn('space-y-1 border-t px-3.5 py-3 text-[12.5px]', LINE)}>
          {log.slice(-6).map((entry, i) => (
            <li key={i} className='leading-[1.4]'>
              <span className={QUIET}>{day(entry.at)} </span>
              {entry.text}
            </li>
          ))}
        </ul>
      )}
      <div className={cn('flex flex-wrap gap-2 border-t px-3.5 py-3 empty:hidden', LINE)}>
        {!handshake && (
          <Button
            look={offered && agreement.sentBy !== 'player' ? 'main' : 'plain'}
            onClick={() => openPapers(agreement)}
          >
            {offered && agreement.sentBy !== 'player' ? 'Read and sign' : 'Open the contract'}
          </Button>
        )}
        {handshake && running && !ending && (
          <Button look='danger' onClick={() => setEnding(true)}>
            End it
          </Button>
        )}
        {handshake && running && ending && (
          <>
            <Button look='danger' onClick={() => desk()?.endHandshake(id)}>
              Yes, it is over
            </Button>
            <Button onClick={() => setEnding(false)}>Keep it</Button>
          </>
        )}
      </div>
    </Block>
  );
}

/** A deposit or the first week, for whoever wants to see money before they say yes. */
function SendMoney({ row }: { row: PartnerRow }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  const cents = Math.round(Number(amount.replace(/[$,\s]/g, '')) * 100);
  const valid = Number.isFinite(cents) && cents > 0;
  const send = (): void => {
    if (!source || !valid) return;
    const result = desk()?.sendMoney(row.actorId, cents, source);
    if (!result?.ok) return setError(result?.message ?? 'It could not be sent.');
    setOpen(false);
    setAmount('');
    setError('');
    toast(`Sent ${usd(cents)}`);
  };
  return (
    <>
      <Button icon={<Banknote size={15} />} onClick={() => setOpen(true)}>
        Send money
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Send money to ${row.name}`}
        footer={
          <Button look='main' disabled={!source || !valid} onClick={send}>
            Send{valid ? ` ${usd(cents)}` : ''}
          </Button>
        }
      >
        <Field
          label='Amount in US dollars'
          value={amount}
          inputMode='decimal'
          autoComplete='off'
          onChange={(event) => setAmount(event.target.value)}
        />
        <PayWith value={source} onChange={setSource} allowAccounts autoSelect showBalance />
        <p className={cn('text-[12px]', QUIET)}>It cannot be taken back.</p>
        {error && (
          <p role='alert' className='text-[#b3261e] dark:text-[#ff9b93]'>
            {error}
          </p>
        )}
      </Modal>
    </>
  );
}

function Detail({ row, place }: { row: PartnerRow; place: PartnersPlace }): React.JSX.Element {
  const { go } = useConsole();
  const now = useNow(5 * SECOND);
  const actor = useActor(row.actorId);
  const talk = talks.use((s) => ({ talk: s.byId[row.actorId] })).talk;
  const contracts = useAgreements().filter(({ id }) => row.agreementIds.includes(id));
  const { label, tone } = stageOf(row);
  const said = talk?.said.filter(({ at }) => at <= now) ?? [];
  const chat = (): void => desk()?.openChat(row.actorId);
  const canVisit =
    !!talk &&
    !talk.over &&
    !!desk()
      ?.ways(row.actorId)
      .some(({ id }) => id === 'visit');
  const quiet = row.stage === 'waiting' && !brainAvailable('react');
  return (
    <Page
      title={
        <span className='flex items-center gap-2.5'>
          <Avatar src={row.avatarUrl} name={row.name} size={32} />
          <span className='min-w-0'>{row.name}</span>
        </span>
      }
      parent={{ label: place.firmId ? 'Partners' : 'Partnerships', path: place.home }}
      sub={
        <span className='mt-1.5 flex flex-wrap items-center gap-2'>
          <Badge tone={tone}>{label}</Badge>
          {actor?.real && <SimMark provenance='simulated' />}
          <span>
            {row.state === 'now' ? 'Since' : row.state === 'talks' ? 'Talking since' : 'Ended'}{' '}
            {day(row.since)}
          </span>
        </span>
      }
      actions={
        <Button look={row.stage === 'answered' ? 'main' : 'plain'} onClick={chat}>
          {row.stage === 'answered' ? 'Answer' : 'Open the conversation'}
        </Button>
      }
    >
      <div className='space-y-4'>
        {row.state === 'ended' && row.why && (
          <Block title='Why it ended'>
            <p className='leading-[1.45]'>{row.why}</p>
          </Block>
        )}
        {contracts.map((agreement) => (
          <Contract key={agreement.id} agreement={agreement} onTell={chat} />
        ))}
        {said.length > 0 && (
          <Block title='Last said' flush>
            <ul>
              {said
                .slice(-5)
                .reverse()
                .map((line, i) => (
                  <li key={i} className={cn('border-b px-3.5 py-3 last:border-b-0', LINE)}>
                    <div className={cn('mb-0.5 text-[12px]', QUIET)}>
                      <b className='font-medium'>{line.from === 'player' ? 'You' : row.name}</b>{' '}
                      {timeAgo(line.at, { style: 'long' })}
                    </div>
                    <p className='line-clamp-[12] leading-[1.45] whitespace-pre-wrap'>{line.text}</p>
                  </li>
                ))}
            </ul>
          </Block>
        )}
        {row.stage === 'waiting' && (
          <p className={cn('text-pretty', QUIET)}>
            {quiet
              ? 'Nobody can answer while Claude is not connected or the daily budget is used up. Your message waits for them.'
              : 'They have your message. They answer when they get to it, or not at all.'}
          </p>
        )}
        {row.stage === 'unsaid' && (
          <p className={cn('text-pretty', QUIET)}>
            They do not know about it yet.{' '}
            {canVisit ? 'Go there and tell them.' : 'Call them, or write to them.'}
          </p>
        )}
        {!said.length && !contracts.length && row.idea && (
          <Block title='What it is about'>
            <p className='leading-[1.45] whitespace-pre-wrap'>{row.idea}</p>
          </Block>
        )}
        <div className='flex flex-wrap gap-2'>
          {canVisit && (
            <Button icon={<MapPin size={15} />} onClick={() => desk()?.visit(row.actorId)}>
              Go there
            </Button>
          )}
          {row.state === 'talks' && actor?.simulatable && <SendMoney row={row} />}
          {row.state === 'talks' && row.stage !== 'sign' && (
            <Button onClick={() => desk()?.letGo(row.actorId)}>Let it go</Button>
          )}
          {row.state !== 'talks' && (
            <Button
              icon={<Handshake size={15} />}
              onClick={() =>
                go(`${place.home === '/' ? '' : place.home}/new/${encodeURIComponent(row.actorId)}`)
              }
            >
              {row.state === 'now' ? 'Propose something new' : 'Ask again'}
            </Button>
          )}
        </div>
      </div>
    </Page>
  );
}

/** The page itself. `rest` are the parts of the path after its own. */
export function PartnersPage({ place, rest }: { place: PartnersPlace; rest: string[] }): React.JSX.Element {
  const { go } = useConsole();
  const rows = usePartnerRows();
  const [what, id] = rest;
  if (what === 'new') return <NewPartner key={id ?? ''} place={place} actorId={id} />;
  if (what === 'with') {
    const row = rows.find(({ actorId }) => actorId === id);
    return row ? (
      <Detail key={row.actorId} row={row} place={place} />
    ) : (
      <Empty action={<Button onClick={() => go(place.home)}>See all partners</Button>}>
        There is nothing between you and them at the moment.
      </Empty>
    );
  }
  return <List place={place} />;
}

export function Partners(): React.JSX.Element {
  const { firm, rest } = useConsole();
  return <PartnersPage place={{ home: '/partners', firmId: firm.id }} rest={rest} />;
}
