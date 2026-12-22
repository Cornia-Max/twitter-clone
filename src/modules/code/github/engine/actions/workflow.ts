import { parseYaml, YamlError } from './yaml';
import type { Yaml } from './yaml';

export interface WorkflowStep {
  name: string;
  run?: string;
  uses?: string;
  with: Record<string, string>;
  env: Record<string, string>;
  dir?: string;
  condition?: string;
  mayFail: boolean;
}
export interface WorkflowJob {
  id: string;
  name: string;
  needs: string[];
  env: Record<string, string>;
  matrix: Record<string, string>;
  dir?: string;
  condition?: string;
  steps: WorkflowStep[];
}
export interface Workflow {
  path: string;
  name: string;
  on: Record<string, { branches?: string[] }>;
  jobs: WorkflowJob[];
}

type Dict = Record<string, Yaml>;
const dict = (value: Yaml | undefined): Dict =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const texts = (value: Yaml | undefined): string[] =>
  (Array.isArray(value) ? value : value === null || value === undefined ? [] : [value]).map(String);
const strings = (value: Yaml | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(dict(value)).map(([key, one]) => [key, one === null ? '' : String(one)]));
const text = (value: Yaml | undefined): string | undefined =>
  value === null || value === undefined ? undefined : String(value);

/** Every combination of `strategy.matrix`, with `include` and `exclude`. */
export function combinations(matrix: Dict): Record<string, string>[] {
  const { include, exclude, ...axes } = matrix;
  let all: Record<string, string>[] = [{}];
  for (const [key, values] of Object.entries(axes))
    all = all.flatMap((one) => texts(values).map((value) => ({ ...one, [key]: value })));
  const list = (value: Yaml | undefined): Record<string, string>[] =>
    Array.isArray(value) ? value.map(strings) : [];
  const drop = list(exclude);
  all = all.filter(
    (one) => !drop.some((rule) => Object.entries(rule).every(([key, value]) => one[key] === value))
  );
  if (!Object.keys(axes).length) return list(include).length ? list(include) : [{}];
  for (const extra of list(include)) {
    const fits = all.filter((one) =>
      Object.entries(extra).every(([key, value]) => !(key in axes) || one[key] === value)
    );
    if (fits.length) for (const one of fits) Object.assign(one, extra);
    else all.push(extra);
  }
  return all.slice(0, 12);
}

function stepOf(value: Yaml): WorkflowStep {
  const step = dict(value);
  const run = text(step.run);
  const uses = text(step.uses);
  if (!run && !uses) throw new YamlError('every step must define a `uses` or `run` key');
  return {
    name: text(step.name) ?? (run ? `Run ${run.trim().split('\n')[0]}` : `Run ${uses}`),
    run,
    uses,
    with: strings(step.with),
    env: strings(step.env),
    dir: text(step['working-directory']),
    condition: text(step.if),
    mayFail: step['continue-on-error'] === true
  };
}

/** Throws YamlError with a message for the player. */
export function parseWorkflow(path: string, source: string): Workflow {
  const root = dict(parseYaml(source));
  const { on } = root;
  const events: Workflow['on'] =
    typeof on === 'string' || Array.isArray(on)
      ? Object.fromEntries(texts(on).map((event) => [event, {}]))
      : Object.fromEntries(
          Object.entries(dict(on)).map(([event, rule]) => {
            const { branches } = dict(rule);
            return [event, branches === undefined ? {} : { branches: texts(branches) }];
          })
        );
  if (!Object.keys(events).length) throw new YamlError('no event triggers defined in `on`');
  const jobs = Object.entries(dict(root.jobs)).flatMap(([id, value]): WorkflowJob[] => {
    const job = dict(value);
    if (!Array.isArray(job.steps)) throw new YamlError(`job "${id}" has no steps`);
    const steps = job.steps.map(stepOf);
    return combinations(dict(dict(job.strategy).matrix)).map((matrix) => {
      const values = Object.values(matrix);
      return {
        id,
        name: text(job.name) ?? (values.length ? `${id} (${values.join(', ')})` : id),
        needs: texts(job.needs),
        env: { ...strings(root.env), ...strings(job.env) },
        dir: text(dict(dict(job.defaults).run)['working-directory']),
        condition: text(job.if),
        matrix,
        steps
      };
    });
  });
  if (!jobs.length) throw new YamlError('no jobs defined');
  return { path, name: text(root.name) ?? path, on: events, jobs };
}

const glob = (pattern: string): RegExp =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*/g, '\u0000')
      .replace(/\*/g, '[^/]*')
      .replace(/\u0000/g, '.*')}$`
  );
export const startsOn = (workflow: Workflow, event: string, branch: string): boolean => {
  const rule = workflow.on[event];
  return !!rule && (!rule.branches || rule.branches.some((pattern) => glob(pattern).test(branch)));
};

export type Contexts = Record<string, string>;
/** `${{ matrix.python }}`: names of known values, and == and != between them. */
export function evaluate(expression: string, contexts: Contexts): string {
  const term = (raw: string): string => {
    const one = raw.trim();
    const quoted = /^'(.*)'$/.exec(one);
    return quoted ? quoted[1] : (contexts[one] ?? (/^(true|false|[\d.]+)$/.test(one) ? one : ''));
  };
  const either = expression.split('||');
  if (either.length > 1)
    return either.map((one) => evaluate(one, contexts)).find((v) => v && v !== 'false') ?? 'false';
  const both = expression.split('&&');
  if (both.length > 1) {
    const all = both.map((one) => evaluate(one, contexts));
    return all.find((v) => !v || v === 'false') ?? all[all.length - 1];
  }
  const compared = /^(.+?)\s*(==|!=)\s*(.+)$/.exec(expression.trim());
  if (compared) return String((term(compared[1]) === term(compared[3])) === (compared[2] === '=='));
  const negated = /^!\s*(.+)$/.exec(expression.trim());
  if (negated) return String(['', 'false'].includes(term(negated[1])));
  return term(expression);
}
export const fillIn = (source: string, contexts: Contexts): string =>
  source.replace(/\$\{\{(.+?)\}\}/gs, (_, expression: string) => evaluate(expression, contexts));

/** `if:` of a step. Without a word about earlier failures, a step only runs when everything went well. */
export function wanted(condition: string | undefined, failed: boolean, contexts: Contexts): boolean {
  if (!condition) return !failed;
  const inner = condition.replace(/^\$\{\{([\s\S]+)\}\}$/, '$1');
  const states = {
    'always()': 'true',
    'failure()': String(failed),
    'success()': String(!failed),
    'cancelled()': 'false'
  };
  const ok = !['', 'false'].includes(evaluate(inner, { ...contexts, ...states }));
  return /\b(always|failure|success|cancelled)\(\)/.test(inner) ? ok : ok && !failed;
}
