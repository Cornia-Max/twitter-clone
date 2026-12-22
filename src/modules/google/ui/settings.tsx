import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, ChevronRight, Pencil, Trash2 } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { openApp } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { mail } from '@/world/comms';
import { addLabel, setBlocked, updateLabel } from '../engine/actions';
import { isAddress } from '../engine/addresses';
import { addSender, removeSender, sendersOf } from '../engine/compose';
import { accountAt, receive } from '../engine/receive';
import { matches, parseQuery } from '../engine/search';
import { setPrefs, usePrefs } from '../engine/state';
import { belongsTo } from '../engine/threads';
import { LabelForm } from './dialogs';
import { HOVER, IconButton, INK, LabelChip, LINE, LINK, Pill, QUIET, snack, Switch } from './shared';
import type { ReactNode } from 'react';
import type { SimAccount } from '@/contracts/identity';
import type { Box } from './shared';
import type { Label, MailFilter, MailPrefs, SwipeAction } from '../engine/types';

const PAGES: [id: string, label: string, text: string][] = [
  ['general', 'General', 'Undo send, signature, vacation responder, notifications'],
  ['labels', 'Labels', 'Create, rename and color labels'],
  ['inbox', 'Inbox', 'Categories, density and swipe actions'],
  ['accounts', 'Accounts', 'Send mail as, other accounts'],
  ['filters', 'Filters and blocked addresses', 'Rules for new mail']
];
const INPUT =
  'h-11 w-full rounded-[4px] border border-[#747775] bg-transparent px-3 text-[14px] outline-none focus:border-2 focus:border-[#0b57d0] focus:px-[11px] dark:border-[#8e918f] dark:focus:border-[#a8c7fa] [&>option]:text-black';

function Item({
  title,
  text,
  children,
  stacked
}: {
  title: string;
  text?: ReactNode;
  children: ReactNode;
  stacked?: boolean;
}): React.JSX.Element {
  return (
    <section
      className={cn(
        'border-b py-4',
        LINE,
        !stacked && 'flex items-center justify-between gap-4 @3xl:grid @3xl:grid-cols-[240px_1fr]',
        stacked && '@3xl:grid @3xl:grid-cols-[240px_1fr] @3xl:gap-4'
      )}
    >
      <div className='min-w-0'>
        <h2 className='text-[15px] font-medium @3xl:text-[14px]'>{title}</h2>
        {text && <p className={cn('mt-0.5 text-[13px] leading-[18px]', QUIET)}>{text}</p>}
      </div>
      <div className={cn(stacked && 'mt-3 @3xl:mt-0')}>{children}</div>
    </section>
  );
}
function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}): React.JSX.Element {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(options.find(([v]) => String(v) === event.target.value)![0])}
      className={cn(INPUT, 'w-auto! max-w-44')}
    >
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}
const dateInput = (at: number | null): string =>
  at ? new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : '';
const fromInput = (value: string): number | null => (value ? new Date(`${value}T00:00`).getTime() : null);

