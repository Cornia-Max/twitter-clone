"""
PyTorch, written on numpy: tensors with genuine reverse-mode autograd for everything that fits in the browser, and abstract
tensors with shapes and costs, but no values, for everything that does not (see _abstract.py).
"""
import builtins as _builtins
import math as _math_module
import sys as _sys

import numpy as _np

from .version import __version__  # noqa: F401
from ._dtypes import (ALIASES as _ALIASES, ALL as _ALL, Size, as_dtype as _as_dtype, channels_last, channels_last_3d,  # noqa: F401
                      contiguous_format, device, dtype, finfo, get_default_device, get_default_dtype, iinfo, layout,
                      memory_format, preserve_format, promote_types, set_default_device, set_default_dtype, sparse_coo,
                      sparse_csr, strided)
from ._rng import Generator, default_generator, manual_seed, seed  # noqa: F401
from ._abstract import NotComputedError  # noqa: F401
from ._sim import OutOfMemoryError  # noqa: F401
from ._autograd import (enable_grad, inference_mode, is_grad_enabled, is_inference_mode_enabled, no_grad,  # noqa: F401
                        set_grad_enabled)
from ._tensor import (Storage as UntypedStorage, Tensor, arange, as_tensor, asarray, bernoulli, clone,  # noqa: F401
                      complex_ as complex, empty, empty_like, eye, from_numpy, frombuffer, full, full_like, legacy_types as
                      _legacy_types, linspace, logspace, normal, ones, ones_like, rand, rand_like, randint, randint_like,
                      randn, randn_like, randperm, range_ as range, tensor, zeros, zeros_like)
from ._math import (add, addcdiv, addcmul, addmm, all_ as all, allclose, amax, amin, aminmax, angle, any_ as any,  # noqa: F401
                    argmax, argmin, atan2, bitwise_and, bitwise_left_shift, bitwise_not, bitwise_or, bitwise_right_shift,
                    bitwise_xor, bmm, cdist, clamp, conj, count_nonzero, cummax, cummin, cumprod, cumsum, dist, div, dot,
                    einsum, eq, equal, floor_divide, fmod, ge, gt, hypot, imag, isclose, isfinite, isinf, isnan, isneginf,
                    isposinf, kron, le, lerp, logaddexp, logical_and, logical_not, logical_or, logical_xor, logsumexp, lt,
                    masked_fill, matmul, max_ as max, maximum, mean, median, min_ as min, minimum, mm, mode, mul, mv,
                    nan_to_num, nanmean, nansum, ne, norm, outer, polar, pow_ as pow, prod, quantile, real, remainder,
                    round_ as round, rsub, std, std_mean, sub, sum_ as sum, tensordot, var, var_mean, view_as_complex,
                    view_as_real, where)
from ._math import ELEMENTWISE as _ELEMENTWISE, result_dtype as _result_dtype
from ._shape import (argsort, argwhere, as_strided, bincount, broadcast_shapes, broadcast_tensors, bucketize,  # noqa: F401
                     cartesian_prod, cat, chunk, column_stack, combinations, diag, diag_embed, diagonal, diff, dstack, flatten,
                     flip, fliplr, flipud, gather, histc, histogram, hstack, index_add, index_copy, index_fill, index_put,
                     index_select, isin, kthvalue, masked_scatter, masked_select, meshgrid, movedim, msort, multinomial, narrow,
                     nonzero, permute, repeat_interleave, reshape, roll, rot90, scatter, scatter_add, scatter_reduce,
                     searchsorted, select, sort, split, squeeze, stack, t_ as t, take, take_along_dim, tensor_split, tile, topk,
                     trace, transpose, tril, tril_indices, triu, triu_indices, unbind, unflatten, unique, unique_consecutive,
                     unsqueeze, vstack)
from ._nnops import (AcceleratorError, celu_ as celu, dropout as _dropout, elu_ as _elu, layer_norm,  # noqa: F401
                     log_softmax, relu, rms_norm, selu_ as selu, softmax)
from ._methods import attach as _attach
from ._print import get_printoptions, printoptions, set_printoptions  # noqa: F401
from ._serialize import STORAGES as _STORAGES, load, save  # noqa: F401

_attach()
globals().update(_ALL)
globals().update(_ALIASES)
globals().update(_ELEMENTWISE)
globals().update(_legacy_types()[0])
globals().update(_STORAGES)
bool = _ALL['bool']
inf, nan, pi, e = _math_module.inf, _math_module.nan, _math_module.pi, _math_module.e
newaxis = None
multiply, subtract, divide, true_divide, negative, absolute = mul, sub, div, div, _ELEMENTWISE['neg'], _ELEMENTWISE['abs']
clip, concat, concatenate, swapaxes, swapdims, moveaxis = clamp, cat, cat, transpose, transpose, movedim
greater, greater_equal, less, less_equal, not_equal, ger = gt, ge, lt, le, ne, outer
fmax, fmin, vdot, row_stack, arctan2 = maximum, minimum, dot, vstack, atan2
long, int, short, float, double, half = (_ALIASES[k] for k in ('long', 'int', 'short', 'float', 'double', 'half'))


