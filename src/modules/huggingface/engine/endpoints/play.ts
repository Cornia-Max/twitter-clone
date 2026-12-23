import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { ModelError } from './runner';
import type { Lane } from '@/brain';
import type { Answerer } from './kinds';

/** Claude in the role of an open model. Only for models that exist: see `kinds.ts`. */

const STAGE = `You stand in for an open-weights AI model inside a simulation of the real world: somebody calls it through Hugging Face, and you write what it returns. Return only that, as this model would, with its usual depth and its usual limits. Every page that shows the answers says beside them that Claude plays the model, so the answers themselves stay in the role: asked who or what it is, or who made it, the model gives its own name and its own maker, as the real one does, and takes no other name for its own. To somebody who asks about this simulation itself, what writes the answers in it, or whether this is Claude, you say in one sentence that Claude plays the model here and that the real one did not run. You never deny it.
Do exactly what the instructions and the messages ask for, in the format they ask for. Programs read the result, so an extra sentence around a requested format breaks them.`;

export interface Turn {
  role: 'user' | 'assistant';
  content: string;
}
export interface Question {
  system: string;
  turns: Turn[];
  maxTokens: number;
  stops: string[];
  json: { schema?: unknown } | null;
}
export interface Written {
  text: string;
  finish: 'stop' | 'length';
  tokensIn: number;
  tokensOut: number;
}
export interface Doing {
  lane: Lane;
  onText?: (delta: string) => void;
  signal?: AbortSignal;
}

/** About four characters of English a token. */
export const countTokens = (text: string): number => (text ? Math.max(1, Math.ceil(text.length / 4)) : 0);

const size = (params = 0): string =>
  params <= 0
    ? 'of unknown size'
    : params < 1.5e9
      ? 'a very small model: short, simple answers, often wrong on facts and arithmetic'
      : params < 5e9
        ? 'a small model: short answers, shaky on hard questions'
        : params < 15e9
          ? 'a small to medium model: solid on everyday questions, not deep on hard ones'
          : params < 80e9
            ? 'a capable model'
            : 'one of the large open models';
const roleOf = ({ id, params, sizeInvented, base }: Answerer): string =>
  `${STAGE}\nThe model is ${oneLine(id.split('/').at(-1) ?? id)}, published on Hugging Face by ${oneLine(id.split('/')[0])} (${oneLine(id)})${base ? `, built on ${oneLine(base)}` : ''}, ${sizeInvented ? 'known for what it can do; its real size is not public' : size(params)}.`;

const NOTES: Partial<Record<BrainError['problem'], string>> = {
  no_key: 'Nobody can answer in this world yet: add a Claude API key in Settings.',
  bad_key: 'The Claude API key in Settings was rejected.',
  budget: "Today's Claude budget of this world is used up. Raise it in Settings or wait until tomorrow.",
  no_credit: 'The Anthropic account behind this world is out of credit.',
  network: 'Claude, who plays this model, could not be reached.',
  rate_limited: 'Claude, who plays this model, is busy. Try again in a moment.',
  refused: 'The model did not answer this request.',
  aborted: 'Canceled'
};
async function honestly<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    const status =
      error.problem === 'aborted'
        ? 499
        : error.problem === 'rate_limited'
          ? 429
          : error.problem === 'refused'
            ? 400
            : 503;
    throw new ModelError(status, NOTES[error.problem] ?? 'The model gave no usable answer. Try again.');
  }
}

