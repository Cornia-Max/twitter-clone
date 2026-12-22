"""Elementwise operations, reductions, comparisons and matrix products."""
import math
import numbers
from collections import namedtuple

import numpy as np

from . import _abstract as AB, _kern, _sim
from ._autograd import ABS, G, OUT, node_class, rec
from ._dtypes import (CPU, _default, as_dtype, bool_, cast, float32, float64, from_np, int64, promote_types, uint8)
from ._tensor import Tensor, _dim, alias, count, full, tensor, wrap

ndarray = np.ndarray
F64 = np.dtype(np.float64)


# -- helpers that work on arrays and on tensors ----------------------------------------------------------------------------------
def unbroadcast(g, shape):
    if g is None or tuple(g.shape) == shape:
        return g
    lead = len(g.shape) - len(shape)
    axes = tuple(range(lead)) + tuple(i + lead for i, d in enumerate(shape) if d == 1 and g.shape[i + lead] != 1)
    if isinstance(g, ndarray):
        return g.sum(axes, keepdims=True).reshape(shape) if axes else g.reshape(shape)
    return g.sum(axes, keepdim=True).reshape(shape) if axes else g.reshape(shape)


def poly(np_fn, name):
    """np_fn for arrays, the method `name` for tensors."""
    def call(x, *args):
        return np_fn(x, *args) if isinstance(x, ndarray) or not isinstance(x, Tensor) else getattr(x, name)(*args)
    return call


_exp, _log = poly(np.exp, 'exp'), poly(np.log, 'log')
_sin, _cos, _sign, _abs = poly(np.sin, 'sin'), poly(np.cos, 'cos'), poly(np.sign, 'sign'), poly(np.abs, 'abs')
_sinh, _cosh, _sqrt = poly(np.sinh, 'sinh'), poly(np.cosh, 'cosh'), poly(np.sqrt, 'sqrt')
_conj = poly(np.conj, 'conj')


def swap(x):
    return x.swapaxes(-1, -2) if isinstance(x, ndarray) else x.transpose(-2, -1)


def expand_to(g, shape, dims, keepdim):
    """Undo a reduction over `dims` by broadcasting."""
    if not keepdim and len(shape):
        kept = tuple(1 if i in dims else d for i, d in enumerate(shape))
        g = g.reshape(kept)
    return np.broadcast_to(g, shape) if isinstance(g, ndarray) or not isinstance(g, Tensor) else g.expand(shape)


# -- operand handling ------------------------------------------------------------------------------------------------------------
def category(t):
    return t.dtype.kind


def result_dtype(a, b):
    """PyTorch's rule: tensors with dimensions outrank 0-d tensors of the same category."""
    da, db = a.dtype, b.dtype
    if da is db:
        return da
    na, nb = bool(a._s), bool(b._s)
    if na == nb:
        return promote_types(da, db)
    strong, weak = (da, db) if na else (db, da)
    if weak.kind <= strong.kind:
        return strong
    return promote_types(strong, weak) if weak.kind == 3 and strong is float64 else weak


def mismatch(a, b):
    raise RuntimeError(f'Expected all tensors to be on the same device, but found at least two devices, {a.device} and '
                       f'{b.device}!')


def same_device(a, b):
    if a.device is not b.device:
        if not b._s and b.device._cpu:
            return a, b.to(a.device)
        if not a._s and a.device._cpu:
            return a.to(b.device), b
        if a.device != b.device:
            mismatch(a, b)
    return a, b


def pair(a, b, to_float=False):
    """Two operands with a common dtype. The second value is a plain number when `b` is one."""
    kind = type(b)
    if kind is not Tensor and not isinstance(b, Tensor):
        if not isinstance(a, Tensor):
            a = tensor(a, device=b.device if isinstance(b, Tensor) else None)
        if isinstance(b, np.generic):
            b = b.item()
            kind = type(b)
        if kind is float:
            if a.dtype.kind < 2:
                a = a.to(_default[0])
        elif kind is int:
            if a.dtype.kind == 0:
                a = a.to(_default[0] if to_float else int64)
            elif to_float and a.dtype.kind == 1:
                a = a.to(_default[0])
        elif kind is bool:
            b = int(b) if a.dtype.kind else b
        elif kind is complex:
            a = a.to(a.dtype.to_complex())
        elif isinstance(b, (ndarray, list, tuple)):
            return pair(a, tensor(b, device=a.device), to_float)
        elif isinstance(b, numbers.Number):
            return pair(a, float(b) if isinstance(b, numbers.Real) else complex(b), to_float)
        else:
            raise TypeError(f'unsupported operand type(s): \'Tensor\' and \'{kind.__name__}\'')
        return a, b, False
    if not isinstance(a, Tensor):
        if isinstance(a, numbers.Number) and not isinstance(a, bool):
            dt = b.dtype
            if dt.kind < 2 and (isinstance(a, float) or to_float):
                dt = _default[0]
            elif dt.kind == 0 and isinstance(a, int):
                dt = int64
            a = tensor(a, dtype=dt if not isinstance(a, complex) else dt.to_complex(), device=b.device)
        else:
            a = tensor(a, device=b.device)
    if a.device is not b.device:
        a, b = same_device(a, b)
    if a.dtype is not b.dtype:
        dt = result_dtype(a, b)
        a = a if a.dtype is dt else a.to(dt)
        b = b if b.dtype is dt else b.to(dt)
    if to_float and a.dtype.kind < 2:
        a, b = a.to(_default[0]), b.to(_default[0])
    return a, b, True


def shapes(a, b):
    """Broadcast shape, or PyTorch's complaint."""
    if a == b:
        return a
    for i in range(1, min(len(a), len(b)) + 1):
        if a[-i] != b[-i] and a[-i] != 1 and b[-i] != 1:
            raise RuntimeError(f'The size of tensor a ({a[-i]}) must match the size of tensor b ({b[-i]}) at non-singleton '
                               f'dimension {max(len(a), len(b)) - i}')
    return np.broadcast_shapes(a, b)


def give_out(result, out):
    if out is None:
        return result
    out.set_(result) if out._s != result._s else out.copy_(result)
    return out


# -- arithmetic ------------------------------------------------------------------------------------------------------------------
def _add_bw(n, g):
    return tuple(unbroadcast(g, s) for s in n.shp)


def _sub_bw(n, g):
    return (unbroadcast(g, n.shp[0]), unbroadcast(-g, n.shp[1]) if n.need(1) else None) if len(n.shp) > 1 else g


def _mul_bw(n, g, a, b):
    if len(n.shp) == 1:
        return unbroadcast(g * b, n.shp[0])
    return (unbroadcast(g * _conj2(b), n.shp[0]) if n.need(0) else None,
            unbroadcast(g * _conj2(a), n.shp[1]) if n.need(1) else None)


def _conj2(x):
    if isinstance(x, ndarray):
        return x.conj() if x.dtype.kind == 'c' else x
    return x.conj() if isinstance(x, Tensor) and x.dtype.kind == 3 else x


def _div_bw(n, g, a, b):
    if len(n.shp) == 1:
        return g / b
    return (unbroadcast(g / b, n.shp[0]) if n.need(0) else None,
            unbroadcast(-g * a / (b * b), n.shp[1]) if n.need(1) else None)


def _pow_scalar_bw(n, g, a, p):
    if p == 0:
        return g * 0
    if p == 1:
        return g
    return g * p * (a if p == 2 else a ** (p - 1))


def _pow_bw(n, g, a, b, out):
    ga = unbroadcast(g * b * a ** (b - 1), n.shp[0]) if n.need(0) else None
    gb = None
    if n.need(1):
        if isinstance(a, ndarray):
            with np.errstate(divide='ignore', invalid='ignore'):
                gb = g * out * np.where(a == 0, 0, np.log(np.where(a == 0, 1, a)))
        else:
            gb = g * out * a.log()
        gb = unbroadcast(gb, n.shp[1])
    return ga, gb


AddBackward0 = node_class('AddBackward0', _add_bw)
SubBackward0 = node_class('SubBackward0', _sub_bw)
RsubBackward1 = node_class('RsubBackward1', lambda n, g: -g)
MulBackward0 = node_class('MulBackward0', _mul_bw, (0, 1))
DivBackward0 = node_class('DivBackward0', _div_bw, (0, 1))
PowBackward0 = node_class('PowBackward0', _pow_scalar_bw, (0, None))
PowBackward1 = node_class('PowBackward1', _pow_bw, (0, 1, OUT))


