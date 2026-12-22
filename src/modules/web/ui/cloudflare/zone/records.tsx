import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowDownUp,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  Filter,
  Plus,
  Search,
  Upload
} from 'lucide-react';
import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { openUrl, toast } from '@/os/api';
import { pickFile } from '@/ui/file-picker';
import { Menu } from '@/ui/menu';
import { freePath, PHONE } from '@/ui/phone-files';
import { fromBind, toBind } from '../engine/bind';
import { AUTO, canProxy, fullName, RECORD_LIMIT } from '../engine/state';
import { removeRecords, saveRecord } from '../engine/zones';
import {
  Button,
  Card,
  Cloud,
  Field,
  focus,
  Input,
  Modal,
  Note,
  Pill,
  Select,
  Switch,
  useTheme
} from '../kit';
import { Page } from '../shell';
import { Activation } from './overview';
import type { ReactNode } from 'react';
import type { Site, ZoneRecord } from '../engine/state';
import type { RecordInput } from '../engine/zones';
import type { Go } from '../shell';

const TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT'] as const;
const CONTENT: Record<ZoneRecord['type'], string> = {
  A: 'IPv4 address',
  AAAA: 'IPv6 address',
  CNAME: 'Target',
  MX: 'Mail server',
  NS: 'Nameserver',
  TXT: 'Content'
};
const TTLS = [
  [AUTO, 'Auto'],
  [60, '1 min'],
  [300, '5 min'],
  [1800, '30 min'],
  [3600, '1 hr'],
  [86_400, '1 day']
] as const;
const ttlName = (ttl: number): string => TTLS.find(([v]) => v === ttl)?.[1] ?? `${Math.round(ttl / 60)} min`;

const blank = (type: ZoneRecord['type'] = 'A'): RecordInput => ({
  type,
  name: '',
  content: '',
  proxied: canProxy(type),
  ttl: AUTO,
  comment: ''
});

