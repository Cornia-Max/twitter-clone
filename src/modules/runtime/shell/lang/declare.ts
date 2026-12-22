import { doubleQuote, listQuote, traceQuote } from './escapes';
import { ExpansionProblem, subscriptOf } from './expand';
import { parse, parseSubscript, SyntaxProblem } from './parser';
import { isMap } from './vars';
import { Fatal } from '../host/proc';
import type { Assign, Item } from './ast';
import type { Builtin } from './builtins';
import type { Io, Shell } from './shell';
import type { Variable } from './vars';

const LETTERS = 'aAcfFgiIlnprtux';

interface Wanted {
  who: string;
  on: Set<string>;
  off: Set<string>;
  names: { text: string; given?: Assign }[];
}

function wanted(
  who: string,
  args: string[],
  given: Map<number, Assign> | undefined,
  allowed: string
): Wanted {
  const [on, off] = [new Set<string>(), new Set<string>()];
  let i = 0;
  for (; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      i++;
      break;
    }
    if (!/^[-+]./.test(arg)) break;
    for (const letter of arg.slice(1)) {
      if (!allowed.includes(letter))
        throw new Fatal(`${arg[0]}${letter}: invalid option\n${USAGE[who] ?? USAGE.declare}`, 2);
      (arg[0] === '-' ? on : off).add(letter);
    }
  }
  return { who, on, off, names: args.slice(i).map((text, k) => ({ text, given: given?.get(i + k) })) };
}
const USAGE: Record<string, string> = {
  declare:
    'declare: usage: declare [-aAfFgiIlnrtux] [name[=value] ...] or declare -p [-aAfFilnrtux] [name ...]',
  local: 'local: usage: local [option] name[=value] ...',
  export: 'export: usage: export [-fn] [name[=value] ...] or export -p',
  readonly: 'readonly: usage: readonly [-aAf] [name[=value] ...] or readonly -p'
};

function printVariable(sh: Shell, name: string, io: Io): void {
  io.stdout.write(`declare -${sh.attributes(name) || '-'} ${sh.shown(name)}\n`);
}

/** Turns one value into another kind, as declare -a, -A do for a variable that has one. */
function shape(sh: Shell, name: string, kind: 'a' | 'A'): void {
  const variable = sh.rawVariable(name);
  const value = variable?.value;
  if (kind === 'A') {
    if (isMap(value)) return;
    if (Array.isArray(value)) throw new Fatal(`${name}: cannot convert indexed to associative array`);
    sh.shape(name, new Map(value === undefined ? [] : [['0', value]]));
    if (value === undefined) sh.mark(name, { bare: true });
  } else if (!Array.isArray(value)) {
    if (isMap(value)) throw new Fatal(`${name}: cannot convert associative to indexed array`);
    sh.shape(name, value === undefined ? [] : [value]);
    if (value === undefined) sh.mark(name, { bare: true });
  }
}