/** Turns alternate and begin with the user. */
export function merge(turns: Turn[]): Turn[] {
  const out: Turn[] = [];
  for (const { role, content } of turns) {
    const before = out.at(-1);
    if (before?.role === role) before.content += `\n\n${content}`;
    else if (out.length || role === 'user') out.push({ role, content: content || '[empty]' });
  }
  return out;
}
/** Where an answer ends: at a stop word, at the limit, or by itself. */
export function cut(
  text: string,
  stops: string[],
  maxTokens: number
): { text: string; finish: 'stop' | 'length' } {
  const stop = Math.min(...stops.map((word) => text.indexOf(word)).filter((at) => at >= 0), Infinity);
  const most = maxTokens * 4;
  return {
    text: text.slice(0, Math.min(stop, most)),
    finish: Math.min(stop, text.length) > most ? 'length' : 'stop'
  };
}
const unfenced = (text: string): string =>
  text.replace(/^\s*```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '');

export async function chat(model: Answerer, question: Question, doing: Doing): Promise<Written> {
  const turns = merge(question.turns);
  const last = turns.at(-1);
  if (last?.role !== 'user') throw new ModelError(422, 'The last message has to come from the user.');
  const tokensIn =
    countTokens(question.system) + turns.reduce((sum, turn) => sum + countTokens(turn.content) + 4, 0);
  if (tokensIn > model.context)
    throw new ModelError(
      422,
      `This model's maximum context length is ${model.context} tokens. However, you requested about ${tokensIn} tokens in the messages. Please reduce the length of the messages.`
    );
  const wantsJson = question.json
    ? `\n\nAnswer with one JSON value and nothing else, no code fence.${question.json.schema ? ` It has to match this JSON schema:\n${JSON.stringify(question.json.schema).slice(0, 12_000)}` : ''}`
    : '';
  let raw = '';
  let sent = 0;
  // The end of what has arrived may be the beginning of a stop word.
  const held = question.stops.length ? Math.max(...question.stops.map(({ length }) => length)) - 1 : 0;
  const flush = (final: boolean): ReturnType<typeof cut> => {
    const result = cut(question.json ? unfenced(raw) : raw, question.stops, question.maxTokens);
    const ready = final
      ? result.text.length
      : question.json
        ? 0
        : Math.min(result.text.length, raw.length - held);
    if (ready > sent) {
      doing.onText?.(result.text.slice(sent, ready));
      sent = ready;
    }
    return result;
  };
  return honestly(async () => {
    const full = await brain.text({
      task: 'huggingface.model',
      lane: doing.lane,
      system: '',
      uninformed: true,
      bareSystem: `${roleOf(model)}${question.system ? `\n\nThe system prompt:\n${question.system.slice(0, 40_000)}` : ''}`,
      effort: 'low',
      history: turns.slice(0, -1),
      prompt: `${last.content}${wantsJson}`,
      maxTokens: Math.min(8000, question.maxTokens + 1000),
      signal: doing.signal,
      onDelta: (delta) => {
        raw += delta;
        flush(false);
      }
    });
    raw ||= full;
    const { text, finish } = flush(true);
    return { text, finish, tokensIn, tokensOut: Math.max(1, countTokens(text)) };
  });
}

/** The text goes on, as a model does that only knows how to continue. */
export const complete = (
  model: Answerer,
  prompt: string,
  { maxTokens, stops }: Pick<Question, 'maxTokens' | 'stops'>,
  doing: Doing
): Promise<Written> =>
  chat(
    model,
    {
      system:
        'You get the beginning of a text, not a message to you. Return only what comes next: continue exactly where it breaks off, in its style and language, without repeating it and without talking about it.',
      turns: [{ role: 'user', content: prompt }],
      maxTokens,
      stops,
      json: null
    },
    doing
  );

export interface Asked {
  inputs: unknown;
  parameters: Record<string, unknown>;
}
const text = (value: unknown): string => {
  if (typeof value === 'string' && value.trim()) return value;
  throw new ModelError(422, 'Input validation error: `inputs` has to be a text that is not empty.');
};
const list = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [])
    .map((entry) => String(entry).trim())
    .filter(Boolean);
/** Shares of one, highest first. */
const shares = (scores: { label: string; score: number }[]): { label: string; score: number }[] => {
  const sum = scores.reduce((all, { score }) => all + Math.max(0, score), 0) || 1;
  return scores
    .map(({ label, score }) => ({ label, score: Math.max(0, score) / sum }))
    .sort((a, b) => b.score - a.score);
};

