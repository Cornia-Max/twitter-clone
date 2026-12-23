/*
 * Float32 kernels for the browser's PyTorch. Pyodide ships numpy without a BLAS, which makes matrix products about ten
 * times slower than they need to be. These run on Pyodide's own memory and take numpy arrays by object address
 * (PyArrayObject*), which saves the cost of asking numpy for every pointer. Build: ./build.sh
 */
#include <stdint.h>
#include <wasm_simd128.h>

#define EXPORT(name) __attribute__((export_name(#name)))
#define MIN(a, b) ((a) < (b) ? (a) : (b))

#ifdef RELAXED
#define MADD(a, b, c) wasm_f32x4_relaxed_madd(a, b, c)
#else
#define MADD(a, b, c) wasm_f32x4_add(wasm_f32x4_mul(a, b), c)
#endif

typedef v128_t vf;
#define SPLAT(x) wasm_f32x4_splat(x)

/* Head of numpy's PyArrayObject_fields on wasm32. */
typedef struct {
  int32_t refcount;
  void *type;
  float *data;
  int32_t nd;
  int32_t *dims;
  int32_t *strides;
} Array;

static int32_t size_of(const Array *a) {
  int32_t n = 1;
  for (int i = 0; i < a->nd; i++) n *= a->dims[i];
  return n;
}

/* ------------------------------------------------- matrix product ------------------------------------------------- */

#define MR 6
#define NR 8
#define KC 256
#define MC 96
#define NC 1024

EXPORT(gemm_scratch_bytes) int32_t gemm_scratch_bytes(void) {
  return (MC * KC + (NC + NR) * KC + MR * NR) * 4 + 64;
}

static void pack_a(const float *a, int rs, int cs, int m, int k, float *out) {
  for (int i = 0; i < m; i += MR) {
    int rows = MIN(MR, m - i);
    for (int p = 0; p < k; p++) {
      const float *src = a + i * rs + p * cs;
      int r = 0;
      for (; r < rows; r++) *out++ = src[r * rs];
      for (; r < MR; r++) *out++ = 0;
    }
  }
}

static void pack_b(const float *b, int rs, int cs, int k, int n, float *out) {
  for (int j = 0; j < n; j += NR) {
    int cols = MIN(NR, n - j);
    for (int p = 0; p < k; p++) {
      const float *src = b + p * rs + j * cs;
      if (cols == NR && cs == 1) {
        wasm_v128_store(out, wasm_v128_load(src));
        wasm_v128_store(out + 4, wasm_v128_load(src + 4));
        out += NR;
        continue;
      }
      int c = 0;
      for (; c < cols; c++) *out++ = src[c * cs];
      for (; c < NR; c++) *out++ = 0;
    }
  }
}

static void micro(int k, const float *a, const float *b, float *c, int ldc) {
  vf c00 = SPLAT(0), c01 = c00, c10 = c00, c11 = c00, c20 = c00, c21 = c00;
  vf c30 = c00, c31 = c00, c40 = c00, c41 = c00, c50 = c00, c51 = c00;
  for (int p = 0; p < k; p++) {
    vf b0 = wasm_v128_load(b), b1 = wasm_v128_load(b + 4), x;
    x = wasm_v128_load32_splat(a);
    c00 = MADD(x, b0, c00), c01 = MADD(x, b1, c01);
    x = wasm_v128_load32_splat(a + 1);
    c10 = MADD(x, b0, c10), c11 = MADD(x, b1, c11);
    x = wasm_v128_load32_splat(a + 2);
    c20 = MADD(x, b0, c20), c21 = MADD(x, b1, c21);
    x = wasm_v128_load32_splat(a + 3);
    c30 = MADD(x, b0, c30), c31 = MADD(x, b1, c31);
    x = wasm_v128_load32_splat(a + 4);
    c40 = MADD(x, b0, c40), c41 = MADD(x, b1, c41);
    x = wasm_v128_load32_splat(a + 5);
    c50 = MADD(x, b0, c50), c51 = MADD(x, b1, c51);
    a += MR, b += NR;
  }
#define ROW(i, lo, hi)                                                                                                 \
  wasm_v128_store(c + i * ldc, wasm_f32x4_add(wasm_v128_load(c + i * ldc), lo));                                       \
  wasm_v128_store(c + i * ldc + 4, wasm_f32x4_add(wasm_v128_load(c + i * ldc + 4), hi));
  ROW(0, c00, c01) ROW(1, c10, c11) ROW(2, c20, c21) ROW(3, c30, c31) ROW(4, c40, c41) ROW(5, c50, c51)
#undef ROW
}

