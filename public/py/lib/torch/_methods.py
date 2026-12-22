"""Gives Tensor its operators and methods, including the in-place ones."""
import numbers

import numpy as np

from . import _math as M, _nnops as N, _shape as S
from ._tensor import Tensor, wrap

E = M.ELEMENTWISE


def _reverse(fn):
    def op(self, other):
        return fn(other if isinstance(other, Tensor) else wrap_number(other, self), self)
    return op


def wrap_number(value, like):
    """A Python number as the left operand; it takes part in promotion like a number, not like a tensor."""
    from ._dtypes import _default, bool_, int64
    kind = 1 if isinstance(value, bool) else 2 if isinstance(value, numbers.Integral) else 3
    if like.dtype.kind >= 2 or like.dtype.kind == 1 and kind <= 2:
        dt = like.dtype
    elif kind == 3:
        dt = _default[0]
    else:
        dt = bool_ if kind == 1 else int64
    if isinstance(value, complex):
        dt = like.dtype.to_complex()
    return wrap(np.asarray(value, dt.np), dt, like.device)


def _guard(fn):
    """Binary operators give up on operands they do not know, so that the other side gets its chance."""
    def op(self, other):
        if not isinstance(other, (Tensor, numbers.Number, np.ndarray, np.generic)):
            return NotImplemented
        return fn(self, other)
    return op


def _compare(fn, unknown):
    def op(self, other):
        if not isinstance(other, (Tensor, numbers.Number, np.ndarray, np.generic)):
            return unknown
        return fn(self, other)
    return op


OPERATORS = {
    '__add__': _guard(M.add), '__radd__': _guard(M.add), '__sub__': _guard(M.sub), '__rsub__': _guard(M.rsub),
    '__mul__': _guard(M.mul), '__rmul__': _guard(M.mul), '__truediv__': _guard(M.div),
    '__rtruediv__': _reverse(M.div), '__pow__': _guard(M.pow_), '__rpow__': _reverse(M.pow_),
    '__floordiv__': _guard(M.floor_divide), '__rfloordiv__': _reverse(M.floor_divide),
    '__mod__': _guard(M.remainder), '__rmod__': _reverse(M.remainder),
    '__matmul__': M.matmul, '__rmatmul__': lambda self, other: M.matmul(other, self),
    '__neg__': E['neg'], '__pos__': lambda self: self, '__abs__': E['abs'], '__invert__': M.bitwise_not,
    '__and__': M.bitwise_and, '__rand__': M.bitwise_and, '__or__': M.bitwise_or, '__ror__': M.bitwise_or,
    '__xor__': M.bitwise_xor, '__rxor__': M.bitwise_xor,
    '__lshift__': M.bitwise_left_shift, '__rshift__': M.bitwise_right_shift,
    '__lt__': M.lt, '__le__': M.le, '__gt__': M.gt, '__ge__': M.ge,
    '__eq__': _compare(M.eq, False), '__ne__': _compare(M.ne, True),
    '__getitem__': S.getitem, '__setitem__': S.setitem
}

