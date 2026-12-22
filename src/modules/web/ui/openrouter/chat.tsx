import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowUp, Bot, PanelLeft, Plus, Settings2, Square, Trash2, X } from 'lucide-react';
import { BrainError } from '@/brain';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { Dialog } from '@/ui/dialog';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { complete, RouterError } from './engine/complete';
import { autoModel, fullName, isFree, useModels } from './engine/models';
import { openrouter, SERVICE, useRooms, useWallet } from './engine/state';
import { Button, CopyButton, Field, focus, MakerLogo, Modal, price, spent, useTheme } from './kit';
import type { AiModelItem } from '@/contracts/mirror';
import type { Id } from '@/contracts/common';
import type { ChatMessage, Room } from './engine/state';
import type { Turn } from './engine/complete';
import type { Go } from './kit';

/** What one model has seen of the conversation: the questions and its own answers. */
function turnsFor(room: Room, modelId: string, until: Id): Turn[] {
  const turns: Turn[] = [];
  for (const m of room.messages) {
    if (m.role === 'user') turns.push({ role: 'user', content: m.text });
    else if (m.modelId === modelId && !m.error) turns.push({ role: 'assistant', content: m.text });
    if (m.id === until) break;
  }
  return turns;
}

/** Answers on their way. They live outside the page, so leaving it does not stop them. */
const writing = new Map<Id, AbortController>();

const edit = (roomId: Id, messageId: Id, patch: Partial<ChatMessage>): void =>
  openrouter.set((s) => {
    const message = s.rooms[roomId]?.messages.find(({ id }) => id === messageId);
    if (message) Object.assign(message, patch);
  });

async function answer(
  room: Room,
  question: ChatMessage,
  model: AiModelItem,
  freeIds: ReadonlySet<string>
): Promise<void> {
  const id = newId('msg');
  const control = new AbortController();
  writing.set(id, control);
  openrouter.set(
    (s) =>
      void s.rooms[room.id]?.messages.push({
        id,
        role: 'assistant',
        text: '',
        at: clock.now(),
        modelId: model.id,
        to: question.id
      })
  );
  let text = '';
  try {
    const { generation, text: full } = await complete({
      owner: room.owner,
      key: null,
      model,
      freeIds,
      question: {
        system: room.system,
        turns: turnsFor(room, model.id, question.id),
        maxTokens: 2000,
        stops: [],
        json: null,
        tools: [],
        toolChoice: 'none'
      },
      streamed: true,
      signal: control.signal,
      onText(delta) {
        text += delta;
        edit(room.id, id, { text });
      }
    });
    edit(room.id, id, {
      text: full,
      tokensOut: generation.tokensOut,
      costUsd: generation.costUsd,
      ms: generation.ms
    });
  } catch (error) {
    if (error instanceof BrainError && error.problem === 'aborted') edit(room.id, id, { error: 'Stopped' });
    else if (error instanceof RouterError) edit(room.id, id, { error: error.message });
    else {
      edit(room.id, id, { error: 'Something went wrong. Try again.' });
      throw error;
    }
  } finally {
    writing.delete(id);
  }
}