/* c (contiguous rows, zeroed by the caller) += a @ b; strides in elements. */
static void gemm(const float *a, int ars, int acs, const float *b, int brs, int bcs, float *c, int ldc, int m, int k,
                 int n, float *scratch) {
  float *pa = scratch, *pb = pa + MC * KC, *edge = pb + (NC + NR) * KC;
  for (int jc = 0; jc < n; jc += NC) {
    int nc = MIN(NC, n - jc);
    for (int pc = 0; pc < k; pc += KC) {
      int kc = MIN(KC, k - pc);
      pack_b(b + pc * brs + jc * bcs, brs, bcs, kc, nc, pb);
      for (int ic = 0; ic < m; ic += MC) {
        int mc = MIN(MC, m - ic);
        pack_a(a + ic * ars + pc * acs, ars, acs, mc, kc, pa);
        for (int j = 0; j < nc; j += NR) {
          int cols = MIN(NR, nc - j);
          for (int i = 0; i < mc; i += MR) {
            int rows = MIN(MR, mc - i);
            float *out = c + (ic + i) * ldc + jc + j;
            if (rows == MR && cols == NR) {
              micro(kc, pa + i * kc, pb + j * kc, out, ldc);
              continue;
            }
            for (int z = 0; z < MR * NR; z++) edge[z] = 0;
            micro(kc, pa + i * kc, pb + j * kc, edge, NR);
            for (int r = 0; r < rows; r++)
              for (int q = 0; q < cols; q++) out[r * ldc + q] += edge[r * NR + q];
          }
        }
      }
    }
  }
}

/* out = a @ b with numpy's broadcasting over leading dimensions. `out` is C-contiguous and zeroed. */
EXPORT(matmul) void matmul(const Array *a, const Array *b, Array *out, float *scratch) {
  int nd = out->nd, m = out->dims[nd - 2], n = out->dims[nd - 1], k = a->dims[a->nd - 1];
  int ars = a->strides[a->nd - 2] / 4, acs = a->strides[a->nd - 1] / 4;
  int brs = b->strides[b->nd - 2] / 4, bcs = b->strides[b->nd - 1] / 4;
  int batch = 1;
  for (int i = 0; i < nd - 2; i++) batch *= out->dims[i];
  for (int z = 0; z < batch; z++) {
    int rest = z, ao = 0, bo = 0;
    for (int d = nd - 3; d >= 0; d--) {
      int at = rest % out->dims[d], ad = d - (nd - a->nd), bd = d - (nd - b->nd);
      rest /= out->dims[d];
      if (ad >= 0 && a->dims[ad] != 1) ao += at * (a->strides[ad] / 4);
      if (bd >= 0 && b->dims[bd] != 1) bo += at * (b->strides[bd] / 4);
    }
    gemm(a->data + ao, ars, acs, b->data + bo, brs, bcs, out->data + z * m * n, n, m, k, n, scratch);
  }
}

/* The same for matrices without gaps, as the helpers in public/py/crew.js get them. */
EXPORT(products) void products(const float *a, const float *b, float *out, int batch, int m, int k, int n,
                               float *scratch) {
  for (int i = 0; i < batch * m * n; i++) out[i] = 0;
  for (int z = 0; z < batch; z++)
    gemm(a + z * m * k, k, 1, b + z * k * n, n, 1, out + z * m * n, n, m, k, n, scratch);
}

/* Part of a product whose matrices lie anywhere in memory; strides in elements. */
EXPORT(product) void product(const float *a, int ars, int acs, const float *b, int brs, int bcs, float *out, int ldc,
                             int m, int k, int n, float *scratch) {
  gemm(a, ars, acs, b, brs, bcs, out, ldc, m, k, n, scratch);
}