def add(a, b, *, alpha=1, out=None):
    if alpha != 1:
        b = b * alpha
    a, b, both = pair(a, b)
    if a._abs or (both and b._abs):
        return give_out(AB.elementwise(add, AddBackward0, a, b, both), out)
    if both:
        shapes(a._s, b._s)
        r = rec(wrap(a._a + b._a if a.dtype.kind else a._a | b._a, a.dtype, a.device), AddBackward0, (a, b))
    else:
        r = rec(wrap(a._a + b, a.dtype, a.device), AddBackward0, (a,))
    return r if out is None else give_out(r, out)


def sub(a, b, *, alpha=1, out=None):
    if alpha != 1:
        b = b * alpha
    a, b, both = pair(a, b)
    if a.dtype is bool_:
        raise RuntimeError('Subtraction, the `-` operator, with two bool tensors is not supported. Use the `^` or '
                           '`logical_xor()` operator instead.')
    if a._abs or (both and b._abs):
        return give_out(AB.elementwise(sub, SubBackward0, a, b, both), out)
    if both:
        shapes(a._s, b._s)
        r = rec(wrap(a._a - b._a, a.dtype, a.device), SubBackward0, (a, b))
    else:
        r = rec(wrap(a._a - b, a.dtype, a.device), SubBackward0, (a,))
    return r if out is None else give_out(r, out)


def rsub(a, b, *, alpha=1):
    a, b, both = pair(a, b)
    if both:
        return sub(b, a)
    if a._abs:
        return AB.elementwise(rsub, RsubBackward1, a, b, both)
    return rec(wrap(b - a._a, a.dtype, a.device), RsubBackward1, (a,))


def mul(a, b, *, out=None):
    a, b, both = pair(a, b)
    if a._abs or (both and b._abs):
        return give_out(AB.elementwise(mul, MulBackward0, a, b, both, keep=(a, b) if both else ()), out)
    if both:
        shapes(a._s, b._s)
        r = rec(wrap(a._a * b._a, a.dtype, a.device), MulBackward0, (a, b), a._a, b._a)
    else:
        r = rec(wrap(a._a * b, a.dtype, a.device), MulBackward0, (a,), None, b)
    return r if out is None else give_out(r, out)


def div(a, b, *, rounding_mode=None, out=None):
    if rounding_mode is not None:
        r = floor_divide(a, b) if rounding_mode == 'floor' else trunc_divide(a, b)
        return give_out(r, out)
    a, b, both = pair(a, b, True)
    if a._abs or (both and b._abs):
        return give_out(AB.elementwise(div, DivBackward0, a, b, both, keep=(a, b) if both else ()), out)
    with np.errstate(divide='ignore', invalid='ignore'):
        if both:
            shapes(a._s, b._s)
            r = rec(wrap(a._a / b._a, a.dtype, a.device), DivBackward0, (a, b), a._a, b._a)
        else:
            r = rec(wrap(np.true_divide(a._a, b), a.dtype, a.device), DivBackward0, (a,), None, b)
    return r if out is None else give_out(r, out)


def pow_(a, b, *, out=None):
    a, b, both = pair(a, b)
    if a._abs or (both and b._abs):
        return give_out(AB.elementwise(pow_, PowBackward1 if both else PowBackward0, a, b, both, keep=(a,)), out)
    with np.errstate(divide='ignore', invalid='ignore', over='ignore'):
        if both:
            shapes(a._s, b._s)
            y = np.power(a._a, b._a)
            r = rec(wrap(y, a.dtype, a.device), PowBackward1, (a, b), a._a, b._a, np.asarray(y))
        else:
            if a.dtype.kind == 1 and isinstance(b, int) and b < 0:
                raise RuntimeError('Integers to negative integer powers are not allowed.')
            y = a._a * a._a if b == 2 else np.sqrt(a._a) if b == 0.5 else a._a ** b
            r = rec(wrap(y, a.dtype, a.device), PowBackward0, (a,), a._a, b)
    return r if out is None else give_out(r, out)


def _no_grad_binary(np_fn, name):
    def op(a, b, *, out=None):
        a, b, both = pair(a, b)
        if a._abs or (both and b._abs):
            return AB.elementwise(op, AddBackward0, a, b, both)
        with np.errstate(divide='ignore', invalid='ignore'):
            if a.dtype.kind < 2 and np.any((b._a if both else b) == 0):
                raise RuntimeError('ZeroDivisionError')
            r = np_fn(a._a, b._a if both else b)
        return give_out(wrap(np.asarray(r).astype(a.dtype.np, copy=False), a.dtype, a.device), out)
    op.__name__ = name
    return op


floor_divide = _no_grad_binary(np.floor_divide, 'floor_divide')
trunc_divide = _no_grad_binary(lambda a, b: np.trunc(a / b), 'trunc_divide')


def remainder(a, b, *, out=None):
    a, b, both = pair(a, b)
    if a._abs:
        return AB.elementwise(remainder, AddBackward0, a, b, both)
    r = rec(wrap(np.mod(a._a, b._a if both else b).astype(a.dtype.np, copy=False), a.dtype, a.device), RemainderBackward0,
            (a,))
    return give_out(r, out)


RemainderBackward0 = node_class('RemainderBackward0', lambda n, g: unbroadcast(g, n.shp[0]))


def fmod(a, b, *, out=None):
    a, b, both = pair(a, b)
    return give_out(rec(wrap(np.fmod(a._a, b._a if both else b).astype(a.dtype.np, copy=False), a.dtype, a.device),
                        RemainderBackward0, (a,)), out)


def _pick_bw(n, g, mask):
    if isinstance(g, ndarray):
        return unbroadcast(np.where(mask, g, 0), n.shp[0]), unbroadcast(np.where(mask, 0, g), n.shp[1])
    m = wrap(mask, bool_, g.device)
    return unbroadcast(where(m, g, 0.0), n.shp[0]), unbroadcast(where(m, 0.0, g), n.shp[1])


MaximumBackward0 = node_class('MaximumBackward0', _pick_bw)
MinimumBackward0 = node_class('MinimumBackward0', _pick_bw)


def maximum(a, b, *, out=None):
    a, b, _ = pair(a, b if isinstance(b, Tensor) else tensor(b, device=a.device))
    if a._abs or b._abs:
        return AB.elementwise(maximum, MaximumBackward0, a, b, True)
    return give_out(rec(wrap(np.maximum(a._a, b._a), a.dtype, a.device), MaximumBackward0, (a, b), a._a >= b._a), out)


def minimum(a, b, *, out=None):
    a, b, _ = pair(a, b if isinstance(b, Tensor) else tensor(b, device=a.device))
    if a._abs or b._abs:
        return AB.elementwise(minimum, MinimumBackward0, a, b, True)
    return give_out(rec(wrap(np.minimum(a._a, b._a), a.dtype, a.device), MinimumBackward0, (a, b), a._a <= b._a), out)


def _atan2_bw(n, g, a, b):
    d = a * a + b * b
    return unbroadcast(g * b / d, n.shp[0]), unbroadcast(-g * a / d, n.shp[1])


Atan2Backward0 = node_class('Atan2Backward0', _atan2_bw, (0, 1))


def atan2(a, b, *, out=None):
    a, b, _ = pair(a, b)
    return give_out(rec(wrap(np.arctan2(a._a, b._a), a.dtype, a.device), Atan2Backward0, (a, b), a._a, b._a), out)


# -- elementwise functions ---------------------------------------------------------------------------------------------------------
ELEMENTWISE = {}


def unary(name, fn, bw=None, save='', to_float=True, title=None, alt=()):
    """
    Defines torch.<name>. bw(grad, x or y); `save` says which of input 'x' and output 'y' it wants.
    """
    title = title or name.title().replace('_', '')
    kinds = (0,) if save == 'x' else (OUT,) if save == 'y' else (0, OUT) if save == 'xy' else ()
    cls = node_class(f'{title}Backward0', (lambda n, g, *s: bw(g, *s)) if bw else (lambda n, g: g * 0), kinds)

    def op(a, *, out=None):
        if not isinstance(a, Tensor):
            raise TypeError(f"{name}(): argument 'input' (position 1) must be Tensor, not {type(a).__name__}")
        if to_float and a.dtype.kind < 2:
            a = a.to(_default[0])
        if a._abs:
            return AB.unary(op, cls, a, keep=save)
        with np.errstate(all='ignore'):
            y = fn(a._a)
        if type(y) is not ndarray:
            y = np.asarray(y)
        r = wrap(y, a.dtype if y.dtype == a._a.dtype else from_np(y.dtype), a.device)
        if G.grad and (a._rg or a._fn is not None):
            rec(r, cls, (a,), *((a._a,) if save == 'x' else (y,) if save == 'y' else (a._a, y) if save == 'xy' else ()))
        return r if out is None else give_out(r, out)

    op.__name__ = op.__qualname__ = name
    for key in (name, *alt):
        ELEMENTWISE[key] = op
    return op


