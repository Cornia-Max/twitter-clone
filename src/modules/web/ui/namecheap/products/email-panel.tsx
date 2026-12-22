import { useState } from 'react';
import cn from 'clsx';
import { Check, Clock, Mail, Trash2 } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openApp, openUrl, toast } from '@/os/api';
import { setPassword } from '@/world/accounts';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { playerName } from '@/world/player';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import {
  addAlias,
  addRoom,
  boxBytes,
  boxData,
  boxLimit,
  createBox,
  deleteBox,
  editBox,
  extraBoxPrice,
  isRunning,
  mailPlan,
  privateEmail,
  recordState,
  renewMail,
  setMailRenew,
  useBoxes,
  useServices,
  writeRecords
} from '../../../engine/hosted/mailboxes';
import { SERVICE } from '../engine/state';
import { Button, Field, focus, Input, Modal, Notice, payLook, SHOP, Switch } from '../kit';
import { shortDay } from '../panel/pages';
import type { SimAccount } from '@/contracts/identity';
import type { PaySource } from '@/contracts/money';
import type { MailService } from '../../../engine/hosted/mailboxes';
import type { Go } from '../shop/frame';
import type { ProductPageProps } from './registry';

function NewBox({ service, onClose }: { service: MailService; onClose: () => void }): React.JSX.Element {
  const [name, setName] = useState('');
  const [person, setPerson] = useState(playerName());
  const [password, setWord] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title='New mailbox'
      onClose={onClose}
      action='Create mailbox'
      busy={busy}
      disabled={!name.trim() || !password}
      onAction={() => {
        setBusy(true);
        void createBox(service.id, { name, displayName: person, password }).then((answer) => {
          setBusy(false);
          if (!answer.ok) return setError(answer.message);
          toast(`${name.trim().toLowerCase()}@${service.domain} is ready`);
          onClose();
        });
      }}
    >
      <div className='grid gap-4'>
        <Field label='Mailbox name' hint={`@${service.domain}`}>
          {(id) => (
            <Input
              id={id}
              value={name}
              autoCapitalize='off'
              spellCheck={false}
              placeholder='ceo'
              onChange={(e) => setName(e.target.value.replace(/@.*/, ''))}
            />
          )}
        </Field>
        <Field label='Name people see'>
          {(id) => <Input id={id} value={person} onChange={(e) => setPerson(e.target.value)} />}
        </Field>
        <Field
          label='Password'
          hint="Simulated sign-in. Don't use a real password. You need it to read the mail."
        >
          {(id) => (
            <Input
              id={id}
              type='password'
              autoComplete='off'
              value={password}
              onChange={(e) => setWord(e.target.value)}
            />
          )}
        </Field>
        {error && <Notice kind='error'>{error}</Notice>}
      </div>
    </Modal>
  );
}

function Pay({
  service,
  what,
  onClose
}: {
  service: MailService;
  what: 'renew' | 'room';
  onClose: () => void;
}): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [error, setError] = useState<string | null>(null);
  const plan = mailPlan(service.plan);
  const cents =
    what === 'renew' ? plan.yearCents + service.extraBoxes * plan.extraBoxCents : extraBoxPrice(service);
  return (
    <Modal
      title={what === 'renew' ? `Renew Private Email for ${service.domain}` : 'One more mailbox'}
      onClose={onClose}
      action={`Pay ${usd(cents)}`}
      disabled={!source}
      onAction={() => {
        if (!source) return;
        const answer = (what === 'renew' ? renewMail : addRoom)(service.id, source);
        if (!answer.ok) return setError(answer.message ?? 'The payment did not go through.');
        setMethodOnFile(SERVICE, source);
        toast(what === 'renew' ? 'Renewed for a year' : 'You can add another mailbox now');
        onClose();
      }}
    >
      <div className='grid gap-4'>
        <p className='text-(--muted)'>
          {what === 'renew'
            ? 'Adds one year to the plan.'
            : `Until ${shortDay(service.expiresAt)}, then ${usd(plan.extraBoxCents)} a year with the plan.`}
        </p>
        <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
        {error && <Notice kind='error'>{error}</Notice>}
      </div>
    </Modal>
  );
}

