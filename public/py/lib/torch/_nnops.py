"""The operations neural networks are made of: activations, normalisation, attention, convolution, losses."""
import itertools
import math

import numpy as np

from . import _abstract as AB, _kern, _rng
from ._autograd import ABS, G, OUT, node_class, rec
from ._dtypes import _default, as_dtype, bool_, float32, int64
from ._math import (ELEMENTWISE, _exp, autocast, autocast_up, count, expand_to, matmul, mean, mm_, same_device, sum_, swap,
                    tanh,
                    unary, unbroadcast, where, wrap)
from ._shape import getitem, reshape, view_of
from ._tensor import Tensor, _dim, abstract, tensor

ndarray = np.ndarray


def raw(x):
    return x if isinstance(x, ndarray) else x._a


def like(array, g):
    """`array` in the world `g` lives in: numpy or tensors."""
    return array if isinstance(g, ndarray) else wrap(array.astype(g.dtype.np, copy=False), g.dtype, g.device)


# -- activations ------------------------------------------------------------------------------------------------------------------------
relu = unary('relu', lambda x: np.maximum(x, 0), lambda g, y: g * (y > 0), 'y', to_float=False)
relu6 = unary('relu6', lambda x: np.clip(x, 0, 6), lambda g, y: g * ((y > 0) & (y < 6) if isinstance(y, ndarray) else
                                                                     like((y._a > 0) & (y._a < 6), y)), 'y', title='Hardtanh')
ELEMENTWISE.pop('relu6')


def _gelu_bw(n, g, x, approximate):
    if isinstance(g, ndarray):
        return (_kern.gelu_tanh_grad if approximate == 'tanh' else _kern.gelu_grad)(x, g)
    if approximate == 'tanh':
        c = math.sqrt(2 / math.pi)
        t = tanh(c * (x + 0.044715 * x ** 3))
        return g * (0.5 * (1 + t) + 0.5 * x * (1 - t * t) * c * (1 + 0.134145 * x * x))
    return g * (0.5 * (1 + (x / math.sqrt(2)).erf()) + x * _exp(-0.5 * x * x) / math.sqrt(2 * math.pi))


GeluBackward0 = node_class('GeluBackward0', _gelu_bw, (0, None))


def gelu(x, *, approximate='none'):
    if approximate not in ('none', 'tanh'):
        raise RuntimeError('approximate argument must be either none or tanh.')
    if x._abs:
        return AB.unary(lambda t: gelu(t, approximate=approximate), GeluBackward0, x, keep='x')
    y = (_kern.gelu_tanh if approximate == 'tanh' else _kern.gelu)(x._a)
    return rec(wrap(y, x.dtype, x.device), GeluBackward0, (x,), x._a, approximate)


def _silu_bw(n, g, x):
    if isinstance(g, ndarray):
        return _kern.silu_grad(x, g)
    s = x.sigmoid()
    return g * s * (1 + x * (1 - s))


SiluBackward0 = node_class('SiluBackward0', _silu_bw, (0,))


def silu(x, inplace=False):
    if x._abs:
        return AB.unary(silu, SiluBackward0, x, keep='x')
    y = rec(wrap(_kern.silu(x._a), x.dtype, x.device), SiluBackward0, (x,), x._a)
    return x._assign(y) if inplace else y


def activation(name, fn, slope, title=None):
    """An activation whose derivative `slope(x, *params)` works on arrays only; second order is zero almost everywhere."""
    def bw(n, g, x, args):
        return g * like(slope(raw(x), *args).astype(raw(x).dtype, copy=False), g)
    cls = node_class(f'{title or name.title().replace("_", "")}Backward0', bw, (0, None))

    def op(x, *args):
        if x._abs:
            return AB.unary(lambda t: op(t, *args), cls, x, keep='x')
        y = fn(x._a, *args).astype(x.dtype.np, copy=False)
        return rec(wrap(y, x.dtype, x.device), cls, (x,), x._a, args)
    op.__name__ = name
    return op


leaky_relu_ = activation('leaky_relu', lambda x, s: np.where(x > 0, x, x * s), lambda x, s: np.where(x > 0, 1, s))
elu_ = activation('elu', lambda x, a: np.where(x > 0, x, a * np.expm1(np.minimum(x, 0))),
                  lambda x, a: np.where(x > 0, 1, a * np.exp(np.minimum(x, 0))))
selu_ = activation('selu', lambda x: 1.0507009873554805 * np.where(x > 0, x, 1.6732632423543772 * np.expm1(np.minimum(x, 0))),
                   lambda x: 1.0507009873554805 * np.where(x > 0, 1, 1.6732632423543772 * np.exp(np.minimum(x, 0))),
                   'Elu')
celu_ = activation('celu', lambda x, a: np.where(x > 0, x, a * np.expm1(np.minimum(x, 0) / a)),
                   lambda x, a: np.where(x > 0, 1, np.exp(np.minimum(x, 0) / a)))
hardtanh_ = activation('hardtanh', lambda x, lo, hi: np.clip(x, lo, hi), lambda x, lo, hi: (x > lo) & (x < hi))
hardsigmoid_ = activation('hardsigmoid', lambda x: np.clip(x / 6 + 0.5, 0, 1), lambda x: np.where(np.abs(x) < 3, 1 / 6, 0))
hardswish_ = activation('hardswish', lambda x: x * np.clip(x / 6 + 0.5, 0, 1),
                        lambda x: np.where(x < -3, 0, np.where(x > 3, 1, x / 3 + 0.5)))
threshold_ = activation('threshold', lambda x, t, v: np.where(x > t, x, v), lambda x, t, v: x > t)
hardshrink_ = activation('hardshrink', lambda x, a: np.where(np.abs(x) > a, x, 0), lambda x, a: np.abs(x) > a)
softshrink_ = activation('softshrink', lambda x, a: np.sign(x) * np.maximum(np.abs(x) - a, 0), lambda x, a: np.abs(x) > a)


def _softplus_bw(n, g, x, beta, threshold):
    z = _exp(-beta * x) if not isinstance(x, ndarray) else np.exp(np.minimum(-beta * x, 80))
    return g / (1 + z)


SoftplusBackward0 = node_class('SoftplusBackward0', _softplus_bw, (0, None, None))


def softplus(x, beta=1, threshold=20):
    if x._abs:
        return AB.unary(softplus, SoftplusBackward0, x, keep='x')
    bx = x._a * beta
    y = np.where(bx > threshold, x._a, np.logaddexp(0, np.minimum(bx, threshold)) / beta).astype(x.dtype.np)
    return rec(wrap(y, x.dtype, x.device), SoftplusBackward0, (x,), x._a, beta, threshold)


# -- softmax ------------------------------------------------------------------------------------------------------------------------------
def _softmax_bw(n, g, y, d):
    if isinstance(g, ndarray):
        return _kern.softmax_grad(g, y, d)
    gy = g * y
    return gy - y * gy.sum(d, keepdim=True)


def _log_softmax_bw(n, g, y, d):
    s = g.sum(d, keepdims=True) if isinstance(g, ndarray) else g.sum(d, keepdim=True)
    return g - (_kern.exp(y) if isinstance(y, ndarray) else y.exp()) * s