def _logistic_complement(y):
    return y * (1 - y)


exp = unary('exp', _kern.exp, lambda g, y: g * y, 'y')
unary('exp2', np.exp2, lambda g, y: g * y * math.log(2), 'y')
unary('expm1', np.expm1, lambda g, y: g * (y + 1), 'y')
log = unary('log', np.log, lambda g, x: g / x, 'x')
unary('log2', np.log2, lambda g, x: g / (x * math.log(2)), 'x')
unary('log10', np.log10, lambda g, x: g / (x * math.log(10)), 'x')
unary('log1p', np.log1p, lambda g, x: g / (x + 1), 'x')
sqrt = unary('sqrt', np.sqrt, lambda g, y: g / (2 * y), 'y')
unary('rsqrt', lambda x: 1 / np.sqrt(x), lambda g, y: -0.5 * g * y * y * y, 'y')
unary('square', np.square, lambda g, x: g * 2 * x, 'x', to_float=False, title='Pow')
sin = unary('sin', np.sin, lambda g, x: g * _cos(x), 'x')
cos = unary('cos', np.cos, lambda g, x: -g * _sin(x), 'x')
unary('tan', np.tan, lambda g, y: g * (1 + y * y), 'y')
unary('asin', np.arcsin, lambda g, x: g / _sqrt(1 - x * x), 'x', alt=('arcsin',))
unary('acos', np.arccos, lambda g, x: -g / _sqrt(1 - x * x), 'x', alt=('arccos',))
unary('atan', np.arctan, lambda g, x: g / (1 + x * x), 'x', alt=('arctan',))
unary('sinh', np.sinh, lambda g, x: g * _cosh(x), 'x')
unary('cosh', np.cosh, lambda g, x: g * _sinh(x), 'x')
tanh = unary('tanh', _kern.tanh, lambda g, y: g * (1 - y * y), 'y')
unary('asinh', np.arcsinh, lambda g, x: g / _sqrt(x * x + 1), 'x', alt=('arcsinh',))
unary('acosh', np.arccosh, lambda g, x: g / _sqrt(x * x - 1), 'x', alt=('arccosh',))
unary('atanh', np.arctanh, lambda g, x: g / (1 - x * x), 'x', alt=('arctanh',))
sigmoid = unary('sigmoid', _kern.sigmoid, lambda g, y: g * y * (1 - y), 'y', alt=('expit',))
erf = unary('erf', _kern.erf, lambda g, x: g * (2 / math.sqrt(math.pi)) * _exp(-x * x), 'x')
unary('erfc', lambda x: 1 - _kern.erf(x), lambda g, x: g * (-2 / math.sqrt(math.pi)) * _exp(-x * x), 'x')
unary('reciprocal', lambda x: 1 / x, lambda g, y: -g * y * y, 'y')
unary('abs', np.abs, lambda g, x: g * _sign(x), 'x', to_float=False, alt=('absolute',))
unary('neg', lambda x: -x, lambda g: -g, to_float=False, alt=('negative',))
unary('positive', lambda x: +x, lambda g: g, to_float=False)
def _sinc_bw(g, x):
    t = x * math.pi
    if not isinstance(t, ndarray):
        return g * where(t == 0, t * 0, (t * cos(t) - sin(t)) / (t * t + (t == 0)) * math.pi)
    return g * np.where(t == 0, 0, (t * np.cos(t) - np.sin(t)) / np.where(t == 0, 1, t * t) * math.pi).astype(x.dtype)


def _trigamma_bw(g, x):
    a = x if isinstance(x, ndarray) else x._a
    total, a = np.zeros_like(a), a.copy()
    for _ in range(8):
        low = a < 8
        total += np.where(low, 1 / (a * a), 0)
        a = np.where(low, a + 1, a)
    f = 1 / (a * a)
    total += 1 / a + f / 2 + f / a * (1 / 6 - f * (1 / 30 - f * (1 / 42 - f / 30)))
    return g * (total if isinstance(g, ndarray) else wrap(total, x.dtype, x.device))


unary('sign', np.sign, to_float=False, alt=('sgn',))
unary('floor', np.floor, to_float=False)
unary('ceil', np.ceil, to_float=False)
unary('trunc', np.trunc, to_float=False, alt=('fix',))
unary('frac', lambda x: x - np.trunc(x), lambda g: g)
unary('logit', lambda x: np.log(x / (1 - x)), lambda g, x: g / (x * (1 - x)), 'x')
unary('sinc', np.sinc, _sinc_bw, 'x')
unary('deg2rad', np.deg2rad, lambda g: g * (math.pi / 180))
unary('rad2deg', np.rad2deg, lambda g: g * (180 / math.pi))
_round = unary('round', np.round, to_float=False)
abs_, neg, sign = ELEMENTWISE['abs'], ELEMENTWISE['neg'], ELEMENTWISE['sign']


def _vector(fn):
    def call(x):
        return np.array([fn(v) for v in x.ravel().tolist()], x.dtype).reshape(x.shape)
    return call


def _digamma_one(x):
    total = 0.0
    while x < 6:
        total -= 1 / x
        x += 1
    f = 1 / (x * x)
    return total + math.log(x) - 0.5 / x - f * (1 / 12 - f * (1 / 120 - f * (1 / 252 - f * (1 / 240 - f / 132))))


def _erfinv(y):
    y64 = y.astype(F64)
    w = np.clip(1 - y64 * y64, 5e-324, 1)
    ln = np.log(w)
    t = 2 / (math.pi * 0.147) + ln / 2
    x = np.sign(y64) * np.sqrt(np.sqrt(t * t - ln / 0.147) - t)
    for _ in range(3):
        x = x - (_kern._erf64(x) - y64) / (2 / math.sqrt(math.pi) * np.exp(-x * x))
    x = np.where(np.abs(y64) == 1, np.sign(y64) * np.inf, np.where(np.abs(y64) > 1, np.nan, x))
    return x.astype(y.dtype)


digamma = unary('digamma', _vector(_digamma_one), _trigamma_bw, 'x')
unary('lgamma', _vector(math.lgamma), lambda g, x: g * (_vector(_digamma_one)(x) if isinstance(x, ndarray) else digamma(x)),
      'x', alt=('gammaln',))
unary('erfinv', _erfinv, lambda g, y: g * (math.sqrt(math.pi) / 2) * _exp(y * y), 'y')


def round_(a, *, decimals=0, out=None):
    if not decimals:
        return _round(a, out=out)
    return give_out(wrap(np.round(a._a, decimals), a.dtype, a.device), out) if not a._abs else alias(a)


def nan_to_num(a, nan=0.0, posinf=None, neginf=None):
    if a._abs:
        return a
    y = np.nan_to_num(a._a, nan=nan, posinf=posinf, neginf=neginf)
    return rec(wrap(y, a.dtype, a.device), NanToNumBackward0, (a,), np.isfinite(a._a))


ELEMENTWISE['round'] = round_
NanToNumBackward0 = node_class('NanToNumBackward0', lambda n, g, mask: g * (mask if isinstance(g, ndarray) else
                                                                            wrap(mask, bool_, g.device)))


def _clamp_bw(n, g, mask):
    return g * (mask if isinstance(g, ndarray) else wrap(mask, bool_, g.device))


ClampBackward1 = node_class('ClampBackward1', _clamp_bw)


def clamp(a, min=None, max=None, *, out=None):
    if min is None and max is None:
        raise RuntimeError("torch.clamp: At least one of 'min' or 'max' must not be None")
    if isinstance(min, Tensor) or isinstance(max, Tensor):
        r = a
        r = r if min is None else maximum(r, min if isinstance(min, Tensor) else tensor(min, dtype=a.dtype))
        return give_out(r if max is None else minimum(r, max if isinstance(max, Tensor) else tensor(max, dtype=a.dtype)), out)
    if a._abs:
        return AB.unary(lambda t: clamp(t, min, max), ClampBackward1, a)
    if a.dtype.kind == 1 and (isinstance(min, float) or isinstance(max, float)):
        a = a.to(_default[0])
    x = a._a
    y = np.clip(x, min, max)
    r = wrap(y.astype(a.dtype.np, copy=False), a.dtype, a.device)
    if G.grad and a.requires_grad:
        mask = np.ones(x.shape, bool)
        if min is not None:
            mask &= x >= min
        if max is not None:
            mask &= x <= max
        rec(r, ClampBackward1, (a,), mask)
    return give_out(r, out)