/* Copies a matrix with any strides to one without gaps. */
EXPORT(gather) void gather(const float *a, int rs, int cs, int m, int n, float *out) {
  for (int i = 0; i < m; i++, a += rs, out += n) {
    int j = 0;
    if (cs == 1)
      for (; j + 4 <= n; j += 4) wasm_v128_store(out + j, wasm_v128_load(a + j));
    for (; j < n; j++) out[j] = a[j * cs];
  }
}

/* ------------------------------------------------ elementary functions -------------------------------------------- */

static inline vf vexp(vf given) {
  vf x = wasm_f32x4_pmax(SPLAT(-104), wasm_f32x4_pmin(SPLAT(89), given));
  vf n = wasm_f32x4_nearest(wasm_f32x4_mul(x, SPLAT(1.44269504f)));
  vf r = MADD(n, SPLAT(-0.693145752f), x);
  r = MADD(n, SPLAT(-1.42860677e-6f), r);
  vf y = SPLAT(0.00137805939f);
  y = MADD(y, r, SPLAT(0.00837312452f));
  y = MADD(y, r, SPLAT(0.0416695364f));
  y = MADD(y, r, SPLAT(0.166664720f));
  y = MADD(y, r, SPLAT(0.499999851f));
  y = MADD(y, r, SPLAT(1));
  y = MADD(y, r, SPLAT(1));
  /* Two half steps keep 2^n representable at both ends of the range. */
  v128_t e = wasm_i32x4_trunc_sat_f32x4(n), half = wasm_i32x4_shr(e, 1);
  vf s1 = wasm_i32x4_shl(wasm_i32x4_add(half, wasm_i32x4_splat(127)), 23);
  vf s2 = wasm_i32x4_shl(wasm_i32x4_add(wasm_i32x4_sub(e, half), wasm_i32x4_splat(127)), 23);
  /* pmin/pmax drop NaN; a diverging loss has to stay NaN. */
  return wasm_v128_or(wasm_f32x4_mul(wasm_f32x4_mul(y, s1), s2), wasm_f32x4_ne(given, given));
}

static inline vf vtanh(vf x) {
  vf sign = wasm_v128_and(x, SPLAT(-0.0f)), ax = wasm_f32x4_abs(x), x2 = wasm_f32x4_mul(x, x);
  vf p = SPLAT(-5.70498872745e-3f);
  p = MADD(p, x2, SPLAT(2.06390887954e-2f));
  p = MADD(p, x2, SPLAT(-5.37397155531e-2f));
  p = MADD(p, x2, SPLAT(1.33314422036e-1f));
  p = MADD(p, x2, SPLAT(-3.33332819422e-1f));
  vf small = MADD(wasm_f32x4_mul(p, x2), x, x);
  vf e = vexp(wasm_f32x4_mul(ax, SPLAT(2)));
  vf large = wasm_f32x4_sub(SPLAT(1), wasm_f32x4_div(SPLAT(2), wasm_f32x4_add(e, SPLAT(1))));
  return wasm_v128_bitselect(small, wasm_v128_or(large, sign), wasm_f32x4_lt(ax, SPLAT(0.625f)));
}

static inline vf vsigmoid(vf x) {
  vf z = vexp(wasm_f32x4_neg(wasm_f32x4_abs(x))), s = wasm_f32x4_div(z, wasm_f32x4_add(SPLAT(1), z));
  return wasm_v128_bitselect(s, wasm_f32x4_sub(SPLAT(1), s), wasm_f32x4_lt(x, SPLAT(0)));
}

