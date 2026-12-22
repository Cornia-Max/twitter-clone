import numpy as np

from . import _math as M
from ._autograd import node_class, rec
from ._math import _Return
from ._tensor import Tensor, wrap


class LinAlgError(RuntimeError):
    __module__ = 'torch._C'


def _host(t):
    if not isinstance(t, Tensor):
        raise TypeError(f'expected Tensor, but got {type(t).__name__}')
    if t.dtype.kind < 2 or t.dtype.half:
        raise RuntimeError(f'linalg: Expected a floating point or complex tensor as input. Got {t.dtype}')
    return t._values()


def _square(a, name):
    if a.ndim < 2 or a.shape[-1] != a.shape[-2]:
        raise RuntimeError(f'{name}: A must be batches of square matrices, but they are {a.shape[-2]} by {a.shape[-1]} matrices')


def _mt(x):
    return x.swapaxes(-1, -2) if isinstance(x, np.ndarray) else x.transpose(-1, -2)


def _inv_bw(n, g, y):
    return -(_mt(y) @ g @ _mt(y))


InvBackward0 = node_class('LinalgInvExBackward0', _inv_bw, (-1,))


def inv(A, *, out=None):
    a = _host(A)
    _square(a, 'linalg.inv')
    try:
        y = np.linalg.inv(a)
    except np.linalg.LinAlgError:
        raise LinAlgError('linalg.inv: The diagonal element 1 is zero, the inversion could not be completed because the input '
                          'matrix is singular.') from None
    return rec(wrap(y, A.dtype, A.device), InvBackward0, (A,), y)


def _det_bw(n, g, a, y):
    return np.asarray(g * y)[..., None, None] * _mt(np.linalg.inv(a)) if isinstance(g, np.ndarray) else \
        (g * y).unsqueeze(-1).unsqueeze(-1) * _mt(inv(a))


DetBackward0 = node_class('LinalgDetBackward0', _det_bw, (0, -1))


def det(A, *, out=None):
    a = _host(A)
    _square(a, 'linalg.det')
    y = np.asarray(np.linalg.det(a))
    return rec(wrap(y, A.dtype, A.device), DetBackward0, (A,), a, y)


def slogdet(A):
    a = _host(A)
    sign, value = np.linalg.slogdet(a)
    logabs = rec(wrap(np.asarray(value), A.dtype, A.device), SlogdetBackward0, (A,), a)
    return _Return.make('linalg_slogdet', 'sign', 'logabsdet')(*(wrap(np.asarray(sign), A.dtype, A.device),
                                                                                logabs))


SlogdetBackward0 = node_class('LinalgSlogdetBackward0', lambda n, g, a: g[..., None, None] * _mt(
    np.linalg.inv(a) if isinstance(a, np.ndarray) else inv(a)), (0,))


def logdet(A):
    sign, value = slogdet(A)
    return M.where(sign > 0, value, float('nan'))


def _solve_bw(n, g, a, x):
    gb = np.linalg.solve(_mt(a), g) if isinstance(a, np.ndarray) else solve(_mt(a), g)
    return M.unbroadcast(-(gb @ _mt(x)), n.shp[0]), M.unbroadcast(gb, n.shp[1])


SolveBackward0 = node_class('LinalgSolveExBackward0', _solve_bw, (0, -1))


def solve(A, B, *, left=True, out=None):
    if not left:
        return _mt(solve(_mt(A), _mt(B)))
    vector = B.dim() == 1 or B.dim() == A.dim() - 1 and B._s == A._s[:-1]
    if vector:
        return solve(A, B.unsqueeze(-1)).squeeze(-1)
    a = _host(A)
    _square(a, 'linalg.solve')
    try:
        x = np.linalg.solve(a, _host(B))
    except np.linalg.LinAlgError:
        raise LinAlgError('torch.linalg.solve: The solver failed because the input matrix is singular.') from None
    return rec(wrap(x, A.dtype, A.device), SolveBackward0, (A, B), a, x)