async function declareNames(sh: Shell, w: Wanted, io: Io, local: boolean): Promise<number> {
  const { who, on, off, names } = w;
  let status = 0;
  const complain = (message: string): void => {
    sh.complain(io, `${who}: ${message}`);
    status = 1;
  };
  for (const { text, given } of names) {
    const match = /^([A-Za-z_]\w*)(?:\[([\s\S]*?)\])?(?:(\+?=)([\s\S]*))?$/.exec(text);
    if (!match) {
      complain(`\`${text}': not a valid identifier`);
      continue;
    }
    const [, name, index, op, value] = match;
    try {
      if (local && !on.has('g')) sh.local(name, on.has('I') || sh.shopt.localvar_inherit);
      const ref = sh.isRef(name) && !on.has('n') && !off.has('n');
      const real = ref ? sh.target(name) : name;
      const run = async (): Promise<void> => {
        const before = sh.rawVariable(real);
        if (before?.readonly && (op || off.has('r') || on.has('a') || on.has('A'))) {
          if (op || off.has('r')) {
            if (who !== 'readonly' && who !== 'export') throw new Fatal(`${real}: readonly variable`);
            sh.complain(io, `${real}: readonly variable`);
            status = 1;
            return;
          }
        }
        const flags: Omit<Variable, 'value'> = {};
        if (on.has('i')) flags.integer = true;
        if (off.has('i')) flags.integer = undefined;
        if (on.has('u')) flags.letters = 'u';
        if (on.has('l')) flags.letters = 'l';
        if (on.has('c')) flags.letters = 'c';
        if (on.has('u') && on.has('l')) flags.letters = undefined;
        if ((off.has('u') && before?.letters === 'u') || (off.has('l') && before?.letters === 'l'))
          flags.letters = undefined;
        if (on.has('t')) flags.trace = true;
        if (off.has('t')) flags.trace = undefined;
        if (off.has('n')) flags.ref = undefined;
        if (Object.keys(flags).length || !before) sh.mark(real, flags);
        if (on.has('n')) {
          if (op && !/^[A-Za-z_]\w*(\[[\s\S]+\])?$/.test(value))
            throw new Fatal(`\`${value}': invalid variable name for name reference`);
          if (op && value === name) {
            if (sh.frames.length === 0 || !local)
              throw new Fatal(`${name}: nameref variable self references not allowed`);
            sh.complain(io, `warning: ${name}: circular name reference`);
          }
          sh.mark(name, { ref: true, ...(op ? ({ value } as object) : {}) });
        } else {
          let items: Item[] | undefined = given && Array.isArray(given.value) ? given.value : undefined;
          // declare -a "x=(a b)": the text is an array after all.
          if (
            !items &&
            op &&
            index === undefined &&
            (on.has('a') || on.has('A') || typeof before?.value === 'object') &&
            /^\([\s\S]*\)$/.test(value)
          ) {
            const [command] = parse(`${name}=${value}`).statements[0].first.commands;
            if (command.t === 'simple' && Array.isArray(command.assigns[0]?.value))
              items = command.assigns[0].value;
          }
          if (on.has('A')) shape(sh, real, 'A');
          else if (on.has('a') || (index !== undefined && !sh.keyed(real))) shape(sh, real, 'a');
          if (items) {
            if (!on.has('A') && !on.has('a') && typeof sh.rawVariable(real)?.value !== 'object')
              shape(sh, real, 'a');
            await sh.assignItems(real, items, op === '+=');
          } else if (op) {
            const key = index === undefined ? undefined : await subscriptOf(real, parseSubscript(index), sh);
            if (sh.options.xtrace && (who === 'export' || who === 'readonly'))
              await sh.trace(
                io,
                `${text.slice(0, text.length - value.length)}${value ? traceQuote(value) : ''}`
              );
            sh.assignText(real, value, key, op === '+=');
          }
        }
        if (on.has('x')) sh.mark(real, { exported: true });
        if (off.has('x')) sh.mark(real, { exported: undefined });
        if (on.has('r')) sh.mark(real, { readonly: true });
      };
      if (on.has('g')) await sh.globally(real, run);
      else await run();
    } catch (error) {
      if (error instanceof ExpansionProblem || error instanceof Fatal) complain(error.message);
      else if (error instanceof SyntaxProblem) complain(`${text}: ${error.message}`);
      else throw error;
    }
  }
  return status;
}

function declareFunctions(sh: Shell, w: Wanted, io: Io): number {
  const { on, off, names } = w;
  const list = names.length ? names.map((n) => n.text) : [...sh.functions.keys()].sort();
  let status = 0;
  for (const name of list) {
    const own = sh.functions.get(name);
    if (!own) {
      if (on.has('x') || on.has('r')) sh.complain(io, `${w.who}: ${name}: not a function`);
      status = 1;
      continue;
    }
    if (names.length && (on.has('x') || off.has('x') || on.has('r') || on.has('t'))) {
      if (on.has('x')) own.exported = true;
      if (off.has('x')) own.exported = false;
      if (on.has('t')) own.trace = true;
    } else if (on.has('F'))
      io.stdout.write(
        names.length
          ? sh.shopt.extdebug
            ? `${name} ${own.body.line} ${own.source}\n`
            : `${name}\n`
          : `declare -f${own.exported ? 'x' : ''} ${name}\n`
      );
    else if (!on.has('x') || own.exported) {
      io.stdout.write(`${sh.functionSource(name)}\n`);
      if (own.exported) io.stdout.write(`declare -fx ${name}\n`);
    }
  }
  return status;
}

/** `set` without arguments. */
export function listAll(sh: Shell, io: Io, functions: boolean): void {
  for (const name of sh.names()) {
    const value = sh.rawVariable(name)?.value;
    if (value === undefined) continue;
    io.stdout.write(`${typeof value === 'string' ? `${name}=${listQuote(value)}` : sh.shown(name)}\n`);
  }
  if (functions)
    for (const name of [...sh.functions.keys()].sort()) io.stdout.write(`${sh.functionSource(name)}\n`);
}