METHODS = {
    # arithmetic and logic
    'add': M.add, 'sub': M.sub, 'subtract': M.sub, 'mul': M.mul, 'multiply': M.mul, 'div': M.div, 'divide': M.div,
    'true_divide': M.div, 'pow': M.pow_, 'floor_divide': M.floor_divide, 'remainder': M.remainder, 'fmod': M.fmod,
    'maximum': M.maximum, 'minimum': M.minimum, 'fmax': M.maximum, 'fmin': M.minimum, 'atan2': M.atan2, 'arctan2': M.atan2,
    'round': M.round_, 'nan_to_num': M.nan_to_num, 'clamp': M.clamp, 'clip': M.clamp, 'lerp': M.lerp, 'addcmul': M.addcmul,
    'addcdiv': M.addcdiv, 'hypot': M.hypot, 'logaddexp': M.logaddexp,
    'eq': M.eq, 'ne': M.ne, 'not_equal': M.ne, 'lt': M.lt, 'less': M.lt, 'le': M.le, 'less_equal': M.le, 'gt': M.gt,
    'greater': M.gt, 'ge': M.ge, 'greater_equal': M.ge, 'equal': M.equal, 'isclose': M.isclose, 'allclose': M.allclose,
    'isnan': M.isnan, 'isinf': M.isinf, 'isfinite': M.isfinite, 'isposinf': M.isposinf, 'isneginf': M.isneginf,
    'logical_and': M.logical_and, 'logical_or': M.logical_or, 'logical_xor': M.logical_xor, 'logical_not': M.logical_not,
    'bitwise_and': M.bitwise_and, 'bitwise_or': M.bitwise_or, 'bitwise_xor': M.bitwise_xor, 'bitwise_not': M.bitwise_not,
    'where': lambda self, cond, other: M.where(cond, self, other), 'masked_fill': M.masked_fill,
    # reductions
    'sum': M.sum_, 'mean': M.mean, 'var': M.var, 'std': M.std, 'max': M.max_, 'min': M.min_, 'amax': M.amax, 'amin': M.amin,
    'aminmax': M.aminmax, 'argmax': M.argmax, 'argmin': M.argmin, 'prod': M.prod, 'cumsum': M.cumsum, 'cumprod': M.cumprod,
    'cummax': M.cummax, 'cummin': M.cummin, 'logsumexp': M.logsumexp, 'any': M.any_, 'all': M.all_,
    'count_nonzero': M.count_nonzero, 'median': M.median, 'mode': M.mode, 'quantile': M.quantile, 'nanmean': M.nanmean,
    'nansum': M.nansum, 'norm': M.norm, 'dist': M.dist,
    # products
    'matmul': M.matmul, 'mm': M.mm, 'bmm': M.bmm, 'mv': M.mv, 'dot': M.dot, 'inner': lambda a, b: M.tensordot(a, b, 1),
    'vdot': M.dot, 'outer': M.outer, 'ger': M.outer, 'addmm': M.addmm, 'tensordot': M.tensordot, 'kron': M.kron,
    'conj': M.conj, 'angle': M.angle, 'conj_physical': M.conj, 'resolve_conj': lambda self: self,
    'resolve_neg': lambda self: self,
    # shape
    'reshape': S.reshape, 'view': S.view, 'flatten': S.flatten, 'ravel': lambda self: S.reshape(self, -1),
    'unflatten': S.unflatten, 'unsqueeze': S.unsqueeze, 'squeeze': S.squeeze, 'transpose': S.transpose,
    'swapaxes': S.transpose, 'swapdims': S.transpose, 't': S.t_, 'permute': S.permute, 'movedim': S.movedim,
    'moveaxis': S.movedim, 'expand': S.expand, 'expand_as': S.expand_as, 'repeat': S.repeat, 'tile': S.tile,
    'repeat_interleave': S.repeat_interleave, 'select': S.select, 'narrow': S.narrow, 'gather': S.gather,
    'take_along_dim': S.take_along_dim, 'scatter': S.scatter, 'scatter_add': S.scatter_add,
    'scatter_reduce': S.scatter_reduce, 'index_select': S.index_select, 'index_add': S.index_add,
    'index_copy': S.index_copy, 'index_fill': S.index_fill, 'index_put': S.index_put, 'masked_select': S.masked_select,
    'masked_scatter': S.masked_scatter, 'take': S.take, 'nonzero': S.nonzero, 'argwhere': S.argwhere, 'split': S.split,
    'chunk': S.chunk, 'tensor_split': S.tensor_split, 'unbind': S.unbind, 'flip': S.flip, 'fliplr': S.fliplr,
    'flipud': S.flipud, 'roll': S.roll, 'rot90': S.rot90, 'tril': S.tril, 'triu': S.triu, 'diagonal': S.diagonal,
    'diag': S.diag, 'diag_embed': S.diag_embed, 'trace': S.trace, 'unfold': S.unfold, 'as_strided': S.as_strided,
    'sort': S.sort, 'argsort': S.argsort, 'msort': S.msort, 'topk': S.topk, 'kthvalue': S.kthvalue, 'unique': S.unique,
    'unique_consecutive': S.unique_consecutive, 'bincount': S.bincount, 'histc': S.histc, 'diff': S.diff,
    'multinomial': S.multinomial, 'view_as': lambda self, other: S.view(self, other._s),
    'reshape_as': lambda self, other: S.reshape(self, other._s), 'sum_to_size': lambda self, *size: _sum_to(self, size),
    'isin': S.isin, 'cross': lambda self, other, dim=-1: _linalg().cross(self, other, dim=dim),
    # activations
    'relu': N.relu, 'softmax': N.softmax, 'log_softmax': N.log_softmax, 'hardshrink': N.hardshrink_,
    # linear algebra
    'inverse': lambda self: _linalg().inv(self), 'det': lambda self: _linalg().det(self),
    'logdet': lambda self: _linalg().logdet(self), 'pinverse': lambda self: _linalg().pinv(self),
    'cholesky': lambda self, upper=False: _linalg().cholesky(self, upper=upper), 'qr': lambda self: _linalg().qr(self),
    'svd': lambda self, some=True: _linalg().svd(self, not some),
    'matrix_power': lambda self, n: _linalg().matrix_power(self, n), 'matrix_exp': lambda self: _linalg().matrix_exp(self),
    'bernoulli': lambda self, p=None, *, generator=None: _create().bernoulli(self, p, generator=generator),
    'xlogy': lambda self, other: M.where(self == 0, 0.0, self * E['log'](other if isinstance(other, Tensor) else
                                                                      self.new_tensor(other)))
}

