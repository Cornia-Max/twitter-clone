import { useState } from 'react';
import cn from 'clsx';
import {
  Archive,
  ArrowLeft,
  Folder,
  Inbox,
  LogOut,
  Mail,
  Pencil,
  Reply,
  Send,
  ShieldAlert,
  Trash2
} from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl, toast } from '@/os/api';
import { HtmlFrame } from '@/ui/html-frame';
import { accountsState, hashPassword } from '@/world/accounts';
import { mail, sendEmail } from '@/world/comms';
import { boxBytes, boxData, boxTrouble, mailPlan, privateEmail } from '../../../engine/hosted/mailboxes';
import { PANEL } from '../kit';
import type { Email } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';

/** privateemail.com: the webmail of Private Email, over the same mailbox the phone's Mail app reads. */

const FOLDERS = [
  ['inbox', 'Inbox', Inbox],
  ['sent', 'Sent', Send],
  ['archive', 'Archive', Archive],
  ['spam', 'Spam', ShieldAlert],
  ['trash', 'Trash', Trash2]
] as const;
type FolderId = (typeof FOLDERS)[number][0];

const ring = 'outline-none focus-visible:ring-2 focus-visible:ring-[#1d6f9f]';
const input = cn(
  ring,
  'h-11 w-full min-w-0 rounded border border-[#b8c2cc] bg-white px-3 text-base text-[#26323d]'
);
const primary = cn(
  ring,
  'inline-flex h-11 items-center justify-center gap-2 rounded bg-[#1d6f9f] px-5 text-sm font-semibold text-white hover:bg-[#175a82] disabled:opacity-50'
);
const plain = cn(
  ring,
  'inline-flex h-10 items-center gap-2 rounded px-3 text-sm text-[#1d6f9f] hover:bg-[#eaf3f8]'
);

const when = (at: number, now: number): string => {
  const date = new Date(at);
  return new Date(now).toDateString() === date.toDateString()
    ? date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};
const setItem = (id: string, recipe: (item: Email) => void): void =>
  mail.set((s) => {
    const item = s.items.find((m) => m.id === id);
    if (item) recipe(item);
  });