function General({
  prefs,
  set
}: {
  prefs: MailPrefs;
  set: (patch: Partial<MailPrefs>) => void;
}): React.JSX.Element {
  const [signature, setSignature] = useState(prefs.signature);
  const [vacation, setVacation] = useState(prefs.vacation);
  const [error, setError] = useState('');
  const changed = JSON.stringify(vacation) !== JSON.stringify(prefs.vacation);
  return (
    <>
      <Item title='Undo send' text='Send cancellation period'>
        <Choice
          label='Undo send'
          value={prefs.undoSeconds}
          options={[
            [5, '5 seconds'],
            [10, '10 seconds'],
            [20, '20 seconds'],
            [30, '30 seconds']
          ]}
          onChange={(undoSeconds) => set({ undoSeconds })}
        />
      </Item>
      <Item title='Default reply behavior' text='The first button below a conversation'>
        <Choice
          label='Default reply behavior'
          value={prefs.replyAll ? 'all' : 'one'}
          options={[
            ['one', 'Reply'],
            ['all', 'Reply all']
          ]}
          onChange={(value) => set({ replyAll: value === 'all' })}
        />
      </Item>
      <Item title='Notifications' text='New mail on this phone'>
        <Choice
          label='Notifications'
          value={prefs.notify}
          options={[
            ['all', 'All new mail'],
            ['high', 'High priority only'],
            ['none', 'None']
          ]}
          onChange={(notify) => set({ notify })}
        />
      </Item>
      <Item
        title='Fill out paperwork'
        text='When a mail asks for papers, Gmail fills them out, signs them and attaches them to a reply. You check it and send it.'
      >
        <Switch label='Fill out paperwork' on={prefs.autofill} onChange={(autofill) => set({ autofill })} />
      </Item>
      <Item title='Signature' text='Added to the end of new messages and replies' stacked>
        <div className='flex items-center gap-3 pb-3 text-[14px]'>
          <Switch label='Signature' on={prefs.signatureOn} onChange={(signatureOn) => set({ signatureOn })} />
          {prefs.signatureOn ? 'On' : 'Off'}
        </div>
        {prefs.signatureOn && (
          <textarea
            aria-label='Signature'
            rows={4}
            value={signature}
            onChange={(event) => setSignature(event.target.value)}
            onBlur={() => set({ signature })}
            placeholder={'Alex Rivera\nFounder'}
            className={cn(INPUT, 'h-auto! resize-y py-2')}
          />
        )}
      </Item>
      <Item
        title='Vacation responder'
        text='Sends an automated reply to incoming messages. If a contact sends you several messages, this reply is sent at most once every 4 days.'
        stacked
      >
        <form
          className='space-y-3'
          onSubmit={(event) => {
            event.preventDefault();
            if (vacation.on && !vacation.body.trim() && !vacation.subject.trim())
              return setError('Enter a subject or a message.');
            if (vacation.on && vacation.until && vacation.until < vacation.from)
              return setError('The last day must be after the first day.');
            setError('');
            set({ vacation });
            snack(vacation.on ? 'Vacation responder turned on' : 'Vacation responder turned off');
          }}
        >
          <div className='flex items-center gap-3 text-[14px]'>
            <Switch
              label='Vacation responder'
              on={vacation.on}
              onChange={(on) =>
                setVacation({
                  ...vacation,
                  on,
                  from: vacation.from || new Date(clock.now()).setHours(0, 0, 0, 0)
                })
              }
            />
            {vacation.on ? 'On' : 'Off'}
          </div>
          {vacation.on && (
            <>
              <div className='grid grid-cols-2 gap-3 text-[13px]'>
                <label>
                  First day
                  <input
                    type='date'
                    value={dateInput(vacation.from)}
                    onChange={(event) =>
                      setVacation({ ...vacation, from: fromInput(event.target.value) ?? 0 })
                    }
                    className={cn(INPUT, 'mt-1 dark:scheme-dark')}
                  />
                </label>
                <label>
                  Last day (optional)
                  <input
                    type='date'
                    value={dateInput(vacation.until && vacation.until - DAY + 1)}
                    onChange={(event) =>
                      setVacation({
                        ...vacation,
                        until: event.target.value ? fromInput(event.target.value)! + DAY - 1 : null
                      })
                    }
                    className={cn(INPUT, 'mt-1 dark:scheme-dark')}
                  />
                </label>
              </div>
              <input
                aria-label='Subject'
                placeholder='Subject'
                value={vacation.subject}
                onChange={(event) => setVacation({ ...vacation, subject: event.target.value })}
                className={INPUT}
              />
              <textarea
                aria-label='Message'
                placeholder='Message'
                rows={4}
                value={vacation.body}
                onChange={(event) => setVacation({ ...vacation, body: event.target.value })}
                className={cn(INPUT, 'h-auto! resize-y py-2')}
              />
              <label className='flex items-center gap-3 text-[14px]'>
                <input
                  type='checkbox'
                  checked={vacation.contactsOnly}
                  onChange={(event) => setVacation({ ...vacation, contactsOnly: event.target.checked })}
                  className='h-[18px] w-[18px] accent-[#0b57d0] dark:accent-[#a8c7fa] dark:scheme-dark'
                />
                Only send a response to people in my contacts
              </label>
            </>
          )}
          {error && (
            <p role='alert' className='text-[13px] text-[#b3261e] dark:text-[#f2b8b5]'>
              {error}
            </p>
          )}
          {changed && (
            <Pill primary type='submit'>
              Save changes
            </Pill>
          )}
        </form>
      </Item>
    </>
  );
}

