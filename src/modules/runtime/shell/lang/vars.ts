/** An array may have gaps: positions that were never set are holes. */
export type Value = string | string[] | Map<string, string>;

export interface Variable {
  value: Value | undefined;
  exported?: boolean;
  readonly?: boolean;
  /** declare -i */
  integer?: boolean;
  /** declare -u, -l, -c */
  letters?: 'u' | 'l' | 'c';
  /** declare -n: the value names another variable. */
  ref?: boolean;
  /** declare -a name: an array that was never given anything, which `declare -p` shows without ()'s. */
  bare?: boolean;
  /** declare -t */
  trace?: boolean;
  /** The array is also held by the shell this one was forked from: copy it before writing. */
  shared?: boolean;
}

export const isMap = (value: Value | undefined): value is Map<string, string> => value instanceof Map;

const whole = new WeakSet<string[]>();
/** Something was taken out of the middle or put behind the end. */
export const gapped = (list: string[]): void => void whole.delete(list);
/** How many elements are set. Counted once as long as an array has no gaps. */
export function sizeOf(list: string[]): number {
  if (whole.has(list)) return list.length;
  let n = 0;
  for (let i = 0; i < list.length; i++) if (i in list) n++;
  if (n === list.length) whole.add(list);
  return n;
}
/** The elements that are set. */
export const elements = (list: string[]): string[] => list.filter(() => true);

/** The variables of one shell process. A local variable hides the outer one, which waits in its function's scope. */
export class Variables {
  constructor(
    private map = new Map<string, Variable>(),
    readonly scopes: Map<string, Variable | undefined>[] = []
  ) {}

  /** What a subshell gets: the same values, but neither sees what the other changes. */
  fork(): Variables {
    const copy = new Map<string, Variable>();
    for (const [name, variable] of this.map) {
      if (typeof variable.value === 'object') variable.shared = true;
      copy.set(name, { ...variable });
    }
    const scopes = this.scopes.map((scope) => {
      const inner = new Map<string, Variable | undefined>();
      for (const [name, variable] of scope) {
        if (variable && typeof variable.value === 'object') variable.shared = true;
        inner.set(name, variable && { ...variable });
      }
      return inner;
    });
    return new Variables(copy, scopes);
  }

  get(name: string): Variable | undefined {
    return this.map.get(name);
  }
  set(name: string, variable: Variable): void {
    this.map.set(name, variable);
  }
  delete(name: string): void {
    this.map.delete(name);
  }
  names(): string[] {
    return [...this.map.keys()].sort();
  }
  entries(): IterableIterator<[string, Variable]> {
    return this.map.entries();
  }

  /** The array or map behind a name, ready to be changed in place. */
  own<T extends string[] | Map<string, string>>(variable: Variable): T {
    if (variable.shared) {
      variable.value = isMap(variable.value) ? new Map(variable.value) : (variable.value as string[]).slice();
      variable.shared = false;
    }
    return variable.value as T;
  }

  /** Makes a name local to the function that runs; false outside of one. */
  local(name: string): boolean {
    const scope = this.scopes.at(-1);
    if (!scope) return false;
    if (!scope.has(name)) {
      const outer = this.map.get(name);
      scope.set(name, outer);
      // Exported names stay exported, and nobody gets around readonly this way.
      this.map.set(name, { value: undefined, exported: outer?.exported });
    }
    return true;
  }
  /** The variable outside of all functions: declare -g. */
  global(name: string): { get: () => Variable | undefined; set: (variable: Variable) => void } {
    const scope = this.scopes.find((s) => s.has(name));
    return scope
      ? { get: () => scope.get(name), set: (variable) => void scope.set(name, variable) }
      : { get: () => this.map.get(name), set: (variable) => void this.map.set(name, variable) };
  }
  unset(name: string): void {
    const at = this.scopes.findLastIndex((scope) => scope.has(name));
    if (at < 0) this.map.delete(name);
    else if (at === this.scopes.length - 1) this.map.set(name, { value: undefined });
    else {
      // A function that unsets its caller's local uncovers the one outside.
      const outer = this.scopes[at].get(name);
      this.scopes[at].delete(name);
      if (outer) this.map.set(name, outer);
      else this.map.delete(name);
    }
  }
  enter(): void {
    this.scopes.push(new Map());
  }
  leave(): void {
    for (const [name, before] of this.scopes.pop() ?? []) {
      if (before) this.map.set(name, before);
      else this.map.delete(name);
    }
  }
}

/** Keys in the order bash lists them: by the slot of its hash table, the newest first within one. */
export function mapKeys(map: Map<string, string>): string[] {
  let slots = 1024;
  while (map.size > slots * 2) slots *= 4;
  const encoder = new TextEncoder();
  const order = [...map.keys()].map((key, i) => {
    let hash = 2166136261;
    const plain = /^[\x00-\x7f]*$/.test(key);
    if (plain) for (let k = 0; k < key.length; k++) hash = Math.imul(hash, 16777619) ^ key.charCodeAt(k);
    else for (const byte of encoder.encode(key)) hash = Math.imul(hash, 16777619) ^ byte;
    return { key, i, slot: (hash >>> 0) & (slots - 1) };
  });
  return order.sort((a, b) => a.slot - b.slot || b.i - a.i).map((o) => o.key);
}