def lerp(a, end, weight):
    return a + weight * (end - a)


def addcmul(a, t1, t2, *, value=1):
    return a + t1 * t2 * value if value != 1 else a + t1 * t2


def addcdiv(a, t1, t2, *, value=1):
    return a + t1 / t2 * value if value != 1 else a + t1 / t2


def hypot(a, b):
    return sqrt(a * a + b * b)


def logaddexp(a, b):
    m = maximum(a.detach(), b.detach())
    return m + log(exp(a - m) + exp(b - m))


# -- comparisons and logic -----------------------------------------------------------------------------------------------------------
def comparison(name, fn):
    def op(a, b, *, out=None):
        if not isinstance(a, Tensor):
            a = tensor(a, device=b.device)
        if isinstance(b, Tensor):
            if a.device is not b.device:
                a, b = same_device(a, b)
            shapes(a._s, b._s)
            if a._abs or b._abs:
                return AB.compare(op, a, b)
            other = b._a
        elif isinstance(b, (numbers.Number, np.generic)):
            if a._abs:
                return AB.compare(op, a, b)
            other = b
        elif isinstance(b, (ndarray, list, tuple)):
            return op(a, tensor(b, device=a.device))
        else:
            return NotImplemented
        return give_out(wrap(fn(a._a, other), bool_, a.device), out)
    op.__name__ = name
    return op


eq = comparison('eq', np.equal)
ne = comparison('ne', np.not_equal)
lt = comparison('lt', np.less)
le = comparison('le', np.less_equal)
gt = comparison('gt', np.greater)
ge = comparison('ge', np.greater_equal)


def _logic(fn, logical):
    def op(a, b, *, out=None):
        a, b, both = pair(a, b)
        x, y = a._a, b._a if both else b
        if logical:
            x, y = x.astype(bool), np.asarray(y).astype(bool)
        return give_out(wrap(fn(x, y), bool_ if logical else a.dtype, a.device), out)
    return op


bitwise_and, bitwise_or, bitwise_xor = (_logic(f, False) for f in (np.bitwise_and, np.bitwise_or, np.bitwise_xor))
logical_and, logical_or, logical_xor = (_logic(f, True) for f in (np.logical_and, np.logical_or, np.logical_xor))
bitwise_left_shift = _logic(np.left_shift, False)
bitwise_right_shift = _logic(np.right_shift, False)


def logical_not(a, *, out=None):
    return give_out(wrap(~a._a.astype(bool), bool_, a.device), out)


def bitwise_not(a):
    if a.dtype.kind > 1:
        raise TypeError('~ (operator.invert) is only implemented on integer and Boolean-type tensors')
    return wrap(~a._a, a.dtype, a.device)


def _test(fn):
    return lambda a: (AB.compare(None, a, 0) if a._abs else
                      wrap(fn(a._a) if a.dtype.kind > 1 else np.full(a._s, fn(np.zeros(1))[0]), bool_, a.device))


isnan, isinf, isfinite = _test(np.isnan), _test(np.isinf), _test(np.isfinite)
isposinf, isneginf = _test(np.isposinf), _test(np.isneginf)


def isclose(a, b, rtol=1e-05, atol=1e-08, equal_nan=False):
    return wrap(np.isclose(a._a, b._a, rtol, atol, equal_nan), bool_, a.device)


def allclose(a, b, rtol=1e-05, atol=1e-08, equal_nan=False):
    if a.dtype is not b.dtype:
        raise RuntimeError(f'{a.dtype.legacy} did not match {b.dtype.legacy}')
    return bool(np.allclose(a._values(), b._values(), rtol, atol, equal_nan))


def equal(a, b):
    if a._s != b._s:
        return False
    if a._abs or b._abs:
        return a is b or (a._lz is not None and a._lz is b._lz)
    return bool(np.array_equal(a._a, b._a))


def _where_bw(n, g, cond):
    if isinstance(g, ndarray):
        return (None, unbroadcast(np.where(cond, g, 0), n.shp[1]) if n.need(1) else None,
                unbroadcast(np.where(cond, 0, g), n.shp[2]) if n.need(2) else None)
    c = wrap(cond, bool_, g.device)
    zero = g * 0
    return (None, unbroadcast(where(c, g, zero), n.shp[1]) if n.need(1) else None,
            unbroadcast(where(c, zero, g), n.shp[2]) if n.need(2) else None)


WhereBackward0 = node_class('WhereBackward0', _where_bw)


def where(cond, a=None, b=None, *, out=None):
    if a is None:
        return cond.nonzero(as_tuple=True)
    if not isinstance(a, Tensor) and not isinstance(b, Tensor):
        a = tensor(a, device=cond.device)
    if not isinstance(a, Tensor):
        a = tensor(a, dtype=None if isinstance(a, float) and b.dtype.kind < 2 else b.dtype, device=b.device)
    elif not isinstance(b, Tensor):
        b = tensor(b, dtype=None if isinstance(b, float) and a.dtype.kind < 2 else a.dtype, device=a.device)
    a, b, _ = pair(a, b)
    if a._abs or b._abs or cond._abs:
        return AB.op(WhereBackward0, (cond, a, b), np.broadcast_shapes(cond._s, a._s, b._s), a.dtype)
    shapes(cond._s, shapes(a._s, b._s))
    mask = cond._a if cond.dtype is bool_ else cond._a.astype(bool)
    return give_out(rec(wrap(np.where(mask, a._a, b._a), a.dtype, a.device), WhereBackward0, (cond, a, b), mask), out)


def _masked_fill_bw(n, g, mask, _):
    if isinstance(g, ndarray):
        return unbroadcast(np.where(mask, 0, g), n.shp[0]), None
    return where(wrap(mask, bool_, g.device), g * 0, g), None


MaskedFillBackward0 = node_class('MaskedFillBackward0', _masked_fill_bw)


def masked_fill(a, mask, value):
    if isinstance(value, Tensor):
        return where(mask, value.to(dtype=a.dtype, device=a.device), a)
    if mask.dtype is not bool_:
        raise RuntimeError(f'masked_fill_ only supports boolean masks, but got mask with dtype {str(mask.dtype)[6:]}')
    if mask.device is not a.device and mask._s and mask.device != a.device:
        mismatch(a, mask)
    if a._abs:
        return AB.unary(lambda t: masked_fill(t, mask, value), MaskedFillBackward0, a, shape=shapes(a._s, mask._s))
    shapes(a._s, mask._s)
    y = np.where(mask._a, np.asarray(value, a.dtype.np), a._a)
    return rec(wrap(y, a.dtype, a.device), MaskedFillBackward0, (a, mask), mask._a, None)


# -- reductions ----------------------------------------------------------------------------------------------------------------------
def dims_of(dim, nd):
    if dim is None or (isinstance(dim, (tuple, list)) and not len(dim)):
        return tuple(range(nd))
    if isinstance(dim, (tuple, list)):
        return tuple(_dim(d, nd) for d in dim)
    return (_dim(dim, nd),)


def reduced(shape, dims, keepdim):
    return tuple(1 if i in dims else d for i, d in enumerate(shape) if keepdim or i not in dims)


def _sum_bw(n, g, dims, keepdim):
    return expand_to(g, n.shp[0], dims, keepdim)


def _mean_bw(n, g, dims, keepdim, size):
    return expand_to(g / size, n.shp[0], dims, keepdim)


SumBackward0 = node_class('SumBackward0', _sum_bw)
SumBackward1 = node_class('SumBackward1', _sum_bw)
MeanBackward0 = node_class('MeanBackward0', _mean_bw)
MeanBackward1 = node_class('MeanBackward1', _mean_bw)


def _axis(axis, dim):
    return axis if dim is None else dim


def sum_(a, dim=None, keepdim=False, *, axis=None, keepdims=False, dtype=None, out=None):
    dim, keepdim = _axis(axis, dim), keepdim or keepdims
    if dtype is not None:
        a = a.to(as_dtype(dtype))
    dt = int64 if a.dtype.kind < 2 and dtype is None else a.dtype
    dims = dims_of(dim, len(a._s))
    if a._abs:
        return AB.reduce(lambda t: sum_(t, dim, keepdim), SumBackward0, a, reduced(a._s, dims, keepdim), dt)
    y = a._a.sum(dims, dt.np, keepdims=keepdim)
    return give_out(rec(wrap(y, dt, a.device), SumBackward0 if dim is None else SumBackward1, (a,), dims, keepdim), out)