/* Abramowitz-Stegun style rational erf in the form used by most float32 libraries (max error about 1.5e-7). */
static inline vf verf(vf x) {
  vf ax = wasm_f32x4_abs(x), x2 = wasm_f32x4_mul(x, x);
  vf t = wasm_f32x4_div(SPLAT(1), MADD(ax, SPLAT(0.5f), SPLAT(1)));
  vf p = SPLAT(0.17087277f);
  p = MADD(p, t, SPLAT(-0.82215223f));
  p = MADD(p, t, SPLAT(1.48851587f));
  p = MADD(p, t, SPLAT(-1.13520398f));
  p = MADD(p, t, SPLAT(0.27886807f));
  p = MADD(p, t, SPLAT(-0.18628806f));
  p = MADD(p, t, SPLAT(0.09678418f));
  p = MADD(p, t, SPLAT(0.37409196f));
  p = MADD(p, t, SPLAT(1.00002368f));
  p = MADD(p, t, SPLAT(-1.26551223f));
  vf big = wasm_f32x4_sub(SPLAT(1), wasm_f32x4_mul(t, vexp(wasm_f32x4_sub(p, x2))));
  big = wasm_v128_or(big, wasm_v128_and(x, SPLAT(-0.0f)));
  vf q = SPLAT(7.882497448008507e-05f);
  q = MADD(q, x2, SPLAT(-0.0008018855005502701f));
  q = MADD(q, x2, SPLAT(0.005189312156289816f));
  q = MADD(q, x2, SPLAT(-0.02685432881116867f));
  q = MADD(q, x2, SPLAT(0.11283597350120544f));
  q = MADD(q, x2, SPLAT(-0.3761262595653534f));
  q = MADD(q, x2, SPLAT(1.1283791065216064f));
  return wasm_v128_bitselect(wasm_f32x4_mul(q, x), big, wasm_f32x4_lt(ax, SPLAT(1)));
}

#define ROOT_HALF 0.70710678118654752f
#define INV_SQRT_2PI 0.39894228040143268f

static inline vf vgelu(vf x) {
  return wasm_f32x4_mul(wasm_f32x4_mul(x, SPLAT(0.5f)),
                        wasm_f32x4_add(SPLAT(1), verf(wasm_f32x4_mul(x, SPLAT(ROOT_HALF)))));
}
static inline vf vgelu_grad(vf x) {
  vf cdf = wasm_f32x4_mul(SPLAT(0.5f), wasm_f32x4_add(SPLAT(1), verf(wasm_f32x4_mul(x, SPLAT(ROOT_HALF)))));
  vf pdf = wasm_f32x4_mul(SPLAT(INV_SQRT_2PI), vexp(wasm_f32x4_mul(SPLAT(-0.5f), wasm_f32x4_mul(x, x))));
  return MADD(x, pdf, cdf);
}
static inline vf gelu_arg(vf x) {
  vf cube = wasm_f32x4_mul(wasm_f32x4_mul(x, x), x);
  return wasm_f32x4_mul(SPLAT(0.79788456080286535588f), MADD(cube, SPLAT(0.044715f), x));
}
static inline vf vgelu_tanh(vf x) {
  return wasm_f32x4_mul(wasm_f32x4_mul(x, SPLAT(0.5f)), wasm_f32x4_add(SPLAT(1), vtanh(gelu_arg(x))));
}
static inline vf vgelu_tanh_grad(vf x) {
  vf t = vtanh(gelu_arg(x)), x2 = wasm_f32x4_mul(x, x);
  vf inner = wasm_f32x4_mul(SPLAT(0.79788456080286535588f), MADD(x2, SPLAT(0.134145f), SPLAT(1)));
  vf left = wasm_f32x4_mul(SPLAT(0.5f), wasm_f32x4_add(SPLAT(1), t));
  vf right = wasm_f32x4_mul(wasm_f32x4_mul(SPLAT(0.5f), x), wasm_f32x4_sub(SPLAT(1), wasm_f32x4_mul(t, t)));
  return MADD(right, inner, left);
}
static inline vf vsilu(vf x) { return wasm_f32x4_mul(x, vsigmoid(x)); }
static inline vf vsilu_grad(vf x) {
  vf s = vsigmoid(x);
  return wasm_f32x4_mul(s, MADD(x, wasm_f32x4_sub(SPLAT(1), s), SPLAT(1)));
}

