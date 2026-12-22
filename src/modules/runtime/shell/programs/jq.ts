import { clock } from '@/kernel/clock';
import { reason } from '../host/errors';
import { Fatal, options } from '../host/proc';
import { toRegex } from './search';
import type { Program } from '../host/proc';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

type Node =
  | { t: 'identity' | 'recurse' }
  | { t: 'literal'; v: Json }
  | { t: 'format'; parts: (string | Node)[]; via?: string }
  | { t: 'field'; of: Node; name: Node; optional: boolean }
  | { t: 'slice'; of: Node; from?: Node; to?: Node; optional: boolean }
  | { t: 'iterate'; of: Node; optional: boolean }
  | { t: 'pipe' | 'comma'; a: Node; b: Node }
  | { t: 'binary'; op: string; a: Node; b: Node }
  | { t: 'assign'; op: string; path: Node; value: Node }
  | { t: 'negate' | 'array' | 'try'; a: Node; handler?: Node }
  | { t: 'object'; entries: { key: Node; value: Node }[] }
  | { t: 'if'; arms: { test: Node; yes: Node }[]; no?: Node }
  | { t: 'as'; source: Node; name: string; body: Node }
  | { t: 'reduce' | 'foreach'; source: Node; name: string; init: Node; update: Node; extract?: Node }
  | { t: 'var'; name: string }
  | { t: 'def'; name: string; params: string[]; fn: Node; body: Node }
  | { t: 'call'; name: string; args: Node[] };

export class JqProblem extends Error {
  constructor(
    message: string,
    readonly value?: Json
  ) {
    super(message);
  }
}