SoftmaxBackward0 = node_class('SoftmaxBackward0', _softmax_bw, (OUT, None))
LogSoftmaxBackward0 = node_class('LogSoftmaxBackward0', _log_softmax_bw, (OUT, None))


def _legacy_dim(nd):
    return 0 if nd in (0, 1, 3) else 1


def softmax(x, dim=None, *, dtype=None, _stacklevel=3):
    if dtype is not None:
        x = x.to(as_dtype(dtype))
    elif G.autocast:
        x, = autocast_up(x)
    if x.dtype.kind != 2:
        raise NotImplementedError(f'"softmax_lastdim_kernel_impl" not implemented for \'{x.dtype.legacy}\'')
    d = _dim(_legacy_dim(len(x._s)) if dim is None else dim, len(x._s))
    if x._abs:
        return AB.unary(lambda t: softmax(t, dim), SoftmaxBackward0, x, keep='y')
    y = _kern.softmax(x._a, d)
    return rec(wrap(y, x.dtype, x.device), SoftmaxBackward0, (x,), y, d)


def log_softmax(x, dim=None, *, dtype=None, _stacklevel=3):
    if dtype is not None:
        x = x.to(as_dtype(dtype))
    elif G.autocast:
        x, = autocast_up(x)
    if x.dtype.kind != 2:
        raise NotImplementedError(f'"log_softmax_lastdim_kernel_impl" not implemented for \'{x.dtype.legacy}\'')
    d = _dim(_legacy_dim(len(x._s)) if dim is None else dim, len(x._s))
    if x._abs:
        return AB.unary(lambda t: log_softmax(t, dim), LogSoftmaxBackward0, x, keep='y')
    y = log_probs(x._a, d)
    return rec(wrap(y, x.dtype, x.device), LogSoftmaxBackward0, (x,), y, d)


def log_probs(x, d):
    if not x.size:
        return x.copy()
    shifted = x - x.max(d, keepdims=True)
    return shifted - np.log(_kern.exp(np.ascontiguousarray(shifted)).sum(d, keepdims=True))


# -- linear and embedding -------------------------------------------------------------------------------------------------------------------
def linear(x, weight, bias=None):
    if G.autocast:
        x, weight, bias = autocast(x, weight, bias)
    if x._abs or weight._abs:
        if x._s[-1] != weight._s[-1]:
            raise RuntimeError(f'mat1 and mat2 shapes cannot be multiplied ({count(x._s[:-1])}x{x._s[-1]} and '
                               f'{weight._s[-1]}x{weight._s[0]})')
        return AB.linear(x, weight, bias)
    if len(weight._s) != 2 or not x._s or x.dtype is not weight.dtype or x._s[-1] != weight._s[1]:
        y = matmul(x, weight.t() if len(weight._s) == 2 else weight, name='mm' if bias is None else 'addmm')
        return y if bias is None else y + bias
    y = mm_(x._a, weight._a.T)
    if bias is not None:
        if bias.device != weight.device:
            raise RuntimeError('Expected all tensors to be on the same device, but found at least two devices, '
                               f'{weight.device} and {bias.device}!')
        y += bias._a
    flat = len(x._s) == 2
    cls = (AddmmBackward0 if flat else LinearAdd) if bias is not None else MmBackward0 if flat else LinearView
    same_device(x, weight)
    y = wrap(y, x.dtype, x.device)
    return rec(y, cls, (x, weight) if bias is None else (x, weight, bias), x._a, weight._a)


def _linear_bw(n, g, x, w):
    rows, wide = g.reshape(-1, g.shape[-1]), n.need(1)
    return (mm_(g, w) if n.need(0) else None, mm_(rows.T, x.reshape(-1, x.shape[-1])) if wide else None,
            rows.sum(0) if len(n.edges) > 2 else None)


AddmmBackward0, LinearAdd, MmBackward0, LinearView = (
    node_class(name, _linear_bw, (0, 1)) for name in ('AddmmBackward0', 'AddBackward0', 'MmBackward0', 'UnsafeViewBackward0'))


def _embedding_bw(n, g, ids, padding):
    if not isinstance(g, ndarray):
        flat = wrap(ids.ravel().astype(np.int64), int64, g.device)
        from ._shape import index_add
        from ._tensor import zeros
        return index_add(zeros(n.shp[0], dtype=g.dtype, device=g.device), 0, flat, g.reshape(-1, n.shp[0][1])), None
    z = np.zeros(n.shp[0], g.dtype)
    _kern.index_add(z, ids.ravel(), g.reshape(-1, z.shape[1]))
    if padding is not None:
        z[padding] = 0
    return z, None


EmbeddingBackward0 = node_class('EmbeddingBackward0', _embedding_bw)


def embedding(ids, weight, padding_idx=None):
    if ids.dtype.kind != 1:
        raise RuntimeError("Expected tensor for argument #1 'indices' to have one of the following scalar types: Long, Int; "
                           f"but got torch.{ids.dtype.legacy}Tensor instead (while checking arguments for embedding)")
    if ids.device is not weight.device and ids.device != weight.device:
        raise RuntimeError('Expected all tensors to be on the same device, but got index is on '
                           f'{ids.device}, different from other tensors on {weight.device} (when checking argument in method '
                           'wrapper_CUDA__index_select)')
    if not ids._abs and ids._a.size and (ids._a.max() >= weight._s[0] or ids._a.min() < 0):
        if ids.device.type == 'cuda':
            raise AcceleratorError('CUDA error: device-side assert triggered\nCUDA kernel errors might be asynchronously '
                                   'reported at some other API call, so the stacktrace below might be incorrect.\nFor '
                                   'debugging consider passing CUDA_LAUNCH_BLOCKING=1\nCompile with `TORCH_USE_CUDA_DSA` to '
                                   'enable device-side assertions.\n')
        raise IndexError('index out of range in self')
    if weight._abs or ids._abs:
        return AB.embedding(ids, weight)
    return rec(wrap(weight._a[ids._a], weight.dtype, weight.device), EmbeddingBackward0, (weight, ids), ids._a, padding_idx)


class AcceleratorError(RuntimeError):
    pass


AcceleratorError.__module__ = 'torch'


# -- normalisation ------------------------------------------------------------------------------------------------------------------------------
def _layer_norm_bw(n, g, x, w, b, xhat, inv, size, eps):
    rows = g.reshape(-1, size)
    count_ = len(n.shp)
    fast = _kern.layer_norm_grad(rows, None if w is None else np.ascontiguousarray(w), xhat, inv, size,
                                 [i < count_ and n.need(i) for i in range(3)])
    if fast is not None:
        return tuple(None if a is None else a.reshape(n.shp[i]) for i, a in enumerate(fast[:count_]))
    scaled = rows if w is None else rows * w.reshape(1, size)
    gx = None
    if n.need(0):
        gx = scaled - scaled.mean(-1, keepdims=True) - xhat * (scaled * xhat).mean(-1, keepdims=True)
        gx = (gx * inv).reshape(n.shp[0])
    out = [gx]
    if len(n.shp) > 1:
        out.append((rows * xhat).sum(0).reshape(n.shp[1]) if n.need(1) else None)
    if len(n.shp) > 2:
        out.append(rows.sum(0).reshape(n.shp[2]) if n.need(2) else None)
    return tuple(out)