function ModelPicker({
  models,
  chosen,
  onPick,
  onClose
}: {
  models: AiModelItem[];
  chosen: string[];
  onPick: (id: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = models
    .filter((m) => words.every((word) => `${fullName(m)} ${m.id}`.toLowerCase().includes(word)))
    .toSorted((a, b) => b.createdAt - a.createdAt)
    .slice(0, 60);
  return (
    <Dialog
      open
      onClose={onClose}
      placement='top'
      label='Add model'
      className={cn(
        theme,
        '@container flex max-h-[80%] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-(--line) bg-(--page) shadow-2xl'
      )}
    >
      <input
        autoFocus
        value={query}
        aria-label='Search models'
        placeholder='Search models'
        onChange={(e) => setQuery(e.target.value)}
        className='h-12 shrink-0 border-b border-(--line) bg-transparent px-4 text-base outline-none placeholder:text-(--muted)'
      />
      <ul className='min-h-0 flex-1 overflow-y-auto p-2'>
        {found.map((m) => (
          <li key={m.id}>
            <button
              type='button'
              disabled={chosen.includes(m.id)}
              onClick={() => onPick(m.id)}
              className={cn(
                focus,
                'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-(--hover) disabled:opacity-40'
              )}
            >
              <MakerLogo author={m.id.split('/')[0]} name={m.vendor} size={22} />
              <span className='min-w-0 flex-1 truncate'>{fullName(m)}</span>
              <span className='shrink-0 text-xs text-(--muted)'>
                {isFree(m) ? 'free' : `${price(m.inputPerMUsd)} / ${price(m.outputPerMUsd)}`}
              </span>
            </button>
          </li>
        ))}
        {!found.length && <li className='py-8 text-center text-sm text-(--muted)'>No models found</li>}
      </ul>
    </Dialog>
  );
}

function Answer({
  message,
  model,
  onRetry
}: {
  message: ChatMessage;
  model?: AiModelItem;
  onRetry: () => void;
}): React.JSX.Element {
  const busy = !message.error && message.costUsd === undefined;
  // An answer that was being written when the app was closed will not come any more.
  const lost = busy && !writing.has(message.id);
  const error = message.error ?? (lost ? 'The answer was interrupted.' : undefined);
  return (
    <article className='min-w-0'>
      <header className='mb-1.5 flex items-center gap-2 text-[13px]'>
        <MakerLogo author={message.modelId?.split('/')[0] ?? ''} name={model?.vendor ?? '?'} size={20} />
        <b className='truncate font-medium'>{model?.name ?? message.modelId}</b>
        <SimMark provenance='simulated' />
      </header>
      {message.text && <Markdown text={message.text} className='min-w-0 text-[15px] leading-7' />}
      {busy && !lost && !message.text && (
        <span
          className='inline-block size-2.5 animate-pulse rounded-full bg-(--violet)'
          role='status'
          aria-label='Writing'
        />
      )}
      {error && (
        <p className='mt-1 rounded-md bg-(--red-soft) px-3 py-2 text-(--red)' role='alert'>
          {error}{' '}
          <button type='button' className={cn(focus, 'font-medium underline')} onClick={onRetry}>
            Retry
          </button>
        </p>
      )}
      {message.costUsd !== undefined && (
        <footer className='mt-2 flex items-center gap-3 text-xs text-(--muted)'>
          <CopyButton text={message.text} label='Copy answer' />
          <span>{message.tokensOut} tokens</span>
          <span>{((message.ms ?? 0) / 1000).toFixed(1)} s</span>
          <span>{spent(message.costUsd)}</span>
        </footer>
      )}
    </article>
  );
}

export function ChatPage({
  roomId,
  wanted,
  go
}: {
  roomId?: string;
  wanted: string[];
  go: Go;
}): React.JSX.Element {
  const account = useAccount(SERVICE)!;
  const { data: models = [] } = useModels();
  const rooms = useRooms();
  const { left } = useWallet();
  const room = rooms.find((r) => r.id === roomId);
  const [draftModels, setDraftModels] = useState<string[] | null>(wanted.length ? wanted.slice(0, 4) : null);
  const [system, setSystem] = useState('');
  const [text, setText] = useState('');
  const [picking, setPicking] = useState(false);
  const [tuning, setTuning] = useState(false);
  const [list, setList] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const usual = autoModel(models)?.id;
  const chosen = room?.models ?? draftModels ?? (usual ? [usual] : []);
  const last = room?.messages.at(-1);
  const active = room?.messages.filter((m) => writing.has(m.id)) ?? [];
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [room?.messages.length, last?.text.length]);

  const setModels = (next: string[]): void => {
    if (room) openrouter.set((s) => void (s.rooms[room.id].models = next));
    else setDraftModels(next);
  };
  const run = (id: Id, question: ChatMessage, ids: string[]): void => {
    const freeIds = new Set(models.filter(isFree).map((m) => m.id));
    for (const modelId of ids) {
      const model = models.find((m) => m.id === modelId);
      if (model) void answer(openrouter.get().rooms[id], question, model, freeIds);
    }
  };
  const send = (): void => {
    const clean = text.trim();
    if (!clean || active.length || !chosen.length || !models.length) return;
    const now = clock.now();
    const question: ChatMessage = { id: newId('msg'), role: 'user', text: clean.slice(0, 60_000), at: now };
    const id = room?.id ?? newId('room');
    openrouter.set((s) => {
      const target = (s.rooms[id] ??= {
        id,
        owner: account.id,
        title: clean.replace(/\s+/g, ' ').slice(0, 60),
        at: now,
        models: chosen,
        system,
        messages: []
      });
      target.at = now;
      target.messages.push(question);
    });
    setText('');
    run(id, question, chosen);
    if (!room) go(`/chat?room=${id}`, { replace: true });
  };
  const questions = room?.messages.filter((m) => m.role === 'user') ?? [];
  const needsCredits = left <= 0 && chosen.some((id) => models.some((m) => m.id === id && !isFree(m)));

  return (
    <div className='relative flex h-full'>
      <aside
        className={cn(
          'absolute inset-y-0 left-0 z-10 w-64 shrink-0 flex-col border-r border-(--line) bg-(--page) @3xl:static @3xl:flex',
          list ? 'flex shadow-xl' : 'hidden'
        )}
      >
        <div className='p-3'>
          <Button
            className='h-9 w-full'
            onClick={() => {
              setList(false);
              setDraftModels(room?.models ?? null);
              go('/chat');
            }}
          >
            <Plus size={15} /> New chat
          </Button>
        </div>
        <ul className='min-h-0 flex-1 overflow-y-auto px-2 pb-3'>
          {rooms.map((r) => (
            <li
              key={r.id}
              className={cn(
                'group flex items-center rounded-md hover:bg-(--hover)',
                r.id === roomId && 'bg-(--chosen)'
              )}
            >
              <button
                type='button'
                onClick={() => {
                  setList(false);
                  go(`/chat?room=${r.id}`);
                }}
                className={cn(focus, 'min-w-0 flex-1 truncate rounded-md px-3 py-2 text-left')}
              >
                {r.title}
              </button>
              <button
                type='button'
                aria-label={`Delete ${r.title}`}
                onClick={() => {
                  for (const m of r.messages) writing.get(m.id)?.abort();
                  openrouter.set((s) => void delete s.rooms[r.id]);
                  toast('Chat deleted');
                  if (r.id === roomId) go('/chat', { replace: true });
                }}
                className={cn(
                  focus,
                  'mr-1 rounded p-1.5 text-(--muted) hover:text-(--red) @3xl:opacity-0 @3xl:group-hover:opacity-100 @3xl:focus:opacity-100'
                )}
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
          {!rooms.length && <li className='px-3 py-4 text-(--muted)'>No chats yet</li>}
        </ul>
      </aside>
      {list && (
        <button
          type='button'
          aria-label='Close list'
          className='absolute inset-0 bg-black/30 @3xl:hidden'
          onClick={() => setList(false)}
        />
      )}
      <section className='flex min-w-0 flex-1 flex-col'>
        <div className='flex shrink-0 items-center gap-2 overflow-x-auto border-b border-(--line) px-3 py-2'>
          <button
            type='button'
            aria-label='Chats'
            onClick={() => setList(true)}
            className={cn(focus, 'rounded-md p-1.5 @3xl:hidden')}
          >
            <PanelLeft size={18} />
          </button>
          {chosen.map((id) => {
            const model = models.find((m) => m.id === id);
            return (
              <span
                key={id}
                className='flex h-8 shrink-0 items-center gap-2 rounded-md border border-(--line) bg-(--card) pr-1.5 pl-2'
              >
                <MakerLogo author={id.split('/')[0]} name={model?.vendor ?? id} size={18} />
                <button
                  type='button'
                  className={cn(focus, 'max-w-44 truncate rounded')}
                  onClick={() => go(`/${id}`)}
                >
                  {model?.name ?? id}
                </button>
                {chosen.length > 1 && (
                  <button
                    type='button'
                    aria-label={`Remove ${model?.name ?? id}`}
                    onClick={() => setModels(chosen.filter((c) => c !== id))}
                    className={cn(focus, 'rounded p-0.5 text-(--muted)')}
                  >
                    <X size={14} />
                  </button>
                )}
              </span>
            );
          })}
          <Button disabled={chosen.length >= 4} onClick={() => setPicking(true)}>
            <Plus size={15} /> Add model
          </Button>
          <button
            type='button'
            aria-label='System prompt'
            title='System prompt'
            onClick={() => setTuning(true)}
            className={cn(focus, 'ml-auto rounded-md p-1.5 text-(--soft) hover:bg-(--hover)')}
          >
            <Settings2 size={17} />
          </button>
        </div>
        <div ref={scroller} className='min-h-0 flex-1 overflow-y-auto'>
          <div className={cn('mx-auto grid gap-8 px-4 py-6', chosen.length > 1 ? 'max-w-6xl' : 'max-w-3xl')}>
            {questions.map((question) => {
              const answers = room!.messages.filter((m) => m.to === question.id);
              return (
                <div key={question.id} className='grid gap-5'>
                  <p className='ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-(--chosen) px-4 py-2.5 text-[15px] leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]'>
                    {question.text}
                  </p>
                  <div className={cn('grid gap-6', answers.length > 1 && '@4xl:grid-cols-2')}>
                    {answers.map((m) => (
                      <Answer
                        key={m.id}
                        message={m}
                        model={models.find((x) => x.id === m.modelId)}
                        onRetry={() => {
                          openrouter.set((s) => {
                            const target = s.rooms[room!.id];
                            target.messages = target.messages.filter((x) => x.id !== m.id);
                          });
                          run(room!.id, question, [m.modelId!]);
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
            {!questions.length && (
              <div className='pt-[12cqh] text-center'>
                <Bot size={34} strokeWidth={1.4} className='mx-auto text-(--violet)' />
                <h1 className='mt-4 font-(family-name:--head) text-2xl font-bold'>
                  Ask one model, or up to four at once
                </h1>
                <p className='mx-auto mt-2 max-w-md text-(--soft)'>
                  The answers are simulated. They cost credits at the real price of each model.
                </p>
              </div>
            )}
          </div>
        </div>
        <div className='mx-auto w-full max-w-3xl shrink-0 px-3 pb-3'>
          {needsCredits && (
            <p className='mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--line) bg-(--amber-soft) px-3 py-2 text-(--amber-ink)'>
              You have no credits left. Free models still answer.
              <Button onClick={() => go('/settings/credits')}>Add credits</Button>
            </p>
          )}
          <form
            className='flex items-end gap-2 rounded-xl border border-(--edge) bg-(--card) p-2 focus-within:border-(--violet)'
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <textarea
              value={text}
              rows={1}
              aria-label='Message'
              placeholder='Start a message...'
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send();
                }
              }}
              className='field-sizing-content max-h-48 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-base leading-6 outline-none placeholder:text-(--muted) @md:text-[15px]'
            />
            {active.length ? (
              <button
                type='button'
                aria-label='Stop'
                onClick={() => active.forEach((m) => writing.get(m.id)?.abort())}
                className={cn(
                  focus,
                  'grid size-9 shrink-0 place-items-center rounded-lg bg-(--ink) text-(--page)'
                )}
              >
                <Square size={14} fill='currentColor' />
              </button>
            ) : (
              <button
                type='submit'
                aria-label='Send'
                disabled={!text.trim() || !models.length}
                className={cn(
                  focus,
                  'grid size-9 shrink-0 place-items-center rounded-lg bg-(--primary) text-(--primary-ink) disabled:opacity-40'
                )}
              >
                <ArrowUp size={18} />
              </button>
            )}
          </form>
        </div>
      </section>
      {picking && (
        <ModelPicker
          models={models}
          chosen={chosen}
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setModels([...chosen, id]);
            setPicking(false);
          }}
        />
      )}
      {tuning && (
        <Modal title='System prompt' onClose={() => setTuning(false)} closeLabel='Done'>
          <Field label='Instructions for every model in this chat'>
            {(id) => (
              <textarea
                id={id}
                rows={6}
                maxLength={8000}
                value={room?.system ?? system}
                onChange={(e) => {
                  const next = e.target.value;
                  if (room) openrouter.set((s) => void (s.rooms[room.id].system = next));
                  else setSystem(next);
                }}
                className='w-full resize-y rounded-md border border-(--line) bg-(--card) p-3 text-base outline-none focus:border-(--violet) @md:text-sm'
              />
            )}
          </Field>
        </Modal>
      )}
    </div>
  );
}