def typename(obj):
    if isinstance(obj, Tensor):
        return obj.type()
    kind = obj if isinstance(obj, type) else type(obj)
    module = kind.__module__
    return kind.__qualname__ if module in (None, 'builtins') else f'{module}.{kind.__qualname__}'


def is_tensor(obj):
    return isinstance(obj, Tensor)


def is_storage(obj):
    return isinstance(obj, UntypedStorage)


def is_floating_point(input):
    return input.is_floating_point()


def is_complex(input):
    return input.is_complex()


def block_diag(*tensors):
    parts = [t.reshape(1, -1) if t.dim() < 2 else t for t in tensors]
    out = zeros(_builtins.sum(p.shape[0] for p in parts), _builtins.sum(p.shape[1] for p in parts), dtype=parts[0].dtype,
                device=parts[0].device)
    row = col = 0
    for p in parts:
        out[row:row + p.shape[0], col:col + p.shape[1]] = p
        row, col = row + p.shape[0], col + p.shape[1]
    return out


def is_nonzero(input):
    return _builtins.bool(input)


def numel(input):
    return input.numel()


def result_type(a, b):
    if isinstance(a, dtype) or isinstance(b, dtype):
        a, b = (x if isinstance(x, dtype) else x.dtype for x in (a, b))
        return promote_types(a, b)
    a, b = (x if is_tensor(x) else tensor(x) for x in (a, b))
    return (a + b).dtype


def can_cast(from_, to):
    return from_.kind <= to.kind


def set_default_tensor_type(t):
    set_default_dtype(t.__dict__['_legacy'][0] if isinstance(t, type) else {'Float': float32, 'Double': float64, 'Half': float16}[  # noqa: F821
        t.replace('torch.', '').replace('cuda.', '').replace('Tensor', '')])


def dropout(input, p, train):
    return _dropout(input, p, train)


def cosine_similarity(x1, x2, dim=1, eps=1e-8):
    return nn.functional.cosine_similarity(x1, x2, dim, eps)


def pairwise_distance(x1, x2, p=2.0, eps=1e-6, keepdim=False):
    return nn.functional.pairwise_distance(x1, x2, p, eps, keepdim)


def batch_norm(input, weight, bias, running_mean, running_var, training, momentum, eps, cudnn_enabled=True):
    return nn.functional.batch_norm(input, running_mean, running_var, weight, bias, training, momentum, eps)


def conv1d(*args, **kwargs):
    return nn.functional.conv1d(*args, **kwargs)


def conv2d(*args, **kwargs):
    return nn.functional.conv2d(*args, **kwargs)


def threshold(input, threshold, value):
    return nn.functional.threshold(input, threshold, value)


def xlogy(input, other):
    x = input if is_tensor(input) else tensor(input)
    y = other if is_tensor(other) else tensor(other)
    return where(x == 0, 0.0, x * _ELEMENTWISE['log'](where(x == 0, 1.0, y)))


def inner(input, other):
    return tensordot(input, other, 1) if input.dim() and other.dim() else input * other


def cov(input, *, correction=1, fweights=None, aweights=None):
    x = input if input.dim() == 2 else input.reshape(1, -1)
    x = x - x.mean(1, keepdim=True)
    return (x @ x.T / (x._s[1] - correction)).squeeze()


def corrcoef(input):
    c = cov(input)
    d = c.diagonal().sqrt()
    return c / d.unsqueeze(0) / d.unsqueeze(1)


def cumulative_trapezoid(y, x=None, *, dx=1, dim=-1):
    y = y.movedim(dim, -1)
    step = dx if x is None else x[..., 1:] - x[..., :-1]
    return ((y[..., 1:] + y[..., :-1]) / 2 * step).cumsum(-1).movedim(-1, dim)


def trapezoid(y, x=None, *, dx=1, dim=-1):
    y = y.movedim(dim, -1)
    step = dx if x is None else x[..., 1:] - x[..., :-1]
    return ((y[..., 1:] + y[..., :-1]) / 2 * step).sum(-1)


trapz = trapezoid


def _window(make):
    def window(window_length, periodic=True, *, dtype=None, device=None, requires_grad=False, **_):
        n = window_length + 1 if periodic else window_length
        a = make(_np.arange(n) / _builtins.max(n - 1, 1))[:window_length]
        return tensor(a, dtype=dtype or get_default_dtype(), device=device)
    return window


hann_window = _window(lambda x: 0.5 - 0.5 * _np.cos(2 * _np.pi * x))
hamming_window = _window(lambda x: 0.54 - 0.46 * _np.cos(2 * _np.pi * x))
blackman_window = _window(lambda x: 0.42 - 0.5 * _np.cos(2 * _np.pi * x) + 0.08 * _np.cos(4 * _np.pi * x))
bartlett_window = _window(lambda x: 1 - _np.abs(2 * x - 1))