/* out = f(x), or f(x) * g when `g` is given. All arrays contiguous and of the same size. */
#define UNARY(name, f)                                                                                                 \
  static void name(const float *x, const float *g, float *out, int n) {                                                \
    int i = 0;                                                                                                         \
    for (; i + 4 <= n; i += 4) {                                                                                       \
      vf y = f(wasm_v128_load(x + i));                                                                                 \
      wasm_v128_store(out + i, g ? wasm_f32x4_mul(y, wasm_v128_load(g + i)) : y);                                      \
    }                                                                                                                  \
    if (i < n) {                                                                                                       \
      float tx[4] = {0}, tg[4] = {0};                                                                                  \
      for (int j = i; j < n; j++) tx[j - i] = x[j], tg[j - i] = g ? g[j] : 1;                                          \
      vf y = wasm_f32x4_mul(f(wasm_v128_load(tx)), wasm_v128_load(tg));                                                \
      wasm_v128_store(tx, y);                                                                                          \
      for (int j = i; j < n; j++) out[j] = tx[j - i];                                                                  \
    }                                                                                                                  \
  }
UNARY(u_exp, vexp)
UNARY(u_tanh, vtanh)
UNARY(u_sigmoid, vsigmoid)
UNARY(u_erf, verf)
UNARY(u_gelu, vgelu)
UNARY(u_gelu_grad, vgelu_grad)
UNARY(u_gelu_tanh, vgelu_tanh)
UNARY(u_gelu_tanh_grad, vgelu_tanh_grad)
UNARY(u_silu, vsilu)
UNARY(u_silu_grad, vsilu_grad)

EXPORT(unary) void unary(int op, const Array *x, const Array *g, Array *out) {
  const float *gd = g ? g->data : 0;
  int n = size_of(x);
  switch (op) {
  case 0: u_exp(x->data, gd, out->data, n); break;
  case 1: u_tanh(x->data, gd, out->data, n); break;
  case 2: u_sigmoid(x->data, gd, out->data, n); break;
  case 3: u_erf(x->data, gd, out->data, n); break;
  case 4: u_gelu(x->data, gd, out->data, n); break;
  case 5: u_gelu_grad(x->data, gd, out->data, n); break;
  case 6: u_gelu_tanh(x->data, gd, out->data, n); break;
  case 7: u_gelu_tanh_grad(x->data, gd, out->data, n); break;
  case 8: u_silu(x->data, gd, out->data, n); break;
  case 9: u_silu_grad(x->data, gd, out->data, n); break;
  }
}

/* ---------------------------------------------- normalisation over the last axis ---------------------------------- */

EXPORT(softmax) void softmax(const Array *x, Array *out) {
  int n = x->dims[x->nd - 1], rows = n ? size_of(x) / n : 0;
  for (int r = 0; r < rows; r++) {
    const float *in = x->data + r * n;
    float *o = out->data + r * n, top = in[0], sum = 0;
    for (int i = 1; i < n; i++) top = in[i] > top ? in[i] : top;
    if (!(top > -3.4e38f && top < 3.4e38f)) {
      for (int i = 0; i < n; i++) ((int32_t *)o)[i] = 0x7fc00000;
      continue;
    }
    vf shift = SPLAT(top), total = SPLAT(0), low = SPLAT(-87);
    int i = 0;
    for (; i + 4 <= n; i += 4) {
      vf d = wasm_f32x4_sub(wasm_v128_load(in + i), shift);
      vf y = wasm_v128_andnot(vexp(d), wasm_f32x4_lt(d, low));
      total = wasm_f32x4_add(total, y);
      wasm_v128_store(o + i, y);
    }
    for (; i < n; i++) {
      vf d = SPLAT(in[i] - top);
      o[i] = wasm_f32x4_extract_lane(wasm_v128_andnot(vexp(d), wasm_f32x4_lt(d, low)), 0);
      sum += o[i];
    }
    sum += wasm_f32x4_extract_lane(total, 0) + wasm_f32x4_extract_lane(total, 1) + wasm_f32x4_extract_lane(total, 2) +
           wasm_f32x4_extract_lane(total, 3);
    vf inv = SPLAT(1 / sum);
    for (i = 0; i + 4 <= n; i += 4) wasm_v128_store(o + i, wasm_f32x4_mul(wasm_v128_load(o + i), inv));
    for (; i < n; i++) o[i] *= 1 / sum;
  }
}