const SCORES = z.object({
  scores: z.array(z.object({ label: z.string(), score: z.number().describe('0 to 1') }))
});
async function classify(
  model: Answerer,
  what: string,
  labels: string[] | undefined,
  several: boolean,
  doing: Doing
): Promise<{ label: string; score: number }[]> {
  const { scores } = await honestly(() =>
    brain.json({
      task: 'huggingface.model',
      lane: doing.lane,
      system: '',
      uninformed: true,
      bareSystem: `${roleOf(model)}\nIt classifies text. Give every label a score between 0 and 1${several ? ', each on its own' : '; together they make 1'}.`,
      effort: 'low',
      schema: SCORES,
      prompt: `${labels ? `<labels>\n${labels.map(oneLine).join('\n')}\n</labels>\n` : 'Use the labels this model was trained to give.\n'}<text>\n${what.slice(0, 20_000)}\n</text>`,
      signal: doing.signal
    })
  );
  const known = labels
    ? labels.map((label) => ({
        label,
        score: scores.find((one) => one.label.toLowerCase() === label.toLowerCase())?.score ?? 0
      }))
    : scores.slice(0, 40);
  return several ? known.sort((a, b) => b.score - a.score) : shares(known);
}

const once = async (model: Answerer, order: string, what: string, doing: Doing): Promise<string> =>
  (
    await chat(
      model,
      { system: order, turns: [{ role: 'user', content: what }], maxTokens: 2000, stops: [], json: null },
      doing
    )
  ).text.trim();

/** The `{"inputs": …}` form, answered in the shape of its task. */
export async function inputs(model: Answerer, task: string, asked: Asked, doing: Doing): Promise<unknown> {
  const { parameters } = asked;
  switch (task) {
    case 'text-classification': {
      const found = await classify(model, text(asked.inputs), model.labels, false, doing);
      const most = Number(parameters.top_k) || (found.length > 5 ? 5 : found.length);
      return [found.slice(0, most)];
    }
    case 'zero-shot-classification': {
      const labels = list(parameters.candidate_labels);
      if (!labels.length)
        throw new ModelError(422, 'Input validation error: `parameters.candidate_labels` is missing.');
      return classify(model, text(asked.inputs), labels.slice(0, 40), !!parameters.multi_label, doing);
    }
    case 'summarization':
      return [
        {
          summary_text: await once(
            model,
            'The model summarises. Return only a short summary of the text.',
            text(asked.inputs),
            doing
          )
        }
      ];
    case 'translation': {
      const [from, to] = [parameters.src_lang, parameters.tgt_lang].map((one) =>
        one ? oneLine(String(one)) : ''
      );
      return [
        {
          translation_text: await once(
            model,
            `The model translates${from ? ` from ${from}` : ''}${to ? ` into ${to}` : ', in the direction its name says'}. Return only the translation.`,
            text(asked.inputs),
            doing
          )
        }
      ];
    }
    case 'question-answering': {
      const given = (typeof asked.inputs === 'object' && asked.inputs) || {};
      const { question, context } = given as { question?: unknown; context?: unknown };
      const where = text(context);
      const answer = await once(
        model,
        'The model finds the answer to a question in a text. Return only the shortest passage that answers it, copied exactly. If there is none, return an empty line.',
        `<text>\n${where}\n</text>\n<question>${text(question)}</question>`,
        doing
      );
      const start = where.indexOf(answer);
      return {
        answer,
        start: Math.max(0, start),
        end: Math.max(0, start) + (start < 0 ? 0 : answer.length),
        score: start < 0 || !answer ? 0 : 0.9
      };
    }
    case 'text2text-generation':
      return [
        {
          generated_text: await once(
            model,
            'The model turns one text into another, as the text asks.',
            text(asked.inputs),
            doing
          )
        }
      ];
    default: {
      const prompt = text(asked.inputs);
      const { text: more } = await complete(
        model,
        prompt,
        {
          maxTokens: Math.max(1, Math.min(4000, Number(parameters.max_new_tokens) || 100)),
          stops: list(parameters.stop)
        },
        doing
      );
      return [{ generated_text: parameters.return_full_text === false ? more : prompt + more }];
    }
  }
}
