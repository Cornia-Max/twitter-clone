import type {
  Assign,
  Command,
  Cond,
  Pipeline,
  Redirect,
  Script,
  SimpleCommand,
  Statement,
  Word
} from './ast';

/** Commands written out the way bash does it: `declare -f`, `type`, BASH_COMMAND. */

const word = (w: Word | undefined): string => w?.raw ?? '';

export function assignText({ name, index, append, value }: Assign): string {
  const left = `${name}${index ? `[${word(index)}]` : ''}${append ? '+' : ''}=`;
  if (!Array.isArray(value)) return left + word(value);
  return `${left}(${value.map((i) => `${i.index ? `[${word(i.index)}]${i.append ? '+' : ''}=` : ''}${word(i.value)}`).join(' ')})`;
}

function redirectText({ fd, into, op, target, here }: Redirect): string {
  const left = into ? `{${into}}` : fd === undefined ? '' : String(fd);
  if (here) return `${left}<<${here.strip ? '-' : ''}${word(target)}`;
  if (fd === 'both') return `&${op} ${word(target)}`;
  if (op === '>&' || op === '<&') {
    if (/^(\d+-?|-)$/.test(word(target))) return `${left || (op === '>&' ? 1 : 0)}${op}${word(target)}`;
    return op === '>&' && !left
      ? `&> ${word(target)}`
      : `${left || (op === '>&' ? 1 : 0)}${op}${word(target)}`;
  }
  return `${left}${op} ${word(target)}`;
}

export function simpleText({ assigns, words, redirects }: SimpleCommand): string {
  return [...assigns.map(assignText), ...words.map(word), ...redirects.map(redirectText)].join(' ');
}

export function condText(c: Cond): string {
  switch (c.t) {
    case 'not':
      return `! ${condText(c.a)}`;
    case 'group':
      return `( ${condText(c.a)} )`;
    case 'and':
      return `${condText(c.a)} && ${condText(c.b)}`;
    case 'or':
      return `${condText(c.a)} || ${condText(c.b)}`;
    case 'unary':
      return `${c.op} ${word(c.a)}`;
    default:
      return `${word(c.a)} ${c.op} ${word(c.b)}`;
  }
}

class Printer {
  private pending: string[] = [];
  /** Outside of a function the commands of a list follow each other on one line. */
  constructor(private readonly flat = false) {}

  /** Bodies of here-documents follow the line they are named on. */
  private here(list: Redirect[]): void {
    for (const { here } of list) if (here) this.pending.push(`${here.body}${here.end}\n`);
  }
  private flush(): string {
    return this.pending.length ? `\n${this.pending.splice(0).join('')}` : '';
  }

  script(script: Script, indent: number): string {
    const { statements } = script;
    let out = '';
    for (const [i, statement] of statements.entries()) {
      out += this.statement(statement, indent);
      const last = i === statements.length - 1;
      if (statement.background) out += last ? ' &' : ' & ';
      const bodies = this.flush();
      if (last) out += bodies ? bodies.replace(/\n$/, '') : '';
      else if (statement.background) out = bodies ? out.trimEnd() + bodies + pad(indent) : out;
      else if (this.flat && !bodies) out += '; ';
      else out += `${bodies || ';\n'}${pad(indent)}`;
    }
    return out;
  }
  statement({ first, rest }: Statement, indent: number): string {
    return (
      this.pipeline(first, indent) + rest.map((r) => ` ${r.op} ${this.pipeline(r.pipeline, indent)}`).join('')
    );
  }
  pipeline({ commands, negate, timed, posix, both }: Pipeline, indent: number): string {
    return (
      (timed ? `time ${posix ? '-p ' : ''}` : '') +
      (negate ? '! ' : '') +
      commands
        .map(
          (c, i) => this.command(c, indent) + (i < commands.length - 1 ? `${both[i] ? ' 2>&1' : ''} | ` : '')
        )
        .join('')
    );
  }
  /** A list inside `do`, `then` and the like: every command ends with a semicolon. */
  private block(script: Script, indent: number): string {
    const text = this.script(script, indent);
    return `${pad(indent)}${text}${/\n$/.test(text) || script.statements.at(-1)?.background ? '' : ';'}\n`;
  }
  command(command: Command, indent: number): string {
    this.here(command.redirects);
    if (command.t === 'simple') return simpleText(command);
    const tail = command.redirects.map((r) => ` ${redirectText(r)}`).join('');
    const inner = indent + 4;
    switch (command.t) {
      case 'group':
        return `{ \n${pad(inner)}${this.script(command.body, inner)}\n${pad(indent)}}${tail}`;
      case 'subshell':
        return `( ${this.script(command.body, indent)} )${tail}`;
      case 'if': {
        const [arm, ...arms] = command.arms;
        let out = `if ${this.script(arm.test, indent)}; then\n${this.block(arm.body, inner)}`;
        if (arms.length)
          out += `${pad(indent)}else\n${pad(inner)}${this.command({ ...command, arms, redirects: [] }, inner)};\n`;
        else if (command.otherwise) out += `${pad(indent)}else\n${this.block(command.otherwise, inner)}`;
        return `${out}${pad(indent)}fi${tail}`;
      }
      case 'while':
        return `${command.until ? 'until' : 'while'} ${this.script(command.test, indent)}; do\n${this.block(command.body, inner)}${pad(indent)}done${tail}`;
      case 'for':
      case 'select':
        return `${command.t} ${command.name} in ${command.words ? command.words.map(word).join(' ') : '"$@"'};\n${pad(indent)}do\n${this.block(command.body, inner)}${pad(indent)}done${tail}`;
      case 'cfor':
        return `for ((${[command.init, command.test, command.step].map((w) => word(w) || '1').join('; ')}))\n${pad(indent)}do\n${this.block(command.body, inner)}${pad(indent)}done${tail}`;
      case 'case':
        return `case ${word(command.subject)} in \n${command.arms
          .map(
            (a) =>
              `${pad(inner)}${a.patterns.map(word).join(' | ')})\n${a.body.statements.length ? `${pad(inner + 4)}${this.script(a.body, inner + 4)}\n` : ''}${pad(inner)}${a.end || ';;'}\n`
          )
          .join('')}${pad(indent)}esac${tail}`;
      case 'function':
        return `function ${command.name} () \n${pad(indent)}${this.command(command.body, indent)}`;
      case 'cond':
        return `[[ ${condText(command.expr)} ]]${tail}`;
      case 'arith':
        return `((${word(command.expr)}))${tail}`;
      case 'coproc':
        return `coproc ${command.name} ${this.command(command.body, indent)}`;
    }
  }
}
const pad = (n: number): string => ' '.repeat(n);

export const functionText = (name: string, body: Command): string => {
  const block: Command =
    body.t === 'group' ? body : { t: 'group', body: scriptOf(body), redirects: [], line: 0 };
  return `${name} () \n${new Printer().command(block, 0)}`;
};
const scriptOf = (command: Command): Script => ({
  statements: [
    {
      first: { commands: [command], negate: false, timed: false, both: [] },
      rest: [],
      background: false,
      source: ''
    }
  ]
});
export const statementText = (statement: Statement): string => new Printer().statement(statement, 0);
/** What BASH_COMMAND holds while a command runs. */
export function commandText(command: Command): string {
  switch (command.t) {
    case 'simple':
      return simpleText(command);
    case 'for':
    case 'select':
      return `${command.t} ${command.name} in ${command.words ? command.words.map(word).join(' ') : '"$@"'}`;
    case 'case':
      return `case ${word(command.subject)} in `;
    default:
      return new Printer(true).command(command, 0);
  }
}
