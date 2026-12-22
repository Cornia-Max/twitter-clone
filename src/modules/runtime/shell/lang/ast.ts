/** Syntax tree of a bash script. */
export type Part =
  /** Plain text. `q`: it was quoted, so no globbing, splitting or tilde. */
  | { t: 'lit'; v: string; q: boolean }
  | {
      t: 'var';
      q: boolean;
      name: string;
      index?: Word;
      length?: boolean;
      indirect?: boolean;
      op?: string;
      arg?: Word;
      arg2?: Word;
    }
  | { t: 'cmd'; q: boolean; body: Script }
  | { t: 'arith'; q: boolean; expr: Word }
  /** <(...) and >(...) */
  | { t: 'proc'; dir: '<' | '>'; body: Script; q: false };

export interface Word {
  parts: Part[];
}

export interface Redirect {
  /** Which descriptor; undefined for the default of the operator, 'both' for &> */
  fd?: number | 'both';
  op: '<' | '>' | '>>' | '>|' | '<<' | '<<<' | '<&' | '>&' | '<>';
  target: Word;
}

export interface Assign {
  name: string;
  index?: Word;
  append: boolean;
  value: Word | Word[];
}

export type Command =
  | { t: 'simple'; assigns: Assign[]; words: Word[]; redirects: Redirect[]; line: number }
  | { t: 'subshell' | 'group'; body: Script; redirects: Redirect[] }
  | { t: 'if'; arms: { test: Script; body: Script }[]; otherwise?: Script; redirects: Redirect[] }
  | { t: 'for'; name: string; words: Word[] | null; body: Script; redirects: Redirect[] }
  | { t: 'cfor'; init: Word; test: Word; step: Word; body: Script; redirects: Redirect[] }
  | { t: 'while'; until: boolean; test: Script; body: Script; redirects: Redirect[] }
  | {
      t: 'case';
      subject: Word;
      arms: { patterns: Word[]; body: Script; end: string }[];
      redirects: Redirect[];
    }
  | { t: 'function'; name: string; body: Command; redirects: Redirect[] }
  | { t: 'cond'; expr: Cond; redirects: Redirect[] }
  | { t: 'arith'; expr: Word; redirects: Redirect[] };

export type Cond =
  | { t: 'not'; a: Cond }
  | { t: 'and' | 'or'; a: Cond; b: Cond }
  | { t: 'unary'; op: string; a: Word }
  | { t: 'binary'; op: string; a: Word; b: Word };

export interface Pipeline {
  commands: Command[];
  negate: boolean;
  timed: boolean;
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