const TOKEN =
  /\s*(#[^\n]*|"|\.\.|\?\/\/|\/\/=|\/\/|[|+\-*/%]=|==|!=|<=|>=|\.[A-Za-z_]\w*|@\w+|\$[A-Za-z_]\w*|[A-Za-z_]\w*(?:::\w+)*|\d+\.?\d*(?:[eE][-+]?\d+)?|[.[\]{}()|,:;=<>+\-*/%?])/y;

export function parseJq(source: string): Node {
  let at = 0;
  let current = '';
  const compileError = (): never => {
    throw new Fatal(
      `jq: error: syntax error, unexpected ${current ? `'${current}'` : 'end of file'} (Unix shell quoting issues?) at <top-level>, line 1:\n${source}\njq: 1 compile error`,
      3,
      false
    );
  };
  const sees = (token: string): boolean => current === token;
  const advance = (): void => {
    do {
      TOKEN.lastIndex = at;
      const match = TOKEN.exec(source);
      if (!match) {
        current = '';
        if (source.slice(at).trim()) {
          current = source.slice(at).trim()[0];
          compileError();
        }
        at = source.length;
        return;
      }
      at = TOKEN.lastIndex;
      current = match[1];
    } while (current.startsWith('#'));
  };
  const eat = (text: string): void => {
    if (current !== text) compileError();
    advance();
  };
  const string = (via?: string): Node => {
    // `at` is just behind the opening quote.
    const parts: (string | Node)[] = [];
    let text = '';
    for (;;) {
      const c = source[at++];
      if (c === undefined) return compileError();
      if (c === '"') break;
      if (c !== '\\') {
        text += c;
        continue;
      }
      const next = source[at++];
      if (next === '(') {
        parts.push(text);
        text = '';
        advance();
        parts.push(pipe());
        if (current !== ')') compileError();
      } else if (next === 'u') {
        text += String.fromCharCode(parseInt(source.slice(at, at + 4), 16));
        at += 4;
      } else
        text += ({ n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' } as Record<string, string>)[next] ?? next;
    }
    advance();
    if (!parts.length) return { t: 'literal', v: text };
    return { t: 'format', parts: [...parts, text], via };
  };
  const pipe = (): Node => {
    if (current === 'def') {
      advance();
      const name = current;
      advance();
      const params: string[] = [];
      if (sees('(')) {
        do {
          advance();
          params.push(current);
          advance();
        } while (sees(';'));
        eat(')');
      }
      eat(':');
      const fn = pipe();
      eat(';');
      return { t: 'def', name, params, fn, body: pipe() };
    }
    const a = comma();
    if (current === 'as') {
      advance();
      const name = current;
      advance();
      eat('|');
      return { t: 'as', source: a, name, body: pipe() };
    }
    if (current !== '|') return a;
    advance();
    return { t: 'pipe', a, b: pipe() };
  };
  const comma = (): Node => {
    let a = assignment();
    while (current === ',') {
      advance();
      a = { t: 'comma', a, b: assignment() };
    }
    return a;
  };
  const assignment = (): Node => {
    const a = binary(0);
    if (/^(\||[-+*/%]|\/\/)?=$/.test(current)) {
      const op = current;
      advance();
      return { t: 'assign', op, path: a, value: assignment() };
    }
    return a;
  };
  const LEVELS = [['//'], ['or'], ['and'], ['==', '!=', '<', '<=', '>', '>='], ['+', '-'], ['*', '/', '%']];
  const binary = (level: number): Node => {
    if (level === LEVELS.length) return postfix();
    let a = binary(level + 1);
    while (LEVELS[level].includes(current)) {
      const op = current;
      advance();
      a = { t: 'binary', op, a, b: binary(level === 0 ? level : level + 1) };
    }
    return a;
  };
  const postfix = (): Node => {
    let node = term();
    for (;;) {
      if (/^\.[A-Za-z_]/.test(current)) {
        node = { t: 'field', of: node, name: { t: 'literal', v: current.slice(1) }, optional: false };
        advance();
      } else if (current === '.' && source[at] === '"') {
        at++;
        node = { t: 'field', of: node, name: string(), optional: false };
      } else if (current === '.' && source[at] === '[') advance();
      else if (current === '[') node = bracket(node);
      else if (current === '?') {
        advance();
        node = { t: 'try', a: node };
      } else return node;
    }
  };
  const bracket = (of: Node): Node => {
    advance();
    if (current === ']') {
      advance();
      return { t: 'iterate', of, optional: false };
    }
    if (current === ':') {
      advance();
      const to = pipe();
      eat(']');
      return { t: 'slice', of, to, optional: false };
    }
    const index = pipe();
    if (current === ':') {
      advance();
      const to = (current as string) === ']' ? undefined : pipe();
      eat(']');
      return { t: 'slice', of, from: index, to, optional: false };
    }
    eat(']');
    return { t: 'field', of, name: index, optional: false };
  };
  const term = (): Node => {
    const token = current;
    if (token === '"') return string();
    if (/^\d/.test(token)) return (advance(), { t: 'literal', v: Number(token) });
    if (token === '-') return (advance(), { t: 'negate', a: postfix() });
    if (token === '.') {
      if (source[at] === '"') {
        at++;
        return { t: 'field', of: { t: 'identity' }, name: string(), optional: false };
      }
      advance();
      return { t: 'identity' };
    }
    if (token === '..') return (advance(), { t: 'recurse' });
    if (/^\.[A-Za-z_]/.test(token))
      return (
        advance(),
        { t: 'field', of: { t: 'identity' }, name: { t: 'literal', v: token.slice(1) }, optional: false }
      );
    if (token.startsWith('$')) return (advance(), { t: 'var', name: token });
    if (token.startsWith('@')) {
      advance();
      return current === '"' ? string(token) : { t: 'call', name: token, args: [] };
    }
    if (token === '(') {
      advance();
      const inner = pipe();
      eat(')');
      return inner;
    }
    if (token === '[') {
      advance();
      if ((current as string) === ']') return (advance(), { t: 'literal', v: [] });
      const a = pipe();
      eat(']');
      return { t: 'array', a };
    }
    if (token === '{') return object();
    if (token === 'if') {
      const arms: { test: Node; yes: Node }[] = [];
      do {
        advance();
        const test = pipe();
        eat('then');
        arms.push({ test, yes: pipe() });
      } while (current === 'elif');
      let no: Node | undefined;
      if (current === 'else') {
        advance();
        no = pipe();
      }
      eat('end');
      return { t: 'if', arms, no };
    }
    if (token === 'try') {
      advance();
      const a = postfix();
      if ((current as string) !== 'catch') return { t: 'try', a };
      advance();
      return { t: 'try', a, handler: postfix() };
    }
    if (token === 'reduce' || token === 'foreach') {
      advance();
      const from = postfix();
      eat('as');
      const name = current;
      advance();
      eat('(');
      const init = pipe();
      eat(';');
      const update = pipe();
      let extract: Node | undefined;
      if (current === ';') {
        advance();
        extract = pipe();
      }
      eat(')');
      return { t: token, source: from, name, init, update, extract };
    }
    if (/^[A-Za-z_]/.test(token)) {
      advance();
      if (token === 'true' || token === 'false') return { t: 'literal', v: token === 'true' };
      if (token === 'null') return { t: 'literal', v: null };
      const args: Node[] = [];
      if ((current as string) === '(') {
        do {
          advance();
          args.push(pipe());
        } while ((current as string) === ';');
        eat(')');
      }
      return { t: 'call', name: token, args };
    }
    return compileError();
  };
  const object = (): Node => {
    const entries: { key: Node; value: Node }[] = [];
    advance();
    while (current !== '}') {
      let key: Node;
      let shorthand: Node | null = null;
      if (current === '"') key = string();
      else if (current === '(') {
        advance();
        key = pipe();
        eat(')');
      } else if (current.startsWith('$')) {
        key = { t: 'literal', v: current.slice(1) };
        shorthand = { t: 'var', name: current };
        advance();
      } else {
        if (!/^[A-Za-z_@]/.test(current)) compileError();
        key = { t: 'literal', v: current };
        advance();
      }
      let value: Node = shorthand ?? { t: 'field', of: { t: 'identity' }, name: key, optional: false };
      if (current === ':') {
        advance();
        value = binary(0);
        while (sees('|')) {
          advance();
          value = { t: 'pipe', a: value, b: binary(0) };
        }
      }
      entries.push({ key, value });
      if (current === ',') advance();
      else if (current !== '}') compileError();
    }
    advance();
    return { t: 'object', entries };
  };
  advance();
  if (!current) return { t: 'identity' };
  const tree = pipe();
  if (current) compileError();
  return tree;
}

const typeOf = (v: Json): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const truthy = (v: Json): boolean => v !== null && v !== false;
const show = (v: Json): string => {
  const text = JSON.stringify(v);
  return text.length > 11 ? `${text.slice(0, 10)}...` : text;
};
const ORDER = ['null', 'false', 'true', 'number', 'string', 'array', 'object'];

export function compareJson(a: Json, b: Json): number {
  const rank = (v: Json): number => ORDER.indexOf(typeof v === 'boolean' ? String(v) : typeOf(v));
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const order = compareJson(a[i], b[i]);
      if (order) return order;
    }
    return a.length - b.length;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const [ka, kb] = [Object.keys(a).sort(), Object.keys(b).sort()];
    const keys = compareJson(ka, kb);
    if (keys) return keys;
    for (const k of ka) {
      const order = compareJson((a as Record<string, Json>)[k], (b as Record<string, Json>)[k]);
      if (order) return order;
    }
  }
  return 0;
}

interface Env {
  vars: Map<string, Json>;
  fns: Map<string, { params: string[]; body: Node; env: Env }>;
}
type Path = (string | number)[];

const getAt = (v: Json, key: Json): Json => {
  if (v === null) return null;
  if (typeof key === 'string' && typeof v === 'object' && !Array.isArray(v))
    return Object.hasOwn(v, key) ? v[key] : null;
  if (typeof key === 'number' && Array.isArray(v)) return v.at(Math.floor(key)) ?? null;
  throw new JqProblem(
    typeof key === 'string'
      ? `Cannot index ${typeOf(v)} with "${key}"`
      : `Cannot index ${typeOf(v)} with ${typeOf(key)}`
  );
};
function setAt(v: Json, path: Path, change: (old: Json) => Json): Json {
  if (!path.length) return change(v);
  const [key, ...rest] = path;
  if (typeof key === 'number') {
    if (v !== null && !Array.isArray(v)) throw new JqProblem(`Cannot index ${typeOf(v)} with number`);
    const copy = [...((v as Json[]) ?? [])];
    const at = key < 0 ? copy.length + key : key;
    while (copy.length < at) copy.push(null);
    copy[at] = setAt(copy[at] ?? null, rest, change);
    return copy;
  }
  if (v !== null && typeOf(v) !== 'object') throw new JqProblem(`Cannot index ${typeOf(v)} with "${key}"`);
  const object = (v ?? {}) as Record<string, Json>;
  return { ...object, [key]: setAt(object[key] ?? null, rest, change) };
}

function* run(node: Node, input: Json, env: Env): Generator<Json> {
  switch (node.t) {
    case 'identity':
      yield input;
      return;
    case 'literal':
      yield node.v;
      return;
    case 'recurse':
      yield* recurse(input);
      return;
    case 'field':
      for (const of of run(node.of, input, env))
        for (const key of run(node.name, input, env)) yield getAt(of, key);
      return;
    case 'slice':
      for (const of of run(node.of, input, env)) {
        if (of === null) yield null;
        else if (typeof of !== 'string' && !Array.isArray(of))
          throw new JqProblem(`Cannot index ${typeOf(of)} with object`);
        else {
          const from = node.from ? [...run(node.from, input, env)][0] : 0;
          const to = node.to ? [...run(node.to, input, env)][0] : undefined;
          yield of.slice((from as number) ?? 0, (to as number) ?? undefined);
        }
      }
      return;
    case 'iterate':
      for (const of of run(node.of, input, env)) {
        if (of === null || typeof of !== 'object')
          throw new JqProblem(`Cannot iterate over ${typeOf(of)}${of === null ? '' : ` (${show(of)})`}`);
        yield* Object.values(of);
      }
      return;
    case 'pipe':
      for (const v of run(node.a, input, env)) yield* run(node.b, v, env);
      return;
    case 'comma':
      yield* run(node.a, input, env);
      yield* run(node.b, input, env);
      return;
    case 'negate':
      for (const v of run(node.a, input, env)) yield -(v as number);
      return;
    case 'array':
      yield [...run(node.a, input, env)];
      return;
    case 'format': {
      let out = '';
      for (const part of node.parts)
        if (typeof part === 'string') out += part;
        else {
          const v = [...run(part, input, env)][0] ?? null;
          out += node.via ? format(node.via, v) : typeof v === 'string' ? v : JSON.stringify(v);
        }
      yield out;
      return;
    }
    case 'object': {
      let results: Record<string, Json>[] = [{}];
      for (const { key, value } of node.entries) {
        const next: Record<string, Json>[] = [];
        for (const base of results)
          for (const k of run(key, input, env)) {
            if (typeof k !== 'string') throw new JqProblem(`Object keys must be strings`);
            for (const v of run(value, input, env)) next.push({ ...base, [k]: v });
          }
        results = next;
      }
      yield* results;
      return;
    }
    case 'try':
      try {
        yield* run(node.a, input, env);
      } catch (error) {
        if (!(error instanceof JqProblem)) throw error;
        if (node.handler) yield* run(node.handler, error.value ?? error.message, env);
      }
      return;
    case 'if': {
      for (const { test, yes } of node.arms) {
        const v = [...run(test, input, env)][0] ?? null;
        if (truthy(v)) {
          yield* run(yes, input, env);
          return;
        }
      }
      if (node.no) yield* run(node.no, input, env);
      else yield input;
      return;
    }
    case 'var': {
      if (node.name === '$ENV')
        yield Object.fromEntries(env.vars.get('$ENV') as unknown as [string, string][]);
      else {
        const v = env.vars.get(node.name);
        if (v === undefined)
          throw new Fatal(
            `jq: error: ${node.name} is not defined at <top-level>, line 1:\njq: 1 compile error`,
            3,
            false
          );
        yield v;
      }
      return;
    }
    case 'as':
      for (const v of run(node.source, input, env))
        yield* run(node.body, input, { ...env, vars: new Map(env.vars).set(node.name, v) });
      return;
    case 'reduce':
    case 'foreach': {
      let state = [...run(node.init, input, env)][0] ?? null;
      for (const v of run(node.source, input, env)) {
        const inner = { ...env, vars: new Map(env.vars).set(node.name, v) };
        state = [...run(node.update, state, inner)].at(-1) ?? null;
        if (node.t === 'foreach') yield* node.extract ? run(node.extract, state, inner) : [state];
      }
      if (node.t === 'reduce') yield state;
      return;
    }
    case 'def': {
      const inner: Env = { vars: env.vars, fns: new Map(env.fns) };
      inner.fns.set(`${node.name}/${node.params.length}`, { params: node.params, body: node.fn, env: inner });
      yield* run(node.body, input, inner);
      return;
    }
    case 'binary':
      if (node.op === 'and' || node.op === 'or') {
        for (const a of run(node.a, input, env)) {
          if (truthy(a) === (node.op === 'or')) yield node.op === 'or';
          else for (const b of run(node.b, input, env)) yield truthy(b);
        }
        return;
      }
      if (node.op === '//') {
        let any = false;
        try {
          for (const a of run(node.a, input, env))
            if (truthy(a)) {
              any = true;
              yield a;
            }
        } catch (error) {
          if (!(error instanceof JqProblem)) throw error;
        }
        if (!any) yield* run(node.b, input, env);
        return;
      }
      for (const b of run(node.b, input, env))
        for (const a of run(node.a, input, env)) yield operate(node.op, a, b);
      return;
    case 'assign': {
      const targets = [...paths(node.path, input, env)];
      if (node.op === '|=') {
        let out = input;
        for (const path of targets)
          out = setAt(out, path, (old) => [...run(node.value, old, env)][0] ?? null);
        yield out;
        return;
      }
      for (const v of run(node.value, input, env)) {
        let out = input;
        for (const path of targets)
          out = setAt(out, path, (old) =>
            node.op === '='
              ? v
              : node.op === '//='
                ? truthy(old)
                  ? old
                  : v
                : operate(node.op.slice(0, -1), old, v)
          );
        yield out;
      }
      return;
    }
    case 'call':
      yield* call(node.name, node.args, input, env);
  }
}

function* recurse(v: Json): Generator<Json> {
  yield v;
  if (v && typeof v === 'object') for (const child of Object.values(v)) yield* recurse(child);
}

/** Paths an expression selects, for assignment, del and paths. */
function* paths(node: Node, input: Json, env: Env): Generator<Path> {
  switch (node.t) {
    case 'identity':
      yield [];
      return;
    case 'field':
      for (const base of paths(node.of, input, env))
        for (const key of run(node.name, input, env)) yield [...base, key as string];
      return;
    case 'iterate':
      for (const base of paths(node.of, input, env)) {
        const v = base.reduce<Json>((at, k) => getAt(at, k), input);
        if (v && typeof v === 'object')
          for (const key of Array.isArray(v) ? v.keys() : Object.keys(v)) yield [...base, key];
      }
      return;
    case 'pipe':
      for (const base of paths(node.a, input, env)) {
        const v = base.reduce<Json>((at, k) => getAt(at, k), input);
        for (const rest of paths(node.b, v, env)) yield [...base, ...rest];
      }
      return;
    case 'comma':
      yield* paths(node.a, input, env);
      yield* paths(node.b, input, env);
      return;
    case 'try':
      try {
        yield* paths(node.a, input, env);
      } catch (error) {
        if (!(error instanceof JqProblem)) throw error;
      }
      return;
    case 'if':
      for (const { test, yes } of node.arms)
        if (truthy([...run(test, input, env)][0] ?? null)) {
          yield* paths(yes, input, env);
          return;
        }
      yield* node.no ? paths(node.no, input, env) : [[]];
      return;
    case 'recurse': {
      const walk = function* (v: Json, at: Path): Generator<Path> {
        yield at;
        if (v && typeof v === 'object')
          for (const [k, child] of Object.entries(v))
            yield* walk(child, [...at, Array.isArray(v) ? Number(k) : k]);
      };
      yield* walk(input, []);
      return;
    }
    case 'call':
      if (node.name === 'select') {
        for (const v of run(node.args[0], input, env)) if (truthy(v)) yield [];
        return;
      }
      if (node.name === 'first' && !node.args.length) return void (yield [0]);
      if (node.name === 'last' && !node.args.length) return void (yield [-1]);
      if (node.name === 'empty') return;
  }
  throw new JqProblem('Invalid path expression');
}

function operate(op: string, a: Json, b: Json): Json {
  const bad = (what: string): never => {
    throw new JqProblem(`${typeOf(a)} (${show(a)}) and ${typeOf(b)} (${show(b)}) cannot be ${what}`);
  };
  switch (op) {
    case '==':
      return compareJson(a, b) === 0;
    case '!=':
      return compareJson(a, b) !== 0;
    case '<':
      return compareJson(a, b) < 0;
    case '<=':
      return compareJson(a, b) <= 0;
    case '>':
      return compareJson(a, b) > 0;
    case '>=':
      return compareJson(a, b) >= 0;
    case '+':
      if (a === null) return b;
      if (b === null) return a;
      if (typeof a === 'number' && typeof b === 'number') return a + b;
      if (typeof a === 'string' && typeof b === 'string') return a + b;
      if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
      if (typeOf(a) === 'object' && typeOf(b) === 'object')
        return { ...(a as object), ...(b as object) } as Json;
      return bad('added');
    case '-':
      if (typeof a === 'number' && typeof b === 'number') return a - b;
      if (Array.isArray(a) && Array.isArray(b))
        return a.filter((x) => !b.some((y) => compareJson(x, y) === 0));
      return bad('subtracted');
    case '*': {
      if (typeof a === 'number' && typeof b === 'number') return a * b;
      if (typeof a === 'string' && typeof b === 'number') return b > 0 ? a.repeat(b) : null;
      if (typeOf(a) === 'object' && typeOf(b) === 'object') {
        const merge = (x: Record<string, Json>, y: Record<string, Json>): Record<string, Json> => {
          const out = { ...x };
          for (const [k, v] of Object.entries(y))
            out[k] =
              typeOf(out[k] ?? null) === 'object' && typeOf(v) === 'object'
                ? merge(out[k] as Record<string, Json>, v as Record<string, Json>)
                : v;
          return out;
        };
        return merge(a as Record<string, Json>, b as Record<string, Json>);
      }
      return bad('multiplied');
    }
    case '/':
      if (typeof a === 'number' && typeof b === 'number')
        return b === 0 ? bad('divided because the divisor is zero') : a / b;
      if (typeof a === 'string' && typeof b === 'string') return a.split(b);
      return bad('divided');
    default:
      if (typeof a === 'number' && typeof b === 'number')
        return b === 0
          ? bad('divided (remainder) because the divisor is zero')
          : Math.trunc(a) % Math.trunc(b);
      return bad('divided');
  }
}

function format(kind: string, v: Json): string {
  const text = typeof v === 'string' ? v : JSON.stringify(v);
  const row = (): Json[] => {
    if (!Array.isArray(v))
      throw new JqProblem(
        `${typeOf(v)} (${show(v)}) cannot be ${kind === '@csv' ? 'csv' : 'tsv'}-formatted, only an array can be`
      );
    return v;
  };
  switch (kind) {
    case '@csv':
      return row()
        .map((c) => (typeof c === 'string' ? `"${c.replace(/"/g, '""')}"` : c === null ? '' : String(c)))
        .join(',');
    case '@tsv':
      return row()
        .map((c) =>
          c === null ? '' : String(c).replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n')
        )
        .join('\t');
    case '@json':
      return JSON.stringify(v);
    case '@html':
      return text.replace(
        /[&<>'"]/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c] ?? c
      );
    case '@uri':
      return encodeURIComponent(text);
    case '@sh':
      return (Array.isArray(v) ? v : [v])
        .map((c) => (typeof c === 'string' ? `'${c.replace(/'/g, "'\\''")}'` : String(c)))
        .join(' ');
    case '@base64':
      return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
    case '@base64d':
      return new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));
    default:
      return text;
  }
}

