import { BrainError, usage } from '@/brain';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import {
  attach,
  connectMissing,
  connectorOf,
  detach,
  needsOf,
  setAuto,
  wiring,
  wiringOf
} from '@/world/connect';
import { timeAgo } from '@/ui/format';
import { currentAccount } from '@/world/accounts';
import { putBackDomain } from '../point';
import { web } from '../state';
import { actionNamed } from './actions';
import { autoOf, codeWords, situation } from './facts';
import { ownDomains } from './look';
import { outcomeWords, testSite } from './outcome';
import {
  buildPreview,
  chatForProject,
  ensureProject,
  filesOf,
  followRepo,
  lookAt,
  projectOf,
  restoreVersion,
  saveVersion,
  siteOfChat
} from './project';
import { emptyPromises } from './promises';
import { chatOf, codeOf, patchChat, patchMessage, v0 } from './state';
import { step } from './steps';
import { complete, write } from './writing';
import type { Sight } from '@/brain';
import type { Id } from '@/contracts/common';
import { FINISH } from './actions/types';
import type { Done } from './actions/types';
import type { Chat, Message, Offer, Outcome, Trouble } from './state';
import type { Run } from './steps';
import type { Doing, Turn, Written } from './writing';

/**
 * One wish of the person from the first word to the end: v0 writes and does things, sees what came of it, and goes on
 * until it works or it can say what is in the way.
 */

const ROUNDS = 10;
interface Running {
  abort: AbortController;
  run: Run & { chatId: Id };
  /** Says at once that it was stopped, whatever is still being put away. */
  halt(): void;
}
const running = new Map<Id, Running>();
/** Work that was stopped and still brings the files into order. What comes next waits for it. */
const tidying = new Map<Id, Promise<void>>();
export const isWorking = (chatId: Id): boolean => running.has(chatId);

export function newChat(title = 'New chat'): Chat | null {
  const account = currentAccount('vercel');
  if (!account) return null;
  const now = clock.now();
  const chat: Chat = {
    id: newId('chat'),
    accountId: account.id,
    title,
    createdAt: now,
    at: now,
    messages: [],
    versions: [],
    kits: [],
    auto: wiring.get().auto
  };
  v0.set((s) => void (s.chats[chat.id] = chat));
  return chat;
}

/* -------------------------------------------------------- connecting ---------------------------------------------- */

/**
 * Connects everything the code needs, and opens the accounts that are missing. Stops the moment the switch is turned off.
 * Resolves with what happened, one line each.
 */
export async function connectAll(chatId: Id, run?: Run): Promise<string[]> {
  const said: string[] = [];
  const site = await siteOfChat(chatId);
  if (!site) return said;
  if (run)
    for (const { service, met } of needsOf(site)) {
      const connector = connectorOf(service);
      if (met || !connector?.open.make || connector.account(site) || !autoOf(chatId)) continue;
      const tick = step(run, 'connect', `Opening an account at ${connector.name}`);
      try {
        await connector.open.make(site);
        tick.done(`Opened an account at ${connector.name}`);
      } catch (error) {
        const why = error instanceof Error ? error.message : 'It did not answer.';
        tick.fail(`${connector.name}: ${why}`);
        said.push(`${connector.name}: no account, ${why}`);
      }
    }
  await connectMissing(site, ({ id, name }) => {
    const tick = run && step(run, 'connect', `Connecting ${name}`);
    return (made, error) => {
      if (made) {
        tick?.done(`Connected ${name}: ${made.account}`, {
          do: 'service',
          projectId: site.projectId,
          service: id
        });
        said.push(`${name}: connected and tested, ${made.detail}. ${made.limit ?? ''}`.trim());
      } else {
        tick?.fail(`${name}: ${error}`);
        said.push(`${name}: NOT connected: ${error}`);
      }
    };
  });
  return said;
}

/** After an account was connected or a value typed: the preview gets it, and the published site too. */
export async function refresh(chatId: Id): Promise<void> {
  await buildPreview(chatId);
  if (projectOf(chatId)?.productionId) await publish(chatId);
}

const publishing = new Set<Id>();
/** The Publish button: the same as v0 does it, without asking Claude. Resolves with what went wrong. */
export async function publish(chatId: Id, message?: string): Promise<string | null> {
  const project = projectOf(chatId);
  if (!project || publishing.has(chatId)) return null;
  publishing.add(chatId);
  try {
    await followRepo(chatId);
    if (autoOf(chatId)) await connectAll(chatId);
    const done = await actionNamed('publish')!.run(message ? { message } : {}, {
      chatId,
      project,
      asked: '',
      confirmed: true,
      signal: new AbortController().signal,
      tell: () => undefined
    });
    return done.ok ? null : done.say;
  } catch (error) {
    return error instanceof Error ? error.message : 'It could not be published.';
  } finally {
    publishing.delete(chatId);
  }
}

