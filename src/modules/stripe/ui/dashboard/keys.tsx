import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { CopyButton } from '@/ui/code-block';
import {
  createKey,
  expireKey,
  keysOf,
  markRevealed,
  maskKey,
  RESOURCES,
  rotateKey,
  ROTATION_CHOICES
} from '../../engine/keys';
import { dev } from '../../engine/state';
import { Badge, Button, Field, Input, Radio, Select } from '../kit/controls';
import { day, dayTime } from '../kit/format';
import { Banner, Modal, PageHead, Panel, Table } from '../kit/layout';
import { useNav } from '../kit/nav';
import { useDashboard } from './live';
import type { ApiKey } from '../../engine/types';

type Scope = 'none' | 'read' | 'write';
const NONE = Object.fromEntries(RESOURCES.map((r) => [r, 'none' as Scope]));

/** Shown once: afterwards a live secret can only be replaced. */
function SaveKey({ apiKey, onClose }: { apiKey: ApiKey; onClose: () => void }): React.JSX.Element {
  return (
    <Modal
      open
      onClose={onClose}
      title='Save your key'
      footer={
        <Button kind='primary' onClick={onClose}>
          Done
        </Button>
      }
    >
      <p className='mb-3 text-[14px] leading-5 text-[#596171]'>
        Save your key somewhere safe. You won’t be able to see it again. If you lose it, create a new one.
      </p>
      <div className='flex items-start gap-2 rounded-md bg-[#f5f6f8] p-3 font-mono text-[13px] break-all'>
        <span className='min-w-0 flex-1 select-all'>{apiKey.token}</span>
        <CopyButton
          text={apiKey.token}
          label='Copy key'
          size={15}
          className='shrink-0 rounded p-1 hover:bg-[#ebeef1]'
        />
      </div>
    </Modal>
  );
}