function Manage({
  service,
  box,
  onClose
}: {
  service: MailService;
  box: SimAccount;
  onClose: () => void;
}): React.JSX.Element {
  const data = boxData(box)!;
  const [alias, setAlias] = useState('');
  const [forward, setForward] = useState(data.forwardTo ?? '');
  const [keep, setKeep] = useState(data.keep ?? true);
  const [password, setWord] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  return (
    <Modal
      title={box.email ?? ''}
      onClose={onClose}
      action='Save'
      onAction={() => {
        const to = forward.trim();
        if (to && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(to)) return setError('Forward to a full address.');
        if (to.toLowerCase() === box.email) return setError('A mailbox cannot forward to itself.');
        if (password && password.length < 8) return setError('The password needs at least 8 characters.');
        editBox(box.id, { forwardTo: to || undefined, keep });
        if (password) void setPassword(box.id, password);
        toast('Saved');
        onClose();
      }}
    >
      <div className='grid gap-5'>
        <Field label='Aliases' hint={`Mail to an alias arrives in ${box.email}. You can also send from it.`}>
          {(id) => (
            <>
              <ul className='mb-2 grid gap-1'>
                {(data.aliases ?? []).map((a) => (
                  <li key={a} className='flex items-center gap-2'>
                    <span className='min-w-0 flex-1 break-all'>{a}</span>
                    <button
                      type='button'
                      aria-label={`Remove ${a}`}
                      className={cn(focus, 'rounded p-2 text-(--faint) hover:text-(--red)')}
                      onClick={() => editBox(box.id, { aliases: data.aliases?.filter((x) => x !== a) })}
                    >
                      <Trash2 size={16} />
                    </button>
                  </li>
                ))}
              </ul>
              <span className='flex gap-2'>
                <Input
                  id={id}
                  value={alias}
                  autoCapitalize='off'
                  spellCheck={false}
                  placeholder='press'
                  onChange={(e) => setAlias(e.target.value.replace(/@.*/, ''))}
                />
                <Button
                  className='h-10'
                  disabled={!alias.trim()}
                  onClick={() => {
                    const problem = addAlias(service, box.id, alias);
                    setError(problem);
                    if (!problem) setAlias('');
                  }}
                >
                  Add
                </Button>
              </span>
            </>
          )}
        </Field>
        <Field label='Forward new mail to'>
          {(id) => (
            <Input
              id={id}
              value={forward}
              autoCapitalize='off'
              spellCheck={false}
              placeholder='Not forwarded'
              onChange={(e) => setForward(e.target.value)}
            />
          )}
        </Field>
        {forward.trim() && (
          <Switch label='Keep a copy here' caption='Keep a copy here' on={keep} onChange={setKeep} />
        )}
        <Field label='New password' hint="Simulated sign-in. Don't use a real password.">
          {(id) => (
            <Input
              id={id}
              type='password'
              autoComplete='off'
              value={password}
              onChange={(e) => setWord(e.target.value)}
            />
          )}
        </Field>
        {error && <Notice kind='error'>{error}</Notice>}
        <div className='border-t border-(--line) pt-4'>
          {sure ? (
            <span className='flex flex-wrap items-center gap-3'>
              All mail in it is lost.
              <Button
                look='red'
                onClick={() => {
                  deleteBox(box.id);
                  onClose();
                }}
              >
                Delete it
              </Button>
            </span>
          ) : (
            <Button onClick={() => setSure(true)}>Delete mailbox</Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

const size = (bytes: number): string =>
  bytes < 1e6 ? `${Math.ceil(bytes / 1e3)} KB` : `${(bytes / 1e6).toFixed(1)} MB`;

function Plan({ service }: { service: MailService }): React.JSX.Element {
  const now = useNow(4000);
  const boxes = useBoxes(service.id);
  const onFile = useMethodOnFile(SERVICE);
  const [open, setOpen] = useState<'new' | 'renew' | 'room' | null>(null);
  const [managing, setManaging] = useState<string | null>(null);
  const plan = mailPlan(service.plan);
  const running = isRunning(service, now);
  const records = recordState(service.domain);
  const missing = records.filter(({ live }) => !live);
  const box = boxes.find(({ id }) => id === managing);
  const full = boxes.length >= boxLimit(service);
  return (
    <section className='border-b border-(--line) py-6'>
      <div className='flex flex-wrap items-center gap-x-5 gap-y-3'>
        <span className='grid size-11 place-items-center rounded-full bg-(--teal) text-white'>
          <Mail size={21} />
        </span>
        <div className='min-w-0 flex-1 basis-44'>
          <h2 className='text-lg font-bold break-all text-(--muted)'>{service.domain}</h2>
          <p className='text-(--muted)'>
            {plan.name}
            {service.trial && ', free trial'}
          </p>
        </div>
        <Button look='red' disabled={!running} onClick={() => setOpen(full ? 'room' : 'new')}>
          {full ? 'Add a mailbox' : 'New mailbox'}
        </Button>
      </div>
      <div className='mt-4 flex flex-wrap items-center gap-x-8 gap-y-3 text-(--muted)'>
        <span>
          {running ? 'Runs until' : 'Ended on'} {shortDay(service.expiresAt)}
        </span>
        <Switch
          label={`Auto-renew Private Email for ${service.domain}`}
          caption='Auto-Renew'
          on={service.autoRenew}
          onChange={(on) => {
            const answer = setMailRenew(service.id, on, onFile ?? undefined);
            if (!answer.ok) toast(answer.message ?? 'Add a payment method first.');
          }}
        />
        <Button onClick={() => setOpen('renew')}>Renew</Button>
      </div>
      {!running && (
        <div className='mt-4'>
          <Notice kind='error'>No mail arrives at {service.domain} until the plan is renewed.</Notice>
        </div>
      )}
      <ul className='mt-5 divide-y divide-(--hair) border-y border-(--hair)'>
        {boxes.map((b) => (
          <li key={b.id} className='flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5'>
            <span className='min-w-0 flex-1 basis-52'>
              <span className='block font-bold break-all text-(--strong)'>{b.email}</span>
              <span className='text-[13px] text-(--muted)'>
                {size(boxBytes(b.id))} of {plan.gb} GB
                {boxData(b)?.forwardTo && `, forwarded to ${boxData(b)!.forwardTo}`}
              </span>
            </span>
            <Button
              onClick={() => {
                privateEmail.set((s) => void (s.session = b.id));
                openUrl('https://privateemail.com/appsuite/');
              }}
            >
              Webmail
            </Button>
            <Button onClick={() => setManaging(b.id)}>Manage</Button>
          </li>
        ))}
        {!boxes.length && <li className='py-5 text-(--muted)'>No mailbox yet. Create the first one.</li>}
      </ul>
      {boxes.some((b) => boxData(b)?.removed) && (
        <p className='mt-3 text-[13px] leading-5 text-(--muted)'>
          To read it on this phone, open Gmail, tap your picture, then “Add another account”.{' '}
          <button
            type='button'
            className={cn(focus, 'font-bold text-(--teal-ink)')}
            onClick={() => openApp('google', `/signin?continue=${encodeURIComponent('app://gmail/')}`)}
          >
            Add it now
          </button>
        </p>
      )}
      <details className='mt-4' open={missing.length > 0}>
        <summary className={cn(focus, 'cursor-pointer font-bold text-(--muted)')}>
          DNS records {missing.length ? `(${missing.length} not visible yet)` : '(all visible)'}
        </summary>
        <ul className='mt-3 grid gap-2 text-[13px] leading-5'>
          {records.map(({ record, live }) => (
            <li key={record.value} className='flex gap-2.5'>
              {live ? (
                <Check size={16} strokeWidth={3} className='mt-0.5 shrink-0 text-(--green)' />
              ) : (
                <Clock size={16} className='mt-0.5 shrink-0 text-(--orange)' />
              )}
              <span className='min-w-0'>
                <b>
                  {record.type} {record.name}
                </b>{' '}
                <span className='break-all select-text'>
                  {record.priority !== undefined && `${record.priority} `}
                  {record.value}
                </span>
                <span className='block text-(--muted)'>{record.why}</span>
              </span>
            </li>
          ))}
        </ul>
        {missing.length > 0 && (
          <Button
            className='mt-3'
            onClick={() =>
              toast(
                writeRecords(service.domain)
                  ? 'Records written. They work within 30 minutes.'
                  : 'The DNS of this domain is kept elsewhere. Add the records there.'
              )
            }
          >
            Write these records
          </Button>
        )}
      </details>
      {open === 'new' && <NewBox service={service} onClose={() => setOpen(null)} />}
      {(open === 'renew' || open === 'room') && (
        <Pay service={service} what={open} onClose={() => setOpen(null)} />
      )}
      {box && <Manage key={box.id} service={service} box={box} onClose={() => setManaging(null)} />}
    </section>
  );
}

export default function EmailPanel({ go }: ProductPageProps & { go: Go }): React.JSX.Element {
  const list = useServices();
  return (
    <>
      <div className='flex flex-wrap items-center gap-4 border-b border-(--line) pb-5'>
        <h1 className='text-2xl font-light text-(--muted)'>Private Email</h1>
        <Button className='ml-auto' onClick={() => go(`${SHOP}/hosting/email/`)}>
          Add a plan
        </Button>
      </div>
      {list.map((service) => (
        <Plan key={service.id} service={service} />
      ))}
      {!list.length && (
        <div className='py-16 text-center'>
          <Mail size={44} strokeWidth={1.2} className='mx-auto text-(--faint)' />
          <p className='mt-4 text-(--muted)'>You have no Private Email yet.</p>
          <Button look='orange' className='mt-5' onClick={() => go(`${SHOP}/hosting/email/`)}>
            See the plans
          </Button>
        </div>
      )}
    </>
  );
}
