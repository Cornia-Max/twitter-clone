import { BrainError, usage } from '@/brain';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { connectMissing, connectorOf, detach, needsOf, setAuto, wiring, wiringOf } from '@/world/connect';
import { currentAccount } from '@/world/accounts';
import { web } from '../state';
import { actionNamed } from './actions';
import { autoOf, codeWords, situation } from './facts';
import { outcomeWords, testSite } from './outcome';
import {
  buildPreview,
  chatForProject,
  ensureProject,
  followRepo,
  lookAt,
  projectOf,
  saveVersion,
  siteOfChat
} from './project';
import { chatOf, codeOf, patchChat, patchMessage, v0 } from './state';
import { step } from './steps';
import { complete, write } from './writing';
import type { Sight } from '@/brain';
import type { Id } from '@/contracts/common';
import type { Done } from './actions/types';
import type { Chat, Message, Offer, Outcome, Trouble } from './state';
import type { Run } from './steps';
import type { Doing, Turn, Written } from './writing';

/**
 * One wish of the person from the first word to the end: v0 writes and does things, sees what came of it, and goes on
 * until it works or it can say what is in the way.
 */

const ROUNDS = 10;
const running = new Map<Id, { abort: AbortController; run: Run & { chatId: Id } }>();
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
        await connector.open.make();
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
export async function publish(chatId: Id): Promise<string | null> {
  const project = projectOf(chatId);
  if (!project || publishing.has(chatId)) return null;
  publishing.add(chatId);
  try {
    await followRepo(chatId);
    const done = await actionNamed('publish')!.run(
      {},
      {
        chatId,
        project,
        asked: '',
        confirmed: true,
        signal: new AbortController().signal,
        tell: () => undefined
      }
    );
    return done.ok ? null : done.say;
  } catch (error) {
    return error instanceof Error ? error.message : 'It could not be published.';
  } finally {
    publishing.delete(chatId);
  }
}

/* ---------------------------------------------------------- doing ------------------------------------------------- */

const offer = (run: Run, one: Omit<Offer, 'id' | 'state'>): void =>
  patchMessage(run.chatId, run.messageId, (m) => {
    const list = (m.offers ??= []);
    if (list.some(({ action, label }) => action === one.action && label === one.label)) return;
    list.push({ ...one, id: newId('offer'), state: 'open' });
  });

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
    offer(run, { action, args, ...done.offer });
    return { ok: false, waits: true, said: `${action}: ${done.say}` };
  }
  if (done.ok) tick.done(done.label, done.undo);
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

/** An earlier answer as Claude gets to read it: what it said and what was really done. */
function saidBefore({ by, text, steps, trouble, offers, outcome }: Message): Turn {
  if (by === 'you') return { role: 'user', content: text };
  const done = (steps ?? [])
    .filter(({ state, kind }) => state === 'done' && kind !== 'think' && kind !== 'file')
    .map(({ label, undone }) => (undone ? `${label} (taken back by the person)` : label));
  const open = (offers ?? []).filter(({ state }) => state === 'open').map(({ label }) => label);
  return {
    role: 'assistant',
    content: [
      text,
      done.length && `[Done: ${done.join('; ')}]`,
      trouble && `[Not finished: ${trouble.text}]`,
      open.length && `[Buttons the person did not tap: ${open.join('; ')}]`,
      outcome && `[${outcomeWords(outcome)}]`
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 2500)
  };
}

export interface Extra {
  /** The page of Vercel this was written on. */
  where?: string;
  /** They tapped a button of an earlier answer instead of writing. */
  offers?: { action: string; args: Record<string, string> }[];
}

