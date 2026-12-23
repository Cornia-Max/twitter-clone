"""Float32 kernels: WebAssembly SIMD when the browser provides them (kernels.c), plain numpy otherwise."""
import math

import numpy as np

F32 = np.dtype(np.float32)
_js = None
_scratch = 0
_relaxed = False

try:
    import _mirror
    from _mirror import kernels as _loaded
    if _loaded is not None:
        _js, _scratch = _loaded.exports, _loaded.scratch
        _js_matmul, _js_unary, _js_softmax = _js.matmul, _js.unary, _js.softmax
        _js_standardize, _js_index_add, _js_adam = _js.standardize, _js.index_add, _js.adam
        _js_softmax_grad, _js_attend, _js_layer_norm_grad = _js.softmax_grad, _js.attend, _js.layer_norm_grad
        _js_uniform, _js_drop, _js_suits, _js_spread = _js.uniform, _js.drop, _loaded.suits, _loaded.spread
except ImportError:
    pass


def available():
    return _js is not None


def gather():
    """Waits for the helpers that share large products, so that they are there when somebody measures. How many came."""
    if _js is None or not _mirror.can_wait():
        return 0
    return _mirror.wait(_loaded.gather)


def _plain(a):
    return a.dtype == F32 and a.flags.c_contiguous


def matmul(a, b):
    if _js is None or min(a.ndim, b.ndim) < 2 or a.dtype != F32 or b.dtype != F32 or a.shape[-2] * b.size < 1500:
        return np.matmul(a, b)
    shape = None
    if b.ndim == 2 and a.ndim > 2 and a.flags.c_contiguous:
        shape = a.shape[:-1] + (b.shape[-1],)
        a = a.reshape(-1, a.shape[-1])
    if a.ndim == 2 and b.ndim == 2:
        out = np.zeros((a.shape[0], b.shape[1]), F32)
    else:
        lead = np.broadcast_shapes(a.shape[:-2], b.shape[:-2])
        out = np.zeros(lead + (a.shape[-2], b.shape[-1]), F32)
    if out.size and a.size:
        # Big ones go to several cores, where Python can wait for them.
        if a.shape[-1] * out.size > 1.2e8 and _js_suits(id(a), id(b), id(out)) and _mirror.can_wait():
            _mirror.wait(_js_spread, id(a), id(b), id(out))
        else:
            _js_matmul(id(a), id(b), id(out), _scratch)
    return out if shape is None else out.reshape(shape)


def _erf64(x):
    x = np.asarray(x, np.float64)
    ax = np.abs(x)
    # Series below 2, continued fraction above: both to double precision.
    out = np.empty_like(ax)
    small = ax < 2.4
    s = ax[small]
    term, total = s.copy(), s.copy()
    for n in range(1, 60):
        term = term * (-s * s) / n
        total = total + term / (2 * n + 1)
    out[small] = 2 / math.sqrt(math.pi) * total
    big = np.minimum(ax[~small], 27.0)
    f = np.zeros_like(big)
    for k in range(60, 0, -1):
        f = k / 2 / (big + f)
    out[~small] = 1 - np.exp(-big * big) / math.sqrt(math.pi) / (big + f)
    out[np.isnan(ax)] = np.nan
    return np.copysign(out, x)


_ROOT_HALF = math.sqrt(0.5)
_PDF = 1 / math.sqrt(2 * math.pi)
_TANH_SCALE = math.sqrt(2 / math.pi)


def _sigmoid(x):
    z = np.exp(-np.abs(x))
    s = z / (1 + z)
    return np.where(x < 0, s, 1 - s).astype(x.dtype, copy=False)


def _erf(x):
    return _erf64(x).astype(x.dtype)


def _gelu(x):
    return (x * 0.5 * (1 + _erf64(x * _ROOT_HALF))).astype(x.dtype)


def _gelu_grad(x):
    return (0.5 * (1 + _erf64(x * _ROOT_HALF)) + x * _PDF * np.exp(-0.5 * x * x)).astype(x.dtype)


def _gelu_tanh(x):
    return 0.5 * x * (1 + np.tanh(_TANH_SCALE * (x + 0.044715 * x * x * x)))


def _gelu_tanh_grad(x):
    t = np.tanh(_TANH_SCALE * (x + 0.044715 * x * x * x))
    return 0.5 * (1 + t) + 0.5 * x * (1 - t * t) * _TANH_SCALE * (1 + 0.134145 * x * x)


def _silu_grad(x):
    s = _sigmoid(x)
    return s * (1 + x * (1 - s))


def _unary(code, plain):
    def run(x, g=None):
        if _js is not None and x.size > 256 and _plain(x) and (g is None or (_plain(g) and g.shape == x.shape)):
            out = np.empty(x.shape, F32)
            _js_unary(code, id(x), 0 if g is None else id(g), id(out))
            return out
        out = plain(x)
        return out if g is None else out * g
    return run