static inline float lanes(vf x) {
  return wasm_f32x4_extract_lane(x, 0) + wasm_f32x4_extract_lane(x, 1) + wasm_f32x4_extract_lane(x, 2) +
         wasm_f32x4_extract_lane(x, 3);
}

/* Gradient of softmax: y * (g - sum(g * y)) * scale per row. */
EXPORT(softmax_grad) void softmax_grad(const Array *g, const Array *y, float scale, Array *out) {
  int n = y->dims[y->nd - 1], rows = n ? size_of(y) / n : 0;
  for (int r = 0; r < rows; r++) {
    const float *gd = g->data + r * n, *yd = y->data + r * n;
    float *o = out->data + r * n, sum = 0;
    vf total = SPLAT(0), sc = SPLAT(scale);
    int i = 0;
    for (; i + 4 <= n; i += 4) total = MADD(wasm_v128_load(gd + i), wasm_v128_load(yd + i), total);
    for (; i < n; i++) sum += gd[i] * yd[i];
    sum += lanes(total);
    vf vs = SPLAT(sum);
    for (i = 0; i + 4 <= n; i += 4)
      wasm_v128_store(o + i, wasm_f32x4_mul(wasm_f32x4_mul(wasm_v128_load(yd + i), sc),
                                            wasm_f32x4_sub(wasm_v128_load(gd + i), vs)));
    for (; i < n; i++) o[i] = yd[i] * scale * (gd[i] - sum);
  }
}

/* Attention weights from raw scores, in place: softmax(scores * scale), with nothing from the future when `causal`. */
EXPORT(attend) void attend(Array *x, float scale, int causal) {
  int n = x->dims[x->nd - 1], m = x->dims[x->nd - 2], rows = n ? size_of(x) / n : 0;
  for (int r = 0; r < rows; r++) {
    float *o = x->data + r * n, top = -__builtin_inff(), sum = 0;
    int seen = causal ? MIN(n, r % m + 1) : n, bad = 0, i = 0;
    for (; i < seen; i++) {
      o[i] *= scale;
      top = o[i] > top ? o[i] : top;
      bad |= o[i] != o[i];
    }
    for (i = seen; i < n; i++) o[i] = 0;
    if (bad || !(top > -3.4e38f && top < 3.4e38f)) {
      for (i = 0; i < n; i++) ((int32_t *)o)[i] = 0x7fc00000;
      continue;
    }
    vf shift = SPLAT(top), total = SPLAT(0), low = SPLAT(-87);
    for (i = 0; i + 4 <= seen; i += 4) {
      vf d = wasm_f32x4_sub(wasm_v128_load(o + i), shift);
      vf y = wasm_v128_andnot(vexp(d), wasm_f32x4_lt(d, low));
      total = wasm_f32x4_add(total, y);
      wasm_v128_store(o + i, y);
    }
    for (; i < seen; i++) {
      vf d = SPLAT(o[i] - top);
      o[i] = wasm_f32x4_extract_lane(wasm_v128_andnot(vexp(d), wasm_f32x4_lt(d, low)), 0);
      sum += o[i];
    }
    sum = 1 / (sum + lanes(total));
    vf inv = SPLAT(sum);
    for (i = 0; i + 4 <= seen; i += 4) wasm_v128_store(o + i, wasm_f32x4_mul(wasm_v128_load(o + i), inv));
    for (; i < seen; i++) o[i] *= sum;
  }
}

