import { useState } from 'react';
import { DocumentDuplicateIcon, KeyIcon, TrashIcon } from '@heroicons/react/24/solid';
import { BookOpen, ArrowRight, Check, ExternalLink, Fingerprint } from 'lucide-react';
import { DAY, HOUR, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { DOCS } from '../../engine/account';
import { apiKeys, createApiKey, isActive, revokeApiKey } from '../../engine/keys';
import { useFingerprint, useSshKeys } from '../hooks';
import {
  Badge,
  Empty,
  Field,
  IconButton,
  Input,
  LinkButton,
  Modal,
  Note,
  Outline,
  Primary,
  Select
} from '../kit/controls';
import { Box, Caps, Eyebrow, Panel, Square } from '../kit/panel';
import { day, moment } from '../labels';
import { SshKeyForm } from '../ssh-key-form';
import type { SshKey } from '@/contracts/compute';
import type { ApiKey } from '../../engine/keys';

const two = (n: number): string => String(n).padStart(2, '0');
const Prompt = ({ className }: { className?: string }): React.JSX.Element => (
  <span aria-hidden className={`font-mono text-[12px] tracking-tight ${className ?? ''}`}>
    {'>_'}
  </span>
);

function CopyIcon({ text, label }: { text: string; label: string }): React.JSX.Element {
  const [done, setDone] = useState(false);
  return (
    <IconButton
      label={label}
      className='h-[30px] w-[34px]'
      onClick={() => {
        void copyText(text).then((ok) => {
          setDone(ok);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? <Check size={14} /> : <DocumentDuplicateIcon className='size-[15px]' />}
    </IconButton>
  );
}

function KeyRow({
  sshKey,
  index,
  onRemove
}: {
  sshKey: SshKey;
  index: number;
  onRemove: () => void;
}): React.JSX.Element {
  const print = useFingerprint(sshKey.publicKey);
  return (
    <Box>
      <div className='flex flex-wrap items-center gap-x-3 gap-y-3 px-[18px] py-[18px]'>
        <span
          aria-hidden
          className='grid size-8 shrink-0 place-items-center border border-(--hair) text-(--accent)'
        >
          <KeyIcon className='size-3.5' />
        </span>
        <div className='min-w-0 flex-1 basis-44'>
          <p className='flex items-baseline gap-2 text-[14px]'>
            <span className='font-mono text-[10px] text-(--muted)'>{two(index + 1)}</span>
            <span className='truncate'>{sshKey.name}</span>
          </p>
          <p className='mt-1 flex items-center gap-1.5 text-(--muted)'>
            <Fingerprint aria-hidden size={12} className='shrink-0' />
            <span className='truncate font-mono text-[11px]'>{print}</span>
          </p>
        </div>
        <div className='text-right'>
          <Caps>Added</Caps>
          <p className='text-[11.5px]'>{day(sshKey.createdAt)}</p>
        </div>
        <div className='flex gap-1.5'>
          <CopyIcon text={sshKey.publicKey} label={`Copy ${sshKey.name}`} />
          <IconButton
            label={`Delete ${sshKey.name}`}
            className='h-[30px] w-[34px] text-(--bad-line)'
            onClick={onRemove}
          >
            <TrashIcon className='size-[15px]' />
          </IconButton>
        </div>
      </div>
      <p className='flex items-center gap-2 border-t border-(--hair) px-[18px] py-2.5'>
        <Prompt className='shrink-0 text-(--muted)' />
        <span className='truncate font-mono text-[11px] text-(--soft)'>{sshKey.publicKey}</span>
      </p>
    </Box>
  );
}

export function SshKeys({ adding: askedToAdd }: { adding: boolean }): React.JSX.Element {
  const keys = [...useSshKeys()].sort((a, b) => a.createdAt - b.createdAt);
  const [adding, setAdding] = useState(askedToAdd);
  const [removing, setRemoving] = useState<SshKey | null>(null);
  return (
    <Panel className='mt-[15px] p-4 @2xl:p-[22px]'>
      <div className='flex flex-wrap items-end justify-between gap-4 border-b border-(--hair) pb-[15px]'>
        <div className='max-w-[500px]'>
          <Eyebrow>Authentication</Eyebrow>
          <h2 className='mt-1.5 flex items-center gap-3 font-mono text-base font-bold'>
            SSH Keys
            <span className='flex h-5 items-center border border-(--hair) px-2 font-mono text-[10px] font-normal tracking-[0.08em] text-(--muted)'>
              <span className='mr-1.5 text-(--accent-ink)'>{two(keys.length)}</span>
              {keys.length === 1 ? 'KEY' : 'KEYS'}
            </span>
          </h2>
          <p className='mt-2.5 text-[13px] leading-[18px] text-(--muted)'>
            Used to authenticate sessions on your GPU instances. Keys are scoped to the current team.
          </p>
        </div>
        <Primary className='min-w-[179px]' onClick={() => setAdding(true)}>
          Add SSH Key
        </Primary>
      </div>
      {keys.length ? (
        <div className='mt-[22px] grid gap-[11px]'>
          {keys.map((key, i) => (
            <KeyRow key={key.id} sshKey={key} index={i} onRemove={() => setRemoving(key)} />
          ))}
        </div>
      ) : (
        <div className='mt-[22px]'>
          <Empty icon={<KeyIcon className='size-5' />} title='No SSH keys yet'>
            Create a pair with ssh-keygen in Termux and add the public half here. Every deployment needs one.
          </Empty>
        </div>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} title='Add SSH Key'>
        <SshKeyForm
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            toast('SSH key added');
          }}
        />
      </Modal>
      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title='Delete SSH key'
        hint={`"${removing?.name}" can no longer be chosen for new instances. Instances that already have it keep accepting it.`}
        footer={
          <>
            <Outline className='h-9' onClick={() => setRemoving(null)}>
              Cancel
            </Outline>
            <Outline
              danger
              className='h-9'
              onClick={() => {
                if (removing) service('cloud').removeSshKey(removing.id);
                setRemoving(null);
                toast('SSH key deleted');
              }}
            >
              Delete
            </Outline>
          </>
        }
      />
    </Panel>
  );
}

const EXPIRY = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 180, label: '180 days' },
  { value: 365, label: '365 days' },
  { value: 0, label: 'Never' },
  { value: -1, label: 'Custom' }
];

function CreateKey({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [name, setName] = useState('');
  const [days, setDays] = useState(30);
  const [custom, setCustom] = useState('');
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const create = async (): Promise<void> => {
    setBusy(true);
    const result = await createApiKey(name, days === 0 ? null : days < 0 ? Number(custom || NaN) : days);
    setBusy(false);
    if (result.ok) setSecret(result.secret);
    else setError(result);
  };
  if (secret)
    return (
      <Modal
        open
        onClose={onClose}
        title='Copy your API key'
        hint='This is the only time the full key is shown. Store it in a safe place, for example in an environment variable.'
        footer={<Primary onClick={onClose}>Done</Primary>}
      >
        <div className='flex items-center gap-2 border border-(--hair) bg-(--inner) py-2 pr-2 pl-3'>
          <code className='min-w-0 flex-1 font-mono text-xs break-all'>{secret}</code>
          <CopyIcon text={secret} label='Copy API key' />
        </div>
      </Modal>
    );
  return (
    <Modal
      open
      onClose={onClose}
      title='Create key'
      hint='Whoever has the key can deploy instances and spend the credits of your team.'
      footer={
        <>
          <Outline className='h-9' onClick={onClose}>
            Cancel
          </Outline>
          <Primary busy={busy} onClick={() => void create()}>
            Create key
          </Primary>
        </>
      }
    >
      <div className='grid gap-4'>
        <Field label='Name' error={error?.code === 'invalid_name' ? error.message : null}>
          {(props) => (
            <Input
              {...props}
              autoFocus
              value={name}
              maxLength={64}
              placeholder='training-scripts'
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
            />
          )}
        </Field>
        <Field label='Expires after'>
          {({ id }) => (
            <Select id={id} label='Expires after' value={days} onChange={setDays} options={EXPIRY} />
          )}
        </Field>
        {days < 0 && (
          <Field label='Days' hint='1 to 365' error={error?.code === 'invalid_expiry' ? error.message : null}>
            {(props) => (
              <Input
                {...props}
                type='number'
                min={1}
                max={365}
                value={custom}
                onChange={(event) => {
                  setCustom(event.target.value);
                  setError(null);
                }}
              />
            )}
          </Field>
        )}
        {error?.code === 'api_key_limit_reached' && <Note tone='red'>{error.message}</Note>}
      </div>
    </Modal>
  );
}

function ApiKeyBox({
  item,
  now,
  onRevoke
}: {
  item: ApiKey;
  now: number;
  onRevoke: () => void;
}): React.JSX.Element {
  const left = item.expiresAt === undefined ? null : Math.ceil((item.expiresAt - now) / DAY);
  return (
    <div className='border border-(--hair) bg-(--inner)'>
      <p className='flex min-h-11 items-center gap-2 border-b border-(--hair) bg-(--card) px-3.5'>
        <Prompt className='text-(--accent-ink)' />
        <span className='truncate font-mono text-[11px] tracking-[0.1em] uppercase'>{item.name}</span>
        <span className='ml-auto shrink-0 text-[11px] text-(--muted)'>
          {item.lastUsedAt ? `Last used ${moment(item.lastUsedAt)}` : 'Never used'}
        </span>
      </p>
      <p className='flex min-h-12 items-center gap-2 px-3.5 font-mono text-[13px]'>
        <span className='text-(--accent-ink)'>$</span>
        <span className='truncate'>
          {item.start}
          <span className='text-(--faint)'>{'•'.repeat(24)}</span>
          {item.end}
        </span>
      </p>
      <div className='flex flex-wrap items-center gap-x-2.5 gap-y-2 border-t border-(--hair) px-3.5 py-[11px]'>
        <span className='font-mono text-[10px] tracking-[0.12em] text-(--muted)'>EXPIRES</span>
        <span className='text-xs'>{item.expiresAt === undefined ? 'Never' : moment(item.expiresAt)}</span>
        {left !== null && (
          <span
            className={`flex h-5 items-center gap-1.5 border border-(--hair) px-2 font-mono text-[10px] tracking-[0.1em] ${left <= 7 ? 'text-(--warn)' : 'text-(--accent-ink)'}`}
          >
            <Square className={left <= 7 ? 'bg-(--warn)' : ''} />
            {left} {left === 1 ? 'DAY' : 'DAYS'} LEFT
          </span>
        )}
        <Outline
          danger
          className='ml-auto h-[25px] px-3'
          icon={<TrashIcon className='size-3.5' />}
          onClick={onRevoke}
        >
          Revoke
        </Outline>
      </div>
    </div>
  );
}

const REFERENCE = [
  ['BASE URL', 'https://app.spheron.ai'],
  ['AUTH HEADER', 'Authorization: Bearer YOUR_API_KEY'],
  ['CONTENT-TYPE', 'application/json']
];
export function ApiKeys(): React.JSX.Element {
  const now = useNow(HOUR);
  const items = apiKeys.use((s) => s.items).filter((key) => isActive(key, now));
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const openDocs = (): void => openUrl(`${DOCS}/api-reference`);
  return (
    <Panel className='mt-[15px] p-4 @2xl:p-[22px]'>
      <div className='flex flex-wrap items-end justify-between gap-4 border-b border-(--hair) pb-4'>
        <div>
          <Eyebrow>Programmatic Access</Eyebrow>
          <h2 className='mt-1.5 flex items-center gap-3 font-mono text-base font-bold'>
            API Keys
            {items.length > 0 && (
              <Badge tone='green' className='h-[18px] bg-(--inner) font-normal'>
                <span aria-hidden className='size-1.5 bg-(--good)' />
                Active
              </Badge>
            )}
          </h2>
          <p className='mt-2.5 text-[13px] text-(--muted)'>
            Generate keys to access Spheron AI programmatically.{' '}
            <LinkButton className='inline-flex items-center gap-1' onClick={openDocs}>
              View API docs <ExternalLink aria-hidden size={11} />
            </LinkButton>
          </p>
        </div>
        <Primary className='min-w-[179px]' onClick={() => setCreating(true)}>
          Create key
        </Primary>
      </div>
      <div className='mt-[22px] grid gap-[15px]'>
        {items.length ? (
          items.map((item) => (
            <ApiKeyBox key={item.id} item={item} now={now} onRevoke={() => setRevoking(item)} />
          ))
        ) : (
          <Empty icon={<Prompt />} title='No active key'>
            Create a key to deploy and manage instances with curl or your own scripts.
          </Empty>
        )}
        <div className='border border-(--hair) px-3.5 py-4'>
          <Eyebrow>Quick Reference</Eyebrow>
          <dl className='mt-2.5'>
            {REFERENCE.map(([label, value]) => (
              <div
                key={label}
                className='grid gap-x-3 gap-y-1 border-b border-(--hair) py-[11px] last:border-0 last:pb-1 @lg:grid-cols-[114px_minmax(0,1fr)]'
              >
                <dt className='font-mono text-[10px] leading-4 tracking-[0.1em] text-(--muted)'>{label}</dt>
                <dd className='font-mono text-[11.5px] leading-4 break-all'>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <button type='button' onClick={openDocs} className='group cursor-pointer text-left outline-none'>
          <Panel
            tone='blue'
            fill='accent'
            className='flex items-center gap-3.5 px-[18px] py-[22px] text-white group-focus-visible:brightness-125'
          >
            <span
              aria-hidden
              className='grid size-[43px] shrink-0 place-items-center bg-white text-(--accent)'
              style={{
                clipPath:
                  'polygon(9px 0, 100% 0, 100% calc(100% - 9px), calc(100% - 9px) 100%, 0 100%, 0 9px)'
              }}
            >
              <BookOpen size={17} />
            </span>
            <span className='min-w-0 flex-1'>
              <span className='flex items-center gap-2 font-mono text-[10px] tracking-[0.17em]'>
                <span aria-hidden className='h-px w-[11px] bg-white' /> REFERENCE
              </span>
              <span className='mt-1 block font-mono text-[13px] font-bold'>API Documentation</span>
              <span className='mt-1 block text-[11.5px] leading-4 text-white/85'>
                Endpoints, request schemas, and authentication examples for every Spheron AI service.
              </span>
            </span>
            <span className='hidden items-center gap-2 pr-4 font-mono text-[11.5px] tracking-[0.1em] @lg:flex'>
              OPEN <ArrowRight aria-hidden size={13} />
            </span>
          </Panel>
        </button>
      </div>
      {creating && <CreateKey onClose={() => setCreating(false)} />}
      <Modal
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title='Revoke key'
        hint={`Requests with "${revoking?.name}" are refused from now on. Instances it deployed keep running.`}
        footer={
          <>
            <Outline className='h-9' onClick={() => setRevoking(null)}>
              Cancel
            </Outline>
            <Outline
              danger
              className='h-9'
              onClick={() => {
                if (revoking) revokeApiKey(revoking.id);
                setRevoking(null);
                toast('API key revoked');
              }}
            >
              Revoke key
            </Outline>
          </>
        }
      />
    </Panel>
  );
}