function Login(): React.JSX.Element {
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const enter = async (): Promise<void> => {
    const box = Object.values(accountsState.get().accounts).find(
      (a) => boxData(a) && a.email === address.trim().toLowerCase()
    );
    if (!box || (await hashPassword(password, box.id)) !== box.passwordHash)
      return setError('The user name or password is incorrect.');
    privateEmail.set((s) => void (s.session = box.id));
  };
  return (
    <div className='grid min-h-full place-items-center bg-[linear-gradient(160deg,#16364c,#2a7ba8)] p-4'>
      <form
        className='w-full max-w-sm rounded-lg bg-white p-7 text-[#26323d] shadow-xl'
        onSubmit={(e) => {
          e.preventDefault();
          void enter();
        }}
      >
        <h1 className='flex items-center gap-2.5 text-xl font-semibold'>
          <Mail className='text-[#1d6f9f]' /> Private Email
        </h1>
        <label className='mt-6 block text-sm'>
          Email address
          <input
            className={cn(input, 'mt-1.5')}
            value={address}
            autoCapitalize='off'
            spellCheck={false}
            placeholder='you@yourcompany.com'
            onChange={(e) => setAddress(e.target.value)}
          />
        </label>
        <label className='mt-4 block text-sm'>
          Password
          <input
            type='password'
            autoComplete='off'
            className={cn(input, 'mt-1.5')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <p className='mt-2 text-xs leading-5 text-[#66737f]'>
          Simulated sign-in. Don&apos;t use a real password.
        </p>
        {error && (
          <p role='alert' className='mt-3 text-sm text-[#b3261e]'>
            {error}
          </p>
        )}
        <button type='submit' className={cn(primary, 'mt-5 w-full')} disabled={!address.trim() || !password}>
          Sign in
        </button>
        <button
          type='button'
          className={cn(plain, 'mt-2 w-full justify-center')}
          onClick={() => openUrl(`${PANEL}/ProductList/PrivateEmail`)}
        >
          Manage mailboxes on Namecheap
        </button>
      </form>
    </div>
  );
}

function Compose({
  box,
  answer,
  onClose
}: {
  box: SimAccount;
  answer?: Email;
  onClose: () => void;
}): React.JSX.Element {
  const senders = [box.email ?? '', ...(boxData(box)?.aliases ?? [])];
  const [from, setFrom] = useState(
    senders.find((s) => answer?.to.some(({ email }) => email.toLowerCase() === s)) ?? senders[0]
  );
  const [to, setTo] = useState(
    answer ? (answer.folder === 'sent' ? answer.to[0]?.email : answer.from.email) : ''
  );
  const [subject, setSubject] = useState(
    answer ? (/^re:/i.test(answer.subject) ? answer.subject : `Re: ${answer.subject}`) : ''
  );
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = (): void => {
    const list = to
      .split(/[,;\s]+/)
      .filter(Boolean)
      .map((email) => ({ name: '', email }));
    if (!list.length || list.some(({ email }) => !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)))
      return setError('Enter a full address, like name@example.com.');
    const trouble = boxTrouble(box);
    if (trouble) return setError(trouble);
    const quote = answer
      ? `\n\nOn ${new Date(answer.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}, ${answer.from.name || answer.from.email} <${answer.from.email}> wrote:\n${answer.text
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n')}`
      : '';
    sendEmail({
      from: { name: box.displayName, email: from },
      accountId: box.id,
      to: list,
      subject: subject.trim(),
      text: text.trim() + quote,
      threadId: answer?.threadId
    });
    toast('Mail sent');
    onClose();
  };
  return (
    <form
      className='flex h-full flex-col bg-white'
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <div className='flex items-center gap-2 border-b border-[#dde3e8] px-2 py-1.5'>
        <button type='button' aria-label='Close' className={plain} onClick={onClose}>
          <ArrowLeft size={18} />
        </button>
        <b className='flex-1'>{answer ? 'Reply' : 'Compose'}</b>
        <button type='submit' className={cn(primary, 'h-10')} disabled={!to.trim() || !text.trim()}>
          <Send size={16} /> Send
        </button>
      </div>
      <div className='grid gap-2.5 p-3'>
        {senders.length > 1 && (
          <select aria-label='From' className={input} value={from} onChange={(e) => setFrom(e.target.value)}>
            {senders.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        )}
        <input
          aria-label='To'
          placeholder='To'
          className={input}
          value={to}
          autoCapitalize='off'
          spellCheck={false}
          onChange={(e) => setTo(e.target.value)}
        />
        <input
          aria-label='Subject'
          placeholder='Subject'
          className={input}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
        />
        {error && (
          <p role='alert' className='text-sm text-[#b3261e]'>
            {error}
          </p>
        )}
      </div>
      <textarea
        aria-label='Message'
        value={text}
        onChange={(e) => setText(e.target.value)}
        className='min-h-40 flex-1 resize-none border-t border-[#dde3e8] p-4 text-base leading-7 outline-none'
      />
    </form>
  );
}

function Box({ box }: { box: SimAccount }): React.JSX.Element {
  const [folder, setFolder] = useState<FolderId>('inbox');
  const [reading, setReading] = useState<string | null>(null);
  const [writing, setWriting] = useState<{ answer?: Email } | null>(null);
  const [menu, setMenu] = useState(false);
  const now = useNow(5000);
  const all = mail.use((s) => s.items.filter((m) => m.accountId === box.id));
  const list = all.filter((m) => m.folder === folder);
  const item = all.find(({ id }) => id === reading);
  const trouble = boxTrouble(box);
  const service = privateEmail.get().services[boxData(box)!.serviceId];
  const quota = mailPlan(service?.plan ?? 'launch').gb;
  const open = (m: Email): void => {
    setReading(m.id);
    if (!m.read) setItem(m.id, (x) => void (x.read = true));
  };
  const put = (m: Email, target: FolderId): void => {
    if (m.folder === 'trash' && target === 'trash')
      mail.set((s) => void (s.items = s.items.filter(({ id }) => id !== m.id)));
    else setItem(m.id, (x) => void (x.folder = target));
    setReading(null);
  };
  return (
    <div className='flex h-full flex-col bg-[#f5f7f9] text-[#26323d]'>
      <header className='flex h-13 shrink-0 items-center gap-2 bg-[#16364c] px-3 text-white'>
        <button
          type='button'
          aria-label='Folders'
          aria-expanded={menu}
          className={cn(ring, 'rounded p-2 @3xl:hidden')}
          onClick={() => setMenu(!menu)}
        >
          <Folder size={19} />
        </button>
        <span className='min-w-0 flex-1 truncate font-semibold'>{box.email}</span>
        <button
          type='button'
          aria-label='Sign out'
          className={cn(ring, 'rounded p-2')}
          onClick={() => privateEmail.set((s) => void (s.session = null))}
        >
          <LogOut size={19} />
        </button>
      </header>
      {trouble && (
        <p role='alert' className='shrink-0 bg-[#fdecea] px-4 py-2.5 text-sm leading-5 text-[#8c1d18]'>
          {trouble}
        </p>
      )}
      <div className='relative flex min-h-0 flex-1'>
        <nav
          aria-label='Folders'
          className={cn(
            'w-56 shrink-0 overflow-y-auto border-r border-[#dde3e8] bg-white p-2',
            menu ? 'absolute inset-y-0 left-0 z-10 shadow-xl' : 'hidden @3xl:block'
          )}
        >
          <button
            type='button'
            className={cn(primary, 'mb-2 w-full')}
            onClick={() => {
              setMenu(false);
              setWriting({});
            }}
          >
            <Pencil size={16} /> Compose
          </button>
          {FOLDERS.map(([id, label, Icon]) => {
            const unread = id === 'sent' ? 0 : all.filter((m) => m.folder === id && !m.read).length;
            return (
              <button
                key={id}
                type='button'
                onClick={() => {
                  setFolder(id);
                  setReading(null);
                  setMenu(false);
                }}
                className={cn(
                  ring,
                  'flex h-11 w-full items-center gap-3 rounded px-3 text-left text-sm',
                  folder === id ? 'bg-[#dcebf4] font-semibold text-[#175a82]' : 'hover:bg-[#eef2f5]'
                )}
              >
                <Icon size={17} /> <span className='flex-1'>{label}</span>
                {unread > 0 && <span className='text-xs font-semibold'>{unread}</span>}
              </button>
            );
          })}
          <p className='mt-4 px-3 text-xs leading-5 text-[#66737f]'>
            {(boxBytes(box.id) / 1e6).toFixed(1)} MB of {quota} GB
          </p>
        </nav>
        <main className='min-w-0 flex-1'>
          {writing ? (
            <Compose box={box} answer={writing.answer} onClose={() => setWriting(null)} />
          ) : item ? (
            <article className='flex h-full flex-col bg-white'>
              <div className='flex items-center border-b border-[#dde3e8] px-1 py-1'>
                <button type='button' aria-label='Back' className={plain} onClick={() => setReading(null)}>
                  <ArrowLeft size={18} />
                </button>
                <span className='flex-1' />
                <button type='button' className={plain} onClick={() => setWriting({ answer: item })}>
                  <Reply size={17} /> Reply
                </button>
                {item.folder !== 'archive' && (
                  <button
                    type='button'
                    aria-label='Archive'
                    className={plain}
                    onClick={() => put(item, 'archive')}
                  >
                    <Archive size={17} />
                  </button>
                )}
                <button
                  type='button'
                  aria-label='Delete'
                  className={plain}
                  onClick={() => put(item, 'trash')}
                >
                  <Trash2 size={17} />
                </button>
              </div>
              <div className='min-h-0 flex-1 overflow-y-auto p-4'>
                <h1 className='text-xl leading-7'>{item.subject || '(no subject)'}</h1>
                <p className='mt-3 text-sm'>
                  <b>{item.from.name || item.from.email}</b>{' '}
                  <span className='break-all text-[#66737f]'>{item.from.email}</span>
                </p>
                <p className='mb-4 text-xs text-[#66737f]'>
                  To {item.to.map(({ email }) => email).join(', ')},{' '}
                  {new Date(item.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
                {item.html ? (
                  <HtmlFrame html={item.html} title={item.subject} />
                ) : (
                  <p className='text-[15px] leading-7 break-words whitespace-pre-wrap select-text'>
                    {item.text}
                  </p>
                )}
                {!!item.attachments?.length && (
                  <p className='mt-4 text-sm text-[#66737f]'>
                    {item.attachments.length} attached: {item.attachments.map(({ name }) => name).join(', ')}
                  </p>
                )}
              </div>
            </article>
          ) : (
            <div className='flex h-full flex-col bg-white'>
              <div className='flex items-center justify-between border-b border-[#dde3e8] px-4 py-2'>
                <h1 className='text-lg'>{FOLDERS.find(([id]) => id === folder)![1]}</h1>
                <button type='button' className={plain} onClick={() => setWriting({})}>
                  <Pencil size={16} /> Compose
                </button>
              </div>
              <ul className='min-h-0 flex-1 divide-y divide-[#e8ecf0] overflow-y-auto'>
                {list.map((m) => (
                  <li key={m.id}>
                    <button
                      type='button'
                      onClick={() => open(m)}
                      className={cn(ring, 'block w-full px-4 py-3 text-left hover:bg-[#f2f6f9]')}
                    >
                      <span className={cn('flex justify-between gap-3 text-sm', !m.read && 'font-bold')}>
                        <span className='min-w-0 truncate'>
                          {folder === 'sent'
                            ? `To ${m.to[0]?.name || m.to[0]?.email}`
                            : m.from.name || m.from.email}
                        </span>
                        <span className='shrink-0 text-xs font-normal text-[#66737f]'>{when(m.at, now)}</span>
                      </span>
                      <span className={cn('block truncate text-[15px]', !m.read && 'font-semibold')}>
                        {m.subject || '(no subject)'}
                      </span>
                      <span className='block truncate text-[13px] text-[#66737f]'>
                        {m.text.slice(0, 140)}
                      </span>
                    </button>
                  </li>
                ))}
                {!list.length && (
                  <li className='px-4 py-14 text-center text-sm text-[#66737f]'>This folder is empty.</li>
                )}
              </ul>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default function Webmail(): React.JSX.Element {
  const { session } = privateEmail.use((s) => ({ session: s.session }));
  const { box } = accountsState.use((s) => ({ box: session ? s.accounts[session] : undefined }));
  const inside = box && boxData(box);
  return (
    <div
      data-page-title={inside ? 'Mail - Private Email' : 'Private Email login'}

      className='@container h-full overflow-y-auto font-[Open_Sans,system-ui,sans-serif]'
    >
      {inside ? <Box key={box.id} box={box} /> : <Login />}
    </div>
  );
}