/* Gradients of layer normalisation. `w`, `gx`, `gw` and `gb` may be missing; gw and gb are zeroed by the caller. */
EXPORT(layer_norm_grad) void layer_norm_grad(const Array *g, const Array *w, const Array *xhat, const Array *inv, int n,
                                             Array *gx, Array *gw, Array *gb) {
  int rows = size_of(xhat) / n;
  const float *wd = w ? w->data : 0;
  for (int r = 0; r < rows; r++) {
    const float *gd = g->data + r * n, *hd = xhat->data + r * n;
    int i = 0;
    if (gw || gb) {
      float *ws = gw ? gw->data : 0, *bs = gb ? gb->data : 0;
      for (; i + 4 <= n; i += 4) {
        vf gr = wasm_v128_load(gd + i);
        if (ws) wasm_v128_store(ws + i, MADD(gr, wasm_v128_load(hd + i), wasm_v128_load(ws + i)));
        if (bs) wasm_v128_store(bs + i, wasm_f32x4_add(gr, wasm_v128_load(bs + i)));
      }
      for (; i < n; i++) {
        if (ws) ws[i] += gd[i] * hd[i];
        if (bs) bs[i] += gd[i];
      }
    }
    if (!gx) continue;
    float *o = gx->data + r * n, mean = 0, along = 0;
    vf vm = SPLAT(0), va = SPLAT(0);
    for (i = 0; i + 4 <= n; i += 4) {
      vf s = wasm_v128_load(gd + i);
      if (wd) s = wasm_f32x4_mul(s, wasm_v128_load(wd + i));
      vm = wasm_f32x4_add(vm, s), va = MADD(s, wasm_v128_load(hd + i), va);
      wasm_v128_store(o + i, s);
    }
    for (; i < n; i++) o[i] = wd ? gd[i] * wd[i] : gd[i], mean += o[i], along += o[i] * hd[i];
    mean = (mean + lanes(vm)) / n, along = (along + lanes(va)) / n;
    float s = inv->data[r];
    vf vmean = SPLAT(mean), valong = SPLAT(-along), vs = SPLAT(s);
    for (i = 0; i + 4 <= n; i += 4) {
      vf y = MADD(valong, wasm_v128_load(hd + i), wasm_f32x4_sub(wasm_v128_load(o + i), vmean));
      wasm_v128_store(o + i, wasm_f32x4_mul(y, vs));
    }
    for (; i < n; i++) o[i] = (o[i] - mean - along * hd[i]) * s;
  }
}

/* xhat = (x - mean) / sqrt(var + eps), inv = 1 / sqrt(var + eps) per row. */
EXPORT(standardize) void standardize(const Array *x, int n, float eps, Array *xhat, Array *inv) {
  int rows = size_of(x) / n;
  for (int r = 0; r < rows; r++) {
    const float *in = x->data + r * n;
    float *o = xhat->data + r * n, mean = 0, var = 0;
    vf acc = SPLAT(0);
    int i = 0;
    for (; i + 4 <= n; i += 4) acc = wasm_f32x4_add(acc, wasm_v128_load(in + i));
    for (; i < n; i++) mean += in[i];
    mean += wasm_f32x4_extract_lane(acc, 0) + wasm_f32x4_extract_lane(acc, 1) + wasm_f32x4_extract_lane(acc, 2) +
            wasm_f32x4_extract_lane(acc, 3);
    mean /= n;
    vf m = SPLAT(mean);
    acc = SPLAT(0);
    for (i = 0; i + 4 <= n; i += 4) {
      vf d = wasm_f32x4_sub(wasm_v128_load(in + i), m);
      acc = MADD(d, d, acc);
      wasm_v128_store(o + i, d);
    }
    for (; i < n; i++) o[i] = in[i] - mean, var += o[i] * o[i];
    var += wasm_f32x4_extract_lane(acc, 0) + wasm_f32x4_extract_lane(acc, 1) + wasm_f32x4_extract_lane(acc, 2) +
           wasm_f32x4_extract_lane(acc, 3);
    float s = 1 / __builtin_sqrtf(var / n + eps);
    inv->data[r] = s;
    vf vs = SPLAT(s);
    for (i = 0; i + 4 <= n; i += 4) wasm_v128_store(o + i, wasm_f32x4_mul(wasm_v128_load(o + i), vs));
    for (; i < n; i++) o[i] *= s;
  }
}

/* ------------------------------------------------- gathers and updates -------------------------------------------- */

/* table[index[i]] += rows[i] for contiguous rows of width n. */
EXPORT(index_add) void index_add(Array *table, const int32_t *index, int step, const Array *rows, int count, int n) {
  for (int r = 0; r < count; r++) {
    float *t = table->data + index[r * step] * n;
    const float *s = rows->data + r * n;
    int i = 0;
    for (; i + 4 <= n; i += 4)
      wasm_v128_store(t + i, wasm_f32x4_add(wasm_v128_load(t + i), wasm_v128_load(s + i)));
    for (; i < n; i++) t[i] += s[i];
  }
}

