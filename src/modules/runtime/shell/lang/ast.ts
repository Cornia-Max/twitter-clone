/** Syntax tree of a bash script. */
export interface VarPart {
  t: 'var';
  q: boolean;
  name: string;
  /** What stands between the brackets of ${name[...]}. */
  index?: Word;
  length?: boolean;
  indirect?: boolean;
  op?: string;
  arg?: Word;
  arg2?: Word;
  /** ${...} that is no valid substitution: only an error once it is expanded. */
  bad?: string;
}
export type Part =
  /** Plain text. `q`: it was quoted, so no globbing, splitting or tilde. */
  | { t: 'lit'; v: string; q: boolean }
  | VarPart
  | { t: 'cmd'; q: boolean; body: Script }
  | { t: 'arith'; q: boolean; expr: Word }
  /** <(...) and >(...) */
  | { t: 'proc'; dir: '<' | '>'; body: Script; q: false };

export interface Word {
  parts: Part[];
  /** As it stands in the script. */
  raw?: string;
  /** `export a=b`: an argument that is an assignment. */
  assign?: Assign;
}

export interface Redirect {
  /** Which descriptor; undefined for the default of the operator, 'both' for &> */
  fd?: number | 'both';
  /** {name}>file: the shell picks a free number and stores it. */
  into?: string;
  op: '<' | '>' | '>>' | '>|' | '<<' | '<<<' | '<&' | '>&' | '<>';
  target: Word;
  /** Text of a here-document; expanded when it is used, unless its delimiter was quoted. */
  here?: { body: string; quoted: boolean; end: string; strip: boolean; word?: Word };
}

export interface Item {
  index?: Word;
  append?: boolean;
  value: Word;
}
export interface Assign {
  name: string;
  index?: Word;
  append: boolean;
  value: Word | Item[];
}

interface Common {
  redirects: Redirect[];
  line: number;
}
export type SimpleCommand = Common & { t: 'simple'; assigns: Assign[]; words: Word[] };
export type CompoundCommand = Common &
  (
    | { t: 'subshell' | 'group'; body: Script }
    | { t: 'if'; arms: { test: Script; body: Script }[]; otherwise?: Script }
    | { t: 'for' | 'select'; name: string; words: Word[] | null; body: Script }
    | { t: 'cfor'; init: Word; test: Word; step: Word; body: Script }
    | { t: 'while'; until: boolean; test: Script; body: Script }
    | { t: 'case'; subject: Word; arms: { patterns: Word[]; body: Script; end: string }[] }
    | { t: 'function'; name: string; body: Command }
    | { t: 'cond'; expr: Cond }
    | { t: 'arith'; expr: Word }
    | { t: 'coproc'; name: string; body: Command }
  );
export type Command = SimpleCommand | CompoundCommand;

export type Cond =
  | { t: 'not' | 'group'; a: Cond }
  | { t: 'and' | 'or'; a: Cond; b: Cond }
  | { t: 'unary'; op: string; a: Word }
  | { t: 'binary'; op: string; a: Word; b: Word };

export interface Pipeline {
  commands: Command[];
  negate: boolean;
  /** One command of a pipeline, which gets its own shell: how it ends is the pipeline's business. */
  piece?: boolean;
  timed: boolean;
  /** time -p */
  posix?: boolean;
  /** stderr goes down the pipe too (|&), per link. */
  both: boolean[];
}

export interface Statement {
  first: Pipeline;
  rest: { op: '&&' | '||'; pipeline: Pipeline }[];
  background: boolean;
  /** As typed, for `jobs`. */
  source: string;
}

export interface Script {
  statements: Statement[];
}