def mean(a, dim=None, keepdim=False, *, axis=None, keepdims=False, dtype=None, out=None):
    dim, keepdim = _axis(axis, dim), keepdim or keepdims
    if dtype is not None:
        a = a.to(as_dtype(dtype))
    if a.dtype.kind < 2:
        raise NotImplementedError('mean(): could not infer output dtype. Input dtype must be either a floating point or complex '
                           f'dtype. Got: {a.dtype.legacy}')
    dims = dims_of(dim, len(a._s))
    size = 1
    for d in dims:
        size *= a._s[d]
    if a._abs:
        return AB.reduce(lambda t: mean(t, dim, keepdim), MeanBackward0, a, reduced(a._s, dims, keepdim), a.dtype)
    with np.errstate(invalid='ignore', divide='ignore'):
        y = a._a.sum(dims, keepdims=keepdim) / np.asarray(size, a._a.real.dtype)
    return give_out(rec(wrap(np.asarray(y, a.dtype.np), a.dtype, a.device), MeanBackward0 if dim is None else MeanBackward1,
                        (a,), dims, keepdim, size), out)


def _var_bw(n, g, x, dims, keepdim, dof):
    m = x.mean(dims, keepdims=True) if isinstance(x, ndarray) else x.mean(dims, keepdim=True)
    return expand_to(g, n.shp[0], dims, keepdim) * (2.0 / dof if dof else math.nan) * (x - m)


VarBackward0 = node_class('VarBackward0', _var_bw, (0, None, None, None))


def var(a, dim=None, unbiased=None, keepdim=False, *, correction=None, axis=None, out=None):
    if isinstance(dim, bool):
        dim, unbiased = None, dim
    if a.dtype.kind < 2:
        raise NotImplementedError('std and var only support floating point and complex dtypes')
    dim = _axis(axis, dim)
    ddof = correction if correction is not None else 0 if unbiased is False else 1
    dims = dims_of(dim, len(a._s))
    size = count([a._s[d] for d in dims])
    if a._abs:
        return AB.reduce(lambda t: var(t, dim, keepdim=keepdim, correction=ddof), VarBackward0, a,
                         reduced(a._s, dims, keepdim), a.dtype)
    with np.errstate(invalid='ignore', divide='ignore'):
        c = a._a - a._a.mean(dims, keepdims=True)
        y = (c * c).sum(dims, keepdims=keepdim) / np.asarray(size - ddof, a.dtype.np)
    return rec(wrap(np.asarray(y, a.dtype.np), a.dtype, a.device), VarBackward0, (a,), a._a, dims, keepdim, size - ddof)


def std(a, dim=None, unbiased=None, keepdim=False, *, correction=None, axis=None, out=None):
    r = sqrt(var(a, dim, unbiased, keepdim, correction=correction, axis=axis))
    if r._fn is not None:
        r._fn.__class__ = StdBackward0
    return r


StdBackward0 = node_class('StdBackward0', lambda n, g, y: g / (2 * y), (OUT,))


def std_mean(a, dim=None, unbiased=None, keepdim=False, *, correction=None):
    return std(a, dim, unbiased, keepdim, correction=correction), mean(a, dim, keepdim)


def var_mean(a, dim=None, unbiased=None, keepdim=False, *, correction=None):
    return var(a, dim, unbiased, keepdim, correction=correction), mean(a, dim, keepdim)


def _extreme_bw(n, g, index, dim, keepdim):
    if isinstance(g, ndarray):
        z = np.zeros(n.shp[0], g.dtype)
        np.put_along_axis(z, index, g if keepdim else np.expand_dims(g, dim), dim)
        return z
    from ._shape import scatter
    from ._tensor import zeros
    base = zeros(n.shp[0], dtype=g.dtype, device=g.device)
    return scatter(base, dim, wrap(index.astype(np.int64), int64, g.device), g if keepdim else g.unsqueeze(dim))


def _amax_bw(n, g, mask, share, dims, keepdim):
    g = expand_to(g, n.shp[0], dims, keepdim)
    if isinstance(g, ndarray):
        return g * mask / share
    return g * wrap(mask / share, None, g.device).to(g.dtype)


MaxBackward0 = node_class('MaxBackward0', _extreme_bw)
MinBackward0 = node_class('MinBackward0', _extreme_bw)
MaxBackward1 = node_class('MaxBackward1', _amax_bw)
MinBackward1 = node_class('MinBackward1', _amax_bw)
AmaxBackward0 = node_class('AmaxBackward0', _amax_bw)


class _Return:
    """torch.return_types.*: named tuples that print like PyTorch's."""
    made = {}

    @classmethod
    def make(cls, name, *fields):
        if name not in cls.made:
            kind = namedtuple(name, fields)

            def show(self):
                parts = [f'{f}={v!r}' for f, v in zip(self._fields, self)]
                return f'torch.return_types.{name}(\n' + ',\n'.join(parts) + ')'
            kind.__repr__ = show
            kind.__module__ = 'torch.return_types'
            cls.made[name] = kind
        return cls.made[name]


def _extreme(name, pick, np_fn, binary, dim_cls, all_cls):
    kind = _Return.make(name, 'values', 'indices')

    def op(a, dim=None, keepdim=False, *, axis=None, keepdims=False, out=None, other=None):
        dim, keepdim = _axis(axis, dim), keepdim or keepdims
        if isinstance(dim, Tensor) or other is not None:
            return binary(a, dim if other is None else other)
        if dim is None:
            if a._abs:
                return AB.reduce(op, all_cls, a, (), a.dtype)
            if not a._a.size:
                raise RuntimeError(f'{name}(): Expected reduction dim to be specified for input.numel() == 0. Specify the '
                                   "reduction dim with the 'dim' argument.")
            y = np_fn(a._a)
            r = wrap(y, a.dtype, a.device)
            if G.grad and a.requires_grad:
                mask = a._a == y
                rec(r, all_cls, (a,), mask, mask.sum(), tuple(range(len(a._s))), False)
            return r
        d = _dim(dim, len(a._s))
        if a._abs:
            a = AB.settle(a)
            if a._abs:
                shape = reduced(a._s, (d,), keepdim)
                return kind(AB.op(dim_cls, (a,), shape, a.dtype), AB.op(dim_cls, (), shape, int64, dev=a.device))
        if not a._s:
            return kind(alias(a), wrap(np.zeros((), np.int64), int64, a.device))
        index = np.expand_dims(pick(a._a, d), d)
        y = np.take_along_axis(a._a, index, d)
        if not keepdim:
            y, short = y.squeeze(d), index.squeeze(d)
        else:
            short = index
        return kind(rec(wrap(y, a.dtype, a.device), dim_cls, (a,), index, d, keepdim),
                    wrap(short.astype(np.int64), int64, a.device))
    op.__name__ = name
    return op


max_ = _extreme('max', np.argmax, np.max, maximum, MaxBackward0, MaxBackward1)
min_ = _extreme('min', np.argmin, np.min, minimum, MinBackward0, MinBackward1)


def _amaxmin(np_fn):
    def op(a, dim=None, keepdim=False, *, axis=None, out=None):
        dims = dims_of(_axis(axis, dim), len(a._s))
        if a._abs:
            return AB.reduce(lambda t: op(t, dim, keepdim), AmaxBackward0, a, reduced(a._s, dims, keepdim), a.dtype)
        y = np_fn(a._a, dims, keepdims=keepdim)
        r = wrap(y, a.dtype, a.device)
        if G.grad and a.requires_grad:
            mask = a._a == np_fn(a._a, dims, keepdims=True)
            rec(r, AmaxBackward0, (a,), mask, mask.sum(dims, keepdims=True), dims, keepdim)
        return r
    return op


amax, amin = _amaxmin(np.max), _amaxmin(np.min)


def aminmax(a, *, dim=None, keepdim=False):
    return _Return.make('aminmax', 'min', 'max')(amin(a, dim, keepdim), amax(a, dim, keepdim))


def _arg(np_fn, name):
    def op(a, dim=None, keepdim=False, *, axis=None):
        dim = _axis(axis, dim)
        if a._abs:
            a = AB.settle(a)
            if a._abs:
                shape = () if dim is None else reduced(a._s, dims_of(dim, len(a._s)), keepdim)
                return AB.op(None, (), shape, int64, dev=a.device)
        if dim is None:
            return wrap(np.asarray(np_fn(a._a), np.int64), int64, a.device)
        if not a._s:
            return wrap(np.zeros((), np.int64), int64, a.device)
        y = np.asarray(np_fn(a._a, _dim(dim, len(a._s)))).astype(np.int64)
        return wrap(np.expand_dims(y, _dim(dim, len(a._s))) if keepdim else y, int64, a.device)
    op.__name__ = name
    return op