function CreateKey({ live, onClose }: { live: boolean; onClose: (key?: ApiKey) => void }): React.JSX.Element {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'restricted' | 'secret'>('restricted');
  const [scopes, setScopes] = useState<Record<string, Scope>>(NONE);
  const none = kind === 'restricted' && Object.values(scopes).every((s) => s === 'none');
  return (
    <Modal
      open
      width={560}
      onClose={() => onClose()}
      title='Create an API key'
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button
            kind='primary'
            disabled={!name.trim() || none}
            onClick={() =>
              onClose(createKey(live, kind, name.trim(), kind === 'restricted' ? scopes : undefined))
            }
          >
            Create key
          </Button>
        </>
      }
    >
      <Field label='Key name'>
        <Input autoFocus maxLength={80} value={name} onChange={setName} placeholder='Production server' />
      </Field>
      <div className='mt-4 space-y-2.5'>
        <Radio
          name='kind'
          boxed
          checked={kind === 'restricted'}
          onSelect={() => setKind('restricted')}
          label='Custom permissions'
          description='A restricted key that can only do what you choose. Recommended.'
        />
        <Radio
          name='kind'
          boxed
          checked={kind === 'secret'}
          onSelect={() => setKind('secret')}
          label='Full access'
          description='A secret key that can do anything in your account.'
        />
      </div>
      {kind === 'restricted' && (
        <div className='mt-4'>
          <div className='mb-1 flex items-center justify-between text-[12px] font-semibold'>
            Resource type
            <span className='flex gap-3 text-[#533afd]'>
              {(['none', 'read', 'write'] as const).map((s) => (
                <button
                  key={s}
                  type='button'
                  onClick={() => setScopes(Object.fromEntries(RESOURCES.map((r) => [r, s])))}
                >
                  All {s}
                </button>
              ))}
            </span>
          </div>
          {RESOURCES.map((resource) => (
            <div
              key={resource}
              className='flex items-center justify-between border-t border-[#ebeef1] py-1.5 text-[14px]'
            >
              {resource}
              <span className='flex overflow-hidden rounded-md shadow-[0_0_0_1px_#d8dee4]'>
                {(['none', 'read', 'write'] as const).map((s) => (
                  <button
                    key={s}
                    type='button'
                    aria-pressed={scopes[resource] === s}
                    aria-label={`${resource}: ${s}`}
                    onClick={() => setScopes({ ...scopes, [resource]: s })}
                    className={`h-6 px-2.5 text-[13px] font-medium capitalize ${scopes[resource] === s ? 'bg-[#675dff] text-white' : 'text-[#596171] hover:bg-[#f5f6f8]'}`}
                  >
                    {s}
                  </button>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function RotateKey({
  apiKey,
  onClose
}: {
  apiKey: ApiKey;
  onClose: (made?: ApiKey) => void;
}): React.JSX.Element {
  const [keep, setKeep] = useState('0');
  return (
    <Modal
      open
      onClose={() => onClose()}
      title='Rotate API key'
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button kind='primary' onClick={() => onClose(rotateKey(apiKey.id, Number(keep)))}>
            Rotate API key
          </Button>
        </>
      }
    >
      <p className='mb-4 text-[14px] leading-5 text-[#596171]'>
        Rotating creates a new key and expires <code className='text-[12px]'>{maskKey(apiKey.token)}</code>.
        Requests with the old key fail once it has expired, so update your code first.
      </p>
      <Field label='Expire the current key'>
        <Select
          value={keep}
          onChange={setKeep}
          options={ROTATION_CHOICES.map((c) => ({ value: String(c.ms), label: c.label }))}
        />
      </Field>
    </Modal>
  );
}

export default function Keys(): React.JSX.Element {
  const now = useNow(60_000);
  const { live, merchant } = useDashboard();
  const { go } = useNav();
  dev.use((s) => ({ keys: s.keys }));
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState<ApiKey | null>(null);
  const [rotating, setRotating] = useState<ApiKey | null>(null);
  const [shown, setShown] = useState<string[]>([]);
  const mine = keysOf(live).filter((k) => !k.expiresAt || k.expiresAt > now);
  const reveal = (key: ApiKey): void => {
    if (!key.live) return setShown([...shown, key.id]);
    markRevealed(key.id);
    setSaving(key);
  };
  const table = (rows: ApiKey[], none: string): React.JSX.Element => (
    <Table<ApiKey>
      rows={rows}
      columns={[
        {
          head: 'Name',
          cell: (k) => (
            <span className='font-semibold text-[#353a44]'>
              {k.name} {k.expiresAt && <Badge tone='amber'>Expires {dayTime(k.expiresAt)}</Badge>}
            </span>
          )
        },
        {
          head: 'Token',
          className: 'max-w-[340px]!',
          cell: (k) =>
            k.kind === 'publishable' || shown.includes(k.id) ? (
              <span className='flex items-center gap-1.5'>
                <code className='truncate text-[12px]'>{k.token}</code>
                <CopyButton
                  text={k.token}
                  label='Copy key'
                  size={13}
                  className='shrink-0 rounded p-1 text-[#6a7383] hover:bg-[#ebeef1]'
                />
              </span>
            ) : k.live && k.revealed ? (
              <code className='text-[12px]'>{maskKey(k.token)}</code>
            ) : (
              <Button onClick={() => reveal(k)}>Reveal {k.live ? 'live' : 'test'} key</Button>
            )
        },
        { head: 'Last used', cell: (k) => (k.lastUsedAt ? day(k.lastUsedAt) : '—'), wide: true },
        { head: 'Created', cell: (k) => day(k.createdAt), align: 'right', wide: true }
      ]}
      menu={(k) => [
        { label: 'Rotate key…', onSelect: () => setRotating(k) },
        { label: 'View request logs', onSelect: () => go('/apikeys?workbench=logs') },
        k.kind !== 'publishable' && 'divider',
        k.kind !== 'publishable' && { label: 'Expire key', danger: true, onSelect: () => expireKey(k.id) }
      ]}
      empty={<p className='py-5 text-[14px] text-[#6a7383]'>{none}</p>}
    />
  );
  return (
    <>
      <PageHead title='API keys' />
      {!live && merchant.status !== 'active' && (
        <Banner
          action={
            <Button onClick={() => go(merchant.status === 'new' ? '/account/onboarding' : '/account/status')}>
              {merchant.status === 'new' ? 'Activate account' : 'View status'}
            </Button>
          }
          title='You’re viewing test keys'
        >
          Live keys are created once your account is activated. Test keys work with test cards only.
        </Banner>
      )}
      <Panel
        title='Standard keys'
        actions={
          <Button icon={<Plus size={14} />} onClick={() => setCreating(true)}>
            Create secret key
          </Button>
        }
      >
        <p className='py-2 text-[14px] text-[#596171]'>
          Create a key that unlocks full API access, enabling extensive interaction with your account.
        </p>
        {table(
          mine.filter((k) => k.kind !== 'restricted'),
          'No standard keys.'
        )}
      </Panel>
      <Panel
        title='Restricted keys'
        actions={
          <Button icon={<Plus size={14} />} onClick={() => setCreating(true)}>
            Create restricted key
          </Button>
        }
      >
        <p className='py-2 text-[14px] text-[#596171]'>
          Create a key with specific access limits and permissions for greater security.
        </p>
        {table(
          mine.filter((k) => k.kind === 'restricted'),
          'No restricted keys.'
        )}
      </Panel>
      {creating && (
        <CreateKey
          live={live}
          onClose={(made) => {
            setCreating(false);
            if (made) reveal(made);
            if (made && !made.live) setSaving(made);
          }}
        />
      )}
      {rotating && (
        <RotateKey
          apiKey={rotating}
          onClose={(made) => {
            setRotating(null);
            if (made && made.kind !== 'publishable') reveal(made);
          }}
        />
      )}
      {saving && <SaveKey apiKey={saving} onClose={() => setSaving(null)} />}
    </>
  );
}
