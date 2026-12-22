import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { Markdown } from '@/ui/markdown';
import { Menu } from '@/ui/menu';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { brainAvailable } from '@/brain';
import { useMe } from '../../github/engine/account';
import { diffTexts } from '../../git/diff';
import {
  applyEdit,
  ask,
  blocked,
  chat,
  clearChat,
  dropEdit,
  FREE,
  goPro,
  isPro,
  left,
  PRO_CENTS,
  stop,
  turnOn,
  undoEdit
} from '../engine/copilot';
import { relative } from '../engine/folders';
import { code } from '../engine/state';
import { activePath, openFile } from '../engine/tabs';
import { views } from '../engine/views';
import { FileIcon } from './file-icon';
import { Icon } from './icon';
import { Button, MENU, MENU_ITEM, Tool } from './kit';
import { useNarrow } from './use';
import { useDisk } from '../engine/docs';
import type { ChatMessage, FileEdit } from '../engine/copilot';
import type { PaySource } from '@/contracts/money';
import type { Folder } from '../engine/types';

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** One proposed file, with what it changes and the choice what to do with it. */
function EditCard({
  folder,
  message,
  proposal
}: {
  folder: Folder;
  message: ChatMessage;
  proposal: FileEdit;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const file = useDisk(folder.volume, proposal.path);
  const narrow = useNarrow();
  const apply = async (): Promise<void> => {
    await applyEdit(folder, message.id, proposal);
    openFile(proposal.path);
    // On a phone the chat covers the editor: it makes room once nothing is left to decide.
    if (narrow && message.edits.every((one) => one === proposal || one.status !== 'open'))
      code.set((s) => void (s.chatOpen = false));
  };
  const before = proposal.status === 'applied' ? (proposal.before ?? '') : (file?.text ?? '');
  const lines = diffTexts(before, proposal.text, 2).flatMap((hunk) => hunk.lines);
  const add = lines.filter(({ op }) => op === '+').length;
  const gone = lines.filter(({ op }) => op === '-').length;
  return (
    <div className='my-2 overflow-hidden rounded-md border border-(--v-widget-line)'>
      <div className='flex items-center gap-1.5 bg-(--v-card) px-2 py-1 text-[13px]'>
        <button
          type='button'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className='flex min-w-0 flex-1 items-center gap-1.5 text-left'
        >
          <Icon name={open ? 'chevron-down' : 'chevron-right'} />
          <FileIcon name={nameOf(proposal.path)} />
          <span className='truncate'>{relative(folder, proposal.path)}</span>
          <span className='shrink-0 text-xs text-(--v-untracked)'>+{add}</span>
          <span className='shrink-0 text-xs text-(--v-error)'>-{gone}</span>
        </button>
        {proposal.status === 'open' && (
          <>
            <Button onClick={() => void apply()}>Apply</Button>
            <Tool
              icon='close'
              label='Discard this change'
              onClick={() => dropEdit(folder, message.id, proposal.path)}
            />
          </>
        )}
        {proposal.status === 'applied' && (
          <>
            <Icon name='check' className='text-(--v-untracked)' />
            <Button quiet onClick={() => undoEdit(folder, message.id, proposal)}>
              Undo
            </Button>
          </>
        )}
        {proposal.status === 'dropped' && <span className='text-xs text-(--v-dim)'>Discarded</span>}
      </div>
      {open && (
        <div className='thin-scrollbar max-h-72 overflow-auto bg-(--v-editor) py-1 font-mono text-xs leading-[1.5]'>
          {lines.map((line, i) => (
            <div
              key={i}
              className={cn(
                'flex w-max min-w-full px-2 whitespace-pre',
                line.op === '+' ? 'bg-(--v-add)' : line.op === '-' && 'bg-(--v-del)'
              )}
            >
              <span className='w-4 shrink-0 select-none'>{line.op}</span>
              {line.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Signing in, switching on, and what it costs, before the first request is made. */
function SetUp(): React.JSX.Element {
  const account = useMe();
  const [paying, setPaying] = useState(false);
  const [source, setSource] = useState<PaySource | null>(null);
  const [problem, setProblem] = useState('');
  const connected = brainAvailable('live');
  if (paying)
    return (
      <Checkout
        source={source}
        onSource={setSource}
        problem={problem}
        onBack={() => setPaying(false)}
        onPay={() => source && setProblem(goPro(source) ?? '')}
      />
    );
  return (
    <div className='thin-scrollbar flex flex-1 flex-col items-center gap-3 overflow-y-auto px-5 py-8 text-center text-[13px]'>
      <Icon name='copilot' size={44} />
      <h3 className='text-lg font-semibold'>Use AI features with Copilot</h3>
      <p className='text-(--v-dim)'>
        Chat about your code, let it propose changes, and get suggestions while you type.
      </p>
      {!account ? (
        <Button className='w-full max-w-72' onClick={() => openApp('github', '/login')}>
          Sign in with GitHub
        </Button>
      ) : (
        <>
          <Button className='w-full max-w-72' onClick={() => turnOn(true)}>
            Use Copilot Free
          </Button>
          <p className='text-xs text-(--v-dim)'>
            {FREE.chats} chat messages and {FREE.completions.toLocaleString('en-US')} suggestions a month
          </p>
          <Button quiet className='w-full max-w-72' onClick={() => setPaying(true)}>
            Copilot Pro, {usd(PRO_CENTS)} a month
          </Button>
        </>
      )}
      <p className='mt-2 rounded-md bg-(--v-card) p-3 text-left text-xs text-(--v-dim)'>
        Claude answers for Copilot in this world, through your own key. That costs you real money at
        Anthropic, whatever plan you pick here.
        {!connected && ' No key is connected yet: '}
        {!connected && (
          <button
            type='button'
            className='text-(--v-link) hover:underline'
            onClick={() => openApp('settings', '/claude')}
          >
            open Settings
          </button>
        )}
      </p>
    </div>
  );
}
function Checkout({
  source,
  onSource,
  problem,
  onBack,
  onPay
}: {
  source: PaySource | null;
  onSource: (source: PaySource | null) => void;
  problem: string;
  onBack: () => void;
  onPay: () => void;
}): React.JSX.Element {
  return (
    <div className='thin-scrollbar flex-1 space-y-3 overflow-y-auto p-4 text-[13px]'>
      <button type='button' className='flex items-center gap-1 text-(--v-link)' onClick={onBack}>
        <Icon name='arrow-left' /> Back
      </button>
      <h3 className='text-base font-semibold'>GitHub Copilot Pro</h3>
      <p className='text-(--v-dim)'>
        Chat and suggestions without a monthly limit. Renews every month until you cancel it in Settings.
      </p>
      <div className='flex justify-between border-y border-(--v-line) py-2 font-semibold'>
        <span>Due today</span>
        <span>{usd(PRO_CENTS)}</span>
      </div>
      <PayWith value={source} onChange={onSource} autoSelect label='Pay with' />
      {problem && (
        <p role='alert' className='rounded border border-(--v-error) px-2 py-1.5'>
          {problem}
        </p>
      )}
      <Button className='w-full' disabled={!source} onClick={onPay}>
        Subscribe
      </Button>
    </div>
  );
}

const IDEAS = [
  'Explain this file',
  'Find bugs in this file',
  'Write tests for this file',
  'Add comments where they help'
];

export function Chat({ folder, base }: { folder: Folder | null; base: 'dark' | 'light' }): React.JSX.Element {
  const { copilot, disabled } = code.use((s) => ({
    copilot: s.copilot,
    disabled: s.disabled,
    layouts: s.layouts
  }));
  const { list, busy } = chat.use((s) => ({ list: s.threads[folder?.id ?? ''], busy: s.busy }));
  const account = useMe();
  const now = useNow(30_000);
  const [text, setText] = useState('');
  const [extra, setExtra] = useState<string[]>([]);
  const [without, setWithout] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [source, setSource] = useState<PaySource | null>(null);
  const [failed, setFailed] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const front = activePath();
  const files = [...new Set([...(front && front !== without ? [front] : []), ...extra])];
  useEffect(() => void end.current?.scrollIntoView({ block: 'end' }), [list?.length, busy]);
  const ready = copilot.on && account && !disabled.includes('copilot');
  const problem = ready ? blocked('chats') : null;
  const rest = left(copilot, 'chats');
  const send = (words = text): void => {
    if (!words.trim() || busy || problem) return;
    const view = front ? views.active(front) : null;
    const { from, to } = view?.state.selection.main ?? { from: 0, to: 0 };
    setText('');
    setExtra([]);
    void ask(folder, words.trim(), {
      files,
      selection: view && front && to > from ? { path: front, text: view.state.sliceDoc(from, to) } : undefined
    });
  };
  return (
    <section aria-label='Chat' className='flex h-full flex-col bg-(--v-chrome)'>
      <div className='flex h-[35px] shrink-0 items-center gap-0.5 border-b border-(--v-line) pr-1.5 pl-3 pointer-coarse:h-11'>
        <h2 className='flex-1 text-xs font-semibold'>
          Chat <span className='font-normal text-(--v-dim)'>· Claude, for Copilot</span>
        </h2>
        <Tool
          icon='add'
          label='New Chat'
          disabled={!list?.length || busy}
          onClick={() => clearChat(folder)}
        />
        <Tool icon='close' label='Close Chat' onClick={() => code.set((s) => void (s.chatOpen = false))} />
      </div>
      {!ready ? (
        disabled.includes('copilot') && copilot.on ? (
          <p className='p-5 text-[13px]'>
            The GitHub Copilot extension is disabled. Enable it under Extensions.
          </p>
        ) : (
          <SetUp />
        )
      ) : paying ? (
        <Checkout
          source={source}
          onSource={setSource}
          problem={failed}
          onBack={() => setPaying(false)}
          onPay={() => {
            const wrong = source ? goPro(source) : null;
            setFailed(wrong ?? '');
            if (!wrong) setPaying(false);
          }}
        />
      ) : (
        <>
          <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[13px] leading-relaxed select-text'>
            {!list?.length && !busy && (
              <div className='flex h-full flex-col items-center justify-center gap-2 text-center'>
                <Icon name='copilot' size={36} />
                <p className='text-base font-semibold'>Ask about your code</p>
                <p className='text-(--v-dim)'>AI responses may be inaccurate.</p>
                {front && (
                  <div className='mt-3 flex flex-wrap justify-center gap-1.5'>
                    {IDEAS.map((idea) => (
                      <button
                        key={idea}
                        type='button'
                        disabled={!!problem}
                        onClick={() => send(idea)}
                        className='rounded border border-(--v-input-line) px-2 py-1 hover:bg-(--v-hover) disabled:opacity-50 pointer-coarse:min-h-9'
                      >
                        {idea}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {list?.map((message) =>
              message.from === 'you' ? (
                <div
                  key={message.id}
                  className='my-3 ml-auto w-fit max-w-[90%] rounded-lg bg-(--v-select) px-3 py-1.5 whitespace-pre-wrap'
                >
                  {message.text}
                  {message.files.length > 0 && (
                    <p className='mt-0.5 text-xs text-(--v-dim)'>{message.files.map(nameOf).join(', ')}</p>
                  )}
                </div>
              ) : (
                <div key={message.id} className='my-3'>
                  <p className='mb-1 flex items-center gap-1.5 text-xs font-semibold'>
                    <Icon name='copilot' />
                    GitHub Copilot
                  </p>
                  {message.failed ? (
                    <p className='flex items-start gap-1.5 text-(--v-warning)'>
                      <Icon name='warning' className='mt-0.5' />
                      {message.text}
                    </p>
                  ) : (
                    <Markdown text={message.text} codeTheme={base} />
                  )}
                  {folder &&
                    message.edits.map((proposal) => (
                      <EditCard key={proposal.path} folder={folder} message={message} proposal={proposal} />
                    ))}
                </div>
              )
            )}
            {busy && (
              <p className='flex items-center gap-1.5 text-(--v-dim)'>
                <Icon name='loading' spin /> Working…
              </p>
            )}
            <div ref={end} />
          </div>
          <div className='shrink-0 p-3 pt-0'>
            {problem && (
              <div className='mb-2 rounded border border-(--v-input-line) p-2 text-[13px]'>
                {problem}
                <div className='mt-2'>
                  {rest === 0 ? (
                    <Button onClick={() => setPaying(true)}>Get Copilot Pro, {usd(PRO_CENTS)} a month</Button>
                  ) : (
                    <Button onClick={() => openApp('settings', '/claude')}>Open Settings</Button>
                  )}
                </div>
              </div>
            )}
            <div className='rounded-lg border border-(--v-input-line) bg-(--v-input) focus-within:border-(--v-accent)'>
              <div className='flex flex-wrap items-center gap-1 px-2 pt-1.5'>
                {files.map((path) => (
                  <span
                    key={path}
                    className='flex h-5 max-w-40 items-center gap-1 rounded border border-(--v-input-line) pl-1 text-xs'
                  >
                    <FileIcon name={nameOf(path)} size={13} />
                    <span className='truncate'>{nameOf(path)}</span>
                    <button
                      type='button'
                      aria-label={`Remove ${nameOf(path)}`}
                      className='grid size-5 place-items-center'
                      onClick={() =>
                        path === front ? setWithout(path) : setExtra(extra.filter((one) => one !== path))
                      }
                    >
                      <Icon name='close' size={12} />
                    </button>
                  </span>
                ))}
                <AddContext
                  folder={folder}
                  taken={files}
                  onAdd={(path) => (path === front ? setWithout(null) : setExtra([...extra, path]))}
                />
              </div>
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  send();
                }}
                rows={2}
                placeholder='Ask, or describe a change'
                aria-label='Chat message'
                className='block w-full resize-none bg-transparent px-2.5 py-1.5 text-[13px] outline-none placeholder:text-(--v-dim) pointer-coarse:text-[15px]'
              />
              <div className='flex items-center gap-1 px-2 pb-1.5 text-xs text-(--v-dim)'>
                <span className='flex-1'>
                  {isPro(copilot, now) ? 'Copilot Pro' : `${rest} left this month`}
                </span>
                {busy ? (
                  <Tool icon='debug-stop' label='Stop' onClick={stop} />
                ) : (
                  <Tool
                    icon='send'
                    label='Send'
                    disabled={!text.trim() || !!problem}
                    onClick={() => send()}
                  />
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/** Open files that can go along with the question. */
function AddContext({
  folder,
  taken,
  onAdd
}: {
  folder: Folder | null;
  taken: string[];
  onAdd: (path: string) => void;
}): React.JSX.Element | null {
  const { files } = code.use((s) => ({ files: s.recentFiles[folder?.id ?? ''] }));
  const rest = (files ?? []).filter((path) => !taken.includes(path)).slice(0, 15);
  if (!folder || !rest.length) return null;
  return (
    <Menu
      align='start'
      side='top'
      trigger={
        <button
          type='button'
          className='flex h-5 items-center gap-1 rounded border border-dashed border-(--v-input-line) px-1 text-xs text-(--v-dim) hover:text-(--v-fg)'
        >
          <Icon name='attach' size={13} /> Add Context
        </button>
      }
      className={MENU}
      itemClassName={MENU_ITEM}
      items={rest.map((path) => ({
        label: relative(folder, path),
        icon: <FileIcon name={nameOf(path)} />,
        onSelect: () => onAdd(path)
      }))}
    />
  );
}
