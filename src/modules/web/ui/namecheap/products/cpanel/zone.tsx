import { useState } from 'react';
import cn from 'clsx';
import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { registrableDomain } from '../../../../engine/tlds';
import { deleteRecord, resetZone, saveRecord } from '../../../../engine/hosted/zone';
import { recordProblem } from '../../../shared/records';
import { Alert, Button, Card, Field, Input, link, Modal, Page, ring, Select } from './kit';
import type { ZoneRecord } from '../../../../engine/hosted/state';
import type { PageProps } from './kit';

const TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT'] as const;
const fqdn = (record: ZoneRecord): string =>
  record.name === '@'
    ? record.zone
    : record.name.endsWith(record.zone)
      ? record.name
      : `${record.name}.${record.zone}`;

function Edit({
  account,
  zone,
  record,
  type: first,
  onClose
}: Pick<PageProps, 'account'> & {
  zone: string;
  record?: ZoneRecord;
  type: ZoneRecord['type'];
  onClose: () => void;
}): React.JSX.Element {
  const [type, setType] = useState<ZoneRecord['type']>(record?.type ?? first);
  const [name, setName] = useState(record?.name ?? '');
  const [value, setValue] = useState(record?.value ?? '');
  const [ttl, setTtl] = useState(String(record?.ttl ?? 14400));
  const [priority, setPriority] = useState(String(record?.priority ?? 0));
  const [error, setError] = useState<string | null>(null);
  const save = (): void => {
    const host = name.trim().replace(/\.$/, '').toLowerCase();
    const short =
      host === zone || !host ? '@' : host.endsWith(`.${zone}`) ? host.slice(0, -zone.length - 1) : host;
    const others = account.zone.filter((r) => r.zone === zone && r.id !== record?.id);
    const problem = recordProblem(
      { type, name: short, value: type === 'MX' ? `${priority} ${value}` : value },
      { name: zone, dns: others }
    );
    if (problem) return setError(problem);
    if (!(Number(ttl) >= 60)) return setError('The TTL must be at least 60 seconds.');
    saveRecord(account.id, {
      id: record?.id,
      zone,
      type,
      name: short,
      value: value.trim(),
      ttl: Math.round(Number(ttl)),
      ...(type === 'MX' && { priority: Math.max(0, Math.round(Number(priority) || 0)) })
    });
    onClose();
  };
  return (
    <Modal
      title={record ? 'Edit Record' : `Add Record for “${zone}”`}
      onClose={onClose}
      action='Save Record'
      onAction={save}
    >
      <div className='grid gap-4'>
        <Field label='Type'>
          {(id) => (
            <Select
              id={id}
              value={type}
              disabled={!!record}
              onChange={(e) => setType(e.target.value as ZoneRecord['type'])}
            >
              {TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label='Name' hint={`Leave it empty for ${zone} itself.`}>
          {(id) => (
            <Input
              id={id}
              value={name === '@' ? '' : name}
              autoCapitalize='off'
              spellCheck={false}
              placeholder={`www.${zone}`}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        {type === 'MX' && (
          <Field label='Priority'>
            {(id) => (
              <Input
                id={id}
                type='number'
                min={0}
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              />
            )}
          </Field>
        )}
        <Field
          label={type === 'TXT' ? 'Text' : type === 'A' || type === 'AAAA' ? 'IP address' : 'Destination'}
          error={error}
        >
          {(id) => (
            <Input
              id={id}
              value={value}
              autoCapitalize='off'
              spellCheck={false}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </Field>
        <Field label='TTL (seconds)'>
          {(id) => (
            <Input id={id} type='number' min={60} value={ttl} onChange={(e) => setTtl(e.target.value)} />
          )}
        </Field>
      </div>
    </Modal>
  );
}

export default function ZoneEditor({ account, query, open }: PageProps): React.JSX.Element {
  const zones = [...new Set(account.zone.map((r) => r.zone))];
  const asked = registrableDomain(query.get('domain') ?? '');
  const zone = zones.includes(asked) ? asked : null;
  const [filter, setFilter] = useState<'All' | ZoneRecord['type']>('All');
  const [editing, setEditing] = useState<{ record?: ZoneRecord; type: ZoneRecord['type'] } | null>(null);
  const [removing, setRemoving] = useState<ZoneRecord | null>(null);
  const [resetting, setResetting] = useState(false);
  const now = useNow(5000);
  if (!zone)
    return (
      <Page
        title='Zone Editor'
        open={open}
        text='DNS turns a name into the address of a server. These records count while a domain uses the nameservers of this hosting.'
      >
        <Card title='Domains' flush>
          <ul className='divide-y divide-[#e3e7ef]'>
            {zones.map((name) => (
              <li key={name} className='flex items-center gap-3 px-4 py-3 @3xl:px-6'>
                <span className='min-w-0 flex-1 break-all'>{name}</span>
                <Button
                  look='plain'
                  className='min-h-9'
                  onClick={() => open(`zone_editor/index.html?domain=${name}`)}
                >
                  Manage <ChevronRight size={15} />
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      </Page>
    );
  const rows = account.zone.filter((r) => r.zone === zone && (filter === 'All' || r.type === filter));
  return (
    <Page title='Zone Editor' open={open} text={<>Zone Records for “{zone}”</>}>
      <Card
        flush
        title='Records'
        action={
          <span className='flex gap-2'>
            <Button look='quiet' className='min-h-9' onClick={() => setResetting(true)}>
              Reset Zone
            </Button>
            <Button className='min-h-9' onClick={() => setEditing({ type: filter === 'All' ? 'A' : filter })}>
              <Plus size={16} /> Add Record
            </Button>
          </span>
        }
      >
        <div
          className='flex gap-1 overflow-x-auto border-b border-[#e3e7ef] px-3 py-2 text-sm'
          role='group'
          aria-label='Filter'
        >
          {(['All', ...TYPES] as const).map((t) => (
            <button
              key={t}
              type='button'
              aria-pressed={filter === t}
              onClick={() => setFilter(t)}
              className={cn(
                ring,
                'min-h-9 rounded px-3',
                filter === t ? 'bg-[#2c56a3] text-white' : 'text-[#2c56a3] hover:bg-[#e7eefb]'
              )}
            >
              {t}
            </button>
          ))}
        </div>
        <ul className='divide-y divide-[#e3e7ef]'>
          {rows.map((r) => (
            <li
              key={r.id}
              className='grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4 py-3 text-sm @3xl:grid-cols-[minmax(0,1fr)_80px_70px_minmax(0,1.4fr)_auto] @3xl:items-center @3xl:px-6'
            >
              <span className='break-all'>{fqdn(r)}.</span>
              <span className='hidden text-[#667085] @3xl:block'>{r.ttl}</span>
              <span className='order-first col-span-2 text-xs font-semibold text-[#667085] @3xl:order-none @3xl:col-span-1 @3xl:text-sm'>
                {r.type}
                <span className='font-normal @3xl:hidden'> · TTL {r.ttl}</span>
              </span>
              <span className='col-span-1 row-start-3 line-clamp-3 break-all text-[#4a5568] @3xl:row-start-auto'>
                {r.type === 'MX' && (
                  <b className='font-normal text-[#667085]'>Priority {r.priority ?? 0}: </b>
                )}
                {r.value}
                {r.liveAt > now && (
                  <span className='block text-xs text-[#a56a00]'>Not visible everywhere yet</span>
                )}
              </span>
              <span className='row-span-2 flex @3xl:row-span-1'>
                <button
                  type='button'
                  aria-label={`Edit ${r.type} ${fqdn(r)}`}
                  className={cn(ring, link, 'grid size-10 place-items-center')}
                  onClick={() => setEditing({ record: r, type: r.type })}
                >
                  <Pencil size={16} />
                </button>
                <button
                  type='button'
                  aria-label={`Delete ${r.type} ${fqdn(r)}`}
                  className={cn(ring, 'grid size-10 place-items-center text-[#c4342c]')}
                  onClick={() => setRemoving(r)}
                >
                  <Trash2 size={16} />
                </button>
              </span>
            </li>
          ))}
          {!rows.length && (
            <li className='px-6 py-8 text-center text-sm text-[#667085]'>No records of this type.</li>
          )}
        </ul>
      </Card>
      {editing && (
        <Edit
          account={account}
          zone={zone}
          record={editing.record}
          type={editing.type}
          onClose={() => setEditing(null)}
        />
      )}
      {removing && (
        <Modal
          title='Delete Record'
          danger
          action='Delete'
          onClose={() => setRemoving(null)}
          onAction={() => {
            deleteRecord(account.id, removing.id);
            setRemoving(null);
          }}
        >
          Delete the {removing.type} record of {fqdn(removing)}?
        </Modal>
      )}
      {resetting && (
        <Modal
          title='Reset Zone'
          danger
          action='Continue'
          onClose={() => setResetting(false)}
          onAction={() => {
            resetZone(account, zone);
            setResetting(false);
          }}
        >
          <Alert kind='warning'>
            Every record you added for {zone} is deleted and the zone gets the records of the first day again.
          </Alert>
        </Modal>
      )}
    </Page>
  );
}