exp = _unary(0, np.exp)
tanh = _unary(1, np.tanh)
sigmoid = _unary(2, _sigmoid)
erf = _unary(3, _erf)
gelu = _unary(4, _gelu)
gelu_grad = _unary(5, _gelu_grad)
gelu_tanh = _unary(6, _gelu_tanh)
gelu_tanh_grad = _unary(7, _gelu_tanh_grad)
silu = _unary(8, lambda x: x * _sigmoid(x))
silu_grad = _unary(9, _silu_grad)


def softmax(x, axis=-1):
    last = axis in (-1, x.ndim - 1)
    if _js is not None and x.dtype == F32 and x.size > 128:
        y = x if last else np.moveaxis(x, axis, -1)
        if not y.flags.c_contiguous:
            y = np.ascontiguousarray(y)
        out = np.empty(y.shape, F32)
        _js_softmax(id(y), id(out))
        return out if last else np.moveaxis(out, -1, axis)
    if x.shape and x.shape[axis] == 0:
        return x.copy()
    with np.errstate(invalid='ignore'):
        e = np.exp(x - x.max(axis, keepdims=True))
    return e / e.sum(axis, keepdims=True)


def softmax_grad(g, y, axis, scale=1.0):
    if _js is not None and axis == y.ndim - 1 and y.size > 128 and _plain(y) and _plain(g) and g.shape == y.shape:
        out = np.empty(y.shape, F32)
        _js_softmax_grad(id(g), id(y), scale, id(out))
        return out
    gy = g * y
    out = gy - y * gy.sum(axis, keepdims=True)
    return out if scale == 1 else out * y.dtype.type(scale)


def attend(scores, scale, causal):
    """softmax(scores * scale) over the last axis, in place; with `causal` nothing looks ahead. None: do it yourself."""
    if _js is None or not _plain(scores) or not scores.size:
        return None
    _js_attend(id(scores), scale, int(causal))
    return scores


def layer_norm_grad(g, w, xhat, inv, n, needs):
    """Gradients for (x, weight, bias) as far as needed; None when the arrays do not qualify."""
    g = np.ascontiguousarray(g)
    if _js is None or not all(_plain(a) for a in (g, xhat, inv) + (() if w is None else (w,))):
        return None
    out = [np.empty(xhat.shape, F32) if needs[0] else None, *(np.zeros(n, F32) if need else None for need in needs[1:])]
    _js_layer_norm_grad(id(g), 0 if w is None else id(w), id(xhat), id(inv), n, *(0 if a is None else id(a) for a in out))
    return out


def standardize(x, n, eps):
    """x: (rows, n). Returns the normalised rows and 1/sqrt(var + eps) as (rows, 1)."""
    if _js is not None and _plain(x):
        out, inv = np.empty(x.shape, F32), np.empty((x.shape[0], 1), F32)
        if x.size:
            _js_standardize(id(x), n, eps, id(out), id(inv))
        return out, inv
    centred = x - x.mean(-1, keepdims=True)
    inv = 1 / np.sqrt((centred * centred).mean(-1, keepdims=True) + eps)
    return centred * inv, inv.astype(x.dtype, copy=False)


def index_add(table, index, rows):
    """table[index[i]] += rows[i] for 2-D table and rows."""
    if _js is not None and _plain(table) and rows.dtype == F32:
        index = np.ascontiguousarray(index, np.int32)
        rows = np.ascontiguousarray(rows)
        if index.size:
            _js_index_add(id(table), index.ctypes.data, 1, id(rows), index.size, table.shape[1])
        return table
    np.add.at(table, index, rows)
    return table


def adam(p, g, m, v, b1, b2, step, root_bias, eps, keep, l2):
    """In-place Adam update. Returns False when the arrays do not qualify."""
    if _js is None or not (_plain(p) and _plain(g) and _plain(m) and _plain(v)):
        return False
    _js_adam(id(p), id(g), id(m), id(v), b1, b2, step, root_bias, eps, keep, l2)
    return True


def uniform(state, n):
    """n uniform float32 numbers from the generator whose state lies at that address, or None."""
    if _js is None:
        return None
    out = np.empty(n, F32)
    _js_uniform(state, out.ctypes.data, n)
    return out


def drop(state, x, keep, value):
    """(x * mask, mask), where mask is `value` with probability `keep` and 0 otherwise; None when x does not qualify."""
    if _js is None or not _plain(x):
        return None
    mask, out = np.empty(x.shape, F32), np.empty(x.shape, F32)
    _js_drop(state, id(x), keep, value, id(mask), id(out))
    return out, mask