/* ---------------------------------------------------------- doing ------------------------------------------------- */

/** Takes the button away wherever it stands: a newer answer has it, or Stripe has approved the account. */
const closeFinish = (chatId: Id): void =>
  patchChat(chatId, (c) => {
    for (const { offers } of c.messages)
      for (const one of offers ?? []) if (one.state === 'open' && one.label === FINISH) one.state = 'gone';
  });

const offer = (run: Run, one: Omit<Offer, 'id' | 'state'>): void => {
  if (one.label === FINISH) closeFinish(run.chatId);
  patchMessage(run.chatId, run.messageId, (m) => {
    const list = (m.offers ??= []);
    if (list.some((o) => o.state !== 'gone' && o.action === one.action && o.label === one.label)) return;
    list.push({ ...one, id: newId('offer'), state: 'open' });
  });
};

interface Acted {
  said: string;
  ok: boolean;
  changed?: boolean;
  /** The person decides about this one. */
  waits?: boolean;
  moved?: boolean;
}

async function act(run: Run & { chatId: Id }, { action, args }: Doing, confirmed = false): Promise<Acted> {
  const known = actionNamed(action);
  if (!known) return { ok: false, said: `${action}: there is no such action.` };
  let project = projectOf(run.chatId);
  if (!project && !known.free) {
    // Nobody has to say which project: the domain names it, or there is only one.
    const all = Object.values(web.get().projects);
    const meant =
      all.find(
        ({ domains }) => args.domain && domains.some(({ name }) => name === args.domain.toLowerCase())
      ) ?? (all.length === 1 ? all[0] : undefined);
    if (!meant) return { ok: false, said: `${action}: no project is open. Use work-on first.` };
    if (moveTo(run, meant.id).busy)
      return {
        ok: false,
        said: `${action}: v0 is already working on ${meant.name} in its own conversation.`
      };
    project = projectOf(run.chatId);
  }
  const context = {
    chatId: run.chatId,
    project,
    asked: run.asked,
    confirmed,
    signal: run.signal,
    tell: (label: string): void => tick.tell(label)
  };
  if (known.kind === 'do' && !confirmed && !autoOf(run.chatId)) {
    const label = known.button?.(args, context) ?? known.begin(args, context);
    offer(run, { action, args, label });
    return {
      ok: true,
      waits: true,
      said: `${action}: the person sees a button "${label}". It runs when they tap it.`
    };
  }
  const tick = step(run, known.icon, known.begin(args, context));
  let done: Done;
  try {
    done = await known.run(args, context);
  } catch (error) {
    if (error instanceof BrainError) throw error;
    const why = error instanceof Error ? error.message : 'Something went wrong.';
    tick.fail(why);
    return { ok: false, said: `${action}: ${why}` };
  }
  if (done.offer) {
    tick.drop();
    offer(run, { action, ...done.offer, args: { ...args, ...done.offer.args } });
    return { ok: false, waits: true, said: `${action}: ${done.say}` };
  }
  const before = chatOf(run.chatId)?.messages.find(({ id }) => id === run.messageId)?.steps;
  if (done.quiet) tick.drop();
  else if (done.ok) tick.done(done.label, done.undo);
  // The same obstacle once more is no news.
  else if (done.label && !done.undo && before?.some((s) => s.state === 'fail' && s.label === done.label))
    tick.drop();
  else {
    tick.fail(done.label);
    if (done.undo) patchMessage(run.chatId, run.messageId, (m) => void (m.steps!.at(-1)!.undo = done.undo));
  }
  if (done.open) offer(run, { action: 'open', args: { url: done.open.url }, label: done.open.label });
  const moved = done.movedTo ? moveTo(run, done.movedTo) : undefined;
  return {
    ok: done.ok && !moved?.busy,
    said: moved?.busy
      ? `${action}: v0 is already working on this project in its own conversation.`
      : `${action}: ${done.say}`,
    changed: done.changed,
    moved: !!moved && !moved.busy
  };
}