function Labels({ account, prefs }: { account: SimAccount; prefs: MailPrefs }): React.JSX.Element {
  const [editing, setEditing] = useState<Label | 'new' | null>(null);
  const [sure, setSure] = useState<string>();
  return (
    <div className='py-3'>
      {prefs.labels.map((label) => (
        <div key={label.name} className={cn('flex min-h-14 items-center gap-2 border-b', LINE)}>
          <LabelChip name={label.name} colour={label.color} />
          <span className='ml-auto flex items-center'>
            {sure === label.name ? (
              <>
                <span className={cn('text-[13px]', QUIET)}>Delete the label?</span>
                <Pill onClick={() => setSure(undefined)}>Keep</Pill>
                <Pill primary onClick={() => updateLabel(account.id, label.name, null)}>
                  Delete
                </Pill>
              </>
            ) : (
              <>
                <IconButton label={`Edit ${label.name}`} onClick={() => setEditing(label)}>
                  <Pencil size={18} />
                </IconButton>
                <IconButton label={`Delete ${label.name}`} onClick={() => setSure(label.name)}>
                  <Trash2 size={18} />
                </IconButton>
              </>
            )}
          </span>
        </div>
      ))}
      {!prefs.labels.length && (
        <p className={cn('py-4 text-[14px]', QUIET)}>
          You have no labels yet. Labels keep related conversations together, wherever they are.
        </p>
      )}
      <Pill primary className='mt-4' onClick={() => setEditing('new')}>
        Create new label
      </Pill>
      {editing && (
        <LabelForm
          accountId={account.id}
          name={editing === 'new' ? '' : editing.name}
          colour={editing === 'new' ? undefined : editing.color}
          onClose={() => setEditing(null)}
          onSave={(name, color) =>
            editing === 'new'
              ? addLabel(account.id, { name, color })
              : updateLabel(account.id, editing.name, { name, color })
          }
        />
      )}
    </div>
  );
}

const SWIPES: [SwipeAction, string][] = [
  ['archive', 'Archive'],
  ['delete', 'Delete'],
  ['read', 'Mark as read/unread'],
  ['snooze', 'Snooze'],
  ['none', 'None']
];
function Inbox({
  prefs,
  set
}: {
  prefs: MailPrefs;
  set: (patch: Partial<MailPrefs>) => void;
}): React.JSX.Element {
  const tabs: [keyof MailPrefs['tabs'], string, string][] = [
    ['promotions', 'Promotions', 'Deals, offers and other promotional mail'],
    ['social', 'Social', 'Messages from social networks and media-sharing sites'],
    ['updates', 'Updates', 'Confirmations, notifications, statements and reminders'],
    ['forums', 'Forums', 'Messages from online groups and mailing lists']
  ];
  return (
    <>
      {tabs.map(([key, title, text]) => (
        <Item key={key} title={title} text={text}>
          <Switch
            label={title}
            on={prefs.tabs[key]}
            onChange={(on) => set({ tabs: { ...prefs.tabs, [key]: on } })}
          />
        </Item>
      ))}
      <Item title='Density' text='Rows in the wide layout'>
        <Choice
          label='Density'
          value={prefs.density}
          options={[
            ['default', 'Default'],
            ['comfortable', 'Comfortable'],
            ['compact', 'Compact']
          ]}
          onChange={(density) => set({ density })}
        />
      </Item>
      <Item title='Right swipe'>
        <Choice
          label='Right swipe'
          value={prefs.swipeRight}
          options={SWIPES}
          onChange={(swipeRight) => set({ swipeRight })}
        />
      </Item>
      <Item title='Left swipe'>
        <Choice
          label='Left swipe'
          value={prefs.swipeLeft}
          options={SWIPES}
          onChange={(swipeLeft) => set({ swipeLeft })}
        />
      </Item>
    </>
  );
}