def lstsq(A, B, rcond=None, *, driver=None):
    x, residuals, rank, values = np.linalg.lstsq(_host(A), _host(B), rcond=rcond)
    return _Return.make('linalg_lstsq', 'solution', 'residuals', 'rank', 'singular_values')(*(
        wrap(x, A.dtype), wrap(np.asarray(residuals), A.dtype), wrap(np.asarray(rank, np.int64)), wrap(values, A.dtype)))


def _cholesky_bw(n, g, y):
    li = np.linalg.inv(y)
    p = np.tril(_mt(y) @ g)
    d = np.arange(p.shape[-1])
    p[..., d, d] *= 0.5
    s = _mt(li) @ p @ li
    return 0.5 * (s + _mt(s))


CholeskyBackward0 = node_class('LinalgCholeskyExBackward0', _cholesky_bw, (-1,))


def cholesky(A, *, upper=False, out=None):
    try:
        y = np.linalg.cholesky(_host(A))
    except np.linalg.LinAlgError:
        raise LinAlgError('linalg.cholesky: The factorization could not be completed because the input is not '
                          'positive-definite (the leading minor of order 1 is not positive-definite).') from None
    out = rec(wrap(y, A.dtype, A.device), CholeskyBackward0, (A,), y)
    return _mt(out) if upper else out


def qr(A, mode='reduced', *, out=None):
    q, r = np.linalg.qr(_host(A), 'complete' if mode == 'complete' else 'reduced')
    q, r = q.astype(A.dtype.np), r.astype(A.dtype.np)
    return _Return.make('linalg_qr', 'Q', 'R')(*(wrap(q, A.dtype, A.device), wrap(r, A.dtype, A.device)))


def _eigh_bw(n, g, w, v):
    gw, gv = g
    k = w.shape[-1]
    vt = _mt(v)
    gap = w[..., None, :] - w[..., :, None]
    d = np.arange(k)
    gap[..., d, d] = np.inf
    middle = vt @ gv / gap
    middle[..., d, d] += gw
    return v @ middle @ vt


EighBackward0 = node_class('LinalgEighBackward0', _eigh_bw)


def eigh(A, UPLO='L', *, out=None):
    from ._autograd import rec_multi
    w, v = np.linalg.eigh(_host(A), UPLO)
    pair = rec_multi([wrap(w), wrap(v)], EighBackward0, (A,), w, v)
    return _Return.make('linalg_eigh', 'eigenvalues', 'eigenvectors')(*pair)


def eigvalsh(A, UPLO='L', *, out=None):
    return eigh(A, UPLO)[0]


def eig(A, *, out=None):
    w, v = np.linalg.eig(_host(A))
    kind = A.dtype.to_complex()
    return _Return.make('linalg_eig', 'eigenvalues', 'eigenvectors')(*(
        wrap(w.astype(kind.np), kind), wrap(v.astype(kind.np), kind)))


def eigvals(A, *, out=None):
    return eig(A)[0]


def _svd_bw(n, g, u, s, vh):
    gu, gs, gvh = g
    k = s.shape[-1]
    d = np.arange(k)
    s2 = s * s
    gap = s2[..., None, :] - s2[..., :, None]
    gap[..., d, d] = np.inf
    ut, v, gv = _mt(u), _mt(vh), _mt(gvh)
    j, l_ = ut @ gu / gap, vh @ gv / gap
    middle = (j + _mt(j)) * s[..., None, :] + s[..., :, None] * (l_ + _mt(l_))
    middle[..., d, d] += gs
    out = u @ middle @ vh
    if u.shape[-2] > k:
        out = out + (gu - u @ (ut @ gu)) / s[..., None, :] @ vh
    if vh.shape[-1] > k:
        out = out + u / s[..., None, :] @ (_mt(gv) - (_mt(gv) @ v) @ vh)
    return out


SvdBackward0 = node_class('LinalgSvdBackward0', _svd_bw)


def svd(A, full_matrices=True, *, driver=None, out=None):
    from ._autograd import rec_multi
    u, s, vh = np.linalg.svd(_host(A), full_matrices)
    outs = [wrap(u), wrap(s), wrap(vh)]
    if u.shape[-1] == s.shape[-1] and vh.shape[-2] == s.shape[-1]:
        outs = rec_multi(outs, SvdBackward0, (A,), u, s, vh)
    return _Return.make('linalg_svd', 'U', 'S', 'Vh')(*outs)