/** The conversation turns out to be about a project: it goes on in the one conversation of that project. */
function moveTo(run: Run & { chatId: Id }, projectId: Id): { busy?: true } {
  const from = run.chatId;
  const chat = chatOf(from);
  if (!chat || chat.projectId === projectId) return {};
  const existing = Object.values(v0.get().chats).find((one) => one.projectId === projectId);
  if (existing && running.has(existing.id)) return { busy: true };
  const project = web.get().projects[projectId];
  if (!existing) {
    patchChat(from, (c) => {
      c.projectId = projectId;
      c.title = project.name;
      c.foreign = true;
    });
    if (chat.auto === false) setAuto(projectId, false);
    return {};
  }
  v0.set((s) => {
    const target = s.chats[existing.id];
    target.messages.push(...s.chats[from].messages);
    target.at = clock.now();
    s.chats[from].messages = [];
    s.chats[from].movedTo = existing.id;
  });
  const mine = running.get(from);
  running.delete(from);
  if (mine) running.set(existing.id, mine);
  run.chatId = existing.id;
  return {};
}

/* --------------------------------------------------------- the answer --------------------------------------------- */

const PROBLEMS: Partial<Record<string, { kind: Trouble; text: string }>> = {
  no_key: {
    kind: 'no_key',
    text: 'v0 needs your Claude key to think. Add it in Settings, then send this again.'
  },
  bad_key: {
    kind: 'no_key',
    text: 'Your Claude key was not accepted. Check it in Settings, then try again.'
  },
  no_credit: { kind: 'no_key', text: 'Your Claude account has no credit left. Top it up, then try again.' },
  budget: {
    kind: 'budget',
    text: 'Today’s budget for Claude is used up. Raise it in Settings or go on tomorrow.'
  },
  rate_limited: { kind: 'other', text: 'Too many requests right now. Wait a minute and try again.' },
  network: { kind: 'network', text: 'v0 cannot be reached. Check your connection and try again.' },
  refused: { kind: 'refused', text: 'v0 can’t help with this request. Try asking for something else.' },
  aborted: { kind: 'stopped', text: 'Stopped. What was finished is saved.' },
  bad_output: { kind: 'other', text: 'The answer broke off. Try again.' }
};
const troubleOf = (error: unknown): { kind: Trouble; text: string } =>
  (error instanceof BrainError && PROBLEMS[error.problem]) || {
    kind: 'other',
    text: error instanceof Error ? error.message : 'Something went wrong. Try again.'
  };

const spent = (): number => usage.get().totalUsd;

/** What really ran for an earlier answer. */
function factsOf({ at, steps, trouble, offers, outcome }: Message): string {
  const done = (steps ?? [])
    .filter(({ state, kind }) => state === 'done' && kind !== 'think' && kind !== 'file')
    .map(({ label }) => label);
  const undone = (steps ?? []).filter((step) => step.undone).map(({ label }) => label);
  const wrote = (steps ?? []).filter(({ state, kind }) => state === 'done' && kind === 'file').length;
  const open = (offers ?? []).filter(({ state }) => state === 'open').map(({ label }) => label);
  return [
    done.length || wrote
      ? `What ran for your last answer: ${[wrote && `${wrote} files written`, ...done].filter(Boolean).join('; ')}.`
      : 'For your last answer nothing ran: no file was written, nothing was published or changed.',
    trouble && `It was not finished: ${trouble.text}`,
    open.length && `Buttons the person did not tap: ${open.join('; ')}.`,
    // What was tested then is no longer how it is.
    undone.length
      ? `Afterwards the person tapped "Undo". So this no longer holds, everything is again as it was before it: ${undone.join('; ')}. What your last answer says about it is out of date.`
      : outcome && outcomeWords(outcome, `Tested ${timeAgo(at, { style: 'long' })}, not since,`)
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 2000);
}

/**
 * The conversation so far. What ran stands with the words of the person, as a fact of the app: Claude copies whatever
 * its own earlier answers look like.
 */
function talkSoFar(messages: Message[]): { turns: Turn[]; facts: string } {
  const turns: Turn[] = [];
  let facts = '';
  for (const message of messages) {
    if (message.by === 'you') {
      turns.push({
        role: 'user',
        content: [facts && `<what-happened>\n${facts}\n</what-happened>`, message.text]
          .filter(Boolean)
          .join('\n\n')
      });
      facts = '';
    } else if (turns.length) {
      turns.push({ role: 'assistant', content: message.text.slice(0, 2500) || '…' });
      facts = factsOf(message);
    }
  }
  return { turns, facts };
}

export interface Extra {
  /** The page of Vercel this was written on. */
  where?: string;
  /** They tapped a button of an earlier answer instead of writing. */
  offers?: { action: string; args: Record<string, string> }[];
  /** The version they want back. Nothing to think about: it costs no answer of Claude. */
  back?: number;
}

