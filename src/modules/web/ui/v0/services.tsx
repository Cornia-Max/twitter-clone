import { useState } from 'react';
import { ArrowLeft, ChevronRight, KeyRound, Mail, Plus, Trash2 } from 'lucide-react';
import { openUrl } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { currentCompany } from '@/world/company';
import { BrandLogo } from '@/ui/brand-logo';
import { timeAgo } from '@/ui/format';
import { createResendKey, deleteResendKey, openResend, resend } from '../../engine/v0/resend';
import { createDatabase, createDbToken, removeDatabase, revokeDbToken, turso } from '../../engine/v0/turso';
import { readRoute } from '../shared/route';
import { Button, IconButton, Input } from '../vercel/kit/controls';
import { Card, CopyIcon, Empty, Modal, PageTitle, PillTabs } from '../vercel/kit/surface';
import { useTheme } from '../vercel/kit/theme';
import { Tables } from './data';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';

/* The places where the keys of a site come from when somebody wants to fill them in by hand. */

function Frame({ brand, children }: { brand: string; children: ReactNode }): React.JSX.Element {
  const theme = useTheme();
  return (
    <div className={`${theme} @container flex h-full flex-col bg-(--page) text-sm text-(--ink)`}>
      <header className='flex h-14 shrink-0 items-center gap-2.5 border-b border-(--line) px-4 text-base font-semibold'>
        <BrandLogo brand={brand} variant='tile' size={28} />
        {brand === 'turso' ? 'Turso' : 'Resend'}
      </header>
      <main className='min-h-0 flex-1 overflow-y-auto p-4 @3xl:p-8'>
        <div className='mx-auto grid max-w-4xl gap-6'>{children}</div>
      </main>
    </div>
  );
}

/** A new secret, to be copied now or never. */
const Once = ({
  secret,
  onClose
}: {
  secret: string | undefined;
  onClose: () => void;
}): React.JSX.Element | null => (
  <Modal
    open={!!secret}
    onClose={onClose}
    title='Copy it now'
    text='It is shown only this once. Lost ones are deleted and made anew.'
  >
    <p className='flex items-start gap-2 rounded-lg bg-(--hover) p-3 font-[family-name:var(--mono)] text-xs leading-5 break-all'>
      {secret} <CopyIcon text={secret ?? ''} label='Copy' />
    </p>
  </Modal>
);

