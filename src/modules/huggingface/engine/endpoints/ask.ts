import * as play from './play';
import { ModelError, run } from './runner';
import type { Doing, Question, Written } from './play';
import type { Answerer } from './kinds';
import type { Listener, Settings } from './runner';

/** One question to a model, whoever answers for it: its weights on this device, or Claude in its role. */
export interface Target {
  model: Answerer;
  settings?: Settings;
  log?: Listener;
}

const nobody = (model: Answerer): never => {
  throw new ModelError(400, [model.why, model.help].filter(Boolean).join(' ') || 'This model cannot run.');
};

export interface Options {
  temperature?: number;
  topP?: number;
  seed?: number;
}

export async function askChat(
  { model, settings, log }: Target,
  question: Question,
  options: Options,
  doing: Doing
): Promise<Written> {
  if (model.kind === 'empty') return nobody(model);
  if (model.kind === 'played') return play.chat(model, question, doing);
  const messages = [
    ...(question.system ? [{ role: 'system', content: question.system }] : []),
    ...play.merge(question.turns)
  ];
  return computed(model, 'chat', { messages }, question, options, doing, settings, log);
}

export async function askCompletion(
  { model, settings, log }: Target,
  prompt: string,
  limits: Pick<Question, 'maxTokens' | 'stops'>,
  options: Options,
  doing: Doing
): Promise<Written> {
  if (model.kind === 'empty') return nobody(model);
  if (model.kind === 'played') return play.complete(model, prompt, limits, doing);
  return computed(model, 'completion', { prompt }, limits, options, doing, settings, log);
}

async function computed(
  model: Answerer,
  kind: 'chat' | 'completion',
  body: Record<string, unknown>,
  { maxTokens, stops }: Pick<Question, 'maxTokens' | 'stops'>,
  { temperature, topP, seed }: Options,
  doing: Doing,
  settings?: Settings,
  log?: Listener
): Promise<Written> {
  const done = (await run(
    model,
    {
      kind,
      body: { ...body, max_tokens: maxTokens, temperature, top_p: topP, seed },
      // With stop words the end has to be found first.
      onText: stops.length ? undefined : doing.onText,
      signal: doing.signal
    },
    settings,
    log
  )) as Written;
  if (!stops.length) return done;
  const { text } = play.cut(done.text, stops, Infinity);
  doing.onText?.(text);
  return { ...done, text, ...(text !== done.text && { finish: 'stop' as const }) };
}

export async function askInputs(
  { model, settings, log }: Target,
  body: Record<string, unknown>,
  doing: Doing
): Promise<unknown> {
  if (model.kind === 'empty') return nobody(model);
  if (model.kind === 'computes')
    return run(model, { kind: 'inputs', body, signal: doing.signal }, settings, log);
  const parameters = (body.parameters ?? {}) as Record<string, unknown>;
  return play.inputs(model, settings?.task ?? model.task, { inputs: body.inputs, parameters }, doing);
}