const MATH = new Set([
  'floor',
  'ceil',
  'sqrt',
  'round',
  'log',
  'log2',
  'log10',
  'exp',
  'sin',
  'cos',
  'fabs',
  'trunc'
]);

function* call(name: string, args: Node[], input: Json, env: Env): Generator<Json> {
  const own = env.fns.get(`${name}/${args.length}`);
  if (own) {
    const inner: Env = { vars: new Map([...env.vars, ...own.env.vars]), fns: new Map(own.env.fns) };
    for (const [i, param] of own.params.entries()) {
      if (param.startsWith('$')) {
        const v = [...run(args[i], input, env)][0] ?? null;
        inner.vars.set(param, v);
        inner.fns.set(`${param.slice(1)}/0`, { params: [], body: { t: 'literal', v }, env: inner });
      } else inner.fns.set(`${param}/0`, { params: [], body: args[i], env });
    }
    yield* run(own.body, input, inner);
    return;
  }
  const each = (i: number): Json[] => [...run(args[i], input, env)];
  const first = (i: number): Json => each(i)[0] ?? null;
  const list = (): Json[] => {
    if (!Array.isArray(input))
      throw new JqProblem(
        `${typeOf(input)} (${show(input)}) cannot be ${name.startsWith('sort') ? 'sorted, as it is not an array' : name.startsWith('group') ? 'grouped, as it is not an array' : 'iterated over'}`
      );
    return input;
  };
  const text = (): string => {
    if (typeof input !== 'string')
      throw new JqProblem(`${typeOf(input)} (${show(input)}) cannot be matched, as it is not a string`);
    return input;
  };
  const by = (v: Json): Json => [...run(args[0], v, env)];
  if (name.startsWith('@')) return void (yield format(name, input));
  if (MATH.has(name))
    return void (yield (name === 'fabs' ? Math.abs : Math[name as 'floor'])(input as number));
  switch (name) {
    case 'empty':
      return;
    case 'not':
      yield !truthy(input);
      return;
    case 'length':
      yield input === null
        ? 0
        : typeof input === 'string'
          ? [...input].length
          : typeof input === 'number'
            ? Math.abs(input)
            : typeof input === 'object'
              ? Object.keys(input).length
              : ((): never => {
                  throw new JqProblem(`boolean (${input}) has no length`);
                })();
      return;
    case 'utf8bytelength':
      yield new TextEncoder().encode(text()).length;
      return;
    case 'keys':
    case 'keys_unsorted':
      if (input === null || typeof input !== 'object')
        throw new JqProblem(`${typeOf(input)} (${show(input)}) has no keys`);
      yield Array.isArray(input)
        ? [...input.keys()]
        : name === 'keys'
          ? Object.keys(input).sort()
          : Object.keys(input);
      return;
    case 'values':
      if (input !== null) yield input;
      return;
    case 'has':
      yield typeof first(0) === 'number'
        ? (first(0) as number) < list().length
        : Object.hasOwn(input as object, first(0) as string);
      return;
    case 'contains': {
      const inside = (a: Json, b: Json): boolean =>
        typeof a === 'string' && typeof b === 'string'
          ? a.includes(b)
          : Array.isArray(a) && Array.isArray(b)
            ? b.every((y) => a.some((x) => inside(x, y)))
            : typeOf(a) === 'object' && typeOf(b) === 'object'
              ? Object.entries(b as object).every(
                  ([k, v]) =>
                    Object.hasOwn(a as object, k) && inside((a as Record<string, Json>)[k], v as Json)
                )
              : compareJson(a, b) === 0;
      yield inside(input, first(0));
      return;
    }
    case 'in':
      yield Object.hasOwn(first(0) as object, input as string);
      return;
    case 'inside':
      yield* call('contains', [{ t: 'literal', v: input }], first(0), env);
      return;
    case 'select':
      for (const v of each(0)) if (truthy(v)) yield input;
      return;
    case 'map':
      yield list().flatMap((v) => [...run(args[0], v, env)]);
      return;
    case 'map_values':
      yield Array.isArray(input)
        ? input.flatMap((v) => [...run(args[0], v, env)].slice(0, 1))
        : Object.fromEntries(
            Object.entries(input as object).flatMap(([k, v]) =>
              [...run(args[0], v as Json, env)].slice(0, 1).map((x) => [k, x])
            )
          );
      return;
    case 'recurse':
      if (!args.length) return void (yield* recurse(input));
      yield input;
      for (const v of each(0)) yield* call(name, args, v, env);
      return;
    case 'to_entries':
      yield Object.entries(input as Record<string, Json>).map(([key, value]) => ({ key, value }));
      return;
    case 'from_entries':
      yield Object.fromEntries(
        list().map((e) => {
          const o = e as Record<string, Json>;
          return [String(o.key ?? o.k ?? o.name ?? 'null'), o.value ?? o.v ?? null];
        })
      );
      return;
    case 'with_entries':
      yield* run(
        {
          t: 'pipe',
          a: { t: 'call', name: 'to_entries', args: [] },
          b: {
            t: 'pipe',
            a: { t: 'call', name: 'map', args },
            b: { t: 'call', name: 'from_entries', args: [] }
          }
        },
        input,
        env
      );
      return;
    case 'add':
      yield (args.length ? each(0) : Object.values(input ?? [])).reduce<Json>(
        (a, b) => operate('+', a, b),
        null
      );
      return;
    case 'any':
    case 'all': {
      const values = args.length ? list().flatMap((v) => [...run(args[0], v, env)]) : list();
      yield name === 'any' ? values.some(truthy) : values.every(truthy);
      return;
    }
    case 'range': {
      const [from, to, step] =
        args.length === 1
          ? [0, first(0) as number, 1]
          : [first(0) as number, first(1) as number, args[2] ? (first(2) as number) : 1];
      for (let n = from; step > 0 ? n < to : n > to; n += step) yield n;
      return;
    }
    case 'sort':
      yield [...list()].sort(compareJson);
      return;
    case 'sort_by':
      yield [...list()].sort((a, b) => compareJson(by(a), by(b)));
      return;
    case 'group_by':
    case 'unique_by':
    case 'unique': {
      const key = (v: Json): Json => (args.length ? by(v) : v);
      const groups: Json[][] = [];
      for (const v of [...list()].sort((a, b) => compareJson(key(a), key(b)))) {
        const last = groups.at(-1);
        if (last && compareJson(key(last[0]), key(v)) === 0) last.push(v);
        else groups.push([v]);
      }
      yield name === 'group_by' ? groups : groups.map((g) => g[0]);
      return;
    }
    case 'min':
    case 'max':
    case 'min_by':
    case 'max_by': {
      const key = (v: Json): Json => (args.length ? by(v) : v);
      const sorted = [...list()].sort((a, b) => compareJson(key(a), key(b)));
      yield (name.startsWith('min') ? sorted[0] : sorted.at(-1)) ?? null;
      return;
    }
    case 'reverse':
      yield typeof input === 'string'
        ? [...input].reverse().join('')
        : [...((input as Json[]) ?? [])].reverse();
      return;
    case 'flatten':
      yield (list() as unknown[]).flat(args.length ? (first(0) as number) : 100) as Json[];
      return;
    case 'first':
      yield args.length ? (each(0)[0] ?? null) : getAt(input, 0);
      return;
    case 'last':
      yield args.length ? (each(0).at(-1) ?? null) : getAt(input, -1);
      return;
    case 'nth':
      yield args.length > 1 ? (each(1)[first(0) as number] ?? null) : getAt(input, first(0));
      return;
    case 'limit': {
      let left = first(0) as number;
      if (left > 0)
        for (const v of run(args[1], input, env)) {
          yield v;
          if (--left <= 0) return;
        }
      return;
    }
    case 'index':
    case 'rindex':
    case 'indices': {
      const wanted = first(0);
      const found: number[] = [];
      if (typeof input === 'string')
        for (let i = input.indexOf(wanted as string); i >= 0; i = input.indexOf(wanted as string, i + 1))
          found.push(i);
      else list().forEach((v, i) => compareJson(v, wanted) === 0 && found.push(i));
      yield name === 'indices' ? found : ((name === 'index' ? found[0] : found.at(-1)) ?? null);
      return;
    }
    case 'del': {
      let out: Json = input;
      const doomed = [...paths(args[0], input, env)].sort((a, b) => compareJson(b, a));
      for (const path of doomed) {
        const key = path.at(-1) as string | number;
        out = setAt(out, path.slice(0, -1), (parent) =>
          Array.isArray(parent)
            ? parent.filter((_, i) => i !== ((key as number) < 0 ? parent.length + (key as number) : key))
            : parent && typeof parent === 'object'
              ? Object.fromEntries(Object.entries(parent).filter(([k]) => k !== key))
              : parent
        );
      }
      yield out;
      return;
    }
    case 'path':
      yield* paths(args[0], input, env);
      return;
    case 'paths':
      for (const path of paths({ t: 'recurse' }, input, env)) if (path.length) yield path;
      return;
    case 'getpath':
      yield (first(0) as Path).reduce<Json>((v, k) => getAt(v, k), input);
      return;
    case 'setpath':
      yield setAt(input, first(0) as Path, () => first(1));
      return;
    case 'tostring':
      yield typeof input === 'string' ? input : JSON.stringify(input);
      return;
    case 'tonumber': {
      const n = Number(input);
      if (Number.isNaN(n) || input === '')
        throw new JqProblem(`${typeOf(input)} (${show(input)}) cannot be parsed as a number`);
      yield n;
      return;
    }
    case 'tojson':
      yield JSON.stringify(input);
      return;
    case 'fromjson':
      try {
        yield JSON.parse(text()) as Json;
      } catch (error) {
        throw new JqProblem(`${reason(error)} (while parsing '${text()}')`);
      }
      return;
    case 'type':
      yield typeOf(input);
      return;
    case 'ascii_downcase':
      yield text().toLowerCase();
      return;
    case 'ascii_upcase':
      yield text().toUpperCase();
      return;
    case 'explode':
      yield [...text()].map((c) => c.codePointAt(0) ?? 0);
      return;
    case 'implode':
      yield String.fromCodePoint(...(list() as number[]));
      return;
    case 'split':
      yield args.length > 1
        ? text().split(new RegExp(first(0) as string, String(first(1) ?? '')))
        : text().split(first(0) as string);
      return;
    case 'join':
      yield list()
        .map((v) => (v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v)))
        .join(first(0) as string);
      return;
    case 'ltrimstr':
      yield typeof input === 'string' && input.startsWith(first(0) as string)
        ? input.slice((first(0) as string).length)
        : input;
      return;
    case 'rtrimstr':
      yield typeof input === 'string' && input.endsWith(first(0) as string)
        ? input.slice(0, -(first(0) as string).length)
        : input;
      return;
    case 'trim':
      yield text().trim();
      return;
    case 'startswith':
      yield text().startsWith(first(0) as string);
      return;
    case 'endswith':
      yield text().endsWith(first(0) as string);
      return;
    case 'test':
    case 'match':
    case 'capture':
    case 'scan':
    case 'sub':
    case 'gsub': {
      const flags = name === 'sub' || name === 'gsub' ? args[2] : args[1];
      const regex = new RegExp(
        toRegex(first(0) as string, 'perl').source,
        `${/i/.test(flags ? String([...run(flags, input, env)][0]) : '') ? 'i' : ''}${name === 'sub' || name === 'test' || name === 'capture' ? '' : 'g'}`
      );
      if (name === 'test') yield regex.test(text());
      else if (name === 'sub' || name === 'gsub')
        yield text().replace(regex, (...m: unknown[]) => {
          const groups = typeof m.at(-1) === 'object' ? (m.at(-1) as Record<string, Json>) : {};
          return String([...run(args[1], groups, env)][0] ?? '');
        });
      else
        for (const m of text().matchAll(new RegExp(regex.source, `${regex.flags.replace('g', '')}g`))) {
          if (name === 'capture') return void (yield { ...m.groups });
          if (name === 'scan') yield m.length > 1 ? m.slice(1) : m[0];
          else
            yield {
              offset: m.index,
              length: m[0].length,
              string: m[0],
              captures: m
                .slice(1)
                .map((c) => ({ offset: 0, length: c?.length ?? 0, string: c ?? null, name: null }))
            };
        }
      return;
    }
    case 'error':
      throw new JqProblem(args.length ? String(first(0)) : String(input), args.length ? first(0) : input);
    case 'env':
      yield* run({ t: 'var', name: '$ENV' }, input, env);
      return;
    case 'now':
      yield clock.now() / 1000;
      return;
    case 'todate':
    case 'todateiso8601':
      yield new Date((input as number) * 1000).toISOString().replace('.000Z', 'Z');
      return;
    case 'fromdate':
    case 'fromdateiso8601':
      yield Date.parse(input as string) / 1000;
      return;
    case 'numbers':
    case 'strings':
    case 'arrays':
    case 'objects':
    case 'booleans':
    case 'nulls':
      if (`${typeOf(input)}s` === name) yield input;
      return;
    case 'transpose': {
      const rows = list() as Json[][];
      yield Array.from({ length: Math.max(0, ...rows.map((r) => r.length)) }, (_, i) =>
        rows.map((r) => r[i] ?? null)
      );
      return;
    }
    case 'until': {
      let v = input;
      while (!truthy([...run(args[0], v, env)][0] ?? null)) v = [...run(args[1], v, env)][0] ?? null;
      yield v;
      return;
    }
  }
  throw new Fatal(
    `jq: error: ${name}/${args.length} is not defined at <top-level>, line 1:\njq: 1 compile error`,
    3,
    false
  );
}