export async function ask(
  chatId: Id,
  text: string,
  pictures: { name: string; path: string }[] = [],
  { where, offers, back }: Extra = {}
): Promise<void> {
  const chat = chatOf(chatId);
  if (!chat || running.has(chatId)) return;
  const abort = new AbortController();
  const now = clock.now();
  const started = performance.now();
  const usdBefore = spent();
  const mine: Message = { id: newId('msg'), at: now, by: 'v0', text: '', steps: [], state: 'working' };
  const last = chat.messages.at(-1);
  // Going on with something that was cut off: what they asked for then still counts.
  const before = last?.trouble ? (chat.messages.findLast(({ by }) => by === 'you')?.text ?? '') : '';
  const run: Run & { chatId: Id } = {
    chatId,
    messageId: mine.id,
    signal: abort.signal,
    asked: [before, text].filter(Boolean).join('\n')
  };
  const history = talkSoFar(chat.messages.slice(-8));
  patchChat(chatId, (c) => {
    c.at = now;
    if (!c.messages.length && !c.projectId) c.title = text.slice(0, 60);
    for (const message of c.messages)
      for (const one of message.offers ?? [])
        // What costs money stays on offer until they take it, and so does the way to real payments. Everything else
        // belongs to the last answer.
        if (one.state === 'open' && actionNamed(one.action)?.kind !== 'pay' && one.label !== FINISH)
          one.state = 'gone';
    c.messages.push(
      { id: newId('msg'), at: now, by: 'you', text, ...(pictures.length && { pictures }) },
      mine
    );
  });
  let over = false;
  const finish = (change: (message: Message) => void): void => {
    if (over) return;
    over = true;
    patchMessage(run.chatId, mine.id, (message) => {
      message.ms = performance.now() - started;
      message.usd = Math.max(0, spent() - usdBefore);
      for (const one of message.steps ?? []) if (one.state === 'run') one.state = 'fail';
      change(message);
    });
  };
  let tidy = (): void => undefined;
  const me: Running = {
    abort,
    run,
    halt() {
      abort.abort();
      finish((m) => {
        m.state = 'failed';
        m.trouble = PROBLEMS.aborted;
      });
      running.delete(run.chatId);
      tidying.set(run.chatId, new Promise<void>((done) => (tidy = done)));
    }
  };
  running.set(chatId, me);

  try {
    await tidying.get(chatId);
    if (abort.signal.aborted) throw new BrainError('aborted', 'Canceled');
    await followRepo(chatId);
    const idle = back
      ? await bringBack(run, back)
      : await work(run, text, history, await sightsOf(chatId, pictures), where, offers);
    const { broken } = chatOf(run.chatId) ?? {};
    finish((m) => {
      m.state = broken?.length && m.version ? 'failed' : 'done';
      if (m.state === 'failed')
        m.trouble = {
          kind: 'broken',
          text: `I could not repair this by myself: ${broken![0].slice(0, 300)}`
        };
      else if (idle) m.trouble = { kind: 'idle', text: 'Nothing was changed. This was only an answer.' };
    });
  } catch (error) {
    const { chatId: at } = run;
    // Said first, put in order afterwards: whoever pressed Stop or lost the connection does not wait for a build.
    finish((m) => {
      m.state = 'failed';
      m.trouble = troubleOf(error);
    });
    if (!chatOf(at)?.foreign && (await vfs.exists(codeOf(at), '/app/page.tsx'))) {
      ensureProject(at);
      await complete(at).catch(() => undefined);
      await buildPreview(at).catch(() => null);
    }
    if (!(error instanceof BrainError)) console.error('[v0]', error);
  } finally {
    if (running.get(run.chatId) === me) running.delete(run.chatId);
    tidying.delete(run.chatId);
    tidy();
  }
}

/** Tests what visitors get and puts the results below the answer. */
async function tryOut(run: Run & { chatId: Id }): Promise<Outcome | undefined> {
  const tick = step(run, 'look', 'Testing the site');
  const outcome = await testSite(run.chatId, tick.tell, run.signal);
  const bad = outcome?.items.filter(({ ok }) => !ok) ?? [];
  if (bad.length) tick.fail(`Tested the site: ${bad.map(({ name }) => name).join(', ')} not working yet`);
  else tick.done('Tested the site');
  if (outcome) patchMessage(run.chatId, run.messageId, (m) => void (m.outcome = outcome));
  return outcome;
}

/** An earlier version comes back, also for visitors: with the switch off that waits for a tap. */
async function bringBack(run: Run & { chatId: Id }, n: number): Promise<boolean> {
  const tick = step(run, 'build', `Bringing back version ${n}`);
  await restoreVersion(run.chatId, n);
  tick.done(`The code is version ${n} again`);
  if (!projectOf(run.chatId)?.productionId) return false;
  const { changed } = await act(run, {
    kind: 'do',
    action: 'publish',
    args: { message: `Back to version ${n}` }
  });
  if (changed) await tryOut(run);
  return false;
}

