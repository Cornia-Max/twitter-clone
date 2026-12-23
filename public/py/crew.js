/**
 * Large matrix products on several cores. Without shared memory (that would need headers which break what this app
 * embeds) each helper has a memory of its own and gets copies of what it needs, so this pays from a few milliseconds of
 * work on. The numbers are the same to the last bit: every element is computed by the same kernel from the same blocks.
 */
const MR = 6;
const NR = 8;
/** Copying costs more than it saves below this many operations. */
const WORTHWHILE = 2.5e8;
/** What all helpers together may hold of one product. */
const MOST_COPIED = 240e6;

/** Lets messages of the helpers in between two parts. */
const breath = () =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });

export class Crew {
  /**
   * @param {{ exports: WebAssembly.Exports, scratch: number }} kernels
   * @param {WebAssembly.Memory} memory of the interpreter
   */
  constructor(kernels, memory, base) {
    this.kernels = kernels;
    this.memory = memory;
    this.base = base;
    this.helpers = [];
    this.waiting = new Map();
    this.jobs = 0;
    // One core stays with the page, so the phone keeps scrolling while something trains.
    this.size = typeof Worker === 'undefined' ? 0 : Math.max(0, Math.min((navigator.hardwareConcurrency || 4) - 2, 6));
  }

  /** Resolves when the helpers are there; at once when they cannot be had. */
  start() {
    this.starting ??= Promise.all(
      Array.from(
        { length: this.size },
        () =>
          new Promise((resolve) => {
            const worker = new Worker(new URL('crew-member.js', this.base), { type: 'module', name: 'python-helper' });
            worker.onmessage = ({ data }) => {
              if (data.ready) this.helpers.push(worker);
              else this.waiting.get(data.id)?.(data);
              if (data.ready !== undefined) resolve();
            };
            worker.onerror = () => {
              this.helpers = this.helpers.filter((one) => one !== worker);
              for (const settle of this.waiting.values()) settle({ worker });
              resolve();
            };
          })
      )
    ).then(() => this.helpers.length);
    return this.starting;
  }

  /** Reads a PyArrayObject. */
  array(at) {
    const ints = new Int32Array(this.memory.buffer);
    const nd = ints[(at >> 2) + 3];
    const [data, dims, strides] = [ints[(at >> 2) + 2], ints[(at >> 2) + 4] >> 2, ints[(at >> 2) + 5] >> 2];
    return {
      data,
      dims: Array.from(ints.subarray(dims, dims + nd)),
      strides: Array.from(ints.subarray(strides, strides + nd), (s) => s / 4)
    };
  }

  /** How to cut a product into parts, or null when it should stay in one piece. */
  plan(a, b, out) {
    if (!this.helpers.length) {
      void this.start();
      return null;
    }
    const nd = out.dims.length;
    const [m, n] = out.dims.slice(-2);
    const k = a.dims.at(-1);
    const batch = out.dims.slice(0, -2).reduce((x, y) => x * y, 1);
    if (2 * batch * m * n * k < WORTHWHILE) return null;
    const parts = (this.helpers.length + 1) * 3;
    if (batch > 1) {
      // Every pair of matrices is a part of its own; broadcast ones are left to a single core.
      const whole = (x) => x.dims.length === nd && x.dims.every((d, i) => i >= nd - 2 || d === out.dims[i]);
      if (!whole(a) || !whole(b)) return null;
      return { by: 'batch', count: batch, step: Math.max(1, Math.ceil(batch / parts)), m, n, k, batch };
    }
    // Everybody needs the whole of the matrix that is not cut: the smaller one.
    const by = m >= n ? 'rows' : 'columns';
    if (4 * k * Math.min(m, n) * this.helpers.length > MOST_COPIED) return null;
    const unit = by === 'rows' ? MR : NR;
    const count = by === 'rows' ? m : n;
    return { by, count, step: Math.ceil(count / parts / unit) * unit, m, n, k, batch: 1 };
  }

  /** Where matrix `z` of a stack begins, in elements. */
  offset({ dims, strides }, z) {
    let at = 0;
    for (let d = dims.length - 3, rest = z; d >= 0; d--) {
      at += (rest % dims[d]) * strides[d];
      rest = Math.floor(rest / dims[d]);
    }
    return at;
  }

  /** A copy without gaps of the block at `data` (bytes) that can be handed to a helper. */
  copy(data, rs, cs, rows, cols) {
    if (cs === 1 && (rs === cols || rows === 1)) return this.memory.buffer.slice(data, data + rows * cols * 4);
    const out = new Float32Array(rows * cols);
    const from = new Float32Array(this.memory.buffer);
    let at = data >> 2;
    for (let i = 0; i < rows; i++, at += rs) {
      if (cs === 1) out.set(from.subarray(at, at + cols), i * cols);
      else for (let j = 0, p = at, q = i * cols; j < cols; j++, p += cs) out[q++] = from[p];
    }
    return out.buffer;
  }