def stft(input, n_fft, hop_length=None, win_length=None, window=None, center=True, pad_mode='reflect', normalized=False,
         onesided=True, return_complex=None):
    hop = hop_length or n_fft // 4
    size = win_length or n_fft
    x = input if input.dim() == 2 else input.unsqueeze(0)
    if center:
        x = nn.functional.pad(x.unsqueeze(1), (n_fft // 2, n_fft // 2), pad_mode).squeeze(1)
    w = ones(size, dtype=input.dtype) if window is None else window
    if size < n_fft:
        w = nn.functional.pad(w, ((n_fft - size) // 2, n_fft - size - (n_fft - size) // 2))
    frames = x.unfold(-1, n_fft, hop) * w
    y = (fft.rfft(frames) if onesided else fft.fft(frames)).transpose(-1, -2)
    if normalized:
        y = y / n_fft ** 0.5
    y = y if input.dim() == 2 else y.squeeze(0)
    return y if return_complex else view_as_real(y)


def use_deterministic_algorithms(mode, *, warn_only=False):
    _settings['deterministic'] = mode


def are_deterministic_algorithms_enabled():
    return _settings['deterministic']


def set_float32_matmul_precision(precision):
    if precision not in ('highest', 'high', 'medium'):
        raise RuntimeError(f'{precision} is not one of \'highest\', \'high\', or \'medium\'')
    _settings['precision'] = precision


def get_float32_matmul_precision():
    return _settings['precision']


_settings = {'deterministic': False, 'precision': 'highest', 'threads': None}


def get_num_threads():
    from ._sim import machine
    return _settings['threads'] or _builtins.max(1, machine()['vcpus'] // 2)


def set_num_threads(n):
    _settings['threads'] = n


def get_num_interop_threads():
    return get_num_threads()


def set_num_interop_threads(n):
    pass


def is_autocast_enabled(device_type='cuda'):
    from ._autograd import G
    return device_type in G.autocast


def get_autocast_dtype(device_type):
    from ._autograd import G
    return G.autocast.get(device_type) or (float16 if device_type == 'cuda' else bfloat16)  # noqa: F821


def get_autocast_gpu_dtype():
    return get_autocast_dtype('cuda')


def is_autocast_cache_enabled():
    return True


def clear_autocast_cache():
    pass


def is_warn_always_enabled():
    return False


def set_warn_always(value):
    pass


def set_flush_denormal(mode):
    return True


def _assert(condition, message):
    if not condition:
        raise AssertionError(message)


from . import autograd  # noqa: E402,F401
from . import linalg, fft, special, random  # noqa: E402,F401
from . import nn, optim, utils  # noqa: E402,F401
from . import amp, backends, compiler, cuda, distributed, distributions, func, hub, jit, profiler  # noqa: E402,F401
from . import testing, _utils, serialization, multiprocessing, version  # noqa: E402,F401
from .amp import GradScaler, autocast  # noqa: E402,F401
from .compiler import compile  # noqa: E402,F401
from .func import vmap  # noqa: E402,F401
from .random import get_rng_state, initial_seed, set_rng_state  # noqa: E402,F401

compiler._ready()


def _reset_process():
    """The interpreter runs another program: everything a new process would start with."""
    from . import _autograd, _dtypes, _rng, _sim
    global __version__
    _autograd.G.__dict__.clear()
    _autograd.G.autocast = {}
    _dtypes._default[0] = _dtypes.float32
    _dtypes._default_device[0] = None
    _dtypes._device_stack.clear()
    _sim.set_machine(None)
    _sim._current[0] = 0
    _rng.default_generator.manual_seed(67280421310721)
    _rng._cuda_generator = None
    from ._tensor import Recipe
    Recipe.skipped = 0
    distributed.destroy_process_group()
    set_printoptions(profile='default')
    set_printoptions(sci_mode=None)
    version._read()
    __version__ = version.__version__


def _linear_algebra():
    table = {'inverse': linalg.inv, 'det': linalg.det, 'logdet': linalg.logdet, 'slogdet': linalg.slogdet,
             'pinverse': linalg.pinv, 'qr': lambda input, some=True: linalg.qr(input, 'reduced' if some else 'complete'),
             'svd': lambda input, some=True: _old_svd(input, some), 'cholesky': linalg.cholesky,
             'matrix_power': linalg.matrix_power, 'matrix_exp': linalg.matrix_exp, 'chain_matmul':
             lambda *matrices: linalg.multi_dot(matrices), 'cross': lambda input, other, dim=-1: linalg.cross(
                 input, other, dim=dim)}
    globals().update(table)


def _old_svd(input, some=True):
    u, s, vh = linalg.svd(input, not some)
    return u, s, vh.transpose(-1, -2)


_linear_algebra()