def _layer_norm_again(n, x, w, b, xhat, inv, size, eps):
    flat = x.reshape(-1, size)
    c = flat - flat.mean(-1, keepdim=True)
    y = c / ((c * c).mean(-1, keepdim=True) + eps).sqrt()
    if w is not None:
        y = y * w.reshape(1, size)
    if b is not None:
        y = y + b.reshape(1, size)
    return y.reshape(n.shp[0])


NativeLayerNormBackward0 = node_class('NativeLayerNormBackward0', _layer_norm_bw, (0, 1, 2, None, None, None, None),
                                      _layer_norm_again)


def layer_norm(x, normalized_shape, weight=None, bias=None, eps=1e-5):
    shape = tuple(normalized_shape)
    if x._s[len(x._s) - len(shape):] != shape:
        raise RuntimeError(f'Given normalized_shape={list(shape)}, expected input with shape '
                           f'[*, {", ".join(map(str, shape))}], but got input of size{list(x._s)}')
    if G.autocast:
        x, = autocast_up(x)
    if weight is not None and weight.dtype is not x.dtype and not x.dtype.half:
        raise RuntimeError(f'expected scalar type {x.dtype.legacy} but found {weight.dtype.legacy}')
    inputs = tuple(t for t in (x, weight, bias) if t is not None)
    if x._abs or (weight is not None and weight._abs):
        return AB.op(NativeLayerNormBackward0, inputs, x._s, x.dtype, keep=(x,), passes=3)
    size = count(shape)
    flat = np.ascontiguousarray(x._a).reshape(-1, size)
    xhat, inv = _kern.standardize(flat, size, eps)
    y = xhat
    if weight is not None:
        y = xhat * weight._a.reshape(1, size)
    if bias is not None:
        y = y + bias._a.reshape(1, size)
    elif weight is None:
        y = y.copy()
    return rec(wrap(y.reshape(x._s), x.dtype, x.device), NativeLayerNormBackward0, inputs, x._a,
               None if weight is None else weight._a, None if bias is None else bias._a, xhat, inv, size, eps)


def rms_norm(x, normalized_shape, weight=None, eps=None):
    dims = tuple(range(-len(tuple(normalized_shape)), 0))
    eps = np.finfo(x.dtype.np).eps.item() if eps is None else eps
    if x._abs:
        return AB.op(NativeLayerNormBackward0, tuple(t for t in (x, weight) if t is not None), x._s, x.dtype, keep=(x,), passes=2)
    y = x * ((x * x).mean(dims, keepdim=True) + eps).rsqrt()
    return y if weight is None else y * weight


def _batch_norm_bw(n, g, x, w, b, xhat, inv, training, eps):
    axes = (0,) + tuple(range(2, g.ndim))
    cast_ = (1, -1) + (1,) * (g.ndim - 2)
    scaled = g if w is None else g * w.reshape(cast_)
    if training:
        gx = (scaled - scaled.mean(axes, keepdims=True) - xhat * (scaled * xhat).mean(axes, keepdims=True)) * inv
    else:
        gx = scaled * inv
    out = [gx]
    if len(n.shp) > 1:
        out += [(g * xhat).sum(axes), g.sum(axes)]
    return tuple(out)


def _batch_norm_again(n, x, w, b, xhat, inv, training, eps):
    axes = (0,) + tuple(range(2, len(x._s)))
    cast_ = (1, -1) + (1,) * (len(x._s) - 2)
    if training:
        c = x - x.mean(axes, keepdim=True)
        y = c / ((c * c).mean(axes, keepdim=True) + eps).sqrt()
    else:
        y = x * like(inv, x) + (like(xhat, x) - x.detach() * like(inv, x))
    return y if w is None else y * w.reshape(cast_) + b.reshape(cast_)


BatchNormBackward0 = node_class('NativeBatchNormBackward0', _batch_norm_bw, (0, 1, 2, None, None, None, None),
                                _batch_norm_again)


def batch_norm(x, running_mean, running_var, weight=None, bias=None, training=False, momentum=0.1, eps=1e-5):
    axes = (0,) + tuple(range(2, len(x._s)))
    cast_ = (1, -1) + (1,) * (len(x._s) - 2)
    if training and count(x._s) == x._s[1]:
        raise ValueError(f'Expected more than 1 value per channel when training, got input size {x.shape}')
    if running_mean is not None and running_mean._s[0] != x._s[1]:
        raise RuntimeError(f'running_mean should contain {x._s[1]} elements not {running_mean._s[0]}')
    inputs = tuple(t for t in (x, weight, bias) if t is not None)
    if x._abs or (weight is not None and weight._abs):
        return AB.op(BatchNormBackward0, inputs, x._s, x.dtype, keep=(x,), passes=3)
    a = x._a
    if training or running_mean is None:
        m = a.mean(axes, keepdims=True)
        c = a - m
        v = (c * c).mean(axes, keepdims=True)
        if training and running_mean is not None:
            n = a.size / a.shape[1]
            running_mean._a[...] = (1 - momentum) * running_mean._a + momentum * m.ravel()
            running_var._a[...] = (1 - momentum) * running_var._a + momentum * v.ravel() * (n / (n - 1))
        training = True
    else:
        m, v = running_mean._a.reshape(cast_), running_var._a.reshape(cast_)
        c = a - m
    inv = (1 / np.sqrt(v + eps)).astype(a.dtype, copy=False)
    xhat = c * inv
    y = xhat if weight is None else xhat * weight._a.reshape(cast_) + bias._a.reshape(cast_)
    return rec(wrap(y, x.dtype, x.device), BatchNormBackward0, inputs, a, None if weight is None else weight._a,
               None if bias is None else bias._a, xhat, inv, training, eps)