/** Pages worth a look after a change. */
const pagesOf = (chat: Chat, first: boolean): string[] => [
  '/',
  ...(first && chat.kits.includes('billing') ? ['/pricing'] : [])
];

/** The files are written: connects what they need, compiles them and looks at the pages. Resolves with what came of it. */
async function settle(
  run: Run,
  { missed }: Written,
  first: boolean,
  promised: boolean
): Promise<{ said: string[]; ok: boolean; promised?: boolean }> {
  const { chatId } = run;
  if (missed.length)
    return {
      ok: false,
      said: [
        `These edits were NOT applied, repeat them with lines that are really in the file:\n${missed.join('\n')}`
      ]
    };
  const said = await connectAll(chatId, run);
  const built = step(run, 'build', 'Checking the code');
  const failed = await buildPreview(chatId);
  if (failed) {
    built.fail('The code has a mistake');
    return {
      ok: false,
      said: [...said, `The code does NOT compile, repair it:\n${failed.join('\n').slice(0, 3000)}`]
    };
  }
  built.done('Checked the code');
  const chat = chatOf(chatId)!;
  // An imported project may need its own values to show anything. What visitors get is tested after publishing.
  const wrong = await lookAt(chatId, pagesOf(chat, first));
  if (wrong.length)
    return { ok: false, said: [...said, `The pages show problems, repair them:\n${wrong.join('\n')}`] };
  const empty = promised || chat.foreign ? [] : emptyPromises(await filesOf(chatId), chat.kits);
  if (empty.length)
    return {
      ok: false,
      promised: true,
      said: [
        ...said,
        `The pages promise what the site cannot do. Build it, or say only what is true:\n${empty.join('\n')}`
      ]
    };
  return {
    ok: true,
    said: [...said, 'The files are written, the code compiles and the pages look right in the preview.']
  };
}