export function RecordForm({
  site,
  start,
  onClose
}: {
  site: Site;
  start: RecordInput;
  onClose: () => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const set = (patch: Partial<RecordInput>): void => {
    setError(null);
    setDraft({ ...draft, ...patch });
  };
  const host = fullName(
    draft.name
      .trim()
      .replace(/^$/, '@')
      .replace(new RegExp(`\\.?${site.name}$`), '') || '@',
    site.name
  );
  const { type, content } = draft;
  return (
    <form
      className='grid gap-4 border-b border-(--line) bg-(--page) p-4 @3xl:p-5'
      onSubmit={(event) => {
        event.preventDefault();
        const problem = saveRecord(site.id, draft);
        setError(problem);
        if (problem) return;
        toast(draft.id ? 'DNS record updated' : 'DNS record added');
        onClose();
      }}
    >
      <p className='text-(--muted)'>
        <b className='font-medium text-(--ink)'>{host}</b>{' '}
        {content
          ? `${type === 'CNAME' ? 'is an alias of' : type === 'MX' ? 'receives mail at' : 'points to'} ${content}${canProxy(type) && draft.proxied ? ' and has its traffic proxied through Cloudflare.' : '.'}`
          : 'needs a value.'}
      </p>
      <div className='grid gap-4 @2xl:grid-cols-[110px_1fr_1.4fr] @5xl:grid-cols-[110px_1fr_1.4fr_auto_110px]'>
        <Field label='Type'>
          {(id) => (
            <Select
              id={id}
              value={type}
              disabled={!!draft.id}
              onChange={(e) => {
                const next = e.target.value as ZoneRecord['type'];
                set({ type: next, proxied: canProxy(next) });
              }}
            >
              {TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label='Name (required)' hint='Use @ for root'>
          {(id) => (
            <Input
              id={id}
              autoFocus
              value={draft.name}
              autoCapitalize='off'
              spellCheck={false}
              onChange={(e) => set({ name: e.target.value })}
            />
          )}
        </Field>
        <Field label={`${CONTENT[type]} (required)`}>
          {(id) => (
            <Input
              id={id}
              value={content}
              autoCapitalize='off'
              spellCheck={false}
              invalid={!!error}
              onChange={(e) => set({ content: e.target.value })}
            />
          )}
        </Field>
        {canProxy(type) ? (
          <Field label='Proxy status'>
            {() => (
              <span className='flex h-9 items-center gap-2'>
                <Switch
                  cloud
                  label='Proxy status'
                  on={draft.proxied}
                  onChange={(proxied) => set({ proxied, ttl: proxied ? AUTO : draft.ttl })}
                />
                <Cloud on={draft.proxied} />
                <span className='w-16'>{draft.proxied ? 'Proxied' : 'DNS only'}</span>
              </span>
            )}
          </Field>
        ) : type === 'MX' ? (
          <Field label='Priority'>
            {(id) => (
              <Input
                id={id}
                type='number'
                min={0}
                max={65535}
                className='w-28'
                value={draft.priority ?? 10}
                onChange={(e) =>
                  set({ priority: Math.min(65535, Math.max(0, Math.round(Number(e.target.value)))) })
                }
              />
            )}
          </Field>
        ) : (
          <span className='hidden @5xl:block' />
        )}
        <Field label='TTL'>
          {(id) => (
            <Select
              id={id}
              value={draft.ttl}
              disabled={draft.proxied && canProxy(type)}
              onChange={(e) => set({ ttl: Number(e.target.value) })}
            >
              {TTLS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label='Comment' hint='A note for you. It is not part of the DNS answer.'>
        {(id) => (
          <Input
            id={id}
            value={draft.comment}
            maxLength={100}
            onChange={(e) => set({ comment: e.target.value })}
          />
        )}
      </Field>
      {error && <Note kind='error'>{error}</Note>}
      <div className='flex flex-wrap gap-2'>
        {draft.id && (
          <Button look='ghost' className='text-(--red)!' onClick={() => setDeleting(true)}>
            Delete
          </Button>
        )}
        <span className='ml-auto flex gap-2'>
          <Button onClick={onClose}>Cancel</Button>
          <Button type='submit' look='primary'>
            Save
          </Button>
        </span>
      </div>
      {deleting && draft.id && (
        <Modal
          title='Delete record'
          danger
          action='Delete'
          onClose={() => setDeleting(false)}
          onAction={() => {
            removeRecords(site.id, [draft.id!]);
            toast('DNS record deleted');
            onClose();
          }}
        >
          {type} {host} will stop answering. Programs that have it cached may use it a little longer.
        </Modal>
      )}
    </form>
  );
}

function ImportDialog({ site, onClose }: { site: Site; onClose: () => void }): React.JSX.Element {
  const [proxied, setProxied] = useState(true);
  const [result, setResult] = useState<{ added: number; problems: string[] }>();
  const choose = async (): Promise<void> => {
    const file = await pickFile({ accept: '.txt,.zone,.bind,text/plain', title: 'Choose a BIND file' });
    if (!file) return;
    const text = new TextDecoder().decode(await vfs.read(file.volume, file.path));
    const { records, skipped } = fromBind(text.slice(0, 256_000), site.name, proxied);
    const problems = records.flatMap((r) => {
      const problem = saveRecord(site.id, r);
      return problem ? [`${r.type} ${r.name}: ${problem}`] : [];
    });
    if (skipped)
      problems.push(
        `${skipped} ${skipped === 1 ? 'line was' : 'lines were'} not understood or belong to another domain.`
      );
    if (!records.length && !skipped) problems.push('There are no DNS records in this file.');
    setResult({ added: records.length - (problems.length - (skipped || !records.length ? 1 : 0)), problems });
  };
  return (
    <Modal
      title='Import DNS records'
      onClose={onClose}
      action={result ? undefined : 'Select file'}
      onAction={() => void choose()}
    >
      {result ? (
        <>
          <p>
            {result.added} {result.added === 1 ? 'record was' : 'records were'} added.
          </p>
          {result.problems.length > 0 && (
            <Note kind='warning'>
              <ul>
                {result.problems.slice(0, 12).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </Note>
          )}
        </>
      ) : (
        <>
          <p className='text-(--muted)'>
            Choose a text file in BIND format, as other DNS providers export it.
          </p>
          <label className='flex items-center gap-3'>
            <Switch cloud label='Proxy imported DNS records' on={proxied} onChange={setProxied} /> Proxy
            imported DNS records
          </label>
        </>
      )}
    </Modal>
  );
}

const ADVICE = ['Recommendations', 'About DNS', 'Proxied vs. DNS only', 'TTL & caching'] as const;

function Advice({ site, onAdd }: { site: Site; onAdd: (start: RecordInput) => void }): React.JSX.Element {
  const [tab, setTab] = useState<(typeof ADVICE)[number]>('Recommendations');
  const [open, setOpen] = useState(true);
  const has = (name: string, types: string[]): boolean =>
    site.records.some((r) => r.name === name && types.includes(r.type));
  const link = 'underline underline-offset-2 hover:text-(--blue-ink)';
  const tips: ReactNode[] = [];
  if (!has('@', ['A', 'AAAA', 'CNAME']))
    tips.push(
      <>
        <b className='block font-medium'>Visitors cannot reach {site.name}</b>
        <button type='button' className={link} onClick={() => onAdd({ ...blank('A'), name: '@' })}>
          Add an A, AAAA or CNAME record
        </button>{' '}
        for the root domain.
      </>
    );
  if (!has('www', ['A', 'AAAA', 'CNAME']))
    tips.push(
      <>
        <b className='block font-medium'>Visitors cannot reach www.{site.name}</b>
        <button
          type='button'
          className={link}
          onClick={() => onAdd({ ...blank('CNAME'), name: 'www', content: site.name })}
        >
          Add a www record
        </button>{' '}
        that points to your root domain.
      </>
    );
  if (!has('_dmarc', ['TXT']))
    tips.push(
      <>
        <b className='block font-medium'>Block fake emails sent from @{site.name} addresses</b>
        <button
          type='button'
          className={link}
          onClick={() => onAdd({ ...blank('TXT'), name: '_dmarc', content: 'v=DMARC1; p=reject;' })}
        >
          Add a DMARC record
        </button>{' '}
        so email providers can stop fake emails from reaching inboxes.
      </>
    );
  const text: Record<Exclude<typeof tab, 'Recommendations'>, string> = {
    'About DNS':
      'DNS turns names into addresses. An A record holds an IPv4 address, a CNAME record points to another name, MX records say where mail goes, and TXT records hold text that services use to verify you.',
    'Proxied vs. DNS only':
      'Orange cloud: visitors connect to Cloudflare, which caches files and hides the address of your server. Grey cloud: we only answer the DNS question and visitors connect to your server directly. Some hosts ask for grey while they verify a domain.',
    'TTL & caching':
      'The TTL says how long others may remember an answer. Auto is 5 minutes. After a change, old answers can stay around until their TTL has run out.'
  };
  return (
    <Card className='overflow-hidden'>
      <div className='flex items-stretch border-b border-(--line) bg-(--page)'>
        <div role='tablist' aria-label='Help' className='flex min-w-0 flex-1 gap-6 overflow-x-auto px-5'>
          {ADVICE.map((name) => (
            <button
              key={name}
              type='button'
              role='tab'
              aria-selected={tab === name}
              onClick={() => {
                setTab(name);
                setOpen(true);
              }}
              className={cn(
                'flex h-12 items-center gap-2 border-b-2 whitespace-nowrap outline-none focus-visible:underline',
                tab === name && open ? 'border-(--blue) font-medium' : 'border-transparent text-(--muted)'
              )}
            >
              {name}
              {name === 'Recommendations' && tips.length > 0 && (
                <span className='grid size-4.5 place-items-center rounded-full bg-(--blue) text-[11px] font-medium text-white'>
                  {tips.length}
                </span>
              )}
            </button>
          ))}
        </div>
        <button
          type='button'
          aria-label={open ? 'Collapse' : 'Expand'}
          onClick={() => setOpen(!open)}
          className={cn(focus, 'px-4')}
        >
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </div>
      {open && (
        <div className='p-5 leading-6'>
          {tab !== 'Recommendations' ? (
            <p className='max-w-3xl text-(--soft)'>{text[tab]}</p>
          ) : tips.length ? (
            <ul className='grid gap-4'>
              {tips.map((tip, i) => (
                <li key={i} className='relative pl-5'>
                  <span className='absolute top-2 left-0 size-2 rounded-full bg-(--blue)' />
                  {tip}
                </li>
              ))}
            </ul>
          ) : (
            <p className='text-(--muted)'>Nothing to do. Your DNS setup looks complete.</p>
          )}
        </div>
      )}
    </Card>
  );
}

export function RecordTable({
  site,
  onEdit,
  editing
}: {
  site: Site;
  onEdit?: (id: string | null) => void;
  editing?: string | null;
}): React.JSX.Element {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [type, setType] = useState<string>('');
  const [sort, setSort] = useState<{ by: 'name' | 'type' | 'content'; down: boolean }>({
    by: 'type',
    down: false
  });
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState<RecordInput | null>(null);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const rows = site.records
    .filter(
      (r) =>
        (!type || r.type === type) &&
        `${r.type} ${fullName(r.name, site.name)} ${r.content} ${r.comment}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())
    )
    .sort(
      (a, b) => (a[sort.by].localeCompare(b[sort.by]) || a.name.localeCompare(b.name)) * (sort.down ? -1 : 1)
    );
  const picked = rows.filter((r) => chosen.has(r.id));
  const save = async (): Promise<void> => {
    const path = await freePath(PHONE, `/Download/${site.name}.txt`);
    await vfs.write(PHONE, path, toBind(site, new Date(clock.now())));
    toast(`Saved to Downloads as ${path.split('/').at(-1)}`);
  };
  const head = (by: typeof sort.by, label: string): React.JSX.Element => (
    <button
      type='button'
      className={cn(focus, 'flex items-center gap-1.5 font-medium')}
      onClick={() => setSort({ by, down: sort.by === by && !sort.down })}
    >
      {label}
      {sort.by === by ? (
        sort.down ? (
          <ChevronDown size={14} />
        ) : (
          <ChevronUp size={14} />
        )
      ) : (
        <ArrowDownUp size={12} className='text-(--faint)' />
      )}
    </button>
  );
  const grid =
    'grid grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 @4xl:grid-cols-[20px_minmax(0,1.4fr)_64px_minmax(0,1.5fr)_130px_60px_minmax(0,1fr)_44px]';
  return (
    <>
      <Advice site={site} onAdd={setAdding} />
      <div className='flex flex-wrap gap-2'>
        <span className='relative min-w-0 flex-1 basis-60'>
          <Search size={15} className='absolute top-2.5 left-3 text-(--muted)' />
          <Input
            type='search'
            className='pl-9'
            placeholder='Search DNS Records'
            aria-label='Search DNS Records'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </span>
        <Menu
          label='Filters'
          align='end'
          className={cn(
            theme,
            'min-w-40 rounded-lg border border-(--line) bg-(--card) p-1 text-sm shadow-xl'
          )}
          itemClassName='rounded-md px-3 py-2 focus:bg-(--hover)'
          items={[
            { label: 'All types', checked: !type, onSelect: () => setType('') },
            ...TYPES.map((t) => ({ label: t, checked: type === t, onSelect: () => setType(t) }))
          ]}
          trigger={
            <Button>
              <Filter size={14} /> {type || 'Filters'}
            </Button>
          }
        />
        <Button onClick={() => setImporting(true)}>
          <Upload size={14} /> Import
        </Button>
        <Button disabled={!site.records.length} onClick={() => void save()}>
          <Download size={14} /> Export
        </Button>
        <Button look='primary' onClick={() => setAdding(blank())}>
          <Plus size={15} /> Add record
        </Button>
      </div>
      <Card className='overflow-hidden'>
        <div className='flex min-h-12 items-center justify-between gap-3 border-b border-(--line) px-4'>
          {picked.length ? (
            <>
              {picked.length} selected
              <Button look='ghost' className='text-(--red)!' onClick={() => setDeleting(true)}>
                Delete selected
              </Button>
            </>
          ) : (
            <>
              {site.records.length} {site.records.length === 1 ? 'record' : 'records'}
              {site.records.length > RECORD_LIMIT[site.plan] * 0.8 && (
                <span className='text-xs text-(--amber-ink)'>
                  {site.records.length} of {RECORD_LIMIT[site.plan]} used
                </span>
              )}
            </>
          )}
        </div>
        {adding && (
          <RecordForm
            key={`${adding.type}${adding.name}`}
            site={site}
            start={adding}
            onClose={() => setAdding(null)}
          />
        )}
        <div className={cn(grid, 'h-11 border-b border-(--line)')}>
          <input
            type='checkbox'
            aria-label='Select all'
            className='size-4 accent-(--blue)'
            checked={!!rows.length && picked.length === rows.length}
            onChange={(e) => setChosen(new Set(e.target.checked ? rows.map(({ id }) => id) : []))}
          />
          {head('name', 'Name')}
          <span className='hidden @4xl:block'>{head('type', 'Type')}</span>
          <span className='hidden @4xl:block'>{head('content', 'Content')}</span>
          <span className='hidden font-medium @4xl:block'>Proxy status</span>
          <span className='hidden font-medium @4xl:block'>TTL</span>
          <span className='hidden font-medium @4xl:block'>Comment</span>
        </div>
        <ul>
          {rows.map((r) => (
            <li key={r.id} className='border-b border-(--line) last:border-0'>
              {editing === r.id ? (
                <RecordForm site={site} start={r} onClose={() => onEdit?.(null)} />
              ) : (
                <div className={cn(grid, 'min-h-10 py-2 @4xl:py-0')}>
                  <input
                    type='checkbox'
                    aria-label={`Select ${r.type} ${r.name}`}
                    className='size-4 accent-(--blue)'
                    checked={chosen.has(r.id)}
                    onChange={() => {
                      const next = new Set(chosen);
                      if (!next.delete(r.id)) next.add(r.id);
                      setChosen(next);
                    }}
                  />
                  <span className='min-w-0'>
                    <span className='block truncate' title={fullName(r.name, site.name)}>
                      {fullName(r.name, site.name)}
                    </span>
                    <span className='flex items-center gap-1.5 truncate text-xs text-(--muted) @4xl:hidden'>
                      {canProxy(r.type) && <Cloud on={r.proxied} size={20} />} {r.type}{' '}
                      <span className='truncate'>{r.content}</span>
                    </span>
                  </span>
                  <span className='hidden @4xl:block'>{r.type}</span>
                  <span className='hidden truncate @4xl:block' title={r.content}>
                    {r.type === 'TXT'
                      ? `"${r.content.replace(/^"|"$/g, '')}"`
                      : r.type === 'MX'
                        ? `${r.content} (${r.priority ?? 10})`
                        : r.content}
                  </span>
                  <span className='hidden items-center gap-2 @4xl:flex'>
                    {canProxy(r.type) && <Cloud on={r.proxied} />} {r.proxied ? 'Proxied' : 'DNS only'}
                  </span>
                  <span className='hidden @4xl:block'>{ttlName(r.ttl)}</span>
                  <span
                    className={cn('hidden truncate @4xl:block', !r.comment && 'text-(--muted)')}
                    title={r.comment}
                  >
                    {r.comment || '—'}
                  </span>
                  <button
                    type='button'
                    aria-label={`Edit ${r.type} ${r.name}`}
                    className={cn(focus, 'rounded text-right hover:text-(--blue-ink)')}
                    onClick={() => onEdit?.(r.id)}
                  >
                    Edit
                  </button>
                </div>
              )}
            </li>
          ))}
          {!rows.length && (
            <li className='px-4 py-10 text-center text-(--muted)'>
              {site.records.length
                ? 'No records match.'
                : 'No DNS records yet. Add one to make your domain reachable.'}
            </li>
          )}
        </ul>
        <p className='border-t border-(--line) bg-(--page) px-4 py-2.5 text-(--muted)'>
          Showing {rows.length ? `1-${rows.length}` : 0} of {site.records.length}
        </p>
      </Card>
      {importing && <ImportDialog site={site} onClose={() => setImporting(false)} />}
      {deleting && (
        <Modal
          title='Delete records'
          danger
          action='Delete'
          onClose={() => setDeleting(false)}
          onAction={() => {
            removeRecords(
              site.id,
              picked.map(({ id }) => id)
            );
            setChosen(new Set());
            setDeleting(false);
          }}
        >
          Delete {picked.length} {picked.length === 1 ? 'record' : 'records'} of {site.name}? This cannot be
          undone.
        </Modal>
      )}
    </>
  );
}

export function RecordsPage({ site, go }: { site: Site; go: Go }): React.JSX.Element {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <Page
      wide
      title={`DNS records for ${site.name}`}
      text='Manage how the Internet finds your web content, verifies services, and routes traffic.'
      side={
        <span className='flex items-center gap-2'>
          <Pill>DNS Setup: Full</Pill>
          <Button onClick={() => openUrl('https://developers.cloudflare.com/dns/')}>
            <BookOpen size={14} /> <span className='hidden @lg:inline'>DNS documentation</span>
          </Button>
        </span>
      }
    >
      {site.status !== 'active' && <Activation site={site} go={go} />}
      <RecordTable site={site} editing={editing} onEdit={setEditing} />
    </Page>
  );
}