/** "Add another email address you own": proven with a code sent to that mailbox. */
function AddAddress({ account, done }: { account: SimAccount; done: () => void }): React.JSX.Element {
  const [form, setForm] = useState({ name: account.displayName, email: '' });
  const [code, setCode] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const email = form.email.trim().toLowerCase();
  return (
    <form
      className={cn('mt-3 space-y-3 rounded-2xl border p-4', LINE)}
      onSubmit={(event) => {
        event.preventDefault();
        if (code === null) {
          if (!isAddress(email)) return setError('Enter a valid email address.');
          if (sendersOf(account).some((sender) => sender.email === email))
            return setError('You already send mail as this address.');
          const owner = accountAt(email);
          if (!owner)
            return setError(
              `${email} is not a mailbox of yours, so its code would not reach you. Create the address first: as a Google Account, or at your own domain in Google Workspace.`
            );
          const next = String((crypto.getRandomValues(new Uint32Array(1))[0] % 900_000_000) + 100_000_000);
          setCode(next);
          setError('');
          receive({
            from: { name: 'Gmail Team', email: 'mail-noreply@google.com' },
            brand: 'gmail',
            to: { name: owner.displayName, email },
            subject: `Gmail Confirmation - Send Mail as ${email}`,
            text: `You have requested to add ${email} to your Gmail account.\n\nConfirmation code: ${next}\n\nBefore you can send mail from ${email} using your Gmail account (${account.email}), please enter the confirmation code in the Gmail settings.\n\nThanks for using Gmail!\n\nIf you did not make this request, you can safely ignore this email.`,
            category: 'updates'
          });
          return;
        }
        if (typed.replace(/\D/g, '') !== code)
          return setError('The code you entered is not correct. Please check it and try again.');
        addSender(account.id, { name: form.name.trim(), email });
        snack(`You can now send mail as ${email}`);
        done();
      }}
    >
      {code === null ? (
        <>
          <input
            aria-label='Name'
            placeholder='Name'
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            className={INPUT}
          />
          <input
            aria-label='Email address'
            placeholder='Email address'
            type='email'
            autoFocus
            value={form.email}
            onChange={(event) => (setForm({ ...form, email: event.target.value }), setError(''))}
            className={INPUT}
          />
        </>
      ) : (
        <>
          <p className='text-[14px] leading-5'>
            An email with a confirmation code was sent to <b className='font-medium'>{email}</b>. Enter the
            code to prove that the mailbox is yours.
          </p>
          <input
            aria-label='Confirmation code'
            placeholder='Confirmation code'
            inputMode='numeric'
            autoFocus
            value={typed}
            onChange={(event) => (setTyped(event.target.value), setError(''))}
            className={INPUT}
          />
        </>
      )}
      {error && (
        <p role='alert' className='text-[13px] text-[#b3261e] dark:text-[#f2b8b5]'>
          {error}
        </p>
      )}
      <div className='flex justify-end'>
        <Pill onClick={done}>Cancel</Pill>
        <Pill primary type='submit' className='ml-1'>
          {code === null ? 'Next step' : 'Verify'}
        </Pill>
      </div>
    </form>
  );
}