  /** Does the part from `from` to `to` here. */
  own(plan, a, b, out, from, to) {
    const { product } = this.kernels.exports;
    const [ars, acs] = a.strides.slice(-2);
    const [brs, bcs] = b.strides.slice(-2);
    const { m, n, k } = plan;
    const run = (ad, bd, od, rows, cols) =>
      product(ad, ars, acs, bd, brs, bcs, od, n, rows, k, cols, this.kernels.scratch);
    if (plan.by === 'batch')
      for (let z = from; z < to; z++)
        run(a.data + this.offset(a, z) * 4, b.data + this.offset(b, z) * 4, out.data + z * m * n * 4, m, n);
    else if (plan.by === 'rows') run(a.data + from * ars * 4, b.data, out.data + from * n * 4, to - from, n);
    else run(a.data, b.data + from * bcs * 4, out.data + from * 4, m, to - from);
  }

  /** What a helper needs for that part. `first`: it has not got the shared matrix of this product yet. */
  order(plan, a, b, from, to, first) {
    const [ars, acs] = a.strides.slice(-2);
    const [brs, bcs] = b.strides.slice(-2);
    const { m, n, k } = plan;
    const size = to - from;
    if (plan.by === 'batch') {
      const stack = (x, rs, cs, rows, cols) => {
        const all = new Float32Array(size * rows * cols);
        for (let z = 0; z < size; z++)
          all.set(
            new Float32Array(this.copy(x.data + this.offset(x, from + z) * 4, rs, cs, rows, cols)),
            z * rows * cols
          );
        return all.buffer;
      };
      return { a: stack(a, ars, acs, m, k), b: stack(b, brs, bcs, k, n), batch: size, m, k, n };
    }
    if (plan.by === 'rows')
      return {
        a: this.copy(a.data + from * ars * 4, ars, acs, size, k),
        ...(first && { b: this.copy(b.data, brs, bcs, k, n) }),
        batch: 1,
        m: size,
        k,
        n
      };
    return {
      ...(first && { a: this.copy(a.data, ars, acs, m, k) }),
      b: this.copy(b.data + from * bcs * 4, brs, bcs, k, size),
      batch: 1,
      m,
      k,
      n: size
    };
  }

  store(plan, out, from, to, buffer) {
    const { m, n } = plan;
    const heap = new Float32Array(this.memory.buffer);
    const done = new Float32Array(buffer);
    const at = out.data >> 2;
    if (plan.by === 'batch') return heap.set(done, at + from * m * n);
    if (plan.by === 'rows') return heap.set(done, at + from * n);
    const size = to - from;
    for (let i = 0; i < m; i++) heap.set(done.subarray(i * size, (i + 1) * size), at + i * n + from);
  }

  /** Is this product worth more than one core? */
  suits(ida, idb, idout) {
    return this.size > 0 && !this.busy && !!this.plan(this.array(ida), this.array(idb), this.array(idout));
  }

  /** out += a @ b, where `out` is zeroed. */
  async matmul(ida, idb, idout) {
    const [a, b, out] = [ida, idb, idout].map((id) => this.array(id));
    const plan = this.plan(a, b, out);
    this.busy = true;
    const parts = [];
    for (let from = 0; from < plan.count; from += plan.step)
      parts.push([from, Math.min(plan.count, from + plan.step)]);
    const job = ++this.jobs;
    let open = 0;
    let finished;
    const send = (worker, first) => {
      const part = parts.shift();
      if (!part) return;
      const id = `${job}:${part[0]}`;
      const order = this.order(plan, a, b, ...part, first);
      open++;
      this.waiting.set(id, (reply) => {
        // A helper that died: its part is done here.
        if (!reply.out && reply.worker !== worker) return;
        this.waiting.delete(id);
        open--;
        if (reply.out) {
          this.store(plan, out, ...part, reply.out);
          send(worker, false);
        } else parts.push(part);
        finished?.();
      });
      worker.postMessage({ id, job, ...order }, [order.a, order.b].filter(Boolean));
    };
    try {
      // Two parts each, so that nobody waits for the next one.
      for (const worker of this.helpers) send(worker, true);
      for (const worker of this.helpers) send(worker, false);
      while (parts.length || open) {
        const part = parts.pop();
        if (part) {
          this.own(plan, a, b, out, ...part);
          await breath();
        } else
          await new Promise((resolve) => {
            finished = resolve;
          });
      }
    } finally {
      this.busy = false;
    }
  }
}