export function Turso({ path, navigate }: SurfaceProps): React.JSX.Element {
  const account = useAccount('vercel');
  const databases = Object.values(turso.use((s) => s.databases));
  const { segments } = readRoute(path);
  const [name, setName] = useState<string>();
  const [secret, setSecret] = useState<string>();
  const [removing, setRemoving] = useState(false);
  if (!account)
    return (
      <Frame brand='turso'>
        <Empty
          icon={<KeyRound size={24} />}
          title='Sign in to see your databases'
          action={
            <Button onClick={() => openUrl('https://vercel.com/login', { preferApp: true })}>
              Continue with Vercel
            </Button>
          }
        >
          Your databases belong to your Vercel account.
        </Empty>
      </Frame>
    );
  const db = databases.find(({ name: one }) => one === segments[0]);
  if (db)
    return (
      <Frame brand='turso'>
        <PageTitle title={db.name}>
          <Button look='secondary' icon={<ArrowLeft size={15} />} onClick={() => navigate('/')}>
            All databases
          </Button>
        </PageTitle>
        <Card className='grid gap-4 p-4'>
          <div>
            <p className='text-(--muted)'>Database address</p>
            <p className='mt-1 flex items-center gap-2 font-[family-name:var(--mono)] text-[13px] break-all'>
              libsql://{db.host} <CopyIcon text={`libsql://${db.host}`} label='Copy address' />
            </p>
          </div>
          <div>
            <div className='flex items-center justify-between gap-3'>
              <p className='text-(--muted)'>Tokens</p>
              <Button
                size='small'
                icon={<Plus size={15} />}
                onClick={() => setSecret(createDbToken(db.id).secret)}
              >
                Create token
              </Button>
            </div>
            <ul className='mt-2'>
              {db.tokens.map(({ id, secret: value, at }) => (
                <li key={id} className='flex min-h-11 items-center gap-3 border-t border-(--line)'>
                  <span className='flex-1 font-[family-name:var(--mono)] text-[13px]'>
                    eyJ…{value.slice(-4)}
                  </span>
                  <span className='text-(--muted)'>{timeAgo(at)}</span>
                  <IconButton
                    label='Take this token back'
                    className='size-10!'
                    onClick={() => revokeDbToken(db.id, id)}
                  >
                    <Trash2 size={15} />
                  </IconButton>
                </li>
              ))}
              {!db.tokens.length && (
                <li className='border-t border-(--line) py-3 text-(--muted)'>None yet.</li>
              )}
            </ul>
          </div>
        </Card>
        <Card className='flex h-[460px] flex-col overflow-hidden'>
          <Tables id={db.id} />
        </Card>
        <div>
          <Button look='danger' onClick={() => setRemoving(true)}>
            Delete database
          </Button>
        </div>
        <Once secret={secret} onClose={() => setSecret(undefined)} />
        <Modal
          open={removing}
          onClose={() => setRemoving(false)}
          title='Delete database'
          text={`Everything in ${db.name} is gone, and sites that use it stop working.`}
          action='Delete'
          look='danger'
          onAction={() => {
            navigate('/', { replace: true });
            void removeDatabase(db.id);
          }}
        />
      </Frame>
    );
  return (
    <Frame brand='turso'>
      <PageTitle title='Databases'>
        <Button icon={<Plus size={15} />} onClick={() => setName('')}>
          Create database
        </Button>
      </PageTitle>
      {databases.length ? (
        <ul className='rounded-xl bg-(--card) shadow-[0_0_0_1px_var(--edge)]'>
          {databases.map(({ id, name: one, host, createdAt }) => (
            <li key={id} className='not-first:border-t not-first:border-(--line)'>
              <button
                type='button'
                className='flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-(--hover)'
                onClick={() => navigate(`/${one}`)}
              >
                <span className='min-w-0 flex-1'>
                  <b className='block font-medium'>{one}</b>
                  <span className='block truncate text-(--muted)'>{host}</span>
                </span>
                <span className='text-(--muted)'>{timeAgo(createdAt)}</span>
                <ChevronRight size={16} className='text-(--faint)' />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon={<KeyRound size={24} />} title='No databases yet'>
          Create one, then copy its address and a token into your project.
        </Empty>
      )}
      <Modal
        open={name !== undefined}
        onClose={() => setName(undefined)}
        title='Create database'
        action='Create'
        disabled={!name?.trim()}
        onAction={() => {
          const org = (currentCompany()?.name ?? account.username ?? 'team').toLowerCase();
          const made = createDatabase(name!, org.replace(/[^a-z0-9]+/g, '-').slice(0, 20));
          setName(undefined);
          navigate(`/${made.name}`);
        }}
      >
        <Input
          autoFocus
          value={name ?? ''}
          aria-label='Name'
          placeholder='my-app'
          onChange={(event) => setName(event.target.value)}
        />
      </Modal>
    </Frame>
  );
}

export function Resend({ path, navigate }: SurfaceProps): React.JSX.Element {
  const account = useAccount('resend');
  const { keys, sent } = resend.use();
  const [name, setName] = useState<string>();
  const [secret, setSecret] = useState<string>();
  if (!account)
    return (
      <Frame brand='resend'>
        <Empty
          icon={<Mail size={24} />}
          title='Email for developers'
          action={<Button onClick={() => void openResend()}>Continue with Google</Button>}
        >
          Letters your site sends to its users. Free up to 3,000 a month.
        </Empty>
      </Frame>
    );
  const tab = readRoute(path).segments[0] === 'emails' ? 'emails' : 'api-keys';
  return (
    <Frame brand='resend'>
      <PillTabs
        label='Resend'
        value={tab}
        onChange={(next) => navigate(`/${next}`)}
        tabs={[
          { id: 'emails', label: 'Emails' },
          { id: 'api-keys', label: 'API keys' }
        ]}
      />
      {tab === 'emails' ? (
        sent.length ? (
          <ul className='rounded-xl bg-(--card) shadow-[0_0_0_1px_var(--edge)]'>
            {sent.map(({ id, to, subject, at }, i) => (
              <li
                key={`${id}:${i}`}
                className='flex items-center gap-3 px-4 py-3 not-first:border-t not-first:border-(--line)'
              >
                <span className='min-w-0 flex-1'>
                  <b className='block truncate font-medium'>{to}</b>
                  <span className='block truncate text-(--muted)'>{subject}</span>
                </span>
                <span className='text-(--muted)'>{timeAgo(at)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty icon={<Mail size={24} />} title='No emails sent yet'>
            Letters your sites send appear here.
          </Empty>
        )
      ) : (
        <>
          <PageTitle title='API keys'>
            <Button icon={<Plus size={15} />} onClick={() => setName('')}>
              Create API key
            </Button>
          </PageTitle>
          <ul className='rounded-xl bg-(--card) shadow-[0_0_0_1px_var(--edge)]'>
            {Object.values(keys).map((key) => (
              <li
                key={key.id}
                className='flex items-center gap-3 py-1.5 pr-2 pl-4 not-first:border-t not-first:border-(--line)'
              >
                <b className='min-w-0 flex-1 truncate font-medium'>{key.name}</b>
                <span className='font-[family-name:var(--mono)] text-[13px] text-(--muted)'>
                  re_…{key.secret.slice(-4)}
                </span>
                <IconButton
                  label={`Delete ${key.name}`}
                  className='size-10!'
                  onClick={() => deleteResendKey(key.id)}
                >
                  <Trash2 size={15} />
                </IconButton>
              </li>
            ))}
            {!Object.keys(keys).length && (
              <li className='px-4 py-6 text-center text-(--muted)'>No keys yet.</li>
            )}
          </ul>
        </>
      )}
      <Once secret={secret} onClose={() => setSecret(undefined)} />
      <Modal
        open={name !== undefined}
        onClose={() => setName(undefined)}
        title='Create API key'
        action='Create'
        disabled={!name?.trim()}
        onAction={() => {
          setSecret(createResendKey(name!.trim()).secret);
          setName(undefined);
        }}
      >
        <Input
          autoFocus
          value={name ?? ''}
          aria-label='Name'
          placeholder='My site'
          onChange={(event) => setName(event.target.value)}
        />
      </Modal>
    </Frame>
  );
}