/* One Adam(W) update of a flat parameter; decay is already folded in by the caller (keep = 1 - lr * wd). */
EXPORT(adam) void adam(Array *p, const Array *g, Array *m, Array *v, float b1, float b2, float step, float root_bias,
                       float eps, float keep, float l2) {
  int n = size_of(p), i = 0;
  float *pd = p->data, *md = m->data, *vd = v->data;
  const float *gd = g->data;
  vf vb1 = SPLAT(b1), c1 = SPLAT(1 - b1), vb2 = SPLAT(b2), c2 = SPLAT(1 - b2), rb = SPLAT(1 / root_bias);
  for (; i + 4 <= n; i += 4) {
    vf x = wasm_v128_load(pd + i), gr = MADD(SPLAT(l2), x, wasm_v128_load(gd + i));
    vf mm = MADD(vb1, wasm_v128_load(md + i), wasm_f32x4_mul(c1, gr));
    vf vv = MADD(vb2, wasm_v128_load(vd + i), wasm_f32x4_mul(c2, wasm_f32x4_mul(gr, gr)));
    wasm_v128_store(md + i, mm), wasm_v128_store(vd + i, vv);
    vf den = MADD(wasm_f32x4_sqrt(vv), rb, SPLAT(eps));
    wasm_v128_store(pd + i, wasm_f32x4_sub(wasm_f32x4_mul(x, SPLAT(keep)),
                                           wasm_f32x4_div(wasm_f32x4_mul(SPLAT(step), mm), den)));
  }
  for (; i < n; i++) {
    float gr = gd[i] + l2 * pd[i];
    md[i] = b1 * md[i] + (1 - b1) * gr;
    vd[i] = b2 * vd[i] + (1 - b2) * gr * gr;
    pd[i] = pd[i] * keep - step * md[i] / (__builtin_sqrtf(vd[i]) / root_bias + eps);
  }
}

/* -------------------------------------------------- random numbers ------------------------------------------------ */

/* The state of numpy's MT19937, which has the stream of PyTorch's CPU generator. */
typedef struct {
  uint32_t key[624];
  int32_t pos;
} Twister;

static void twist(Twister *t) {
  uint32_t *k = t->key;
#define STEP(i, next, far)                                                                                             \
  {                                                                                                                    \
    uint32_t y = (k[i] & 0x80000000u) | (k[next] & 0x7fffffffu);                                                       \
    k[i] = k[far] ^ (y >> 1) ^ (-(y & 1) & 0x9908b0dfu);                                                               \
  }
  for (int i = 0; i < 227; i++) STEP(i, i + 1, i + 397)
  for (int i = 227; i < 623; i++) STEP(i, i + 1, i - 227)
  STEP(623, 0, 396)
#undef STEP
  t->pos = 0;
}
static inline uint32_t word(Twister *t) {
  if (t->pos >= 624) twist(t);
  uint32_t y = t->key[t->pos++];
  y ^= y >> 11;
  y ^= (y << 7) & 0x9d2c5680u;
  y ^= (y << 15) & 0xefc60000u;
  return y ^ (y >> 18);
}

/* Uniform in [0, 1) with 24 bits, one word each. */
EXPORT(uniform) void uniform(Twister *t, float *out, int n) {
  for (int i = 0; i < n; i++) out[i] = (float)(word(t) & 0xffffffu) * 0x1p-24f;
}

/* out = x * value where a uniform double is below p, else 0; mask gets value or 0. Two words each. */
EXPORT(drop) void drop(Twister *t, const Array *x, double p, float value, Array *mask, Array *out) {
  int n = size_of(x);
  uint64_t limit = (uint64_t)__builtin_ceil(p * 0x1p53);
  for (int i = 0; i < n; i++) {
    uint64_t high = word(t), r = (high << 32 | word(t)) & 0x1fffffffffffffull;
    float m = r < limit ? value : 0;
    mask->data[i] = m;
    out->data[i] = x->data[i] * m;
  }
}