IN_PLACE = ('add', 'sub', 'subtract', 'mul', 'multiply', 'div', 'divide', 'true_divide', 'pow', 'floor_divide', 'remainder',
            'fmod', 'round', 'nan_to_num', 'clamp', 'clip', 'lerp', 'addcmul', 'addcdiv', 'masked_fill', 'cumsum', 'cumprod',
            'scatter', 'scatter_add', 'scatter_reduce', 'index_add', 'index_copy', 'index_fill', 'index_put',
            'masked_scatter', 'tril', 'triu', 'relu', 'addmm', 'logical_and', 'logical_or', 'logical_not', 'bitwise_and',
            'bitwise_or', 'bitwise_xor', 'bitwise_not', 'atan2', 'hypot', 'eq', 'ne', 'lt', 'le', 'gt', 'ge')


def _linalg():
    from . import linalg
    return linalg


def _create():
    from . import _tensor
    return _tensor


def _sum_to(t, size):
    size = size[0] if len(size) == 1 and not isinstance(size[0], int) else size
    lead = t.dim() - len(size)
    dims = list(range(lead)) + [i + lead for i, d in enumerate(size) if d == 1 and t._s[i + lead] != 1]
    return M.sum_(t, dims, True).reshape(tuple(size)) if dims else t


def _in_place(name, fn):
    def method(self, *args, **kwargs):
        return self._assign(fn(self, *args, **kwargs))
    method.__name__ = method.__qualname__ = name + '_'
    return method


def _quick(name, np_fn, fn):
    """In-place arithmetic that writes straight to memory when autograd does not care."""
    def method(self, other, *, alpha=1, **kwargs):
        if self._direct() and not kwargs and self.dtype.kind >= 2 and not self.dtype.half:
            if isinstance(other, Tensor):
                if not other._abs and other.dtype.kind < 3 and (other._s == self._s or not other._s):
                    value = other._a if alpha == 1 else other._a * alpha
                    np_fn(self._a, value, out=self._a, casting='unsafe')
                    return self
            elif isinstance(other, (int, float)):
                np_fn(self._a, self.dtype.np.type(other * alpha), out=self._a)
                return self
        if alpha != 1:
            kwargs['alpha'] = alpha
        return self._assign(fn(self, other, **kwargs))
    method.__name__ = method.__qualname__ = name + '_'
    return method


QUICK = {'add': (np.add, M.add), 'sub': (np.subtract, M.sub), 'mul': (np.multiply, M.mul), 'div': (np.divide, M.div)}


def _transpose_property(self):
    if len(self._s) < 2:
        return self
    return S.permute(self, *reversed(range(len(self._s))))