const declare =
  (who: string): Builtin =>
  async (sh, args, io, _, given) => {
    const w = wanted(who, args, given, who === 'local' ? LETTERS : LETTERS);
    if (w.on.has('f') || w.on.has('F')) return declareFunctions(sh, w, io);
    const inside = sh.inFunction;
    if (w.names.length && !w.on.has('p')) return declareNames(sh, w, io, inside);
    if (w.names.length) {
      let status = 0;
      for (const { text } of w.names) {
        if (sh.rawVariable(text)) printVariable(sh, text, io);
        else if (sh.param(text) !== undefined && /^[A-Z]/.test(text))
          io.stdout.write(`declare -- ${text}=${doubleQuote(sh.param(text) as string)}\n`);
        else {
          sh.complain(io, `${who}: ${text}: not found`);
          status = 1;
        }
      }
      return status;
    }
    const letters = [...w.on].filter((l) => !'pgI'.includes(l));
    if (!letters.length && !w.on.has('p')) {
      listAll(sh, io, true);
      return 0;
    }
    for (const name of sh.allNames())
      if (letters.every((l) => sh.attributes(name).includes(l))) printVariable(sh, name, io);
    return 0;
  };

export const DECLARE: Record<string, Builtin> = {
  declare: declare('declare'),
  typeset: declare('typeset'),
  async local(sh, args, io, _, given) {
    if (!sh.inFunction) throw new Fatal('can only be used in a function');
    if (args.includes('-')) {
      sh.keepOptions();
      args = args.filter((a) => a !== '-');
      if (!args.length) return 0;
    }
    const w = wanted('local', args, given, LETTERS);
    if (w.names.length && !w.on.has('p')) return declareNames(sh, { ...w, off: w.off }, io, true);
    for (const name of w.names.length ? w.names.map((n) => n.text) : sh.locals()) printVariable(sh, name, io);
    return 0;
  },
  async export(sh, args, io, _, given) {
    const w = wanted('export', args, given, 'fnp');
    if (w.on.has('f'))
      return declareFunctions(
        sh,
        { ...w, on: w.on.has('n') ? new Set() : new Set(['x']), off: new Set(w.on.has('n') ? ['x'] : []) },
        io
      );
    if (!w.names.length) {
      for (const name of sh.allNames()) if (sh.rawVariable(name)?.exported) printVariable(sh, name, io);
      return 0;
    }
    const remove = w.on.has('n');
    return declareNames(
      sh,
      { ...w, on: new Set(remove ? [] : ['x']), off: new Set(remove ? ['x'] : []) },
      io,
      false
    );
  },
  async readonly(sh, args, io, _, given) {
    const w = wanted('readonly', args, given, 'aAfp');
    if (w.on.has('f')) return declareFunctions(sh, { ...w, on: new Set(['r']) }, io);
    if (!w.names.length) {
      for (const name of sh.allNames()) if (sh.rawVariable(name)?.readonly) printVariable(sh, name, io);
      return 0;
    }
    w.on.add('r');
    return declareNames(sh, w, io, false);
  },
  async unset(sh, args, io) {
    let status = 0;
    let mode = '';
    let i = 0;
    for (; /^-[fvn]+$/.test(args[i] ?? ''); i++) mode += args[i].slice(1);
    if (args[i] === '--') i++;
    for (const text of args.slice(i)) {
      const found = /^([A-Za-z_]\w*)(?:\[([\s\S]+)\])?$/.exec(text);
      try {
        if (mode.includes('f')) sh.functions.delete(text);
        else if (!found) {
          if (sh.functions.has(text) && !mode) sh.functions.delete(text);
          else throw new Fatal(`\`${text}': not a valid identifier`);
        } else if (mode.includes('n')) sh.variables.unset(found[1]);
        else if (found[2] !== undefined) {
          const { value } = sh.variable(found[1]) ?? {};
          if (/^[@*]$/.test(found[2]) && !isMap(value)) sh.unset(found[1]);
          else if (value !== undefined)
            sh.unset(found[1], await subscriptOf(sh.target(found[1]), parseSubscript(found[2]), sh));
        } else if (!sh.rawVariable(text) && !mode) sh.functions.delete(text);
        else sh.unset(text);
      } catch (error) {
        if (!(error instanceof ExpansionProblem || error instanceof Fatal)) throw error;
        sh.complain(io, `unset: ${error.message}`);
        status = 1;
      }
    }
    return status;
  }
};