/** All results of a filter for one input. */
export const jqAll = (filter: string, value: unknown, vars: Record<string, Json> = {}): Json[] => [
  ...run(parseJq(filter), value as Json, { vars: new Map(Object.entries(vars)), fns: new Map() })
];

function pretty(v: Json, indent: string, color: boolean, sort: boolean, depth = 0): string {
  const paint = (code: string, text: string): string => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
  const compact = !indent;
  const nl = compact ? '' : `\n${indent.repeat(depth + 1)}`;
  const end = compact ? '' : `\n${indent.repeat(depth)}`;
  if (v === null) return paint('1;30', 'null');
  if (typeof v === 'string') return paint('0;32', JSON.stringify(v));
  if (typeof v !== 'object') return paint('0;39', JSON.stringify(v));
  const bold = (text: string): string => paint('1;39', text);
  if (Array.isArray(v)) {
    if (!v.length) return bold('[]');
    return (
      bold('[') +
      v.map((x) => nl + pretty(x, indent, color, sort, depth + 1)).join(bold(',')) +
      bold(`${end}]`)
    );
  }
  const keys = sort ? Object.keys(v).sort() : Object.keys(v);
  if (!keys.length) return bold('{}');
  return (
    bold('{') +
    keys
      .map(
        (k) =>
          `${nl}${paint('34;1', JSON.stringify(k))}${bold(':')}${compact ? '' : ' '}${pretty(v[k], indent, color, sort, depth + 1)}`
      )
      .join(bold(',')) +
    bold(`${end}}`)
  );
}