argmax, argmin = _arg(np.argmax, 'argmax'), _arg(np.argmin, 'argmin')


def _prod_bw(n, g, x, dims, keepdim):
    if isinstance(x, Tensor):
        y = x.prod() if len(dims) == len(n.shp[0]) else x.prod(dims[0], True)
        return expand_to(g, n.shp[0], dims, keepdim) * y / x
    # Product of all the others, exact also when there are zeros.
    moved = np.moveaxis(x.reshape(-1) if len(dims) == x.ndim else x, 0 if len(dims) == x.ndim else dims[0], -1)
    ones = np.ones(moved.shape[:-1] + (1,), x.dtype)
    left = np.cumprod(np.concatenate([ones, moved[..., :-1]], -1), -1)
    right = np.cumprod(np.concatenate([ones, moved[..., :0:-1]], -1), -1)[..., ::-1]
    others = left * right
    others = others.reshape(x.shape) if len(dims) == x.ndim else np.moveaxis(others, -1, dims[0])
    return expand_to(g, n.shp[0], dims, keepdim) * others


ProdBackward0 = node_class('ProdBackward0', _prod_bw, (0, None, None))


def prod(a, dim=None, keepdim=False, *, dtype=None):
    if dtype is not None:
        a = a.to(dtype)
    dt = int64 if a.dtype.kind < 2 and dtype is None else a.dtype
    dims = dims_of(dim, len(a._s))
    return rec(wrap(np.prod(a._a, dims, dt.np, keepdims=keepdim), dt, a.device), ProdBackward0, (a,), a._a, dims, keepdim)


def _flip_cumsum(g, dim):
    return np.flip(np.cumsum(np.flip(g, dim), dim), dim) if isinstance(g, ndarray) else g.flip(dim).cumsum(dim).flip(dim)


CumsumBackward0 = node_class('CumsumBackward0', lambda n, g, dim: _flip_cumsum(g, dim))


def cumsum(a, dim, *, dtype=None, out=None):
    if dtype is not None:
        a = a.to(dtype)
    if a._abs:
        return AB.unary(lambda t: cumsum(t, dim), CumsumBackward0, a)
    dt = int64 if a.dtype.kind < 2 and dtype is None else a.dtype
    d = _dim(dim, len(a._s))
    return give_out(rec(wrap(np.cumsum(a._a, d if a._s else None, dt.np).reshape(a._s), dt, a.device), CumsumBackward0, (a,),
                        d), out)


CumprodBackward0 = node_class('CumprodBackward0', lambda n, g, x, y, dim: _flip_cumsum(g * y, dim) / x, (0, OUT, None))


def cumprod(a, dim, *, dtype=None, out=None):
    dt = int64 if a.dtype.kind < 2 else a.dtype
    d = _dim(dim, len(a._s))
    y = np.cumprod(a._a, d, dt.np)
    return give_out(rec(wrap(y, dt, a.device), CumprodBackward0, (a,), a._a, y, d), out)


def _cum_extreme(name, accumulate, better):
    def op(a, dim):
        d = _dim(dim, len(a._s))
        x = np.moveaxis(a._a, d, 0)
        y = accumulate(x, 0)
        steps = np.arange(x.shape[0]).reshape(-1, *[1] * (x.ndim - 1))
        index = np.maximum.accumulate(np.where(x == y, steps, 0), 0)
        index = np.moveaxis(index, 0, d).astype(np.int64)
        from ._shape import gather
        ids = wrap(index, int64, a.device)
        return _Return.make(name, 'values', 'indices')(gather(a, d, ids), ids)
    return op


cummax = _cum_extreme('cummax', np.maximum.accumulate, np.greater_equal)
cummin = _cum_extreme('cummin', np.minimum.accumulate, np.less_equal)


def _logsumexp_bw(n, g, x, y, dims, keepdim):
    if not keepdim:
        shape = tuple(1 if i in dims else d for i, d in enumerate(n.shp[0]))
        y = y.reshape(shape)
    return expand_to(g, n.shp[0], dims, keepdim) * _exp(x - y)


LogsumexpBackward0 = node_class('LogsumexpBackward0', _logsumexp_bw, (0, OUT, None, None))


def logsumexp(a, dim, keepdim=False, *, out=None):
    dims = dims_of(dim, len(a._s))
    if a._abs:
        return AB.reduce(lambda t: logsumexp(t, dim, keepdim), LogsumexpBackward0, a, reduced(a._s, dims, keepdim), a.dtype)
    top = a._a.max(dims, keepdims=True)
    top = np.where(np.isfinite(top), top, 0)
    with np.errstate(divide='ignore'):
        y = np.log(np.exp(a._a - top).sum(dims, keepdims=True)) + top
    y = y if keepdim else y.reshape(reduced(a._s, dims, False))
    return rec(wrap(y.astype(a.dtype.np), a.dtype, a.device), LogsumexpBackward0, (a,), a._a, y, dims, keepdim)


def _bool_reduce(np_fn):
    def op(a, dim=None, keepdim=False, *, axis=None, out=None):
        if a._abs:
            return AB.op(None, (), reduced(a._s, dims_of(dim, len(a._s)), keepdim), bool_, dev=a.device)
        return wrap(np_fn(a._a, dims_of(_axis(axis, dim), len(a._s)), keepdims=keepdim), bool_ if a.dtype is not uint8 else
                    uint8, a.device)
    return op


any_, all_ = _bool_reduce(np.any), _bool_reduce(np.all)


def count_nonzero(a, dim=None):
    return wrap(np.asarray(np.count_nonzero(a._a, None if dim is None else dims_of(dim, len(a._s)))).astype(np.int64), int64,
                a.device)