def _swap_shape(fn):
    """transpose_, unsqueeze_, squeeze_: change what this tensor looks like, not its memory."""
    def method(self, *args):
        new = fn(self, *args)
        fresh, oi = new._fn, new._oi
        self.set_(new)
        self._fn, self._oi = fresh, oi
        return self
    return method


def attach():
    from . import _autograd  # noqa: F401
    for name, fn in OPERATORS.items():
        setattr(Tensor, name, fn if type(fn).__name__ == 'function' else staticmethod(fn))
    for table in (E, METHODS):
        for name, fn in table.items():
            setattr(Tensor, name, fn)
    Tensor.sigmoid, Tensor.absolute, Tensor.negative = E['sigmoid'], E['abs'], E['neg']
    for name in (*E, *IN_PLACE):
        fn = METHODS.get(name) or E.get(name)
        if fn is not None and not hasattr(Tensor, name + '_'):
            setattr(Tensor, name + '_', _in_place(name, fn))
    for name, (np_fn, fn) in QUICK.items():
        setattr(Tensor, name + '_', _quick(name, np_fn, fn))
    Tensor.subtract_, Tensor.multiply_, Tensor.divide_, Tensor.true_divide_ = (
        Tensor.sub_, Tensor.mul_, Tensor.div_, Tensor.div_)
    Tensor.__iadd__ = lambda self, other: self.add_(other)
    Tensor.__isub__ = lambda self, other: self.sub_(other)
    Tensor.__imul__ = lambda self, other: self.mul_(other)
    Tensor.__itruediv__ = lambda self, other: self.div_(other)
    Tensor.__ifloordiv__ = lambda self, other: self.floor_divide_(other)
    Tensor.__imod__ = lambda self, other: self.remainder_(other)
    Tensor.__ipow__ = lambda self, other: self.pow_(other)
    Tensor.__iand__ = lambda self, other: self.bitwise_and_(other)
    Tensor.__ior__ = lambda self, other: self.bitwise_or_(other)
    Tensor.__ixor__ = lambda self, other: self.bitwise_xor_(other)
    for name in ('transpose', 'unsqueeze', 'squeeze', 't', 'swapaxes'):
        setattr(Tensor, name + '_', _swap_shape(METHODS[name]))
    Tensor.T = property(_transpose_property)
    Tensor.mT = property(lambda self: S.transpose(self, -1, -2))
    Tensor.H = Tensor.mH = property(lambda self: M.conj(S.transpose(self, -1, -2)))
    Tensor.real = property(M.real)
    Tensor.imag = property(M.imag)
    Tensor.clamp_min = lambda self, value: M.clamp(self, min=value)
    Tensor.clamp_max = lambda self, value: M.clamp(self, max=value)
    Tensor.clamp_min_ = lambda self, value: self._assign(M.clamp(self, min=value))
    Tensor.clamp_max_ = lambda self, value: self._assign(M.clamp(self, max=value))
    Tensor.resize_ = _resize
    Tensor.fill_diagonal_ = _fill_diagonal
    Tensor.apply_ = _apply
    Tensor.map_ = lambda self, other, fn: self._assign(wrap(np.vectorize(fn)(self._a, other._a).astype(self.dtype.np)))
    Tensor.stft = lambda self, *args, **kwargs: _torch().stft(self, *args, **kwargs)
    Tensor.record_stream = lambda self, stream: None
    Tensor.to_dense = lambda self, *args, **kwargs: self


def _torch():
    import torch
    return torch


def _resize(self, *size):
    size = tuple(size[0]) if len(size) == 1 and not isinstance(size[0], int) else size
    self._a, self._s = np.resize(self._a, size), size
    return self


def _fill_diagonal(self, value, wrap=False):
    n = min(self._s)
    index = np.arange(n)
    if self._direct():
        self._a[(index,) * self.dim()] = value
        return self
    out = self.clone()
    S.setitem(out, (_create().from_numpy(index),) * self.dim(), value)
    return self._assign(out)


def _apply(self, fn):
    self._a[...] = np.vectorize(fn, otypes=[self.dtype.np])(self._a)
    return self