/** Splits concatenated JSON values (jsonl, streams). */
export function parseValues(text: string): Json[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    return [JSON.parse(trimmed) as Json];
  } catch {
    const values: Json[] = [];
    let depth = 0;
    let quoted = false;
    let start = -1;
    for (let i = 0; i <= trimmed.length; i++) {
      const c = trimmed[i];
      if (quoted) {
        if (c === '\\') i++;
        else if (c === '"') quoted = false;
        if (quoted || depth || i >= trimmed.length) continue;
        values.push(JSON.parse(trimmed.slice(start, i + 1)) as Json);
        start = -1;
        continue;
      }
      if (start >= 0 && !depth && (c === undefined || /\s/.test(c))) {
        values.push(JSON.parse(trimmed.slice(start, i)) as Json);
        start = -1;
      }
      if (c === undefined || /\s/.test(c)) continue;
      if (start < 0) start = i;
      if (c === '"') quoted = true;
      else if (c === '{' || c === '[') depth++;
      else if ((c === '}' || c === ']') && --depth === 0) {
        values.push(JSON.parse(trimmed.slice(start, i + 1)) as Json);
        start = -1;
      }
    }
    if (start >= 0) JSON.parse(trimmed.slice(start));
    return values;
  }
}

export const jq: Program = async (p) => {
  // --arg and friends take two values, which getopt does not know.
  const vars = new Map<string, Json>([['$ENV', Object.entries(p.env) as unknown as Json]]);
  const args: string[] = [];
  for (let i = 0; i < p.args.length; i++) {
    const [name, value] = [p.args[i + 1], p.args[i + 2]];
    if (p.args[i] === '--arg') vars.set(`$${name}`, value);
    else if (p.args[i] === '--argjson') vars.set(`$${name}`, JSON.parse(value) as Json);
    else if (p.args[i] === '--slurpfile') vars.set(`$${name}`, parseValues(await p.textOf(value)));
    else {
      args.push(p.args[i]);
      continue;
    }
    i += 2;
  }
  const { opts, rest } = options(
    p,
    'rcsneSMCRjf:a',
    {
      'raw-output': 'r',
      'compact-output': 'c',
      slurp: 's',
      'null-input': 'n',
      'exit-status': 'e',
      'sort-keys': 'S',
      'monochrome-output': 'M',
      'color-output': 'C',
      'raw-input': 'R',
      'join-output': 'j',
      tab: 'tab',
      'indent:': 'indent',
      'from-file:': 'f'
    },
    { args, status: 2 }
  );
  const files = [...rest];
  const filter = typeof opts.f === 'string' ? await p.textOf(opts.f) : (files.shift() ?? '.');
  const tree = parseJq(filter);
  const color = !!opts.C || (p.isTty && !opts.M);
  const indent = opts.c ? '' : opts.tab ? '\t' : ' '.repeat(Number(opts.indent ?? 2));
  const env: Env = { vars, fns: new Map() };
  let text = '';
  if (!opts.n) for await (const { reader } of p.inputs(files)) text += await p.race(reader.text());
  let inputs: Json[];
  try {
    inputs = opts.n
      ? [null]
      : opts.R
        ? opts.s
          ? [text]
          : text.replace(/\n$/, '').split('\n')
        : parseValues(text);
  } catch (error) {
    p.err(
      `jq: parse error: ${reason(error).replace(/ in JSON.*| \(line.*/, '')} at line 1, column ${Math.max(1, Math.min(text.length, Number(/position (\d+)/.exec(reason(error))?.[1] ?? text.length)))}\n`
    );
    return 2;
  }
  if (opts.s && !opts.R) inputs = [inputs];
  let status = 0;
  let last: Json = null;
  for (const input of inputs)
    try {
      for (const v of run(tree, input, env)) {
        last = v;
        const shown = typeof v === 'string' && (opts.r || opts.j) ? v : pretty(v, indent, color, !!opts.S);
        p.out(shown + (opts.j ? '' : '\n'));
      }
      await p.drain();
    } catch (error) {
      if (!(error instanceof JqProblem)) throw error;
      p.err(`jq: error (at ${files[0] ?? '<stdin>'}:${text.split('\n').length - 1}): ${error.message}\n`);
      status = 5;
    }
  return status || (opts.e && !truthy(last) ? 1 : 0);
};
