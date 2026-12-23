import type { Commit } from './objects';

/* The lines at the left of `git log --graph`, drawn the way graph.c of git does it: every commit goes through the same
   states, and lanes move towards the left by one place per line. */

type State = 'padding' | 'commit' | 'expand' | 'merged' | 'collapse';
interface Lane {
  sha: string;
  color: number;
}
type Node = Pick<Commit, 'sha' | 'parents'>;

const COLORS = ['31', '32', '33', '34', '35', '36', '1;31', '1;32', '1;33', '1;34', '1;35', '1;36'];

/** Children before their parents, and one line of history after the other instead of mixed by date. */
export function inGraphOrder<T extends Node>(commits: T[]): T[] {
  const bySha = new Map(commits.map((c) => [c.sha, c]));
  const waiting = new Map(commits.map((c) => [c.sha, 0]));
  for (const { parents } of commits)
    for (const sha of parents) if (waiting.has(sha)) waiting.set(sha, (waiting.get(sha) ?? 0) + 1);
  const stack = commits.filter(({ sha }) => !waiting.get(sha)).reverse();
  const out: T[] = [];
  for (let next = stack.pop(); next; next = stack.pop()) {
    out.push(next);
    for (const sha of next.parents) {
      const left = waiting.get(sha);
      if (left === undefined) continue;
      waiting.set(sha, left - 1);
      if (left === 1) stack.push(bySha.get(sha) as T);
    }
  }
  return out;
}

class Graph {
  private sha = '';
  private parents: string[] = [];
  private lanes: Lane[] = [];
  private next: Lane[] = [];
  private mapping: number[] = [];
  private oldMapping: number[] = [];
  private width = 0;
  private row = 0;
  private at = 0;
  private lastAt = 0;
  /** 0: the first parent lies left of the commit, 1: below it. */
  private layout = 0;
  private added = 0;
  private lastAdded = 0;
  private color = COLORS.length - 1;
  private state: State = 'padding';
  private last: State = 'padding';
  constructor(private readonly colored: boolean) {}

  get finished(): boolean {
    return this.state === 'padding';
  }
  update({ sha, parents }: Node): void {
    this.sha = sha;
    this.parents = parents;
    this.lastAt = this.at;
    this.arrange();
    this.row = 0;
    this.state = this.needsRoom() ? 'expand' : 'commit';
  }
  private get dashes(): number {
    return this.parents.length + this.layout - 3;
  }
  /** A merge of many needs rows above it, so that the lanes at its right can step aside. */
  private needsRoom(): boolean {
    return this.parents.length >= 3 && this.at < this.lanes.length - 1 && this.row < this.dashes * 2;
  }
  private arrange(): void {
    this.lanes = this.next;
    this.next = [];
    this.mapping = [];
    this.width = 0;
    this.lastAdded = this.added;
    this.added = 0;
    let seen = false;
    const known = this.lanes.some((lane) => lane.sha === this.sha);
    for (let i = 0; i <= this.lanes.length; i++) {
      if (i === this.lanes.length && seen) break;
      const sha = i === this.lanes.length ? this.sha : this.lanes[i].sha;
      if (sha !== this.sha) {
        this.place(sha, -1);
        continue;
      }
      seen = true;
      this.at = i;
      this.layout = -1;
      for (const parent of this.parents) {
        if (this.parents.length > 1 || !known) this.color = (this.color + 1) % COLORS.length;
        this.place(parent, i);
      }
      if (!this.parents.length) this.width += 2;
    }
  }
  private place(sha: string, from: number): void {
    let i = this.next.findIndex((lane) => lane.sha === sha);
    if (i < 0)
      i =
        this.next.push({ sha, color: this.lanes.find((lane) => lane.sha === sha)?.color ?? this.color }) - 1;
    let to: number;
    if (this.parents.length > 1 && from > -1 && this.layout === -1) {
      const distance = from - i;
      const shift = distance > 1 ? 2 * distance - 3 : 1;
      this.layout = distance > 0 ? 0 : 1;
      this.added = this.parents.length + this.layout - 2;
      to = this.width + (this.layout - 1) * shift;
      this.width += 2 * this.layout;
    } else if (this.added > 0 && i === this.mapping[this.width - 2]) {
      to = this.width - 2;
      this.added = -1;
    } else {
      to = this.width;
      this.width += 2;
    }
    this.mapping[to] = i;
  }
  private get settled(): boolean {
    return this.mapping.every((target, i) => target === undefined || target < 0 || target === i >> 1);
  }