def median(a, dim=None, keepdim=False):
    if dim is None:
        flat = a.reshape(-1)
        return flat.sort(0)[0][(flat._s[0] - 1) // 2]
    d = _dim(dim, len(a._s))
    values, index = a.sort(d)
    k = (a._s[d] - 1) // 2
    pick = _Return.make('median', 'values', 'indices')
    return pick(values.narrow(d, k, 1), index.narrow(d, k, 1)) if keepdim else pick(values.select(d, k), index.select(d, k))


def mode(a, dim=-1, keepdim=False):
    d = _dim(dim, len(a._s))
    x = np.moveaxis(a._a, d, -1)
    flat = x.reshape(-1, x.shape[-1])
    values, index = np.empty(len(flat), x.dtype), np.empty(len(flat), np.int64)
    for i, row in enumerate(flat):
        found, counts = np.unique(row, return_counts=True)
        values[i] = found[counts.argmax()]
        index[i] = np.nonzero(row == values[i])[0][-1]
    out = [v.reshape(x.shape[:-1]) for v in (values, index)]
    if keepdim:
        out = [np.expand_dims(v, d) for v in out]
    return _Return.make('mode', 'values', 'indices')(wrap(out[0], a.dtype, a.device), wrap(out[1], int64, a.device))


def quantile(a, q, dim=None, keepdim=False, *, interpolation='linear'):
    points = np.asarray(q._a if isinstance(q, Tensor) else q, np.float64)
    if interpolation != 'linear' or a._abs or not (G.grad and a.requires_grad):
        if a._abs:
            return AB.reduce(quantile, MeanBackward0, a, reduced(a._s, None if dim is None else (_dim(dim, len(a._s)),), keepdim),
                             a.dtype)
        y = np.quantile(a._a, points, None if dim is None else _dim(dim, len(a._s)), keepdims=keepdim, method=interpolation)
        return wrap(np.asarray(y, a.dtype.np), a.dtype, a.device)
    flat = a.reshape(-1) if dim is None else a.movedim(dim, 0)
    from ._shape import sort
    ordered = sort(flat, 0)[0]
    at = points.ravel() * (ordered._s[0] - 1)
    low = np.floor(at).astype(np.int64)
    high = np.minimum(low + 1, ordered._s[0] - 1)
    part = tensor((at - low).astype(a.dtype.np), device=a.device).reshape((-1,) + (1,) * (len(ordered._s) - 1))
    y = ordered[wrap(low, int64, a.device)] * (1 - part) + ordered[wrap(high, int64, a.device)] * part
    if keepdim:
        y = y.reshape((-1,) + (1,) * len(a._s)) if dim is None else y.unsqueeze(1 + _dim(dim, len(a._s)))
    return y if points.ndim else y.squeeze(0)


def nanmean(a, dim=None, keepdim=False):
    mask = ~isnan(a)
    return sum_(where(mask, a, 0.0), dim, keepdim) / sum_(mask, dim, keepdim)


def nansum(a, dim=None, keepdim=False):
    return sum_(where(~isnan(a), a, 0.0), dim, keepdim)


def norm(a, p='fro', dim=None, keepdim=False, dtype=None, out=None):
    if a.dtype.kind < 2:
        raise RuntimeError(f'linalg.vector_norm: Expected a floating point or complex tensor as input. Got {a.dtype.legacy}')
    if dtype is not None:
        a = a.to(dtype)
    p = 2 if p in ('fro', None) else p
    if a._abs:
        dims = dims_of(dim, len(a._s))
        return AB.reduce(lambda t: norm(t, p, dim, keepdim), NormBackward1, a, reduced(a._s, dims, keepdim), a.dtype)
    if p == math.inf:
        return amax(abs_(a), dim, keepdim)
    if p == -math.inf:
        return amin(abs_(a), dim, keepdim)
    if p == 0:
        return sum_((a != 0).to(a.dtype), dim, keepdim)
    if p == 1:
        return sum_(abs_(a), dim, keepdim)
    dims = dims_of(dim, len(a._s))
    if p == 2:
        x = a._a
        y = np.sqrt((x.real ** 2 + x.imag ** 2 if x.dtype.kind == 'c' else x * x).sum(dims, keepdims=keepdim))
        return rec(wrap(np.asarray(y), a.dtype.to_real(), a.device), NormBackward1, (a,), a._a, np.asarray(y), dims, keepdim)
    return sum_(abs_(a) ** p, dim, keepdim) ** (1 / p)


def _norm_bw(n, g, x, y, dims, keepdim):
    if not keepdim:
        shape = tuple(1 if i in dims else d for i, d in enumerate(n.shp[0]))
        y, g = y.reshape(shape), g.reshape(shape)
    if isinstance(x, ndarray):
        with np.errstate(divide='ignore', invalid='ignore'):
            return np.where(y == 0, 0, g * x / y).astype(x.dtype)
    return g * x / where(y == 0, 1.0, y)


NormBackward1 = node_class('NormBackward1', _norm_bw, (0, OUT, None, None))


def dist(a, b, p=2):
    return norm(a - b, p)


def cdist(a, b, p=2.0, compute_mode=None):
    d = a.unsqueeze(-2) - b.unsqueeze(-3)
    return norm(d, p, -1)


# -- matrix products -------------------------------------------------------------------------------------------------------------------
def mm_(x, y):
    return _kern.matmul(x, y) if isinstance(x, ndarray) else matmul(x, y)


def _matmul_bw(n, g, a, b):
    ga = gb = None
    if n.need(0):
        ga = unbroadcast(mm_(g, swap(b)), n.shp[0])
    if n.need(1):
        if len(n.shp[1]) == 2 and len(n.shp[0]) > 2:
            gb = mm_(swap(a.reshape(-1, n.shp[0][-1])), g.reshape(-1, n.shp[1][-1]))
        else:
            gb = unbroadcast(mm_(swap(a), g), n.shp[1])
    return ga, gb


MmBackward0 = node_class('MmBackward0', _matmul_bw, (0, 1))
BmmBackward0 = node_class('BmmBackward0', _matmul_bw, (0, 1))
MatmulBackward0 = node_class('UnsafeViewBackward0', _matmul_bw, (0, 1))
BIG_PRODUCT = 4e10


def matmul(a, b, *, out=None, name='mm'):
    na, nb = len(a._s), len(b._s)
    if not na or not nb:
        raise RuntimeError('both arguments to matmul need to be at least 1D, but they are '
                           f'{na}D and {nb}D')
    if na == 1 and nb == 1:
        return dot(a, b)
    if na == 1:
        return matmul(a.unsqueeze(0), b, name=name).squeeze(-2)
    if nb == 1:
        if a._s[-1] != b._s[0]:
            raise RuntimeError(f'size mismatch, got input ({a._s[-2]}), mat ({a._s[-2]}x{a._s[-1]}), vec ({b._s[0]})')
        return matmul(a, b.unsqueeze(1)).squeeze(-1)
    if G.autocast:
        a, b = autocast(a, b)
    if a.device is not b.device and a.device != b.device:
        raise RuntimeError(f'Expected all tensors to be on the same device, but got mat2 is on {b.device}, different from '
                           f'other tensors on {a.device} (when checking argument in method wrapper_CUDA_mm)')
    if a.dtype is not b.dtype:
        if na > 2 and nb > 2:
            raise RuntimeError(f'expected scalar type {a.dtype.legacy} but found {b.dtype.legacy}')
        if name == 'addmm':
            raise RuntimeError(f'mat1 and mat2 must have the same dtype, but got {a.dtype.legacy} and {b.dtype.legacy}')
        raise RuntimeError(f'expected m1 and m2 to have the same dtype, but got: {c_name(a.dtype)} != {c_name(b.dtype)}')
    k = a._s[-1]
    if k != b._s[-2]:
        if na > 2 and nb > 2:
            raise RuntimeError('Expected size for first two dimensions of batch2 tensor to be: '
                               f'[{count(a._s[:-2])}, {k}] but got: [{count(b._s[:-2])}, {b._s[-2]}].')
        raise RuntimeError(f'{name}: mat1 and mat2 shapes cannot be multiplied ({count(a._s[:-1])}x{k} and {b._s[-2]}x'
                           f'{count(b._s[:-2]) * b._s[-1]})')
    cls = MmBackward0 if na == 2 and nb == 2 else BmmBackward0 if na == 3 and nb == 3 else MatmulBackward0
    lead = np.broadcast_shapes(a._s[:-2], b._s[:-2]) if na > 2 or nb > 2 else ()
    shape = (*lead, a._s[-2], b._s[-1])
    flops = 2 * count(shape) * k
    if a._abs or b._abs or (flops > BIG_PRODUCT and a.device.type == 'cuda'):
        return AB.op(cls, (a, b), shape, a.dtype, flops, keep=(a, b))
    if a.dtype.kind == 0:
        raise RuntimeError('"addmm_impl_cpu_" not implemented for \'Bool\'')
    return give_out(rec(wrap(_kern.matmul(a._a, b._a), a.dtype, a.device), cls, (a, b), a._a, b._a), out)


def c_name(dt):
    return {'int64': 'long int', 'float32': 'float', 'float64': 'double', 'int32': 'int', 'uint8': 'unsigned char',
            'float16': 'c10::Half', 'bfloat16': 'c10::BFloat16'}.get(dt.name, dt.name)


def autocast(*tensors):
    """Casts floating inputs to the autocast dtype of their device."""
    dt = G.autocast.get(tensors[0].device.type)
    if dt is None:
        return tensors
    return [t if t is None or t.dtype is dt or t.dtype.kind != 2 or t.dtype is float64 else t.to(dt) for t in tensors]


def autocast_up(*tensors):
    """float32 for operations that lose too much in half precision."""
    if tensors[0].device._cpu or not G.autocast.get(tensors[0].device.type):
        return tensors
    return [t.to(float32) if t is not None and t.dtype.half else t for t in tensors]


def mm(a, b, *, out=None):
    if len(a._s) != 2 or len(b._s) != 2:
        bad = a if len(a._s) != 2 else b
        raise RuntimeError(f'mm: {"self" if bad is a else "mat2"} must be a matrix, got {len(bad._s)}-D tensor')
    return matmul(a, b, out=out)


def bmm(a, b, *, out=None):
    if len(a._s) != 3 or len(b._s) != 3:
        raise RuntimeError(f'{"batch1" if len(a._s) != 3 else "batch2"} must be a 3D tensor')
    return matmul(a, b, out=out)


def mv(a, b):
    return matmul(a, b)


def dot(a, b, *, out=None):
    if len(a._s) != 1 or len(b._s) != 1:
        raise RuntimeError(f'1D tensors expected, but got {len(a._s)}D and {len(b._s)}D tensors')
    if a._s != b._s:
        raise RuntimeError(f'inconsistent tensor size, expected tensor [{a._s[0]}] and src [{b._s[0]}] to have the same '
                           f'number of elements, but got {a._s[0]} and {b._s[0]} elements respectively')
    if a.dtype is not b.dtype:
        raise RuntimeError(f'dot : expected both vectors to have same dtype, but found {a.dtype.legacy} and {b.dtype.legacy}')
    if a._abs or b._abs:
        return sum_(a * b)
    return rec(wrap(np.dot(a._a, b._a), a.dtype, a.device), DotBackward0, (a, b), a._a, b._a)


DotBackward0 = node_class('DotBackward0', lambda n, g, a, b: (g * b, g * a), (0, 1))


def outer(a, b):
    return a.unsqueeze(1) * b.unsqueeze(0)


def addmm(c, a, b, *, beta=1, alpha=1):
    r = matmul(a, b)
    return (c if beta == 1 else c * beta) + (r if alpha == 1 else r * alpha)


def tensordot(a, b, dims=2):
    if isinstance(dims, int):
        da, db = list(range(len(a._s) - dims, len(a._s))), list(range(dims))
    else:
        da, db = ([d] if isinstance(d, int) else list(d) for d in dims)
    da, db = [_dim(d, len(a._s)) for d in da], [_dim(d, len(b._s)) for d in db]
    ra = [i for i in range(len(a._s)) if i not in da]
    rb = [i for i in range(len(b._s)) if i not in db]
    k = count([a._s[d] for d in da])
    x = a.permute(*ra, *da).reshape(-1, k)
    y = b.permute(*db, *rb).reshape(k, -1)
    return matmul(x, y).reshape(*[a._s[i] for i in ra], *[b._s[i] for i in rb])


def kron(a, b):
    n = max(len(a._s), len(b._s))
    a, b = a.reshape((1,) * (n - len(a._s)) + a._s), b.reshape((1,) * (n - len(b._s)) + b._s)
    pairs = [d for i in range(n) for d in (i, n + i)]
    y = a.reshape(a._s + (1,) * n) * b.reshape((1,) * n + b._s)
    return y.permute(*pairs).reshape([p * q for p, q in zip(a._s, b._s)])


def einsum(equation, *operands):
    if len(operands) == 1 and isinstance(operands[0], (list, tuple)):
        operands = operands[0]
    operands = list(operands)
    inputs, _, output = equation.replace(' ', '').partition('->')
    terms = inputs.split(',')
    if len(terms) != len(operands):
        raise RuntimeError('einsum(): fewer operands were provided than specified in the equation' if len(terms) >
                           len(operands) else 'einsum(): more operands were provided than specified in the equation')
    if '...' in inputs:
        used = set(equation) - set('.,-> ')
        spare = [c for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' if c not in used]
        extra = max(len(o._s) - len(t) + 3 for t, o in zip(terms, operands) if '...' in t)
        dots = ''.join(spare[:extra])
        terms = [t.replace('...', dots[extra - (len(o._s) - len(t) + 3):]) if '...' in t else t
                 for t, o in zip(terms, operands)]
        if '->' in equation:
            output = output.replace('...', dots)
        else:
            output = dots
    else:
        dots = ''
    for i, (t, o) in enumerate(zip(terms, operands)):
        if len(t) != len(o._s):
            raise RuntimeError(f'einsum(): the number of subscripts in the equation ({len(t)}) does not match the number of '
                               f'dimensions ({len(o._s)}) for operand {i} and no ellipsis was given')
    if '->' not in equation:
        joined = ''.join(terms)
        output = dots + ''.join(sorted(c for c in set(joined) if joined.count(c) == 1 and c not in dots))

    sizes = {}
    for i, (t, o) in enumerate(zip(terms, operands)):
        for c, d in zip(t, o._s):
            if sizes.get(c, 1) != 1 and d not in (1, sizes[c]):
                raise RuntimeError(f'einsum(): subscript {c} has size {d} for operand {i} which does not broadcast with '
                                   f'previously seen size {sizes[c]}')
            sizes[c] = max(sizes.get(c, 1), d)

    def reduce_term(t, o, keep):
        """Takes diagonals of repeated letters and sums out the ones nobody needs any more."""
        for c in set(t):
            while t.count(c) > 1:
                i = t.index(c)
                j = t.index(c, i + 1)
                o = o.diagonal(0, i, j)
                t = t[:i] + t[i + 1:j] + t[j + 1:] + c
        gone = [i for i, c in enumerate(t) if c not in keep]
        if gone:
            o = o.sum(gone)
            t = ''.join(c for c in t if c in keep)
        return t, o

    t, acc = terms[0], operands[0]
    for i in range(1, len(terms)):
        later = set(output).union(*terms[i + 1:])
        t, acc = reduce_term(t, acc, later | set(terms[i]))
        t2, other = reduce_term(terms[i], operands[i], later | set(t))
        batch = [c for c in t if c in t2 and c in later]
        contract = [c for c in t if c in t2 and c not in later]
        left = [c for c in t if c not in t2]
        right = [c for c in t2 if c not in t]
        if not contract:
            order = batch + left + right
            x = acc.permute(*[t.index(c) for c in batch + left]).reshape(
                *[acc._s[t.index(c)] for c in batch + left], *[1] * len(right))
            y = other.permute(*[t2.index(c) for c in batch + right]).reshape(
                *[other._s[t2.index(c)] for c in batch], *[1] * len(left), *[other._s[t2.index(c)] for c in right])
            acc = x * y
        else:
            order = batch + left + right
            size = lambda cs: [sizes[c] for c in cs]  # noqa: E731
            x = acc.permute(*[t.index(c) for c in batch + left + contract])
            y = other.permute(*[t2.index(c) for c in batch + contract + right])
            x = x.expand(*size(batch + left + contract)).reshape(*size(batch), count(size(left)), count(size(contract)))
            y = y.expand(*size(batch + contract + right)).reshape(*size(batch), count(size(contract)), count(size(right)))
            acc = matmul(x, y).reshape(*size(order))
        t = ''.join(order)
    t, acc = reduce_term(t, acc, set(output))
    for c in output:
        if c not in t:
            raise RuntimeError(f'einsum(): output subscript {c} does not appear in the equation for any input operand')
    return acc.permute(*[t.index(c) for c in output]) if t != output else acc


# -- complex ---------------------------------------------------------------------------------------------------------------------------
def _real_bw(n, g):
    return g + 0j if isinstance(g, ndarray) else g.to(g.dtype.to_complex())


RealBackward0 = node_class('RealBackward0', _real_bw)
ImagBackward0 = node_class('ImagBackward0', lambda n, g: g * 1j)
ConjBackward0 = node_class('ConjBackward0', lambda n, g: _conj(g))


def real(a):
    return rec(wrap(a._a.real, a.dtype.to_real(), a.device), RealBackward0, (a,)) if a.dtype.kind == 3 else a


def imag(a):
    if a.dtype.kind != 3:
        raise RuntimeError('imag is not implemented for tensors with non-complex dtypes.')
    return rec(wrap(a._a.imag, a.dtype.to_real(), a.device), ImagBackward0, (a,))


def conj(a):
    return rec(wrap(np.conj(a._a), a.dtype, a.device), ConjBackward0, (a,)) if a.dtype.kind == 3 else a


def angle(a):
    return wrap(np.angle(a._a).astype(a.dtype.to_real().np), a.dtype.to_real(), a.device)


def _polar_bw(n, g, r, theta):
    turn = _cos(theta) + 1j * _sin(theta)
    both = _conj(g) * turn
    return both.real, -(both.imag * r)


PolarBackward0 = node_class('PolarBackward0', _polar_bw, (0, 1))


def polar(r, theta):
    dt = r.dtype.to_complex()
    y = (r._a * np.exp(1j * theta._a)).astype(dt.np) if not theta._abs else None
    return rec(wrap(y, dt, r.device), PolarBackward0, (r, theta), r._a, theta._a)


def _view_as_complex_bw(n, g):
    return np.stack([g.real, g.imag], -1)


ViewAsComplexBackward0 = node_class('ViewAsComplexBackward0', _view_as_complex_bw)
ViewAsRealBackward0 = node_class('ViewAsRealBackward0', lambda n, g: g[..., 0] + 1j * g[..., 1])


def view_as_complex(a):
    if a._s[-1] != 2:
        raise RuntimeError('Tensor must have a last dimension of size 2')
    dt = a.dtype.to_complex()
    if a._abs:
        return AB.op(ViewAsComplexBackward0, (a,), a._s[:-1], dt)
    y = np.ascontiguousarray(a._a).view(dt.np)[..., 0]
    return rec(wrap(y, dt, a.device), ViewAsComplexBackward0, (a,))


def view_as_real(a):
    dt = a.dtype.to_real()
    if a._abs:
        return AB.op(ViewAsRealBackward0, (a,), a._s + (2,), dt)
    y = np.ascontiguousarray(a._a).view(dt.np).reshape(a._s + (2,))
    return rec(wrap(y, dt, a.device), ViewAsRealBackward0, (a,))