def svdvals(A, *, driver=None, out=None):
    return svd(A, False)[1]


def pinv(A, rcond=None, *, atol=None, rtol=None, hermitian=False):
    cut = rcond if rcond is not None else rtol
    u, s, vh = svd(A, False)
    cut = max(A._s[-2:]) * np.finfo(A.dtype.np).eps if cut is None else cut
    keep = s.detach() > float(s.detach().max()) * cut if s.numel() else s
    inverse = M.where(keep, 1 / M.where(keep, s, 1.0), 0.0)
    return _mt(vh) @ (inverse.unsqueeze(-1) * _mt(u))


def matrix_rank(A, *, tol=None, atol=None, rtol=None, hermitian=False, out=None):
    return wrap(np.asarray(np.linalg.matrix_rank(_host(A), tol), np.int64))


def matrix_power(A, n, *, out=None):
    if n < 0:
        return matrix_power(inv(A), -n)
    from ._tensor import eye
    result = eye(A._s[-1], dtype=A.dtype, device=A.device).expand(A._s) if n == 0 else None
    base = A
    while n:
        if n & 1:
            result = base if result is None else result @ base
        n >>= 1
        if n:
            base = base @ base
    return result


def matrix_exp(A):
    squarings = max(0, int(np.ceil(np.log2(max(float(np.abs(_host(A)).sum(-1).max()), 1e-9)))) + 1)
    from ._tensor import eye
    x = A / 2 ** squarings
    term = result = eye(A._s[-1], dtype=A.dtype, device=A.device)
    for k in range(1, 19 if A.dtype.itemsize == 8 else 11):
        term = term @ x / k
        result = result + term
    for _ in range(squarings):
        result = result @ result
    return result


def cond(A, p=None, *, out=None):
    return wrap(np.asarray(np.linalg.cond(_host(A), p), A.dtype.np))


def norm(A, ord=None, dim=None, keepdim=False, *, dtype=None, out=None):
    if ord is None or ord == 'fro':
        return M.norm(A, 2, dim, keepdim)
    dims = tuple(range(A.dim())) if dim is None else dim
    if isinstance(dims, int) or len(dims) == 1:
        return M.norm(A, ord, dims, keepdim)
    return matrix_norm(A, ord, dims, keepdim)


def vector_norm(x, ord=2, dim=None, keepdim=False, *, dtype=None, out=None):
    return M.norm(x, ord, dim, keepdim)


def matrix_norm(A, ord='fro', dim=(-2, -1), keepdim=False, *, dtype=None, out=None):
    if ord == 'fro':
        return M.norm(A, 2, tuple(dim), keepdim)
    if ord in (2, -2, 'nuc'):
        from ._shape import movedim
        s = svdvals(movedim(A, tuple(dim), (-2, -1)))
        y = s.sum(-1) if ord == 'nuc' else M.amax(s, -1) if ord == 2 else M.amin(s, -1)
        return y.unsqueeze(-1).unsqueeze(-1) if keepdim else y
    over, along = (dim[0], dim[1]) if abs(ord) == 1 else (dim[1], dim[0])
    y = M.sum_(M.ELEMENTWISE['abs'](A), over, True)
    y = (M.amax if ord > 0 else M.amin)(y, along, True)
    return y if keepdim else y.squeeze(tuple(d % A.dim() for d in dim))


def cross(a, b, *, dim=-1, out=None):
    x = [a.select(dim, i) for i in range(3)]
    y = [b.select(dim, i) for i in range(3)]
    from ._shape import stack
    return stack([x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], dim)


def multi_dot(tensors, *, out=None):
    result = tensors[0]
    for t in tensors[1:]:
        result = result @ t
    return result


def solve_triangular(A, B, *, upper, left=True, unitriangular=False, out=None):
    from ._shape import tril, triu
    a = triu(A) if upper else tril(A)
    return solve(a, B, left=left)


matmul = M.matmul


def diagonal(A, *, offset=0, dim1=-2, dim2=-1):
    from ._shape import diagonal as take
    return take(A, offset, dim1, dim2)


def vecdot(x, y, *, dim=-1, out=None):
    return (x * y).sum(dim)
