import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { draw } from '@/world/pictures';
import { load } from '@/world/pictures/files';
import { isInternal } from '../inside/state';
import { isOnline } from '@/os/connection';
import { troubleAt } from '../status';
import { splitOrders, visible } from './parse';
import { contextOf, filesFor, systemOf } from './persona';
import { allowance, planOf } from './plans';
import { modelFor } from './products';
import { has, productOf } from './rules';
import { addMessage, branch, deskKey, deskOf, editDesk, live } from './store';
import type { Sight } from '@/brain';
import type { Id } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { Chat, ChatFile, Failure, Live, Message } from './store';
import type { ProductId } from './products';

const running = new Map<Id, { control: AbortController; since: number }>();
export const isBusy = (chatId: Id): boolean => running.has(chatId);

const setLive = (chatId: Id, patch: Partial<Live> | null): void =>
  live.set((s) => {
    if (!patch) delete s.byChat[chatId];
    else if (s.byChat[chatId]) Object.assign(s.byChat[chatId], patch);
  });

export interface Draft {
  text: string;
  files: ChatFile[];
  spoken?: boolean;
}

/** Opens a chat with its first message. The answer begins at once. */
export function startChat(
  product: ProductId,
  draft: Draft,
  options: { modelId?: string; projectId?: Id; temporary?: boolean } = {}
): Id {
  const key = deskKey(product);
  const id = newId('chat');
  const now = clock.now();
  editDesk(key, ({ chats }) => {
    chats[id] = {
      id,
      title: draft.text.trim().replace(/\s+/g, ' ').slice(0, 48) || draft.files[0]?.name || 'New chat',
      createdAt: now,
      updatedAt: now,
      messages: {},
      leaf: null,
      ...options
    };
  });
  say(product, id, draft);
  return id;
}

/** Adds a message to the branch on screen and has it answered. */
export function say(product: ProductId, chatId: Id, { text, files, spoken }: Draft): void {
  const key = deskKey(product);
  const chat = deskOf(key).chats[chatId];
  if (!chat || isBusy(chatId)) return;
  addMessage(key, chatId, {
    parentId: chat.leaf,
    role: 'user',
    text: text.trim(),
    files: files.length ? files : undefined,
    spoken
  });
  void answer(product, key, chatId);
}

/** A new version of an earlier message. The old one stays, with everything that followed it. */
export function edit(product: ProductId, chatId: Id, messageId: Id, text: string): void {
  const key = deskKey(product);
  const old = deskOf(key).chats[chatId]?.messages[messageId];
  if (!old || isBusy(chatId)) return;
  addMessage(key, chatId, { parentId: old.parentId, role: 'user', text: text.trim(), files: old.files });
  void answer(product, key, chatId);
}

/** Another try at an answer, with another model when one is given. */
export function again(product: ProductId, chatId: Id, messageId: Id, modelId?: string): void {
  const key = deskKey(product);
  const message = deskOf(key).chats[chatId]?.messages[messageId];
  if (!message || isBusy(chatId)) return;
  editDesk(key, ({ chats }) => {
    chats[chatId].leaf = message.role === 'assistant' ? message.parentId : message.id;
    if (modelId) chats[chatId].modelId = modelId;
    // A failure is no answer worth keeping as a version.
    if (message.failed && !message.text) delete chats[chatId].messages[messageId];
  });
  void answer(product, key, chatId);
}

export const stop = (chatId: Id): void => running.get(chatId)?.control.abort();
/** The second tap of a double tap on Send lands on Stop, which has taken its place by then, and does not mean it. */
export const stopByHand = (chatId: Id): void => {
  if (performance.now() - (running.get(chatId)?.since ?? 0) > 600) stop(chatId);
};

/** Goes on where the page was closed or reloaded before the answer was there. */
export function resume(product: ProductId, chatId: Id): void {
  const key = deskKey(product);
  const chat = deskOf(key).chats[chatId];
  if (chat && !isBusy(chatId) && branch(chat).at(-1)?.role === 'user') void answer(product, key, chatId);
}