  /** The next line. `commit`: it is the one the commit itself stands on. */
  line(): { text: string; commit: boolean } {
    const { state } = this;
    const cells = {
      padding: () => this.padding(),
      expand: () => this.expanding(),
      commit: () => this.commit(),
      merged: () => this.merged(),
      collapse: () => this.collapsing()
    }[state]();
    return { text: this.print(cells), commit: state === 'commit' };
  }
  /** The empty line between two commits. */
  between(): string {
    if (this.state !== 'commit') return this.line().text;
    const cells = this.lanes.flatMap((lane): Cell[] => [
      ['|', lane],
      [lane.sha === this.sha && this.parents.length > 2 ? ' '.repeat((this.parents.length - 2) * 2) : ' ']
    ]);
    this.last = 'padding';
    return this.print(cells);
  }
  private print(cells: Cell[]): string {
    const length = cells.reduce((n, [text]) => n + text.length, 0);
    return (
      cells
        .map(([text, lane]) => (lane && this.colored ? `\x1b[${COLORS[lane.color]}m${text}\x1b[m` : text))
        .join('') + ' '.repeat(Math.max(0, this.width - length))
    );
  }
  private go(state: State): void {
    this.last = this.state;
    this.state = state;
  }
  private padding(): Cell[] {
    return this.next.flatMap((lane): Cell[] => [['|', lane], [' ']]);
  }
  private expanding(): Cell[] {
    const out: Cell[] = [];
    let seen = false;
    for (const [i, lane] of this.lanes.entries()) {
      if (lane.sha === this.sha) {
        seen = true;
        out.push(['|', lane], [' '.repeat(this.row)]);
      } else if (seen && (this.row || (this.last === 'merged' && this.lastAt < i))) out.push(['\\', lane]);
      else out.push(['|', lane]);
      out.push([' ']);
    }
    this.row++;
    if (!this.needsRoom()) this.go('commit');
    return out;
  }
  private commit(): Cell[] {
    const out: Cell[] = [];
    let seen = false;
    for (let i = 0; i <= this.lanes.length; i++) {
      const lane = this.lanes[i] as Lane | undefined;
      if (!lane && seen) break;
      if (!lane || lane.sha === this.sha) {
        seen = true;
        out.push(['*']);
        for (let k = 0; k < this.dashes; k++) {
          const target = this.next[this.mapping[(this.at + k + 2) * 2]];
          out.push(['-', target], [k === this.dashes - 1 ? '.' : '-', target]);
        }
      } else if (seen && this.added > 1) out.push(['\\', lane]);
      else if (seen && this.added === 1)
        out.push([this.last === 'merged' && this.lastAdded > 0 && this.lastAt < i ? '\\' : '|', lane]);
      else if (this.last === 'collapse' && this.oldMapping[2 * i + 1] === i && this.mapping[2 * i] < i)
        out.push(['/', lane]);
      else out.push(['|', lane]);
      out.push([' ']);
    }
    this.go(this.parents.length > 1 ? 'merged' : this.settled ? 'padding' : 'collapse');
    return out;
  }
  private merged(): Cell[] {
    const out: Cell[] = [];
    let seen = false;
    let across: Lane | undefined;
    for (let i = 0; i <= this.lanes.length; i++) {
      const lane = this.lanes[i] as Lane | undefined;
      if (!lane && seen) break;
      const sha = lane?.sha ?? this.sha;
      if (sha === this.sha) {
        seen = true;
        let shape = this.layout;
        for (const [k, parent] of this.parents.entries()) {
          out.push([['/', '|', '\\'][shape], this.next.find((one) => one.sha === parent)]);
          if (shape < 2) shape++;
          else if (this.added > 0 || k < this.parents.length - 1) out.push([' ']);
        }
        if (!this.added) out.push([' ']);
      } else if (seen) out.push([this.added > 0 ? '\\' : '|', lane], [' ']);
      else {
        out.push(['|', lane]);
        if (this.layout || i !== this.at - 1) out.push(across ? ['_', across] : [' ']);
      }
      if (sha === this.parents[0]) across = lane;
    }
    this.go(this.settled ? 'padding' : 'collapse');
    return out;
  }
  private collapsing(): Cell[] {
    const old = this.mapping;
    let size = old.length;
    const now: number[] = Array.from({ length: size }, () => -1);
    let edge = -1;
    let target = -1;
    const level = (i: number, to: number, crossing: boolean): void => {
      if (edge !== -1) return;
      edge = crossing ? i - 1 : i;
      target = to;
      for (let j = to * 2 + 3; j < i - 2; j += 2) now[j] = to;
    };
    for (let i = 0; i < size; i++) {
      const to = old[i] ?? -1;
      if (to < 0) continue;
      if (to * 2 === i) now[i] = to;
      else if (now[i - 1] < 0) {
        now[i - 1] = to;
        level(i, to, false);
      } else if (now[i - 1] !== to) {
        now[i - 2] = to;
        level(i, to, true);
      }
    }
    this.oldMapping = [...now];
    if (now[size - 1] < 0) size = now.length = size - 1;
    const out: Cell[] = [];
    let level2 = false;
    for (let i = 0; i < size; i++) {
      const to = now[i];
      if (to < 0) out.push([' ']);
      else if (to * 2 === i) out.push(['|', this.next[to]]);
      else if (to === target && i !== edge - 1) {
        if (i !== to * 2 + 3) now[i] = -1;
        level2 = true;
        out.push(['_', this.next[to]]);
      } else {
        if (level2 && i < edge) now[i] = -1;
        out.push(['/', this.next[to]]);
      }
    }
    this.mapping = now;
    if (this.settled) this.go('padding');
    else this.last = this.state;
    return out;
  }
}
type Cell = [text: string, lane?: Lane];

/**
 * The commits with their graph at the left. `apart`: with an empty line between two commits, as in the long format.
 * Parents are those that belong to the picture; the texts may have many lines.
 */
export function drawGraph(
  commits: { sha: string; parents: string[]; text: string }[],
  { apart, colored }: { apart: boolean; colored: boolean }
): string {
  const graph = new Graph(colored);
  let out = '';
  for (const [k, commit] of commits.entries()) {
    graph.update(commit);
    if (k && apart) out += `${graph.between()}\n`;
    for (;;) {
      const { text, commit: here } = graph.line();
      out += text;
      if (here) break;
      out += '\n';
    }
    for (const [i, line] of commit.text.replace(/\n$/, '').split('\n').entries())
      out += `${i ? graph.line().text : ''}${line}\n`;
    while (!graph.finished) out += `${graph.line().text}\n`;
  }
  return out;
}