function Accounts({
  account,
  accounts,
  prefs,
  set
}: {
  account: SimAccount;
  accounts: SimAccount[];
  prefs: MailPrefs;
  set: (patch: Partial<MailPrefs>) => void;
}): React.JSX.Element {
  const [adding, setAdding] = useState(false);
  const senders = sendersOf(account);
  return (
    <>
      <Item title='Send mail as' text='Use Gmail to send from your other email addresses' stacked>
        {senders.map((sender, i) => (
          <div key={sender.email} className='flex min-h-12 items-center gap-2 text-[14px]'>
            <span className='min-w-0 flex-1'>
              <span className='block truncate'>{sender.name}</span>
              <span className={cn('block truncate text-[13px]', QUIET)}>{sender.email}</span>
            </span>
            {i === 0 ? (
              <span className={cn('text-[13px]', QUIET)}>default</span>
            ) : (
              <Pill onClick={() => set({ defaultFrom: sender.email })}>Make default</Pill>
            )}
            {sender.email !== account.email && (
              <IconButton
                label={`Remove ${sender.email}`}
                onClick={() => removeSender(account.id, sender.email)}
              >
                <Trash2 size={18} />
              </IconButton>
            )}
          </div>
        ))}
        {adding ? (
          <AddAddress account={account} done={() => setAdding(false)} />
        ) : (
          <button
            type='button'
            className={cn('mt-2 text-[14px] font-medium hover:underline', LINK)}
            onClick={() => setAdding(true)}
          >
            Add another email address
          </button>
        )}
      </Item>
      <Item title='Accounts on this phone' text='Each account has its own mailbox and settings' stacked>
        {accounts.map((other) => (
          <div key={other.id} className='flex min-h-12 items-center gap-3 text-[14px]'>
            <Avatar name={other.displayName} src={other.avatarUrl} size={28} />
            <span className='min-w-0 truncate'>{other.email}</span>
          </div>
        ))}
        <button
          type='button'
          className={cn('mt-2 text-[14px] font-medium hover:underline', LINK)}
          onClick={() => openApp('google', '/chooser?continue=app%3A%2F%2Fgmail%2F')}
        >
          Add or remove accounts
        </button>
      </Item>
      <Item title='Google Account settings' text='Password, recovery options and 2-Step Verification'>
        <Pill onClick={() => openApp('google', '/security')}>Open</Pill>
      </Item>
      {!prefs.sendAs.length && (
        <p className={cn('pt-4 text-[13px] leading-5', QUIET)}>
          For mail at your own domain, set up Google Workspace at workspace.google.com.
        </p>
      )}
    </>
  );
}

const describe = (filter: MailFilter): string =>
  [
    filter.skipInbox && 'Skip Inbox',
    filter.markRead && 'Mark as read',
    filter.star && 'Star it',
    filter.label && `Apply label "${filter.label}"`,
    filter.trash && 'Delete it',
    filter.neverSpam && 'Never send it to Spam'
  ]
    .filter(Boolean)
    .join(', ');