const FAILURES: Partial<Record<BrainError['problem'], Failure>> = {
  no_key: 'no_key',
  bad_key: 'no_key',
  no_credit: 'budget',
  budget: 'budget',
  rate_limited: 'overloaded',
  refused: 'refused',
  aborted: 'stopped'
};

const TURNS = 24;
const ROOM = 40_000;
/** Earlier turns, newest first until the room is used up. The API wants them to alternate and to begin with the person. */
export function historyOf(messages: Message[]): { role: 'user' | 'assistant'; content: string }[] {
  const out: { role: 'user' | 'assistant'; content: string }[] = [];
  let room = ROOM;
  for (const message of messages.slice(-TURNS).reverse()) {
    const { role, text, files, picture } = message;
    const content =
      [
        files?.length ? filesFor(files) : '',
        text,
        picture && `[a picture you drew: ${oneLine(picture.alt ?? '')}]`
      ]
        .filter(Boolean)
        .join('\n') || '[nothing]';
    room -= content.length;
    if (room < 0 && out.length) break;
    if (out[0]?.role === role) out[0] = { role, content: `${content}\n\n${out[0].content}` };
    else out.unshift({ role, content });
  }
  while (out[0]?.role === 'assistant') out.shift();
  return out;
}

async function sightsOf(files: ChatFile[]): Promise<Sight[]> {
  const pictures = files.filter(({ mime }) => /^image\//.test(mime)).slice(0, 5);
  const loaded = await Promise.all(pictures.map(({ url, name }) => load({ kind: 'image', url, alt: name })));
  return loaded.flatMap((picture, i) =>
    picture ? [{ label: oneLine(pictures[i].name), ...picture.sight }] : []
  );
}

const costOf = (model: LabModel | undefined, chars: { read: number; written: number }): number =>
  model ? (chars.read / 4 / 1e6) * model.inputPerMUsd + (chars.written / 4 / 1e6) * model.outputPerMUsd : 0;

async function answer(product: ProductId, key: string, chatId: Id): Promise<void> {
  const control = new AbortController();
  running.set(chatId, { control, since: performance.now() });
  const { labId, statusPart, drawsPictures } = productOf(product);
  const desk = deskOf(key);
  const chat: Chat = desk.chats[chatId];
  const path = branch(chat);
  const asked = path.at(-1);
  const messageId = newId('msg');
  const startedAt = clock.now();
  const model = modelFor(
    product,
    chat.modelId ?? desk.prefs.modelId,
    planOf(product).reach,
    planOf(product).id
  );
  live.set((s) => {
    s.byChat[chatId] = { chatId, messageId, text: '', phase: 'thinking', since: startedAt };
  });
  let raw = '';
  let read = 0;
  let searched: Message['searched'];
  let thoughtMs: number | undefined;
  const finish = (message: Pick<Message, 'text' | 'failed' | 'picture'>, title?: string): void => {
    if (deskOf(key).chats[chatId]) {
      addMessage(key, chatId, {
        id: messageId,
        parentId: asked?.id ?? null,
        role: 'assistant',
        modelId: model?.id,
        thoughtMs,
        searched,
        ...message
      });
      editDesk(key, (state) => {
        if (title) state.chats[chatId].title = oneLine(title).slice(0, 80);
        state.used = [
          ...state.used.slice(-500),
          {
            at: clock.now(),
            usd: isInternal(model?.id)
              ? 0
              : costOf(model, { read, written: raw.length }) + (message.picture ? 0.04 : 0)
          }
        ];
      });
    }
    setLive(chatId, null);
  };
  try {
    // The staff try their own models without a plan, on machines customers do not reach.
    const internal = isInternal(model?.id);
    if (!isOnline()) return finish({ text: '', failed: 'network' });
    if (!internal && allowance(product).blocked) return finish({ text: '', failed: 'limit' });
    const trouble = internal ? undefined : troubleAt(labId, statusPart);
    if (trouble && chaos.chance(trouble.failing)) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return finish({ text: '', failed: 'overloaded' });
    }
    const project = chat.projectId ? desk.projects[chat.projectId] : undefined;
    const context = contextOf(product, desk, chat, model, project);
    const history = historyOf(path.slice(0, -1));
    const words = historyOf(path.slice(-1))[0]?.content ?? '';
    const request = {
      task: `ailabs.chat.${product}`,
      lane: 'live' as const,
      system: '',
      bareSystem: systemOf(product),
      effort: { instant: 'low', medium: 'low', high: 'medium' }[
        has(product, 'thinking') ? desk.prefs.thinking : 'instant'
      ] as 'low' | 'medium',
      maxTokens: 9000,
      signal: control.signal,
      pictures: await sightsOf(asked?.files ?? [])
    };
    const write = async (prompt: string, past = history): Promise<ReturnType<typeof splitOrders>> => {
      raw = '';
      read +=
        systemOf(product).length + prompt.length + past.reduce((sum, turn) => sum + turn.content.length, 0);
      const full = await brain.text({
        ...request,
        prompt,
        history: past,
        onDelta: (delta) => {
          if (!raw) thoughtMs ??= clock.now() - startedAt;
          raw += delta;
          const text = visible(raw);
          if (text) setLive(chatId, { text, phase: 'writing' });
        }
      });
      raw = full;
      return splitOrders(full);
    };
    let result = await write(`${context}\n\n${words}`);
    if (result.search && desk.prefs.webSearch && has(product, 'search')) {
      const query = result.search.slice(0, 160);
      const { title } = result;
      setLive(chatId, { phase: 'searching', query, text: '' });
      const hits = (await mirror.webSearch(query).catch(() => [])).slice(0, 8);
      searched = { query, sources: hits.map(({ title: name, url, site }) => ({ title: name, url, site })) };
      setLive(chatId, { phase: 'thinking', query });
      result = await write(
        `${context}\n\n<web_results query="${oneLine(query).replace(/"/g, "'")}">\n${
          hits.map((hit) => `${oneLine(hit.title)} · ${hit.url}\n${oneLine(hit.snippet)}`).join('\n\n') ||
          'Nothing was found.'
        }\n</web_results>\nThe search is done. Answer now, without another search.\n\n${words}`
      );
      result.title ??= title;
    }
    if (result.picture && drawsPictures) {
      setLive(chatId, { phase: 'drawing', text: result.text });
      const picture = await draw({
        brief: result.picture,
        care: 'quick',
        lane: 'live',
        task: `ailabs.picture.${product}`,
        signal: control.signal,
        from: (asked?.files ?? [])
          .filter(({ mime }) => /^image\//.test(mime))
          .slice(0, 2)
          .map(({ url, name }) => ({
            item: { kind: 'image' as const, url, alt: name },
            what: 'what the person uploaded'
          }))
      });
      if (control.signal.aborted) return finish({ text: result.text, failed: 'stopped' }, result.title);
      return finish(
        picture
          ? { text: result.text, picture: { ...picture, alt: picture.alt ?? result.picture.slice(0, 300) } }
          : { text: 'I could not draw this picture. Try describing it in another way.' },
        result.title
      );
    }
    finish(result.text.trim() ? { text: result.text.trim() } : { text: '', failed: 'network' }, result.title);
  } catch (error) {
    const failed = error instanceof BrainError ? (FAILURES[error.problem] ?? 'network') : 'network';
    const { text, title } = splitOrders(raw);
    finish({ text: visible(text).trim(), failed }, title);
    if (!(error instanceof BrainError)) throw error;
  } finally {
    running.delete(chatId);
    setLive(chatId, null);
  }
}