export async function ask(
  chatId: Id,
  text: string,
  pictures: { name: string; path: string }[] = [],
  { where, offers }: Extra = {}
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
  running.set(chatId, { abort, run });
  const history = chat.messages.slice(-8).map(saidBefore);
  patchChat(chatId, (c) => {
    c.at = now;
    if (!c.messages.length && !c.projectId) c.title = text.slice(0, 60);
    for (const message of c.messages)
      for (const one of message.offers ?? []) if (one.state === 'open') one.state = 'gone';
    c.messages.push(
      { id: newId('msg'), at: now, by: 'you', text, ...(pictures.length && { pictures }) },
      mine
    );
  });
  const finish = (change: (message: Message) => void): void =>
    patchMessage(run.chatId, mine.id, (message) => {
      message.ms = performance.now() - started;
      message.usd = Math.max(0, spent() - usdBefore);
      for (const one of message.steps ?? []) if (one.state === 'run') one.state = 'fail';
      change(message);
    });

  try {
    await followRepo(chatId);
    await work(run, text, history, await sightsOf(chatId, pictures), where, offers);
    const { broken } = chatOf(run.chatId) ?? {};
    finish((m) => {
      m.state = broken?.length && m.version ? 'failed' : 'done';
      if (m.state === 'failed')
        m.trouble = {
          kind: 'broken',
          text: `I could not repair this by myself: ${broken![0].slice(0, 300)}`
        };
    });
  } catch (error) {
    const { chatId: at } = run;
    if (!chatOf(at)?.foreign && (await vfs.exists(codeOf(at), '/app/page.tsx'))) {
      ensureProject(at);
      await complete(at).catch(() => undefined);
      await buildPreview(at).catch(() => null);
    }
    if (!(error instanceof BrainError)) console.error('[v0]', error);
    finish((m) => {
      m.state = 'failed';
      m.trouble = troubleOf(error);
    });
  } finally {
    running.delete(run.chatId);
  }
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
  first: boolean
): Promise<{ said: string[]; ok: boolean }> {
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
  return {
    ok: true,
    said: [...said, 'The files are written, the code compiles and the pages look right in the preview.']
  };
}

async function work(
  run: Run & { chatId: Id },
  text: string,
  history: Turn[],
  pictures: Sight[],
  where: string | undefined,
  offers: Extra['offers']
): Promise<void> {
  const { signal } = run;
  const turns = [...history];
  const failures = new Map<string, number>();
  let version: number | undefined;
  let changed = false;
  let outcome: Outcome | undefined;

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
      const tick = step(run, 'look', 'Testing the site');
      outcome = await testSite(run.chatId, tick.tell, signal);
      const bad = outcome?.items.filter(({ ok }) => !ok) ?? [];
      if (bad.length) tick.fail(`Tested the site: ${bad.map(({ name }) => name).join(', ')} not working yet`);
      else tick.done('Tested the site');
      if (outcome) {
        patchMessage(run.chatId, run.messageId, (m) => void (m.outcome = outcome));
        said.push(outcomeWords(outcome));
      }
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
          if (open) offer(run, { action: 'open', args: { url: open }, label: 'Finish at Stripe' });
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
  let prompt = [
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
    if (answer.words) patchMessage(run.chatId, run.messageId, (m) => void (m.text = answer.words));
    if (round > ROUNDS) return;

    const said: string[] = [];
    let good = true;
    const wrote = answer.paths.length > 0 || answer.missed.length > 0 || answer.more;
    if (wrote) {
      ensureProject(run.chatId);
      await complete(run.chatId);
      const result = await settle(run, answer, first);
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
      return;
    }
    // Everything left is the person's decision, and they were told so in the same answer.
    if (waits && !wrote && answer.words) return;
    prompt = [
      `RESULTS\n${said.join('\n\n')}`,
      `The switch is ${autoOf(run.chatId) ? 'ON' : 'OFF'}.`,
      round === ROUNDS
        ? 'That was the last step for now. Say in one to three sentences where it stands and what is still in the way. No tags.'
        : 'Go on if something is missing for what the person asked. If it is all there, or only they can decide, write the last answer without tags.'
    ].join('\n\n');
  }
}

export const stop = (chatId: Id): void => running.get(chatId)?.abort.abort();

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

/** The switch. On: what was only proposed so far is done now, except what costs money. */
export function setDoAll(chatId: Id, on: boolean): void {
  const chat = chatOf(chatId);
  if (!chat) return;
  const project = projectOf(chatId);
  if (project) setAuto(project.id, on);
  else patchChat(chatId, (c) => void (c.auto = on));
  if (!on || running.has(chatId)) return;
  const newest = chat.messages.at(-1);
  const open = (newest?.offers ?? []).filter(
    ({ state, action }) => state === 'open' && actionNamed(action)?.kind === 'do'
  );
  if (open.length) {
    patchMessage(chatId, newest!.id, (m) => {
      for (const one of m.offers ?? []) if (open.some(({ id }) => id === one.id)) one.state = 'done';
    });
    void ask(chatId, 'Do it all for me.', [], {
      offers: open.map(({ action, args }) => ({ action, args }))
    });
  } else if (project)
    void connectAll(chatId).then((said) => {
      if (said.length) return refresh(chatId);
    });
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
  for (const { id, productionId } of Object.values(web.get().projects)) {
    const { auto, attached } = wiringOf(id);
    const chatId = auto && attached.stripe && !attached.stripe.byHand && productionId && chatForProject(id);
    if (!chatId || running.has(chatId) || chatOf(chatId)?.broken) continue;
    if ((await connectAll(chatId)).length) await publish(chatId);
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