function FilterForm({
  account,
  box,
  prefs,
  query,
  done
}: {
  account: SimAccount;
  box: Box;
  prefs: MailPrefs;
  query: string;
  done: () => void;
}): React.JSX.Element {
  const [filter, setFilter] = useState<Omit<MailFilter, 'id'>>({ query });
  const [existing, setExisting] = useState(false);
  const [error, setError] = useState('');
  const parsed = parseQuery(filter.query);
  const context = { now: clock.now(), me: box.addresses };
  const hits = filter.query.trim()
    ? mail
        .get()
        .items.filter(
          (m) =>
            m.provenance !== 'player' &&
            m.folder !== 'spam' &&
            m.folder !== 'trash' &&
            belongsTo(m, box) &&
            matches(parsed, m, context)
        )
    : [];
  const box_ = (
    key: 'skipInbox' | 'markRead' | 'star' | 'trash' | 'neverSpam',
    label: string
  ): React.JSX.Element => (
    <label className='flex items-center gap-3 text-[14px]'>
      <input
        type='checkbox'
        checked={!!filter[key]}
        onChange={(event) => (setFilter({ ...filter, [key]: event.target.checked }), setError(''))}
        className='h-[18px] w-[18px] accent-[#0b57d0] dark:accent-[#a8c7fa] dark:scheme-dark'
      />
      {label}
    </label>
  );
  return (
    <form
      className={cn('mt-3 space-y-3 rounded-2xl border p-4', LINE)}
      onSubmit={(event) => {
        event.preventDefault();
        if (!filter.query.trim()) return setError('Enter what the filter should look for.');
        if (!describe({ ...filter, id: '' })) return setError('Choose at least one action.');
        setPrefs(account.id, { filters: [...prefs.filters, { ...filter, id: newId('filter') }] });
        if (existing) {
          const wanted = new Set(hits.map(({ id }) => id));
          mail.set((s) => {
            for (const item of s.items) {
              if (!wanted.has(item.id)) continue;
              if (filter.trash)
                Object.assign(item, { cameFrom: item.folder, folder: 'trash', trashedAt: clock.now() });
              else if (filter.skipInbox && item.folder === 'inbox') item.folder = 'archive';
              if (filter.markRead) item.read = true;
              if (filter.star) item.starred = true;
              if (filter.label && !item.labels.includes(filter.label)) item.labels.push(filter.label);
            }
          });
        }
        snack('Your filter was created.');
        done();
      }}
    >
      <input
        aria-label='Search for'
        placeholder='from:someone@example.com subject:receipt'
        autoFocus
        value={filter.query}
        onChange={(event) => (setFilter({ ...filter, query: event.target.value }), setError(''))}
        className={INPUT}
      />
      <p className={cn('text-[13px]', QUIET)}>When a message arrives that matches this search:</p>
      {box_('skipInbox', 'Skip the Inbox (Archive it)')}
      {box_('markRead', 'Mark as read')}
      {box_('star', 'Star it')}
      {prefs.labels.length > 0 && (
        <label className='flex items-center gap-3 text-[14px]'>
          Apply the label
          <select
            value={filter.label ?? ''}
            onChange={(event) => setFilter({ ...filter, label: event.target.value || undefined })}
            className={cn(INPUT, 'w-auto!')}
          >
            <option value=''>None</option>
            {prefs.labels.map(({ name }) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
      {box_('trash', 'Delete it')}
      {box_('neverSpam', 'Never send it to Spam')}
      {hits.length > 0 && (
        <label className={cn('flex items-center gap-3 border-t pt-3 text-[14px]', LINE)}>
          <input
            type='checkbox'
            checked={existing}
            onChange={(event) => setExisting(event.target.checked)}
            className='h-[18px] w-[18px] accent-[#0b57d0] dark:accent-[#a8c7fa] dark:scheme-dark'
          />
          Also apply filter to {hits.length} matching {hits.length === 1 ? 'message' : 'messages'}
        </label>
      )}
      {error && (
        <p role='alert' className='text-[13px] text-[#b3261e] dark:text-[#f2b8b5]'>
          {error}
        </p>
      )}
      <div className='flex justify-end'>
        <Pill onClick={done}>Cancel</Pill>
        <Pill primary type='submit' className='ml-1'>
          Create filter
        </Pill>
      </div>
    </form>
  );
}

function Filters({
  account,
  box,
  prefs,
  query
}: {
  account: SimAccount;
  box: Box;
  prefs: MailPrefs;
  query?: string;
}): React.JSX.Element {
  const [adding, setAdding] = useState(!!query);
  return (
    <>
      <Item title='Filters' text='Applied to all incoming mail' stacked>
        {prefs.filters.map((filter) => (
          <div
            key={filter.id}
            className={cn('flex min-h-14 items-center gap-2 border-b text-[14px] last:border-0', LINE)}
          >
            <span className='min-w-0 flex-1'>
              <span className='block'>
                Matches: <b className='font-medium break-words'>{filter.query}</b>
              </span>
              <span className={cn('block text-[13px]', QUIET)}>Do this: {describe(filter)}</span>
            </span>
            <IconButton
              label='Delete filter'
              onClick={() =>
                setPrefs(account.id, { filters: prefs.filters.filter(({ id }) => id !== filter.id) })
              }
            >
              <Trash2 size={18} />
            </IconButton>
          </div>
        ))}
        {adding ? (
          <FilterForm
            account={account}
            box={box}
            prefs={prefs}
            query={query ?? ''}
            done={() => setAdding(false)}
          />
        ) : (
          <button
            type='button'
            className={cn('mt-1 text-[14px] font-medium hover:underline', LINK)}
            onClick={() => setAdding(true)}
          >
            Create a new filter
          </button>
        )}
      </Item>
      <Item title='Blocked addresses' text='Messages from these addresses go to Spam' stacked>
        {prefs.blocked.map((address) => (
          <div key={address} className='flex min-h-12 items-center text-[14px]'>
            <span className='min-w-0 flex-1 truncate'>{address}</span>
            <Pill onClick={() => setBlocked(account.id, address, false)}>Unblock</Pill>
          </div>
        ))}
        {!prefs.blocked.length && <p className={cn('text-[14px]', QUIET)}>You have no blocked addresses.</p>}
      </Item>
    </>
  );
}

export function SettingsPages({
  page,
  query,
  account,
  accounts,
  box,
  wide,
  go,
  back
}: {
  page: string;
  query?: string;
  account: SimAccount;
  accounts: SimAccount[];
  box: Box;
  wide: boolean;
  go: (path: string) => void;
  back: () => void;
}): React.JSX.Element {
  const prefs = usePrefs(account.id);
  const set = (patch: Partial<MailPrefs>): void => setPrefs(account.id, patch);
  const current = PAGES.find(([id]) => id === page)?.[0] ?? (wide ? 'general' : '');
  const content =
    current === 'general' ? (
      <General prefs={prefs} set={set} />
    ) : current === 'labels' ? (
      <Labels account={account} prefs={prefs} />
    ) : current === 'inbox' ? (
      <Inbox prefs={prefs} set={set} />
    ) : current === 'accounts' ? (
      <Accounts account={account} accounts={accounts} prefs={prefs} set={set} />
    ) : current === 'filters' ? (
      <Filters account={account} box={box} prefs={prefs} query={query} />
    ) : (
      <div className='-mx-4'>
        {PAGES.map(([id, label, text]) => (
          <button
            key={id}
            type='button'
            onClick={() => go(`/settings/${id}`)}
            className={cn('flex min-h-[72px] w-full items-center gap-4 px-5 text-left', HOVER)}
          >
            <span className='min-w-0 flex-1'>
              <span className='block text-[16px]'>{label}</span>
              <span className={cn('block truncate text-[14px]', QUIET)}>{text}</span>
            </span>
            <ChevronRight size={20} className={QUIET} aria-hidden />
          </button>
        ))}
      </div>
    );
  return (
    <div className={cn('flex h-full min-h-0 flex-col bg-white dark:bg-[#131314]', INK)}>
      {wide ? (
        <>
          <h1 className='shrink-0 px-5 pt-4 text-[22px]'>Settings</h1>
          <div
            role='tablist'
            className={cn('no-scrollbar flex shrink-0 overflow-x-auto border-b px-2', LINE)}
          >
            {PAGES.map(([id, label]) => (
              <button
                key={id}
                type='button'
                role='tab'
                aria-selected={current === id}
                onClick={() => go(`/settings/${id}`)}
                className={cn(
                  'relative h-11 shrink-0 px-3 text-[14px]',
                  current === id ? cn(LINK, 'font-medium') : QUIET
                )}
              >
                {label}
                {current === id && (
                  <span className='absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-current' />
                )}
              </button>
            ))}
          </div>
        </>
      ) : (
        <header className='flex h-16 shrink-0 items-center gap-2 px-1.5'>
          <IconButton label='Back' onClick={back} className={INK}>
            <ArrowLeft size={22} />
          </IconButton>
          <span className='min-w-0'>
            <span className='block text-[20px] leading-6'>
              {PAGES.find(([id]) => id === current)?.[1] ?? 'Settings'}
            </span>
            <span className={cn('block truncate text-[12px]', QUIET)}>{account.email}</span>
          </span>
        </header>
      )}
      <div key={current} className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-24 @3xl:px-5'>
        <div className='max-w-[820px]'>{content}</div>
      </div>
    </div>
  );
}
