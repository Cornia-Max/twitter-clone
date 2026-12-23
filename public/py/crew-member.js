/** One helper of crew.js: multiplies the matrices it is sent. */
const memory = new WebAssembly.Memory({ initial: 32, maximum: 32768 });
const STACK = 65536;

async function load() {
  const imports = {
    env: {
      memory,
      __indirect_function_table: new WebAssembly.Table({ initial: 8, element: 'anyfunc' }),
      __stack_pointer: new WebAssembly.Global({ value: 'i32', mutable: true }, STACK),
      __memory_base: new WebAssembly.Global({ value: 'i32', mutable: false }, STACK),
      __table_base: new WebAssembly.Global({ value: 'i32', mutable: false }, 0)
    }
  };
  for (const file of ['kernels-fma.wasm', 'kernels.wasm']) {
    try {
      const bytes = await (await fetch(new URL(file, self.location.href))).arrayBuffer();
      const { exports } = (await WebAssembly.instantiate(bytes, imports)).instance;
      exports.__wasm_apply_data_relocs?.();
      return exports;
    } catch {
      // The first file needs relaxed SIMD, which not every browser has.
    }
  }
  return null;
}

const kernels = load().then((exports) => {
  self.postMessage({ ready: !!exports });
  return exports;
});
const SCRATCH = STACK * 2;
let shared = { job: 0, a: null, b: null };

self.onmessage = async ({ data }) => {
  const { id, job, batch, m, k, n } = data;
  const exports = await kernels;
  // The matrix that is not cut comes with the first part of a product.
  if (job !== shared.job) shared = { job, a: null, b: null };
  shared.a = data.a ?? shared.a;
  shared.b = data.b ?? shared.b;
  const [a, b] = [new Float32Array(shared.a), new Float32Array(shared.b)];
  const start = (SCRATCH + exports.gemm_scratch_bytes() + 63) & ~63;
  const at = [start, start + a.byteLength, start + a.byteLength + b.byteLength];
  const size = batch * m * n * 4;
  const missing = at[2] + size - memory.buffer.byteLength;
  if (missing > 0) memory.grow(Math.ceil(missing / 65536));
  const heap = new Float32Array(memory.buffer);
  heap.set(a, at[0] >> 2);
  heap.set(b, at[1] >> 2);
  exports.products(at[0], at[1], at[2], batch, m, k, n, SCRATCH);
  const out = memory.buffer.slice(at[2], at[2] + size);
  self.postMessage({ id, out }, [out]);
};