/** Resolves with whether nothing at all was done although the answer sounded like work. */
async function work(
  run: Run & { chatId: Id },
  text: string,
  { turns: earlier, facts }: ReturnType<typeof talkSoFar>,
  pictures: Sight[],
  where: string | undefined,
  offers: Extra['offers']
): Promise<boolean> {
  const { signal } = run;
  const turns = [...earlier];
  const failures = new Map<string, number>();
  let version: number | undefined;
  let changed = false;
  let outcome: Outcome | undefined;
  let connected = false;
  let promised = false;
  /** Something was written, done or proposed for this request. */
  let ran = false;
  const reminded: string[] = [];
  const texts = { gone: new Set<string>(), added: new Set<string>() };

  /** What speaks against stopping here, as facts. Nothing when the work is really at its end. */
  const unfinished = ({ end, words }: Written): [kind: string, text: string] | undefined => {
    const chat = chatOf(run.chatId)!;
    const project = projectOf(run.chatId);
    const auto = autoOf(run.chatId);
    if (!ran && (end === undefined || end === 'done') && reminded.filter((k) => k === 'idle').length < 2)
      return [
        'idle',
        `NOTHING HAPPENED. Your answer had no tag for a file or an action, so nothing was written, published, moved or connected, and the person did not get to see your words. ${
          auto
            ? 'The switch is ON: their message is your go-ahead, you never need another yes. Do the work now, with tags, in this answer.'
            : 'The switch is OFF: write the files now, and give the action as a tag, it becomes their button.'
        } Only if their message really was just a question, answer it and end with <end why="answer"/>. If one thing nobody but they can decide keeps you from starting, ask exactly that and end with <end why="ask"/>.`
      ];
    if (!auto) return undefined;
    if (changed && !chat.broken?.length && chat.published !== chat.current && !reminded.includes('offline'))
      return [
        'offline',
        'What you wrote is NOT online: visitors still see what was there before. Publish it now, unless the person wanted to see it first; then say plainly that it is not online yet.'
      ];
    const bad = outcome?.items.filter(({ ok }) => !ok) ?? [];
    if (bad.length && end !== 'ask' && !reminded.includes('broken'))
      return [
        'broken',
        `This still does not work: ${bad.map(({ name, text: why }) => `${name}: ${why}`).join(' ; ')}. Repair it, or say in plain words what is in the way.`
      ];
    const asked = text.toLowerCase();
    const missing = ownDomains().find(
      ({ name }) => asked.includes(name) && !project?.domains.some((d) => d.name === name)
    );
    if (
      ran &&
      project &&
      missing &&
      !words.toLowerCase().includes(missing.name) &&
      !reminded.includes('domain')
    )
      return [
        'domain',
        `They named ${missing.name} in their message, and it is not on this project. Connect it if that is what they asked for.`
      ];
    return undefined;
  };

  /** Carries out what was decided and says what came of it. */
  const doAll = async (todo: Doing[], confirmed = false): Promise<{ said: string[]; waits: boolean }> => {
    const said: string[] = [];
    let waits = !!todo.length;
    let online = false;
    const unbought = new Set<string>();
    for (const one of todo) {
      if (signal.aborted) throw new BrainError('aborted', 'Canceled');
      const key = JSON.stringify([one.action, one.args]);
      if ((failures.get(key) ?? 0) > 1) {
        waits = false;
        said.push(
          `${one.action}: this failed twice already in the same way. Try something else, or say what is in the way.`
        );
        continue;
      }
      const { domain } = one.args;
      if (one.action === 'connect-domain' && domain && unbought.has(domain)) {
        said.push(`connect-domain: not tried, ${domain} was not bought.`);
        continue;
      }
      // The site goes online with everything it needs, also when the switch was only turned on after it was written.
      if (one.action === 'publish' && !connected && autoOf(run.chatId) && projectOf(run.chatId)) {
        connected = true;
        said.push(...(await connectAll(run.chatId, run)));
      }
      const result = await act(run, one, confirmed);
      said.push(result.said);
      if (one.action === 'buy-domain' && domain && !result.ok) unbought.add(domain);
      waits &&= !!result.waits;
      if (!result.ok && !result.waits) failures.set(key, (failures.get(key) ?? 0) + 1);
      if (result.changed) online = true;
      if (result.moved) {
        await followRepo(run.chatId);
        version = undefined;
        said.push(await situation(run.chatId, text, where), await codeWords(run.chatId, text));
      }
    }
    if (online) {
      outcome = await tryOut(run);
      if (outcome) said.push(outcomeWords(outcome));
      // A shop that works in test mode earns nothing: the application goes out once, without being asked for.
      const { stripe } = wiringOf(projectOf(run.chatId)?.id ?? '').attached;
      const sells = outcome?.items.some(({ what, ok }) => what === 'payments' && ok);
      if (sells && stripe?.limit && autoOf(run.chatId)) {
        if (!chatOf(run.chatId)?.applied) {
          patchChat(run.chatId, (c) => void (c.applied = true));
          said.push((await act(run, { kind: 'do', action: 'activate-payments', args: {} })).said);
        } else {
          // What only they can give may be there by now. Otherwise the way to it stays in reach, without another word.
          const site = await siteOfChat(run.chatId);
          const open = site && (await connectorOf('stripe')?.activate?.(site))?.open;
          if (open) offer(run, { action: 'open', args: { url: open }, label: FINISH });
        }
      }
    }
    return { said, waits };
  };

  const taken = offers?.length
    ? await doAll(
        offers.map(({ action, args }) => ({ kind: 'do' as const, action, args })),
        true
      )
    : undefined;
  if (taken) ran = true;
  let prompt = [
    facts && `<what-happened>\n${facts}\n</what-happened>`,
    await situation(run.chatId, text, where),
    await codeWords(run.chatId, text),
    `The person writes:\n${text}`,
    taken &&
      `They tapped the button for it, and it ran:\n${taken.said.join('\n')}\nGo on with what they wanted.`
  ]
    .filter(Boolean)
    .join('\n\n');

  for (let round = 1; ; round++) {
    const first = !chatOf(run.chatId)!.versions.length && !chatOf(run.chatId)!.foreign;
    if (first === false && chatOf(run.chatId)!.foreign && !chatOf(run.chatId)!.versions.length)
      await saveVersion(run.chatId, 'As it was before v0').catch(() => undefined);
    const answer = await write(
      run,
      { prompt, history: turns, ...(round === 1 && pictures.length && { pictures }) },
      round === 1 ? 'Thinking' : 'Deciding what comes next'
    );
    turns.push({ role: 'user', content: prompt }, { role: 'assistant', content: answer.raw });
    const wrote = answer.paths.length > 0 || answer.missed.length > 0 || answer.more;
    if (wrote || answer.todo.length) ran = true;
    else if (round < ROUNDS) {
      const left = unfinished(answer);
      if (left) {
        reminded.push(left[0]);
        prompt = `${left[1]}\n\nThe switch is ${autoOf(run.chatId) ? 'ON' : 'OFF'}.`;
        continue;
      }
    }
    if (answer.words) patchMessage(run.chatId, run.messageId, (m) => void (m.text = answer.words));
    const idle = !ran && answer.end !== 'answer' && answer.end !== 'ask';
    if (round > ROUNDS) return idle;

    const said: string[] = [];
    let good = true;
    if (wrote) {
      ensureProject(run.chatId);
      await complete(run.chatId);
      connected = true;
      const result = await settle(run, answer, first, promised);
      promised ||= !!result.promised;
      if (!first) {
        for (const one of answer.texts.gone) if (!texts.added.delete(one)) texts.gone.add(one);
        for (const one of answer.texts.added) if (!texts.gone.delete(one)) texts.added.add(one);
      }
      good = result.ok;
      said.push(...result.said);
      const chat = chatOf(run.chatId)!;
      if (answer.paths.length || answer.more) {
        version = await saveVersion(run.chatId, text.replace(/\s+/g, ' ').slice(0, 80), version);
        changed = true;
      }
      const needs = !!(await siteOfChat(run.chatId))?.names.length;
      patchMessage(run.chatId, run.messageId, (m) => {
        m.version = version;
        if (chat.kits.length || needs) m.connect = true;
      });
    }
    let waits = false;
    if (good) {
      const result = await doAll(answer.todo);
      said.push(...result.said);
      waits = result.waits;
    } else if (answer.todo.length)
      said.push(
        `Not done yet, because the code comes first: ${answer.todo.map(({ action }) => action).join(', ')}.`
      );

    if (!said.length) {
      // Written, but nobody outside sees it yet: with the switch off that is the person's tap.
      const chat = chatOf(run.chatId)!;
      if (changed && !autoOf(run.chatId) && chat.published !== chat.current && !chat.broken)
        offer(run, { action: 'publish', args: {}, label: 'Publish' });
      return idle;
    }
    // Everything left is the person's decision, and they were told so in the same answer.
    if (waits && !wrote && answer.words) return false;
    const cut = (list: Set<string>): string =>
      [...list]
        .slice(0, 12)
        .map((one) => `"${one.slice(0, 160)}"`)
        .join(' ');
    prompt = [
      `RESULTS\n${said.join('\n\n')}`,
      wrote &&
        !!texts.gone.size &&
        `Sentences your changes took off the pages: ${cut(texts.gone)}\nSentences that are new there: ${cut(texts.added)}\nPut back what nobody asked you to change, or name it in your last answer.`,
      `The switch is ${autoOf(run.chatId) ? 'ON' : 'OFF'}.`,
      round === ROUNDS
        ? 'That was the last step for now. Say in one to three sentences where it stands and what is still in the way, and end with <end why="done"/>.'
        : 'Go on if something is missing for what the person asked. If it is all there, write the last answer: one to three short sentences and <end why="done"/>. If only they can decide something, <end why="ask"/>.'
    ]
      .filter(Boolean)
      .join('\n\n');
  }
}

