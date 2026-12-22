import numpy as np

from ._autograd import node_class, rec
from ._tensor import wrap


def _norm(norm):
    return {None: None, 'backward': None}.get(norm, norm)


def _flip_norm(norm):
    return {None: 'forward', 'ortho': 'ortho', 'forward': None}[norm]


def _full(name, inverse):
    fn, back = getattr(np.fft, name), getattr(np.fft, inverse)

    def bw(node, g, n, axes, norm, real, shape):
        y = back(g, n, axes, _flip_norm(norm))
        for axis, size in enumerate(shape):
            if y.shape[axis] > size:
                y = np.take(y, range(size), axis)
            elif y.shape[axis] < size:
                y = np.pad(y, [(0, size - y.shape[axis] if i == axis else 0) for i in range(y.ndim)])
        return y.real if real else y
    cls = node_class('FftC2CBackward0', bw)
    many = name.endswith('n') or name.endswith('2')
    first = (-2, -1) if name.endswith('2') else None if many else -1

    def transform(input, n=None, dim=first, norm=None, *, s=None, out=None):
        size = s if s is not None else n
        a, norm = input._values(), _norm(norm)
        y = fn(a, size, dim, norm)
        kind = np.complex128 if a.dtype in (np.float64, np.complex128) else np.complex64
        return rec(wrap(y.astype(kind), None, input.device), cls, (input,), size, dim, norm, a.dtype.kind != 'c', a.shape)
    transform.__name__ = name
    return transform


fft, ifft = _full('fft', 'ifft'), _full('ifft', 'fft')
fft2, ifft2 = _full('fft2', 'ifft2'), _full('ifft2', 'fft2')
fftn, ifftn = _full('fftn', 'ifftn'), _full('ifftn', 'fftn')


def _rfft_bw(node, g, n, dim, norm, size):
    axis = dim % g.ndim
    full = np.zeros(g.shape[:axis] + (n,) + g.shape[axis + 1:], g.dtype)
    full[tuple(slice(0, g.shape[axis]) if i == axis else slice(None) for i in range(g.ndim))] = g
    y = np.fft.ifft(full, n, dim, _flip_norm(norm)).real
    if n > size:
        return np.take(y, range(size), axis)
    return np.pad(y, [(0, size - n if i == axis else 0) for i in range(y.ndim)]) if n < size else y


FftR2CBackward0 = node_class('FftR2CBackward0', _rfft_bw)


def rfft(input, n=None, dim=-1, norm=None, *, out=None):
    a, norm = input._values(), _norm(norm)
    y = np.fft.rfft(a, n, dim, norm)
    y = y.astype(np.complex128 if a.dtype == np.float64 else np.complex64)
    return rec(wrap(y, None, input.device), FftR2CBackward0, (input,), n or a.shape[dim], dim, norm, a.shape[dim])


def _irfft_bw(node, g, n, dim, norm, bins):
    y = np.fft.rfft(g, n, dim, _flip_norm(norm))
    double = np.full(bins, 2.0)
    double[0] = 1
    if n % 2 == 0 and bins == n // 2 + 1:
        double[-1] = 1
    axis = dim % g.ndim
    y = np.take(y, range(min(bins, y.shape[axis])), axis)
    return y * double.reshape([-1 if i == axis else 1 for i in range(g.ndim)])


FftC2RBackward0 = node_class('FftC2RBackward0', _irfft_bw)


def irfft(input, n=None, dim=-1, norm=None, *, out=None):
    a, norm = input._values(), _norm(norm)
    size = n or 2 * (a.shape[dim] - 1)
    y = np.fft.irfft(a, size, dim, norm).astype(np.float64 if a.dtype == np.complex128 else np.float32)
    return rec(wrap(y, None, input.device), FftC2RBackward0, (input,), size, dim, norm, a.shape[dim])


def rfft2(input, s=None, dim=(-2, -1), norm=None, *, out=None):
    return fft(rfft(input, None if s is None else s[-1], dim[-1], norm), None if s is None else s[0], dim[0], norm)


def irfft2(input, s=None, dim=(-2, -1), norm=None, *, out=None):
    return irfft(ifft(input, None if s is None else s[0], dim[0], norm), None if s is None else s[-1], dim[-1], norm)


def fftfreq(n, d=1.0, *, dtype=None, device=None, **_):
    from ._tensor import tensor
    return tensor(np.fft.fftfreq(n, d).astype(np.float32), dtype=dtype, device=device)


def rfftfreq(n, d=1.0, *, dtype=None, device=None, **_):
    from ._tensor import tensor
    return tensor(np.fft.rfftfreq(n, d).astype(np.float32), dtype=dtype, device=device)


def fftshift(input, dim=None):
    from ._shape import roll
    dims = list(range(input.dim())) if dim is None else [dim] if isinstance(dim, int) else list(dim)
    return roll(input, [input._s[d] // 2 for d in dims], dims)


def ifftshift(input, dim=None):
    from ._shape import roll
    dims = list(range(input.dim())) if dim is None else [dim] if isinstance(dim, int) else list(dim)
    return roll(input, [-(input._s[d] // 2) for d in dims], dims)