def group_norm(x, num_groups, weight=None, bias=None, eps=1e-5):
    n, c = x._s[:2]
    if c % num_groups:
        raise RuntimeError(f'Expected number of channels in input to be divisible by num_groups, but got input of shape '
                           f'{list(x._s)} and num_groups={num_groups}')
    y = layer_norm(x.reshape(n * num_groups, -1), (count(x._s) // (n * num_groups),), eps=eps).reshape(x._s)
    if weight is None:
        return y
    cast_ = (1, c) + (1,) * (len(x._s) - 2)
    return y * weight.reshape(cast_) + bias.reshape(cast_)


def _dropout_bw(n, g, mask):
    return g * (mask if isinstance(g, ndarray) else like(mask, g))


DropoutBackward0 = node_class('NativeDropoutBackward0', _dropout_bw)
DropoutMul = node_class('MulBackward0', _dropout_bw)


def dropout(x, p=0.5, training=True, inplace=False, shape=None):
    if not 0 <= p <= 1:
        raise ValueError(f'dropout probability has to be between 0 and 1, but got {p}')
    if not training or p == 0:
        return x
    if x._abs:
        return AB.unary(lambda t: dropout(t, p), DropoutBackward0, x, keep='y')
    shape = x._s if shape is None else shape
    fast = _kern.drop(_rng.default(x.device).at, x._a, 1 - p, 1 / (1 - p)) if p < 1 and shape == x._s and count(shape) else None
    if fast is not None:
        y = rec(wrap(fast[0], x.dtype, x.device), DropoutBackward0 if x.is_cuda else DropoutMul, (x,), fast[1])
        return x._assign(y) if inplace else y
    if p == 1:
        mask = np.zeros(shape, x.dtype.np)
    else:
        mask = _rng.bernoulli(_rng.default(x.device), 1 - p, count(shape)).reshape(shape).astype(x.dtype.np)
        mask /= x.dtype.np.type(1 - p)
    y = rec(wrap(x._a * mask, x.dtype, x.device), DropoutBackward0 if x.is_cuda else DropoutMul, (x,), mask)
    return x._assign(y) if inplace else y


# -- attention ------------------------------------------------------------------------------------------------------------------------------------
_causal = {}
SdpaBackward0 = node_class('ScaledDotProductFlashAttentionBackward0')


def _weights_bw(n, g, y, scale, causal):
    if isinstance(g, ndarray):
        return _kern.softmax_grad(g, y, y.ndim - 1, scale)
    gy = g * y
    return (gy - y * gy.sum(-1, keepdim=True)) * scale


AttentionWeights = node_class('SoftmaxBackward0', _weights_bw, (OUT, None, None))


def causal_mask(rows, cols):
    """True where attention is forbidden."""
    key = rows, cols
    if key not in _causal:
        if len(_causal) > 16:
            _causal.clear()
        _causal[key] = np.triu(np.ones(key, bool), 1)
    return _causal[key]


def scaled_dot_product_attention(query, key, value, attn_mask=None, dropout_p=0.0, is_causal=False, *, scale=None,
                                 enable_gqa=False):
    if G.autocast:
        query, key, value = autocast(query, key, value)
    if query.dtype is not key.dtype or key.dtype is not value.dtype:
        raise RuntimeError(f'Expected query, key, and value to have the same dtype, but got query.dtype: {_plain_name(query)} '
                           f'key.dtype: {_plain_name(key)} and value.dtype: {_plain_name(value)} instead.')
    if is_causal and attn_mask is not None:
        raise RuntimeError('_scaled_dot_product_attention: Explicit attn_mask should not be set when is_causal=True')
    if enable_gqa and query._s[-3] != key._s[-3]:
        from ._shape import repeat_interleave
        times = query._s[-3] // key._s[-3]
        key, value = repeat_interleave(key, times, -3), repeat_interleave(value, times, -3)
    if query._abs or key._abs or value._abs:
        rows, cols = query._s[-2], key._s[-2]
        lead = np.broadcast_shapes(query._s[:-2], key._s[:-2])
        shape = (*lead, rows, value._s[-1])
        flops = 2 * count(lead) * rows * cols * (query._s[-1] + value._s[-1]) * (0.5 if is_causal else 1)
        return AB.op(SdpaBackward0, (query, key, value), shape, query.dtype, flops, keep=(query, key, value))
    scale = 1 / math.sqrt(query._s[-1]) if scale is None else scale
    scores = matmul(query, key.transpose(-2, -1))
    if attn_mask is None and value.dtype is scores.dtype and not scores._abs:
        weights = _kern.attend(scores._a, scale, is_causal)
        if weights is not None:
            weights = rec(wrap(weights, scores.dtype, scores.device), AttentionWeights, (scores,), weights, scale, is_causal)
            return matmul(dropout(weights, dropout_p), value)
    scores = scores * scale
    if is_causal:
        scores = scores.masked_fill(wrap(causal_mask(query._s[-2], key._s[-2]), bool_, query.device), -math.inf)
    elif attn_mask is not None:
        scores = scores.masked_fill(~attn_mask, -math.inf) if attn_mask.dtype is bool_ else scores + attn_mask
    weights = softmax(scores, -1)
    if weights.dtype is not value.dtype:
        weights = weights.to(value.dtype)
    return matmul(dropout(weights, dropout_p), value)


def _plain_name(t):
    return {'float32': 'float', 'float64': 'double', 'float16': 'c10::Half', 'bfloat16': 'c10::BFloat16'}.get(t.dtype.name,
                                                                                                             t.dtype.name)


# -- convolution ----------------------------------------------------------------------------------------------------------------------------------
def _tuple(v, n):
    return (v,) * n if isinstance(v, int) else tuple(v) * (n if len(v) == 1 else 1)


def _pad(a, padding):
    return np.pad(a, [(0, 0), (0, 0)] + [(p, p) if isinstance(p, int) else p for p in padding]) if any(
        p not in (0, (0, 0)) for p in padding) else a


def _windows(a, kernel, stride, dilation):
    """(N, C, *out, *kernel) view of every patch."""
    n = len(kernel)
    span = tuple(d * (k - 1) + 1 for k, d in zip(kernel, dilation))
    w = np.lib.stride_tricks.sliding_window_view(a, span, tuple(range(2, 2 + n)))
    return w[(slice(None),) * 2 + tuple(slice(None, None, s) for s in stride) + tuple(slice(None, None, d) for d in dilation)]


def _patches(a, kernel, stride, dilation, groups):
    """Patches as (groups, N * out, C / groups * kernel) matrices, and the output size."""
    w = _windows(a, kernel, stride, dilation)
    n = len(kernel)
    out = w.shape[2:2 + n]
    c = a.shape[1] // groups
    w = w.reshape(a.shape[0], groups, c, *out, *kernel)
    order = (1, 0, *range(3, 3 + n), 2, *range(3 + n, 3 + 2 * n))
    return np.ascontiguousarray(w.transpose(order)).reshape(groups, a.shape[0] * count(out), c * count(kernel)), out


def _unpatch(p, shape, out, kernel, stride, dilation, groups):
    """Adjoint of _patches: adds every patch back in place."""
    n = len(kernel)
    big, c = np.zeros(shape, p.dtype), shape[1] // groups
    p = p.reshape(groups, shape[0], *out, c, *kernel)
    p = p.transpose(1, 0, 2 + n, *range(2, 2 + n), *range(3 + n, 3 + 2 * n))
    p = p.reshape(shape[0], shape[1], *out, *kernel)
    for k in itertools.product(*[range(s) for s in kernel]):
        at = tuple(slice(i * d, i * d + s * o - s + 1, s) for i, d, s, o in zip(k, dilation, stride, out))
        big[(slice(None),) * 2 + at] += p[(Ellipsis, *k)]
    return big


def _crop(a, padding, shape):
    return a[(slice(None),) * 2 + tuple(slice(p if isinstance(p, int) else p[0], (p if isinstance(p, int) else p[0]) + s)
                                        for p, s in zip(padding, shape[2:]))]


def _conv_bw(n, g, x, w, b, stride, padding, dilation, groups):
    kernel, out = w.shape[2:], g.shape[2:]
    m = g.shape[1] // groups
    gm = g.reshape(g.shape[0], groups, m, -1).transpose(1, 0, 3, 2).reshape(groups, -1, m)
    gx = gw = None
    padded = x.shape[:2] + tuple(s + (2 * p if isinstance(p, int) else sum(p)) for s, p in zip(x.shape[2:], padding))
    wm = w.reshape(groups, m, -1)
    if n.need(0):
        gx = _crop(_unpatch(_kern.matmul(gm, wm), padded, out, kernel, stride, dilation, groups), padding, x.shape)
    if n.need(1):
        patches, _ = _patches(_pad(x, padding), kernel, stride, dilation, groups)
        gw = _kern.matmul(swap(gm), patches).reshape(w.shape)
    result = [gx, gw]
    if len(n.shp) > 2:
        result.append(g.sum((0, *range(2, g.ndim))))
    return tuple(result)


def _conv_again(node, x, w, b, stride, padding, dilation, groups):
    kernel, n = w._s[2:], len(w._s) - 2
    if any(p not in (0, (0, 0)) for p in padding):
        from ._shape import cat
        from ._tensor import zeros
        for i, p in enumerate(padding):
            lo, hi = (p, p) if isinstance(p, int) else p
            shape = list(x._s)
            parts = []
            for size, where_ in ((lo, 0), (hi, 1)):
                shape[2 + i] = size
                parts.append(zeros(*shape, dtype=x.dtype, device=x.device))
            x = cat([parts[0], x, parts[1]], 2 + i)
    grids = []
    for i in range(n):
        out = (x._s[2 + i] - dilation[i] * (kernel[i] - 1) - 1) // stride[i] + 1
        grids.append(np.arange(out)[:, None] * stride[i] + np.arange(kernel[i])[None] * dilation[i])
    index = []
    for i, grid in enumerate(grids):
        shape = [1] * (2 * n)
        shape[i], shape[n + i] = grid.shape
        index.append(grid.reshape(shape))
    patches = x[(slice(None), slice(None), *index)]
    out = [grid.shape[0] for grid in grids]
    c, m = x._s[1] // groups, w._s[0] // groups
    patches = patches.reshape(x._s[0], groups, c, count(out), count(kernel)).permute(1, 0, 3, 2, 4).reshape(
        groups, -1, c * count(kernel))
    y = matmul(patches, w.reshape(groups, m, -1).transpose(1, 2))
    y = y.reshape(groups, x._s[0], count(out), m).permute(1, 0, 3, 2).reshape(x._s[0], groups * m, *out)
    return y if b is None else y + b.reshape(1, -1, *[1] * n)


ConvolutionBackward0 = node_class('ConvolutionBackward0', _conv_bw, (0, 1, 2, None, None, None, None), _conv_again)


def conv(x, weight, bias, stride, padding, dilation, groups, n):
    if len(x._s) == n + 1:
        return conv(x.unsqueeze(0), weight, bias, stride, padding, dilation, groups, n).squeeze(0)
    if len(x._s) != n + 2:
        raise RuntimeError(f'Expected {n + 1}D (unbatched) or {n + 2}D (batched) input to conv{n}d, but got input of size: '
                           f'{list(x._s)}')
    if G.autocast:
        x, weight, bias = autocast(x, weight, bias)
    if x._s[1] != weight._s[1] * groups:
        raise RuntimeError(f'Given groups={groups}, weight of size {list(weight._s)}, expected input{list(x._s)} to have '
                           f'{weight._s[1] * groups} channels, but got {x._s[1]} channels instead')
    if x.dtype is not weight.dtype or x.device != weight.device:
        raise RuntimeError(f'Input type ({x.type()}) and weight type ({weight.type()}) should be the same')
    stride, dilation = _tuple(stride, n), _tuple(dilation, n)
    kernel = weight._s[2:]
    if padding == 'same':
        total = [d * (k - 1) for d, k in zip(dilation, kernel)]
        padding = tuple((t // 2, t - t // 2) for t in total)
    else:
        padding = (0,) * n if padding == 'valid' else _tuple(padding, n)
    sizes = [s + (2 * p if isinstance(p, int) else sum(p)) for s, p in zip(x._s[2:], padding)]
    out = tuple((s - d * (k - 1) - 1) // st + 1 for s, d, k, st in zip(sizes, dilation, kernel, stride))
    if any(o < 1 for o in out):
        pads = ' x '.join(str(s) for s in sizes)
        spans = ' x '.join(str(d * (k - 1) + 1) for d, k in zip(dilation, kernel))
        raise RuntimeError(f'Calculated padded input size per channel: ({pads}). Kernel size: ({spans}). Kernel size can\'t be '
                           'greater than actual input size')
    shape = (x._s[0], weight._s[0], *out)
    inputs = (x, weight) if bias is None else (x, weight, bias)
    if x._abs or weight._abs:
        flops = 2 * count(shape) * weight._s[1] * count(kernel)
        return AB.op(ConvolutionBackward0, inputs, shape, x.dtype, flops, keep=(x, weight))
    patches, _ = _patches(_pad(x._a, padding), kernel, stride, dilation, groups)
    m = weight._s[0] // groups
    y = _kern.matmul(patches, swap(weight._a.reshape(groups, m, -1)))
    y = y.reshape(groups, x._s[0], -1, m).transpose(1, 0, 3, 2).reshape(shape)
    if bias is not None:
        y = y + bias._a.reshape(1, -1, *[1] * n)
    return rec(wrap(np.ascontiguousarray(y), x.dtype, x.device), ConvolutionBackward0, inputs, x._a, weight._a,
               None if bias is None else bias._a, stride, padding, dilation, groups)


def _conv_transpose_bw(n, g, x, w, b, stride, padding, dilation, groups):
    kernel = w.shape[2:]
    patches, out = _patches(_pad(g, padding), kernel, stride, dilation, groups)
    # Output padding can make room for more windows than there were inputs.
    want = x.shape[2:]
    if out != want:
        full = patches.reshape(groups, x.shape[0], *out, -1)
        patches = full[(slice(None),) * 2 + tuple(slice(0, s) for s in want)].reshape(groups, -1, patches.shape[-1])
    c = x.shape[1] // groups
    wm = w.reshape(groups, c, -1)
    gx = _kern.matmul(patches, swap(wm)).reshape(groups, x.shape[0], -1, c).transpose(1, 0, 3, 2).reshape(x.shape)
    xm = x.reshape(x.shape[0], groups, c, -1).transpose(1, 0, 3, 2).reshape(groups, -1, c)
    result = [np.ascontiguousarray(gx), _kern.matmul(swap(xm), patches).reshape(w.shape)]
    if len(n.shp) > 2:
        result.append(g.sum((0, *range(2, g.ndim))))
    return tuple(result)


ConvTransposeBackward0 = node_class('ConvolutionBackward0', _conv_transpose_bw, (0, 1, 2, None, None, None, None))


def conv_transpose(x, weight, bias, stride, padding, output_padding, groups, dilation, n):
    if len(x._s) == n + 1:
        return conv_transpose(x.unsqueeze(0), weight, bias, stride, padding, output_padding, groups, dilation, n).squeeze(0)
    if x._s[1] != weight._s[0]:
        raise RuntimeError(f'Given transposed=1, weight of size {list(weight._s)}, expected input{list(x._s)} to have '
                           f'{weight._s[0]} channels, but got {x._s[1]} channels instead')
    if G.autocast:
        x, weight, bias = autocast(x, weight, bias)
    stride, padding, dilation = _tuple(stride, n), _tuple(padding, n), _tuple(dilation, n)
    extra, kernel = _tuple(output_padding, n), weight._s[2:]
    full = tuple((s - 1) * st + d * (k - 1) + 1 + e for s, st, d, k, e in zip(x._s[2:], stride, dilation, kernel, extra))
    out = tuple(f - 2 * p for f, p in zip(full, padding))
    channels = weight._s[1] * groups
    shape = (x._s[0], channels, *out)
    inputs = (x, weight) if bias is None else (x, weight, bias)
    if x._abs or weight._abs:
        flops = 2 * count(x._s) * weight._s[1] * count(kernel)
        return AB.op(ConvTransposeBackward0, inputs, shape, x.dtype, flops, keep=(x, weight))
    c = x._s[1] // groups
    xm = x._a.reshape(x._s[0], groups, c, -1).transpose(1, 0, 3, 2).reshape(groups, -1, c)
    patches = _kern.matmul(xm, weight._a.reshape(groups, c, -1))
    y = _crop(_unpatch(patches, (x._s[0], channels, *full), x._s[2:], kernel, stride, dilation, groups), padding, shape)
    if bias is not None:
        y = y + bias._a.reshape(1, -1, *[1] * n)
    return rec(wrap(np.ascontiguousarray(y), x.dtype, x.device), ConvTransposeBackward0, inputs, x._a, weight._a,
               None if bias is None else bias._a, stride, padding, dilation, groups)


# -- pooling ----------------------------------------------------------------------------------------------------------------------------------------
def _pool_args(x, kernel, stride, padding, dilation, ceil_mode, n):
    kernel = _tuple(kernel, n)
    stride = kernel if stride is None or stride == [] else _tuple(stride, n)
    padding, dilation = _tuple(padding, n), _tuple(dilation, n)
    if any(p > k // 2 for p, k in zip(padding, kernel)):
        raise RuntimeError('pad should be at most half of effective kernel size, but got pad='
                           f'{padding[0]}, kernel_size={kernel[0]} and dilation={dilation[0]}')
    out, extra = [], []
    for s, k, st, p, d in zip(x._s[-n:], kernel, stride, padding, dilation):
        room = s + 2 * p - d * (k - 1) - 1
        o = (-(-room // st) if ceil_mode else room // st) + 1
        if ceil_mode and (o - 1) * st >= s + p:
            o -= 1
        out.append(o)
        extra.append(max(0, (o - 1) * st - room))
    if any(o < 1 for o in out):
        raise RuntimeError(f'Given input size: ({"x".join(map(str, x._s[-n - 1:]))}). Calculated output size: '
                           f'({x._s[-n - 1]}x{"x".join(map(str, out))}). Output size is too small')
    return kernel, stride, padding, dilation, tuple(out), extra


def _max_pool_bw(n, g, index, kernel, stride, padding, dilation, extra, dims):
    shape = n.shp[0]
    g4 = g.reshape(-1, *g.shape[-dims:])
    lead = g4.shape[0]
    grid = np.unravel_index(index, kernel)
    at = [np.arange(lead).reshape(-1, *[1] * dims)]
    for i in range(dims):
        start = np.arange(g4.shape[1 + i]).reshape([1] + [-1 if j == i else 1 for j in range(dims)]) * stride[i]
        at.append(start + grid[i] * dilation[i] - padding[i])
    z = np.zeros((lead, *shape[-dims:]), g.dtype)
    np.add.at(z, tuple(np.broadcast_arrays(*at)), g4)
    return z.reshape(shape)


MaxPoolBackward = {n: node_class(f'MaxPool{n}DBackward0', _max_pool_bw) for n in (1, 2, 3)}


def max_pool(x, kernel, stride, padding, dilation, ceil_mode, return_indices, n):
    kernel, stride, padding, dilation, out, extra = _pool_args(x, kernel, stride, padding, dilation, ceil_mode, n)
    shape = x._s[:-n] + out
    if x._abs:
        y = AB.op(MaxPoolBackward[n], (x,), shape, x.dtype)
        return (y, AB.op(None, (), shape, int64, dev=x.device)) if return_indices else y
    a = x._a.reshape(1, -1, *x._s[-n:])
    if any(padding) or any(extra):
        a = np.pad(a, [(0, 0), (0, 0)] + [(p, p + e) for p, e in zip(padding, extra)], constant_values=-np.inf
                   if x.dtype.kind == 2 else np.iinfo(a.dtype).min)
    w = _windows(a, kernel, stride, dilation)[0]
    flat = w.reshape(*w.shape[:1 + n], -1)
    index = flat.argmax(-1)
    y = np.take_along_axis(flat, index[..., None], -1)[..., 0]
    r = rec(wrap(y.reshape(shape), x.dtype, x.device), MaxPoolBackward[n], (x,), index, kernel, stride, padding, dilation,
            extra, n)
    if not return_indices:
        return r
    where_ = np.zeros(index.shape, np.int64)
    for i, g in enumerate(np.unravel_index(index, kernel)):
        start = np.arange(out[i]).reshape([1] + [-1 if j == i else 1 for j in range(n)]) * stride[i]
        where_ = where_ * x._s[-n + i] + start + g * dilation[i] - padding[i]
    return r, wrap(where_.reshape(shape), int64, x.device)


def _avg_pool_bw(n, g, kernel, stride, padding, extra, weight, dims):
    shape = n.shp[0]
    g4 = (g / weight).reshape(1, -1, *g.shape[-dims:])
    padded = (1, g4.shape[1], *[s + 2 * p + e for s, p, e in zip(shape[-dims:], padding, extra)])
    z = np.zeros(padded, g.dtype)
    for k in itertools.product(*[range(s) for s in kernel]):
        z[(slice(None),) * 2 + tuple(slice(i, i + s * o - s + 1, s) for i, s, o in zip(k, stride, g4.shape[2:]))] += g4
    return _crop(z, padding, (1, 1, *shape[-dims:])).reshape(shape)


AvgPoolBackward0 = node_class('AvgPool2DBackward0', _avg_pool_bw)


def avg_pool(x, kernel, stride, padding, ceil_mode, count_include_pad, divisor_override, n):
    kernel, stride, padding, _, out, extra = _pool_args(x, kernel, stride, padding, 1, ceil_mode, n)
    shape = x._s[:-n] + out
    if x._abs:
        return AB.op(AvgPoolBackward0, (x,), shape, x.dtype)
    pads = [(0, 0), (0, 0)] + [(p, p + e) for p, e in zip(padding, extra)]
    a = np.pad(x._a.reshape(1, -1, *x._s[-n:]), pads)
    axes = tuple(range(-n, 0))
    total = _windows(a, kernel, stride, (1,) * n)[0].sum(axes)
    if divisor_override:
        weight = np.asarray(divisor_override, a.dtype)
    elif count_include_pad and not any(extra):
        weight = np.asarray(count(kernel), a.dtype)
    else:
        ones = np.pad(np.ones((1, 1, *x._s[-n:]), a.dtype), [(0, 0), (0, 0)] + [(p, p) for p in padding],
                      constant_values=1 if count_include_pad else 0)
        ones = np.pad(ones, [(0, 0), (0, 0)] + [(0, e) for e in extra])
        weight = _windows(ones, kernel, stride, (1,) * n)[0].sum(axes)[0]
    return rec(wrap((total / weight).reshape(shape).astype(x.dtype.np), x.dtype, x.device), AvgPoolBackward0, (x,), kernel,
               stride, padding, extra, weight, n)


def adaptive_pool(x, size, n, how):
    size = tuple(x._s[-n + i] if s is None else s for i, s in enumerate(_tuple(size, n)))
    if all(x._s[-n + i] % s == 0 for i, s in enumerate(size)):
        kernel = tuple(x._s[-n + i] // s for i, s in enumerate(size))
        if how == 'max':
            return max_pool(x, kernel, kernel, 0, 1, False, False, n)
        if size == (1,) * n:
            return mean(x, tuple(range(-n, 0)), True)
        return avg_pool(x, kernel, kernel, 0, False, True, None, n)
    from ._math import amax
    from ._shape import cat
    for i in range(n):
        d, s = len(x._s) - n + i, x._s[-n + i]
        lead, parts = (slice(None),) * d, []
        for j in range(size[i]):
            piece = getitem(x, lead + (slice(j * s // size[i], -(-(j + 1) * s // size[i])),))
            parts.append(mean(piece, d, True) if how == 'avg' else amax(piece, d, True))
        x = cat(parts, d)
    return x


# -- padding and resampling ----------------------------------------------------------------------------------------------------------------------------
def _pad_bw(n, g, pads, mode):
    if mode == 'constant':
        return g[tuple(slice(max(lo, 0), g.shape[i] - max(hi, 0)) for i, (lo, hi) in enumerate(pads))] if all(
            p >= 0 for pair in pads for p in pair) else _pad_negative(n, g, pads)
    index = [np.pad(np.arange(s), p, mode=_NP_PAD[mode]) for s, p in zip(n.shp[0], pads)]
    for axis, ix in enumerate(index):
        if len(ix) != n.shp[0][axis]:
            z = np.zeros(g.shape[:axis] + (n.shp[0][axis],) + g.shape[axis + 1:], g.dtype)
            np.add.at(z, (slice(None),) * axis + (ix,), g)
            g = z
    return g


def _pad_negative(n, g, pads):
    z = np.zeros(n.shp[0], g.dtype)
    inner = tuple(slice(max(-lo, 0), s - max(-hi, 0)) for s, (lo, hi) in zip(n.shp[0], pads))
    outer = tuple(slice(max(lo, 0), g.shape[i] - max(hi, 0)) for i, (lo, hi) in enumerate(pads))
    z[inner] = g[outer]
    return z


_NP_PAD = {'constant': 'constant', 'reflect': 'reflect', 'replicate': 'edge', 'circular': 'wrap'}
PadBackward0 = node_class('PadBackward0', _pad_bw)


def pad(x, pad, mode='constant', value=None):
    pad = [int(p) for p in pad]
    if len(pad) % 2 or len(pad) // 2 > len(x._s):
        raise RuntimeError('Padding length must be divisible by 2' if len(pad) % 2 else
                           f'Padding length should be less than or equal to two times the input dimension but got padding '
                           f'length {len(pad)} and input of dimension {len(x._s)}')
    pads = [(0, 0)] * (len(x._s) - len(pad) // 2) + [(pad[i], pad[i + 1]) for i in range(len(pad) - 2, -1, -2)]
    shape = tuple(s + lo + hi for s, (lo, hi) in zip(x._s, pads))
    if x._abs:
        return AB.op(PadBackward0, (x,), shape, x.dtype)
    a = x._a
    if any(p < 0 for p in pad):
        a = a[tuple(slice(max(-lo, 0), s - max(-hi, 0)) for s, (lo, hi) in zip(x._s, pads))]
    grow = [(max(lo, 0), max(hi, 0)) for lo, hi in pads]
    y = np.pad(a, grow, constant_values=value or 0) if mode == 'constant' else np.pad(a, grow, mode=_NP_PAD[mode])
    return rec(wrap(y, x.dtype, x.device), PadBackward0, (x,), pads, mode)


def _resample_bw(n, g, plans):
    for axis, (lo, hi, frac, size) in reversed(plans):
        shape = [1] * g.ndim
        shape[axis] = -1
        f = frac.reshape(shape)
        z = np.zeros(g.shape[:axis] + (size,) + g.shape[axis + 1:], g.dtype)
        lead = (slice(None),) * axis
        np.add.at(z, lead + (lo,), g * (1 - f))
        np.add.at(z, lead + (hi,), g * f)
        g = z
    return g


UpsampleBackward0 = node_class('UpsampleBackward0', _resample_bw)


def interpolate(x, size=None, scale_factor=None, mode='nearest', align_corners=None, recompute_scale_factor=None,
                antialias=False):
    n = len(x._s) - 2
    if size is None:
        scale = _tuple(scale_factor, n) if not isinstance(scale_factor, float) else (scale_factor,) * n
        size = tuple(int(math.floor(s * f)) for s, f in zip(x._s[2:], scale))
    else:
        size, scale = _tuple(size, n), None
    if x._abs:
        return AB.op(UpsampleBackward0, (x,), x._s[:2] + size, x.dtype)
    y, plans = x._a, []
    for i in range(n):
        old, new, axis = x._s[2 + i], size[i], 2 + i
        ratio = 1 / scale[i] if scale else old / new
        steps = np.arange(new)
        if mode in ('nearest', 'nearest-exact'):
            lo = np.minimum(np.floor((steps + (0.5 if mode == 'nearest-exact' else 0)) * ratio).astype(int), old - 1)
            hi, frac = lo, np.zeros(new)
        else:
            at = steps * ((old - 1) / (new - 1) if new > 1 else 0) if align_corners else (steps + 0.5) * ratio - 0.5
            at = np.clip(at, 0, old - 1)
            lo = np.floor(at).astype(int)
            hi, frac = np.minimum(lo + 1, old - 1), at - lo
        frac = frac.astype(y.dtype)
        shape = [1] * y.ndim
        shape[axis] = -1
        y = np.take(y, lo, axis) * (1 - frac.reshape(shape)) + np.take(y, hi, axis) * frac.reshape(shape)
        plans.append((axis, (lo, hi, frac, old)))
    return rec(wrap(y, x.dtype, x.device), UpsampleBackward0, (x,), plans)


# -- losses ---------------------------------------------------------------------------------------------------------------------------------------------
def _cross_entropy_bw(n, g, x, p, rows, target, ignored, total, reduction):
    out = p.copy()
    out[rows, target] -= 1
    if ignored is not None:
        out[ignored] = 0
    out *= (g / np.asarray(total, p.dtype)) if reduction == 'mean' else g.reshape(-1, 1) if reduction == 'none' else g
    return out.reshape(n.shp[0])


def _cross_entropy_again(n, x, p, rows, target, ignored, total, reduction):
    ids = wrap(target.astype(np.int64), int64, x.device)
    lp = log_softmax(x, 1).gather(1, ids.reshape(-1, 1)).squeeze(1)
    if ignored is not None:
        lp = lp * wrap((~ignored).astype(x.dtype.np), x.dtype, x.device)
    return -lp if reduction == 'none' else -(lp.sum() / total) if reduction == 'mean' else -lp.sum()


NllLossBackward0 = node_class('NllLossBackward0', _cross_entropy_bw, (0, None, None, None, None, None, None),
                              _cross_entropy_again)


def _check_target(n, c, target, ignore_index):
    bad = (target < 0) | (target >= c)
    if ignore_index is not None:
        bad &= target != ignore_index
    if bad.any():
        raise IndexError(f'Target {int(target[bad][0])} is out of bounds.')


def cross_entropy(x, target, weight=None, ignore_index=-100, reduction='mean', label_smoothing=0.0):
    if G.autocast:
        x, = autocast_up(x)
    if x.device is not target.device and x.device != target.device:
        raise RuntimeError('Expected all tensors to be on the same device, but got target is on '
                           f'{target.device}, different from other tensors on {x.device} (when checking argument in method '
                           'wrapper_CUDA_nll_loss_forward)')
    if target.dtype.kind == 2:
        if target._s != x._s:
            raise RuntimeError('expected scalar type Long but found Float' if len(target._s) != len(x._s) else
                               f'The size of tensor a ({x._s[0]}) must match the size of tensor b ({target._s[0]}) at '
                               'non-singleton dimension 0')
        d = 0 if len(x._s) == 1 else 1
        if x._abs:
            return AB.loss(NllLossBackward0, x, target, reduction)
        if label_smoothing:
            target = target * (1 - label_smoothing) + label_smoothing / x._s[d]
        lp = log_softmax(x, d)
        if weight is not None:
            lp = lp * weight.reshape(*[1] * d, -1, *[1] * (len(x._s) - d - 1))
        each = -(lp * target).sum(d)
        return each if reduction == 'none' else each.sum() if reduction == 'sum' else each.sum() / max(1, count(
            x._s[:1] + x._s[2:]) if d else 1)
    if target.dtype is not int64:
        raise RuntimeError(f'expected scalar type Long but found {target.dtype.legacy}')
    if len(x._s) == 1:
        r = cross_entropy(x.unsqueeze(0), target.reshape(1), weight, ignore_index, reduction, label_smoothing)
        return r.squeeze(0) if reduction == 'none' else r
    if len(x._s) != len(target._s) + 1:
        if len(x._s) == 2 and len(target._s) != 1:
            raise RuntimeError('0D or 1D target tensor expected, multi-target not supported')
        raise RuntimeError(f'Expected target size {[x._s[0], *x._s[2:]]}, got {list(target._s)}')
    if x._s[0] != target._s[0]:
        raise ValueError(f'Expected input batch_size ({x._s[0]}) to match target batch_size ({target._s[0]}).')
    if x._s[2:] != target._s[1:]:
        raise RuntimeError(f'Expected target size {[x._s[0], *x._s[2:]]}, got {list(target._s)}')
    if x._abs:
        return AB.loss(NllLossBackward0, x, target, reduction)
    if label_smoothing or weight is not None or len(x._s) > 2:
        lp = log_softmax(x, 1)
        base = nll_loss(lp, target, weight, ignore_index, reduction)
        if not label_smoothing:
            return base
        keep = target != ignore_index
        smooth = -(lp if weight is None else lp * weight.reshape(1, -1, *[1] * (len(x._s) - 2))).sum(1) * keep
        if reduction == 'mean':
            per = keep.sum() if weight is None else (weight[where(keep, target, 0)] * keep).sum()
            smooth = smooth.sum() / per
        elif reduction == 'sum':
            smooth = smooth.sum()
        return (1 - label_smoothing) * base + label_smoothing / x._s[1] * smooth
    a, t = x._a, target._a
    ignored = t == ignore_index
    ignored = ignored if ignored.any() else None
    t = t if ignored is None else np.where(ignored, 0, t)
    _check_target(len(t), a.shape[1], t, None)
    p = _kern.softmax(a, 1)
    rows = np.arange(len(t))
    with np.errstate(divide='ignore', invalid='ignore'):
        each = a.max(1) - a[rows, t] - np.log(p.max(1)) if len(t) else np.zeros(0, a.dtype)
    if ignored is not None:
        each[ignored] = 0
    total = len(t) if ignored is None else int((~ignored).sum())
    with np.errstate(divide='ignore', invalid='ignore'):
        y = each if reduction == 'none' else each.sum() if reduction == 'sum' else each.sum() / np.asarray(total, a.dtype)
    return rec(wrap(np.asarray(y, x.dtype.np), x.dtype, x.device), NllLossBackward0, (x,), a, p, rows, t, ignored, total,
               reduction)


def _nll_only_bw(n, g, rows, target, others, w, total, reduction):
    z = np.zeros(n.shp[0], g.dtype)
    g = g.reshape(-1) if reduction == 'none' else np.broadcast_to(g / total if reduction == 'mean' else g, rows.shape)
    z[(rows, target, *others)] = -w * g
    return z


NllLossOnly = node_class('NllLossBackward0', _nll_only_bw)


def nll_loss(x, target, weight=None, ignore_index=-100, reduction='mean'):
    if x._abs:
        return AB.loss(NllLossBackward0, x, target, reduction)
    if len(x._s) == 1:
        return nll_loss(x.unsqueeze(0), target.reshape(1), weight, ignore_index, reduction)
    if x._s[0] != target._s[0]:
        raise ValueError(f'Expected input batch_size ({x._s[0]}) to match target batch_size ({target._s[0]}).')
    if target.dtype is not int64:
        raise RuntimeError(f'expected scalar type Long but found {target.dtype.legacy}')
    t = target._a
    keep = t != ignore_index
    safe = np.where(keep, t, 0).ravel()
    _check_target(len(safe), x._s[1], safe, None)
    grid = np.indices(t.shape).reshape(t.ndim, -1)
    rows, others = grid[0], tuple(grid[1:])
    w = keep.ravel().astype(x.dtype.np)
    if weight is not None:
        w = w * weight._a[safe]
    each = -x._a[(rows, safe, *others)] * w
    total = w.sum()
    with np.errstate(divide='ignore', invalid='ignore'):
        y = each.reshape(t.shape) if reduction == 'none' else each.sum() if reduction == 'sum' else each.sum() / total
    return rec(wrap(np.asarray(y, x.dtype.np), x.dtype, x.device), NllLossOnly, (x,), rows, safe, others, w, total, reduction)


def reduce_loss(each, reduction):
    if reduction not in ('mean', 'sum', 'none'):
        raise ValueError(f'{reduction} is not a valid value for reduction')
    return each if reduction == 'none' else each.mean() if reduction == 'mean' else each.sum()


MseLossBackward0 = node_class('MseLossBackward0')


def mse_loss(x, target, reduction='mean'):
    if x._s != target._s:
        import warnings
        warnings.warn(f'Using a target size ({target.shape}) that is different to the input size ({x.shape}). This will likely '
                      'lead to incorrect results due to broadcasting. Please ensure they have the same size.', stacklevel=3)
    if x._abs or target._abs:
        return AB.loss(MseLossBackward0, x, x if reduction == 'none' else target, reduction)
    d = x - target
    if reduction != 'mean' or not d.is_floating_point():
        return reduce_loss(d * d, reduction)
    y = d * d
    r = y.mean()
    if r._fn is not None:
        r._fn = _renamed(r._fn, 'MseLossBackward0')
    return r


def _renamed(node, name):
    """Shows a composed result under the name PyTorch prints for it."""
    base = type(node)
    key = base, name
    if key not in _names:
        _names[key] = type(name, (base,), {'__slots__': (), '__module__': ''})
    node.__class__ = _names[key]
    return node


_names = {}


def named(result, name):
    if result._fn is not None:
        _renamed(result._fn, name)
    return result