export const stop = (chatId: Id): void => running.get(chatId)?.halt();

/* ---------------------------------------------------------- buttons ----------------------------------------------- */

/** One tap on something v0 proposed. */
export function take(chatId: Id, messageId: Id, offerId: Id): Promise<void> {
  const one = chatOf(chatId)
    ?.messages.find(({ id }) => id === messageId)
    ?.offers?.find(({ id }) => id === offerId);
  if (!one || one.state !== 'open' || running.has(chatId)) return Promise.resolve();
  patchMessage(chatId, messageId, (m) => void (m.offers!.find(({ id }) => id === offerId)!.state = 'done'));
  return ask(chatId, one.label, [], { offers: [{ action: one.action, args: one.args }] });
}

/** One tap on "Go back to this version". */
export const goBack = (chatId: Id, n: number): Promise<void> =>
  ask(chatId, `Go back to version ${n}.`, [], { back: n });

/** The switch. On: what was only proposed so far is done now, except what costs money. */
export function setDoAll(chatId: Id, on: boolean): void {
  const chat = chatOf(chatId);
  if (!chat) return;
  const project = projectOf(chatId);
  if (project) setAuto(project.id, on);
  else patchChat(chatId, (c) => void (c.auto = on));
  if (!on || running.has(chatId)) return;
  void catchUp(chatId);
}

/** The switch was turned on: what waited for a tap runs now, and the site gets the accounts it needs. */
async function catchUp(chatId: Id): Promise<void> {
  const chat = chatOf(chatId)!;
  const newest = chat.messages.at(-1);
  const open = (newest?.offers ?? []).filter(
    ({ state, action }) => state === 'open' && actionNamed(action)?.kind === 'do'
  );
  const site = await siteOfChat(chatId);
  const missing = !!site && needsOf(site).some(({ met, service }) => !met && !!connectorOf(service));
  if (running.has(chatId) || !autoOf(chatId)) return;
  // Nobody has said anything here yet: a setting, not an order.
  if (!chat.messages.length || (!open.length && !missing)) {
    if (projectOf(chatId) && (await connectAll(chatId)).length) await refresh(chatId);
    return;
  }
  const todo = open.map(({ action, args }) => ({ action, args }));
  if (missing && !chat.broken?.length && !todo.some(({ action }) => action === 'publish'))
    todo.unshift({ action: 'publish', args: {} });
  if (open.length)
    patchMessage(chatId, newest!.id, (m) => {
      for (const one of m.offers ?? []) if (open.some(({ id }) => id === one.id)) one.state = 'done';
    });
  await ask(chatId, 'Do it all for me.', [], { offers: todo });
}

/** Takes one step back. */
export async function undo(chatId: Id, messageId: Id, stepId: Id): Promise<void> {
  const service = tryService('web');
  const one = chatOf(chatId)
    ?.messages.find(({ id }) => id === messageId)
    ?.steps?.find(({ id }) => id === stepId);
  const back = one?.undo;
  const project = back && web.get().projects[back.projectId];
  if (!service || !one || one.undone || !back || !project) return;
  switch (back.do) {
    case 'promote':
      service.promote(project.id, back.deploymentId);
      break;
    case 'domain':
      for (const name of back.names) service.removeDomain(project.id, name);
      break;
    case 'env': {
      const env = { ...project.env };
      if (back.value === undefined) delete env[back.name];
      else env[back.name] = back.value;
      service.updateProject(project.id, { env });
      break;
    }
    case 'project':
      service.updateProject(project.id, back.patch);
      break;
    case 'service': {
      const site = await siteOfChat(chatId);
      if (site) await detach(site, back.service);
      break;
    }
    case 'names':
      putBackDomain(back.before);
      break;
    case 'connect': {
      const site = await siteOfChat(chatId);
      if (site) await attach(site, back.service).catch(() => undefined);
    }
  }
  patchMessage(chatId, messageId, (m) => {
    const mine = m.steps?.find(({ id }) => id === stepId);
    if (mine) mine.undone = true;
    m.outcome = undefined;
  });
}

/** Stripe takes real payments from now on: the sites v0 looks after change from test to live by themselves. */
export async function goLive(): Promise<void> {
  for (const { id } of Object.values(v0.get().chats)) closeFinish(id);
  for (const { id, productionId } of Object.values(web.get().projects)) {
    const { auto, attached } = wiringOf(id);
    const chatId = auto && attached.stripe && !attached.stripe.byHand && productionId && chatForProject(id);
    if (!chatId || running.has(chatId) || chatOf(chatId)?.broken) continue;
    if ((await connectAll(chatId)).length) await publish(chatId, 'Real payments are on');
  }
}

/** Says something to v0 about a project, from wherever the person is. Resolves with the conversation. */
export function askAbout(projectId: Id | undefined, text: string, where?: string): Id | null {
  const chatId = projectId ? chatForProject(projectId) : (newChat()?.id ?? null);
  if (chatId) void ask(chatId, text, [], { where });
  return chatId;
}

/* ---------------------------------------------------------- pictures ---------------------------------------------- */

const attachments = (chatId: Id): string => `v0a_${chatId}`;
export async function keepPicture(
  chatId: Id,
  name: string,
  data: Uint8Array
): Promise<{ name: string; path: string }> {
  const path = `/${newId('pic')}`;
  await vfs.write(attachments(chatId), path, data);
  return { name, path };
}
export const readPicture = (chatId: Id, path: string): Promise<Uint8Array> =>
  vfs.read(attachments(chatId), path);

async function sightsOf(chatId: Id, pictures: { name: string; path: string }[]): Promise<Sight[]> {
  if (!pictures.length) return [];
  const { shrink } = await import('./sight');
  return Promise.all(
    pictures
      .slice(0, 4)
      .map(async ({ name, path }) => ({ label: name, ...(await shrink(await readPicture(chatId, path))) }))
  );
}

/** Work that a closed page interrupted. It says where it stopped, and one tap goes on. */
export function settleInterrupted(): void {
  for (const chat of Object.values(v0.get().chats)) {
    if (chat.movedTo && !chat.messages.length) {
      v0.set((s) => void delete s.chats[chat.id]);
      continue;
    }
    for (const message of chat.messages)
      if (message.state === 'working' && !running.has(chat.id)) {
        const last = message.steps?.findLast(({ state }) => state === 'done')?.label;
        patchMessage(chat.id, message.id, (m) => {
          m.state = 'failed';
          m.trouble = {
            kind: 'reload',
            text: `The page was closed while I was working.${last ? ` Last finished: ${last}.` : ''}`
          };
          for (const one of m.steps ?? []) if (one.state === 'run') one.state = 'fail';
        });
      }
  }
}
