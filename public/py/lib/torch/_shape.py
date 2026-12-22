"""Views, indexing, joining and rearranging."""
import numbers

import numpy as np

from . import _abstract as AB, _kern, _sim
from ._autograd import G, node_class, rec, rec_multi
from ._dtypes import Size, bool_, from_np, int64, promote_types, uint8
from ._math import _Return, count, give_out, pair, result_dtype, unbroadcast, wrap
from ._tensor import Tensor, _dim, _shape_args, abstract, alias, tensor, zeros

ndarray = np.ndarray


def view_of(t, fn, cls, *saved, how=None):
    """A tensor on the same memory. `fn` maps the base array to the view."""
    if t._abs:
        y = fn(t._a)
        return AB.view(t, y.shape, cls, how)
    y = fn(t._a)
    r = object.__new__(Tensor)
    r._a, r._s, r.dtype, r.device = y, y.shape, t.dtype, t.device
    if t._st is not None:
        r._st = t._st
    if t._vw is None:
        r._vw = (t, fn)
    else:
        base, first = t._vw
        r._vw = (base, lambda a: fn(first(a)))
    return rec(r, cls, (t,), *saved)


# -- reshaping ------------------------------------------------------------------------------------------------------------------------
ViewBackward0 = node_class('ViewBackward0', lambda n, g: g.reshape(n.shp[0]))
ReshapeAliasBackward0 = ViewBackward0
UnsqueezeBackward0 = node_class('UnsqueezeBackward0', lambda n, g: g.reshape(n.shp[0]))
SqueezeBackward1 = node_class('SqueezeBackward1', lambda n, g: g.reshape(n.shp[0]))


def resolve(t, shape):
    n, known, hole = count(t._s), 1, None
    for i, d in enumerate(shape):
        if d == -1:
            if hole is not None:
                raise RuntimeError('only one dimension can be inferred')
            hole = i
        elif d < 0:
            raise RuntimeError(f'invalid shape dimension {d}')
        else:
            known *= d
    if hole is not None:
        if known == 0:
            raise RuntimeError('cannot reshape tensor of 0 elements into shape '
                               f'{list(shape)} because the unspecified dimension size -1 can be any value and is ambiguous')
        if n % known:
            raise RuntimeError(f"shape '{list(shape)}' is invalid for input of size {n}")
        return shape[:hole] + (n // known,) + shape[hole + 1:]
    if known != n:
        raise RuntimeError(f"shape '{list(shape)}' is invalid for input of size {n}")
    return shape


def _sizes(shape):
    if len(shape) == 1 and not isinstance(shape[0], (int, np.integer, Tensor)):
        shape = shape[0]
    return tuple([int(d) for d in shape])


def reshape(t, *shape):
    shape = resolve(t, _sizes(shape))
    if shape == t._s:
        return view_of(t, lambda a: a[...], ViewBackward0, how=('reshape', shape))
    return view_of(t, lambda a: a.reshape(shape), ViewBackward0, how=('reshape', shape))


def view(t, *shape, dtype=None):
    if len(shape) == 1 and not isinstance(shape[0], (int, tuple, list, Tensor, np.integer)):
        dtype = shape[0]
    if dtype is not None:
        return wrap(t._a.view(dtype.np), dtype, t.device)
    shape = resolve(t, _sizes(shape))
    if not t._abs and '_a' in t.__dict__ and not t._a.flags.c_contiguous and not _viewable(t._a, shape):
        raise RuntimeError('view size is not compatible with input tensor\'s size and stride (at least one dimension spans '
                           'across two contiguous subspaces). Use .reshape(...) instead.')
    return view_of(t, lambda a: a.reshape(shape), ViewBackward0, how=('reshape', shape))


def _viewable(a, shape):
    try:
        a.view().shape = shape
        return True
    except AttributeError:
        return False


def flatten(t, start_dim=0, end_dim=-1):
    nd = len(t._s)
    if not nd:
        return reshape(t, 1)
    a, b = _dim(start_dim, nd), _dim(end_dim, nd)
    if a > b:
        raise RuntimeError('flatten() has invalid args: start_dim cannot come after end_dim')
    return reshape(t, *t._s[:a], count(t._s[a:b + 1]), *t._s[b + 1:]) if a != b else t


def unflatten(t, dim, sizes):
    d = _dim(dim, len(t._s))
    return reshape(t, *t._s[:d], *sizes, *t._s[d + 1:]) if -1 not in sizes else \
        reshape(t, *t._s[:d], *resolve(abstract((t._s[d],), t.dtype, t.device), tuple(sizes)), *t._s[d + 1:])


def unsqueeze(t, dim):
    nd = len(t._s) + 1
    d = _dim(dim, nd)
    shape = t._s[:d] + (1,) + t._s[d:]
    return view_of(t, lambda a: a.reshape(shape) if a.flags.c_contiguous else np.expand_dims(a, d), UnsqueezeBackward0,
                   how=('unsqueeze', d))


def squeeze(t, dim=None):
    if dim is None:
        gone = tuple(i for i, d in enumerate(t._s) if d == 1)
    else:
        dims = dim if isinstance(dim, (tuple, list)) else (dim,)
        gone = tuple(d for d in (_dim(d, len(t._s)) for d in dims) if t._s and t._s[d] == 1)
    if not gone:
        return view_of(t, lambda a: a[...], ViewBackward0, how=('squeeze', ()))
    return view_of(t, lambda a: a.squeeze(gone), SqueezeBackward1, how=('squeeze', gone))


def _transpose_bw(n, g, a, b):
    return g.swapaxes(a, b)


TransposeBackward0 = node_class('TransposeBackward0', _transpose_bw)
TBackward0 = node_class('TBackward0', _transpose_bw)


def transpose(t, dim0, dim1):
    a, b = _dim(dim0, len(t._s)), _dim(dim1, len(t._s))
    return view_of(t, lambda x: x.swapaxes(a, b), TransposeBackward0, a, b, how=('transpose', a, b))


def t_(t):
    if len(t._s) > 2:
        raise RuntimeError(f't() expects a tensor with <= 2 dimensions, but self is {len(t._s)}D')
    return view_of(t, lambda x: x.swapaxes(0, 1), TBackward0, 0, 1, how=('transpose', 0, 1)) if len(t._s) == 2 else t


def _permute_bw(n, g, back):
    return g.transpose(back) if isinstance(g, ndarray) else g.permute(back)


PermuteBackward0 = node_class('PermuteBackward0', _permute_bw)


def permute(t, *dims):
    dims = _sizes(dims)
    if len(dims) != len(t._s):
        raise RuntimeError(f'permute(sparse_coo): number of dimensions in the tensor input does not match the length of the '
                           f'desired ordering of dimensions i.e. input.dim() = {len(t._s)} is not equal to len(dims) = '
                           f'{len(dims)}')
    dims = tuple(_dim(d, len(t._s)) for d in dims)
    if len(set(dims)) != len(dims):
        raise RuntimeError('permute(): duplicate dims are not allowed.')
    back = [0] * len(dims)
    for i, d in enumerate(dims):
        back[d] = i
    return view_of(t, lambda a: a.transpose(dims), PermuteBackward0, tuple(back), how=('permute', dims))


def movedim(t, source, destination):
    nd = len(t._s)
    src = [_dim(d, nd) for d in ([source] if isinstance(source, int) else source)]
    dst = [_dim(d, nd) for d in ([destination] if isinstance(destination, int) else destination)]
    order = [d for d in range(nd) if d not in src]
    for d, s in sorted(zip(dst, src)):
        order.insert(d, s)
    return permute(t, *order)


ExpandBackward0 = node_class('ExpandBackward0', lambda n, g: unbroadcast(g, n.shp[0]))


def expand(t, *shape):
    shape = _sizes(shape)
    lead = len(shape) - len(t._s)
    if lead < 0:
        raise RuntimeError(f'expand({t.type()}{{{list(t._s)}}}, size={list(shape)}): the number of sizes provided '
                           f'({len(shape)}) must be greater or equal to the number of dimensions in the tensor ({len(t._s)})')
    full = tuple(t._s[i - lead] if d == -1 else d for i, d in enumerate(shape))
    for i, d in enumerate(t._s):
        if d != full[i + lead] and d != 1:
            raise RuntimeError(f'The expanded size of the tensor ({full[i + lead]}) must match the existing size ({d}) at '
                               f'non-singleton dimension {i + lead}.  Target sizes: {list(shape)}.  Tensor sizes: '
                               f'{list(t._s)}')
    return view_of(t, lambda a: np.broadcast_to(a, full), ExpandBackward0, how=('expand', full))


def expand_as(t, other):
    return expand(t, *other._s)


def broadcast_tensors(*tensors):
    tensors = tensors[0] if len(tensors) == 1 and isinstance(tensors[0], (list, tuple)) else tensors
    shape = np.broadcast_shapes(*[t._s for t in tensors])
    return [expand(t, *shape) for t in tensors]


def broadcast_shapes(*shapes):
    return Size(np.broadcast_shapes(*[(s,) if isinstance(s, int) else tuple(s) for s in shapes]))


def _repeat_bw(n, g, reps):
    shape = n.shp[0]
    lead = len(reps) - len(shape)
    split = []
    for i, r in enumerate(reps):
        split += [r, shape[i - lead] if i >= lead else 1]
    g = g.reshape(split)
    return g.sum(tuple(range(0, len(split), 2))).reshape(shape)


RepeatBackward0 = node_class('RepeatBackward0', _repeat_bw)


def repeat(t, *reps):
    reps = _sizes(reps)
    if len(reps) < len(t._s):
        raise RuntimeError('Number of dimensions of repeat dims can not be smaller than number of dimensions of tensor')
    if t._abs:
        shape = tuple(r * d for r, d in zip(reps, (1,) * (len(reps) - len(t._s)) + t._s))
        return AB.op(RepeatBackward0, (t,), shape, t.dtype)
    return rec(wrap(np.tile(t._a, reps), t.dtype, t.device), RepeatBackward0, (t,), reps)


def tile(t, *reps):
    reps = _sizes(reps)
    return repeat(t, *((1,) * (len(t._s) - len(reps)) + reps))


def repeat_interleave(t, repeats, dim=None, *, output_size=None):
    if dim is None:
        t, dim = t.reshape(-1), 0
    d = _dim(dim, len(t._s))
    if isinstance(repeats, Tensor) and repeats.numel() > 1:
        index = np.repeat(np.arange(t._s[d]), repeats._a)
        return index_select(t, d, wrap(index.astype(np.int64)))
    r = int(repeats)
    if t._abs:
        shape = t._s[:d + 1] + (r,) + t._s[d + 1:]
        return flatten(expand(unsqueeze(t, d + 1), *shape), d, d + 1)
    return index_select(t, d, wrap(np.repeat(np.arange(t._s[d], dtype=np.int64), r), int64, t.device))


# -- indexing -------------------------------------------------------------------------------------------------------------------------
def _plain_index(i):
    if isinstance(i, Tensor):
        if i._abs:
            i = wrap(AB.realise(i), i.dtype, i.device)
        if i.dtype is bool_ or i.dtype is uint8:
            return i._a.astype(bool)
        if i.dtype.kind != 1:
            raise IndexError('tensors used as indices must be long, int, byte or bool tensors')
        return int(i._a) if not i._s else i._a
    if isinstance(i, slice):
        parts = [int(p) if isinstance(p, (Tensor, np.generic)) else p for p in (i.start, i.stop, i.step)]
        if parts[2] is not None and parts[2] <= 0:
            raise ValueError('step must be greater than zero')
        return slice(*parts)
    if isinstance(i, (list, tuple, range)):
        if any(isinstance(j, (list, tuple, Tensor, slice)) or j is None for j in i):
            i = [_plain_index(j) if isinstance(j, (Tensor, list, tuple)) else j for j in i]
            i = [j.tolist() if isinstance(j, ndarray) else j for j in i]
        a = np.asarray(i)
        return a if a.dtype.kind == 'b' else a.astype(np.int64)
    if isinstance(i, np.generic):
        return i.item()
    return i


def split_index(key, shape):
    """
    (basic, advanced): integers, slices, None and ... make a view first; index arrays are then applied to that view. numpy
    would instead move dimensions around when integers and arrays are mixed.
    """
    items = key if isinstance(key, tuple) else (key,)
    items = [_plain_index(i) for i in items]
    used = sum(i.ndim if isinstance(i, ndarray) and i.dtype.kind == 'b' else 1
               for i in items if i is not None and i is not Ellipsis and not isinstance(i, bool))
    if used > len(shape):
        raise IndexError(f'too many indices for tensor of dimension {len(shape)}')
    basic, advanced, any_advanced = [], [], False
    at = 0
    for i in items:
        if isinstance(i, ndarray):
            wide = i.ndim if i.dtype.kind == 'b' else 1
            if i.dtype.kind == 'b':
                for k in range(wide):
                    if i.shape[k] != shape[at + k]:
                        raise IndexError(f'The shape of the mask {list(i.shape)} at index {k} does not match the shape of '
                                         f'the indexed tensor {list(shape)} at index {at + k}')
            elif i.size and (i.max() >= shape[at] or i.min() < -shape[at]):
                bad = int(i[(i >= shape[at]) | (i < -shape[at])].ravel()[0])
                raise IndexError(f'index {bad} is out of bounds for dimension {at} with size {shape[at]}')
            basic += [slice(None)] * wide
            advanced.append(i)
            any_advanced = True
            at += wide
        elif i is Ellipsis:
            rest = len(shape) - used
            basic += [slice(None)] * rest
            advanced += [slice(None)] * rest
            at += rest
        elif i is None or isinstance(i, bool):
            basic.append(None)
            if isinstance(i, bool):
                advanced.append(np.array([i]))
                any_advanced = True
            else:
                advanced.append(slice(None))
        elif isinstance(i, slice):
            basic.append(i)
            advanced.append(slice(None))
            at += 1
        elif isinstance(i, numbers.Integral):
            i = int(i)
            if not -shape[at] <= i < shape[at]:
                raise IndexError(f'index {i} is out of bounds for dimension {at} with size {shape[at]}')
            basic.append(i)
            at += 1
        else:
            raise TypeError('only integers, slices (`:`), ellipsis (`...`), None and long or byte Variables are valid indices '
                            f'(got {type(i).__name__})')
    return tuple(basic), tuple(advanced) if any_advanced else None


def _put(shape, index, g, dtype):
    z = np.zeros(shape, dtype)
    if any(isinstance(i, ndarray) and i.dtype.kind != 'b' for i in index):
        if len(index) == 1 and len(shape) == 2:
            _kern.index_add(z, np.where(index[0] < 0, index[0] + shape[0], index[0]).ravel(), g.reshape(-1, shape[1]))
        else:
            np.add.at(z, index, g)
    else:
        z[index] = g
    return z


def _index_bw(n, g, index):
    if isinstance(g, ndarray):
        return _put(n.shp[0], index, g, g.dtype)
    out = wrap(_put(n.shp[0], index, g._a, g._a.dtype), g.dtype, g.device)
    return rec(out, PutBackward0, (g,), index)


AliasBackward0 = node_class('AliasBackward0', _index_bw)
SliceBackward0 = node_class('SliceBackward0', _index_bw)
SelectBackward0 = node_class('SelectBackward0', _index_bw)
IndexBackward0 = node_class('IndexBackward0', _index_bw)
PutBackward0 = node_class('PutBackward0', lambda n, g, index: g[index])


def getitem(t, key):
    if type(key) is int:
        n = len(t._s)
        if not n:
            raise IndexError('invalid index of a 0-dim tensor. Use `tensor.item()` in Python or `tensor.item<T>()` in C++ to '
                             'convert a 0-dim tensor to a number')
        if not -t._s[0] <= key < t._s[0]:
            raise IndexError(f'index {key} is out of bounds for dimension 0 with size {t._s[0]}')
        basic, advanced = (key,), None
    else:
        basic, advanced = split_index(key, t._s)
    if t._abs:
        t = AB.settle(t)
        if t._abs:
            return AB.getitem(t, basic, advanced)
    if advanced is None:
        last = next((i for i in reversed(basic) if i != slice(None)), None)
        cls = SelectBackward0 if type(last) is int else SliceBackward0 if basic else AliasBackward0
        return view_of(t, lambda a: a[basic + (Ellipsis,)], cls, basic)
    if any(i is None or type(i) is int or i != slice(None) for i in basic):
        t = view_of(t, lambda a: a[basic + (Ellipsis,)], SliceBackward0, basic)
    return rec(wrap(t._a[advanced], t.dtype, t.device), IndexBackward0, (t,), advanced)


def setitem(t, key, value):
    if not isinstance(value, Tensor):
        value = tensor(value, dtype=t.dtype, device=t.device)
    if G.grad and t._rg and t._fn is None:
        raise RuntimeError('a view of a leaf Variable that requires grad is being used in an in-place operation.')
    if t._abs or value._abs:
        split_index(key, t._s)
        AB.write(t, value)
        return
    basic, advanced = split_index(key, t._s)
    basic += (Ellipsis,)
    if value.device is not t.device and value._s and value.device != t.device and advanced is None:
        value = value.to(t.device)
    incoming = value._a
    if value.dtype is not t.dtype:
        if value.dtype.kind > t.dtype.kind and advanced is not None:
            raise RuntimeError('Index put requires the source and destination dtypes match, got '
                               f'{t.dtype.legacy} for the destination and {value.dtype.legacy} for the source.')
        if value.requires_grad:
            value = value.to(t.dtype)
        incoming = incoming.astype(t.dtype.np)
    target = t._a[basic]
    shape = target.shape if advanced is None else None
    if shape is not None:
        while incoming.ndim > len(shape) and incoming.shape[0] == 1:
            incoming = incoming[0]
        try:
            np.broadcast_to(incoming, shape)
        except ValueError:
            raise RuntimeError(_expand_error(shape, incoming.shape)) from None
    tracked = G.grad and (t._fn is not None or value.requires_grad)
    if not tracked:
        if advanced is None:
            target[...] = incoming
        else:
            _assign_advanced(target, advanced, incoming)
        return
    array = t._a.copy()
    where_ = array[basic]
    if advanced is None:
        where_[...] = incoming
    else:
        _assign_advanced(where_, advanced, incoming)
    index = _Two(basic, advanced)
    from ._tensor import alias_graph
    node_out = rec(wrap(array, t.dtype, t.device), PutThrough0, (alias_graph(t), value), index)
    if t._vw is not None and (t._vw[0].requires_grad or value.requires_grad):
        t._assign(node_out)
    else:
        t._rebase(array, node_out)


def _expand_error(shape, given):
    lead = len(shape) - len(given)
    for i, d in enumerate(given):
        if lead >= 0 and d != shape[i + lead] and d != 1:
            return (f'The expanded size of the tensor ({shape[i + lead]}) must match the existing size ({d}) at '
                    f'non-singleton dimension {i + lead}.  Target sizes: {list(shape)}.  Tensor sizes: {list(given)}')
    return f'expand(torch.FloatTensor{{{list(given)}}}, size={list(shape)}): the number of sizes provided ({len(shape)}) ' \
           f'must be greater or equal to the number of dimensions in the tensor ({len(given)})'


def _assign_advanced(target, advanced, incoming):
    try:
        target[advanced] = incoming
    except ValueError:
        shape = target[advanced].shape
        raise IndexError(f'shape mismatch: value tensor of shape {list(incoming.shape)} cannot be broadcast to indexing '
                         f'result of shape {list(shape)}') from None


class _Two:
    """An index made of a view step and an index-array step."""
    __slots__ = ('basic', 'advanced')

    def __init__(self, basic, advanced):
        self.basic, self.advanced = basic, advanced

    def read(self, a):
        part = a[self.basic]
        return part if self.advanced is None else part[self.advanced]

    def zero(self, a):
        part = a[self.basic]
        if self.advanced is None:
            part[...] = 0
        else:
            part[self.advanced] = 0


def _put_through_bw(n, g, index):
    if isinstance(g, ndarray):
        rest = g.copy()
        index.zero(rest)
        return rest, unbroadcast(index.read(g), n.shp[1]) if n.need(1) else None
    keep = np.ones(n.shp[0], bool)
    index.zero(keep)
    got = g[index.basic]
    got = got if index.advanced is None else got[index.advanced]
    return g * wrap(keep, bool_, g.device), unbroadcast(got, n.shp[1]) if n.need(1) else None


PutThrough0 = node_class('CopySlices', _put_through_bw)


def select(t, dim, index):
    d = _dim(dim, len(t._s))
    return getitem(t, (slice(None),) * d + (int(index),))


def narrow(t, dim, start, length):
    d = _dim(dim, len(t._s))
    start = int(start)
    if start < 0:
        start += t._s[d]
    if start + length > t._s[d]:
        raise RuntimeError(f'start ({start}) + length ({length}) exceeds dimension size ({t._s[d]}).')
    return getitem(t, (slice(None),) * d + (slice(start, start + length),))


def _take_index(index, d, nd):
    grid = list(np.ogrid[tuple(slice(0, s) for s in index.shape)])
    grid[d] = index
    return tuple(grid)


def _gather_bw(n, g, index, d):
    if isinstance(g, ndarray):
        z = np.zeros(n.shp[0], g.dtype)
        np.add.at(z, _take_index(index, d, z.ndim), g)
        return z
    return scatter_add(zeros(n.shp[0], dtype=g.dtype, device=g.device), d, wrap(index, int64, g.device), g)


GatherBackward0 = node_class('GatherBackward0', _gather_bw)


def _check_index(t, index, dim, what):
    if index.dtype is not int64:
        raise RuntimeError(f'{what}(): Expected dtype int64 for index')
    if len(index._s) != len(t._s):
        raise RuntimeError(f'Index tensor must have the same number of dimensions as {"input" if what == "gather" else "self"}'
                           ' tensor')
    if index._a.size and (index._a.max() >= t._s[dim] or index._a.min() < 0):
        bad = int(index._a[(index._a >= t._s[dim]) | (index._a < 0)].ravel()[0])
        raise RuntimeError(f'index {bad} is out of bounds for dimension {dim} with size {t._s[dim]}')


def gather(t, dim, index, *, sparse_grad=False, out=None):
    if not t._s:
        return alias(t)
    d = _dim(dim, len(t._s))
    if t._abs or index._abs:
        t = AB.settle(t)
        if t._abs or index._abs:
            return AB.op(GatherBackward0, (t,), index._s, t.dtype)
    _check_index(t, index, d, 'gather')
    return give_out(rec(wrap(t._a[_take_index(index._a, d, len(t._s))], t.dtype, t.device), GatherBackward0, (t,), index._a,
                        d), out)


def take_along_dim(t, index, dim=None):
    return gather(t.reshape(-1), 0, index.reshape(-1)) if dim is None else gather(t, dim, index)


def _scatter_bw(n, g, index, d):
    if isinstance(g, ndarray):
        at = _take_index(index, d, g.ndim)
        rest = g.copy()
        rest[at] = 0
        return rest, g[at] if len(n.shp) > 1 and n.need(1) else None
    ids = wrap(index, int64, g.device)
    keep = np.ones(n.shp[0], bool)
    keep[_take_index(index, d, len(n.shp[0]))] = False
    return g * wrap(keep, bool_, g.device), gather(g, d, ids) if len(n.shp) > 1 else None


ScatterBackward0 = node_class('ScatterBackward0', _scatter_bw)
ScatterAddBackward0 = node_class('ScatterAddBackward0', lambda n, g, index, d: (
    g, g[_take_index(index, d, g.ndim)] if isinstance(g, ndarray) else gather(g, d, wrap(index, int64, g.device))))


def scatter(t, dim, index, src=None, *, value=None, reduce=None):
    if src is None:
        src = value
    d = _dim(dim, len(t._s))
    if t._abs:
        t = AB.settle(t)
        if t._abs or index._abs:
            return AB.op(ScatterBackward0, (t,), t._s, t.dtype)
    if reduce == 'add':
        return scatter_add(t, dim, index, src)
    _check_index(t, index, d, 'scatter')
    at = _take_index(index._a, d, len(t._s))
    y = t._a.copy()
    if isinstance(src, Tensor):
        if src.dtype is not t.dtype:
            raise RuntimeError('scatter(): Expected self.dtype to be equal to src.dtype')
        part = src._a[tuple(slice(0, s) for s in index._s)]
        if reduce == 'multiply':
            np.multiply.at(y, at, part)
        else:
            y[at] = part
        if part.shape != src._s:
            src = src[tuple(slice(0, s) for s in index._s)]
        return rec(wrap(y, t.dtype, t.device), ScatterBackward0, (t, src), index._a, d)
    if reduce == 'multiply':
        np.multiply.at(y, at, src)
    else:
        y[at] = src
    return rec(wrap(y, t.dtype, t.device), ScatterBackward0, (t,), index._a, d)


def scatter_add(t, dim, index, src):
    d = _dim(dim, len(t._s))
    _check_index(t, index, d, 'scatter')
    if src._s != index._s:
        src = src[tuple(slice(0, s) for s in index._s)]
    y = t._a.copy()
    np.add.at(y, _take_index(index._a, d, len(t._s)), src._a)
    return rec(wrap(y, t.dtype, t.device), ScatterAddBackward0, (t, src), index._a, d)


def scatter_reduce(t, dim, index, src, reduce, *, include_self=True):
    if reduce == 'sum' and include_self:
        return scatter_add(t, dim, index, src)
    d = _dim(dim, len(t._s))
    at = _take_index(index._a, d, len(t._s))
    ufunc, start = {'sum': (np.add, 0), 'mean': (np.add, 0), 'prod': (np.multiply, 1), 'amax': (np.maximum, -np.inf),
                    'amin': (np.minimum, np.inf)}[reduce]
    y = t._a.copy()
    if not include_self:
        y[at] = start
    ufunc.at(y, at, src._a)
    if reduce == 'mean':
        n = np.full(t._s, 1 if include_self else 0)
        np.add.at(n, at, 1)
        y = y / np.maximum(n, 1)
    return wrap(y.astype(t.dtype.np), t.dtype, t.device)


def index_select(t, dim, index, *, out=None):
    d = _dim(dim, len(t._s))
    if len(index._s) > 1:
        raise IndexError('index_select(): Index is supposed to be a vector')
    return getitem(t, (slice(None),) * d + (index if index._s else index.reshape(1),))


def index_add(t, dim, index, source, *, alpha=1):
    d = _dim(dim, len(t._s))
    y = t._a.copy()
    np.add.at(y, (slice(None),) * d + (index._a,), source._a * alpha)
    return rec(wrap(y, t.dtype, t.device), IndexAddBackward0, (t, source), index._a, d, alpha)


IndexAddBackward0 = node_class('IndexAddBackward0', lambda n, g, index, d, alpha: (
    g, (g.take(index, d) if isinstance(g, ndarray) else index_select(g, d, wrap(index, int64, g.device))) * alpha))


def index_copy(t, dim, index, source):
    out = t.clone()
    out[(slice(None),) * _dim(dim, len(t._s)) + (index,)] = source
    return out


def index_fill(t, dim, index, value):
    out = t.clone()
    out[(slice(None),) * _dim(dim, len(t._s)) + (index,)] = value
    return out


def index_put(t, indices, values, accumulate=False):
    if accumulate:
        places = np.arange(t.numel()).reshape(t._s)[tuple(i._a for i in indices)]
        added = values.expand(places.shape).reshape(-1)
        return index_add(t.reshape(-1), 0, wrap(places.reshape(-1), int64, t.device), added).reshape(t._s)
    out = t.clone()
    out[tuple(indices)] = values
    return out


def masked_select(t, mask):
    t, mask = broadcast_tensors(t, mask)
    return getitem(t, mask)


def masked_scatter(t, mask, source):
    out = t.clone()
    m = np.broadcast_to(mask._a, t._s)
    out[wrap(m, bool_, t.device)] = source.reshape(-1)[:int(m.sum())]
    return out


def take(t, index):
    return getitem(t.reshape(-1), index)


def nonzero(t, *, as_tuple=False):
    if t._abs:
        t = wrap(AB.realise(t), t.dtype, t.device)
    found = np.nonzero(t._a)
    if as_tuple:
        return tuple(wrap(i.astype(np.int64), int64, t.device) for i in found)
    return wrap(np.stack(found, 1).astype(np.int64) if found else np.zeros((1, 0), np.int64), int64, t.device)


def argwhere(t):
    return nonzero(t)


# -- joining and splitting ----------------------------------------------------------------------------------------------------------------
def _cat_bw(n, g, d, ends):
    out, at = [], 0
    for i, end in enumerate(ends):
        out.append(g[(slice(None),) * d + (slice(at, end),)] if n.need(i) else None)
        at = end
    return tuple(out)


CatBackward0 = node_class('CatBackward0', _cat_bw)


def cat(tensors, dim=0, *, axis=None, out=None):
    dim = dim if axis is None else axis
    tensors = list(tensors)
    if not tensors:
        raise RuntimeError('torch.cat(): expected a non-empty list of Tensors')
    for i, t in enumerate(tensors):
        if not isinstance(t, Tensor):
            raise TypeError(f'expected Tensor as element {i} in argument 0, but got {type(t).__name__}')
        if not t._s:
            raise RuntimeError(f'zero-dimensional tensor (at position {i}) cannot be concatenated')
    kept = [t for t in tensors if t._s != (0,)] or tensors[:1]
    first = kept[0]
    d = _dim(dim, len(first._s))
    dt = first.dtype
    for i, t in enumerate(kept):
        if len(t._s) != len(first._s):
            raise RuntimeError(f'Tensors must have same number of dimensions: got {len(first._s)} and {len(t._s)}')
        for k, (x, y) in enumerate(zip(first._s, t._s)):
            if k != d and x != y:
                raise RuntimeError(f'Sizes of tensors must match except in dimension {d}. Expected size {x} but got size {y} '
                                   f'for tensor number {i} in the list.')
        if t.device is not first.device and t.device != first.device:
            raise RuntimeError(f'Expected all tensors to be on the same device, but found at least two devices, '
                               f'{first.device} and {t.device}! (when checking argument for argument tensors in method '
                               'wrapper_CUDA_cat)')
        dt = dt if t.dtype is dt else promote_types(dt, t.dtype)
    kept = [t if t.dtype is dt else t.to(dt) for t in kept]
    ends, at = [], 0
    for t in kept:
        at += t._s[d]
        ends.append(at)
    if any(t._abs for t in kept):
        shape = first._s[:d] + (at,) + first._s[d + 1:]
        return AB.op(CatBackward0, tuple(kept), shape, dt)
    r = rec(wrap(np.concatenate([t._a for t in kept], d), dt, first.device), CatBackward0, tuple(kept), d, ends)
    return give_out(r, out)


def _stack_bw(n, g, d):
    return tuple(g[(slice(None),) * d + (i,)] if n.need(i) else None for i in range(len(n.shp)))


StackBackward0 = node_class('StackBackward0', _stack_bw)


def stack(tensors, dim=0, *, out=None):
    tensors = list(tensors)
    if not tensors:
        raise RuntimeError('stack expects a non-empty TensorList')
    first = tensors[0]
    for i, t in enumerate(tensors):
        if not isinstance(t, Tensor):
            raise TypeError(f'expected Tensor as element {i} in argument 0, but got {type(t).__name__}')
        if t._s != first._s:
            raise RuntimeError(f'stack expects each tensor to be equal size, but got {list(first._s)} at entry 0 and '
                               f'{list(t._s)} at entry {i}')
    d = _dim(dim, len(first._s) + 1)
    if any(t._abs for t in tensors):
        return AB.op(StackBackward0, tuple(tensors), first._s[:d] + (len(tensors),) + first._s[d:], first.dtype)
    dt = first.dtype
    for t in tensors:
        dt = dt if t.dtype is dt else promote_types(dt, t.dtype)
    if dt is not first.dtype or any(t.dtype is not dt for t in tensors):
        tensors = [t.to(dt) for t in tensors]
    return give_out(rec(wrap(np.stack([t._a for t in tensors], d), dt, first.device), StackBackward0, tuple(tensors), d), out)


def hstack(tensors):
    tensors = [t.reshape(1) if not t._s else t for t in tensors]
    return cat(tensors, 0 if len(tensors[0]._s) == 1 else 1)


def vstack(tensors):
    return cat([t.reshape(1, -1) if len(t._s) < 2 else t for t in tensors], 0)


def dstack(tensors):
    return cat([t.reshape(1, -1, 1) if len(t._s) < 2 else t.unsqueeze(2) if len(t._s) == 2 else t for t in tensors], 2)


def column_stack(tensors):
    return cat([t.reshape(-1, 1) if len(t._s) < 2 else t for t in tensors], 1)


def split(t, split_size, dim=0):
    d = _dim(dim, len(t._s))
    size = t._s[d]
    if isinstance(split_size, int):
        starts = range(0, size, split_size) if size else [0]
        parts = [(s, min(split_size, size - s)) for s in starts]
    else:
        if sum(split_size) != size:
            raise RuntimeError(f'split_with_sizes expects split_sizes to sum exactly to {size} (input tensor\'s size at '
                               f'dimension {d}), but got split_sizes={list(split_size)}')
        parts, at = [], 0
        for n in split_size:
            parts.append((at, n))
            at += n
    lead = (slice(None),) * d
    return tuple(getitem(t, lead + (slice(s, s + n),)) for s, n in parts)


def chunk(t, chunks, dim=0):
    size = t._s[_dim(dim, len(t._s))]
    return split(t, max(1, -(-size // chunks)), dim)


def tensor_split(t, indices_or_sections, dim=0):
    d = _dim(dim, len(t._s))
    parts = np.array_split(np.arange(t._s[d]), indices_or_sections)
    lead, at, out = (slice(None),) * d, 0, []
    for p in parts:
        out.append(getitem(t, lead + (slice(at, at + len(p)),)))
        at += len(p)
    return tuple(out)


def unbind(t, dim=0):
    d = _dim(dim, len(t._s))
    lead = (slice(None),) * d
    return tuple(getitem(t, lead + (i,)) for i in range(t._s[d]))


# -- rearranging ------------------------------------------------------------------------------------------------------------------------------
FlipBackward0 = node_class('FlipBackward0', lambda n, g, dims: np.flip(g, dims) if isinstance(g, ndarray) else flip(g, dims))


def flip(t, *dims):
    dims = tuple(_dim(d, len(t._s)) for d in _sizes(dims))
    if t._abs:
        return AB.op(FlipBackward0, (t,), t._s, t.dtype)
    return rec(wrap(np.flip(t._a, dims).copy(), t.dtype, t.device), FlipBackward0, (t,), dims)


def fliplr(t):
    return flip(t, 1)


def flipud(t):
    return flip(t, 0)


RollBackward0 = node_class('RollBackward0', lambda n, g, shifts, dims: (
    np.roll(g, tuple(-s for s in shifts), dims) if isinstance(g, ndarray) else roll(g, tuple(-s for s in shifts), dims)))


def roll(t, shifts, dims=None):
    if dims is None:
        return reshape(roll(t.reshape(-1), shifts, 0), t._s)
    shifts = (shifts,) if isinstance(shifts, int) else tuple(shifts)
    dims = (dims,) if isinstance(dims, int) else tuple(dims)
    if t._abs:
        return AB.op(RollBackward0, (t,), t._s, t.dtype)
    return rec(wrap(np.roll(t._a, shifts, dims), t.dtype, t.device), RollBackward0, (t,), shifts, dims)


def rot90(t, k=1, dims=(0, 1)):
    return wrap(np.rot90(t._a, k, dims).copy(), t.dtype, t.device)


def _tri(np_fn, name):
    def bw(n, g, k):
        return np_fn(g, k) if isinstance(g, ndarray) else op(g, k)
    cls = node_class(f'{name.title()}Backward0', bw)

    def op(t, diagonal=0, *, out=None):
        if t._abs:
            return AB.op(cls, (t,), t._s, t.dtype)
        if len(t._s) < 2:
            raise RuntimeError(f'{name}: input tensor must have at least 2 dimensions')
        return give_out(rec(wrap(np_fn(t._a, diagonal), t.dtype, t.device), cls, (t,), diagonal), out)
    op.__name__ = name
    return op


tril, triu = _tri(np.tril, 'tril'), _tri(np.triu, 'triu')


def tril_indices(row, col, offset=0, *, dtype=int64, device=None):
    return wrap(np.stack(np.tril_indices(row, offset, col)).astype(np.int64), int64).to(device=device)


def triu_indices(row, col, offset=0, *, dtype=int64, device=None):
    return wrap(np.stack(np.triu_indices(row, offset, col)).astype(np.int64), int64).to(device=device)


def _diagonal_bw(n, g, k, a, b):
    if isinstance(g, ndarray):
        z = np.zeros(n.shp[0], g.dtype)
        m = np.moveaxis(z, (a, b), (-2, -1))
        i = np.arange(g.shape[-1])
        m[..., i + max(-k, 0), i + max(k, 0)] = g
        return z
    return diag_embed(g, k, a, b)


DiagonalBackward0 = node_class('DiagonalBackward0', _diagonal_bw)


def diagonal(t, offset=0, dim1=0, dim2=1):
    a, b = _dim(dim1, len(t._s)), _dim(dim2, len(t._s))
    if t._abs:
        return AB.op(DiagonalBackward0, (t,), np.diagonal(t._a, offset, a, b).shape, t.dtype)

    def take_diagonal(x):
        y = np.diagonal(x, offset, a, b)
        y.flags.writeable = x.flags.writeable
        return y
    return view_of(t, take_diagonal, DiagonalBackward0, offset, a, b)


_diagonal = diagonal


def diag_embed(t, offset=0, dim1=-2, dim2=-1):
    n = t._s[-1] + abs(offset)
    i = np.arange(t._s[-1])
    out = zeros(*t._s[:-1], n, n, dtype=t.dtype, device=t.device)
    out[..., wrap((i + max(-offset, 0)).astype(np.int64)), wrap((i + max(offset, 0)).astype(np.int64))] = t
    return movedim(out, (-2, -1), (dim1, dim2)) if (dim1, dim2) != (-2, -1) else out


def diag(t, diagonal=0):
    if len(t._s) == 1:
        return diag_embed(t, diagonal)
    return _diagonal(t, diagonal)


def trace(t):
    return diagonal(t).sum()


def meshgrid(*tensors, indexing='ij'):
    tensors = tensors[0] if len(tensors) == 1 and isinstance(tensors[0], (list, tuple)) else tensors
    if indexing == 'xy':
        a, b, *rest = tensors
        out = meshgrid(b, a, *rest)
        return (out[1], out[0], *out[2:])
    shape = tuple(t.numel() for t in tensors)
    return tuple(expand(t.reshape(*[-1 if i == k else 1 for i in range(len(shape))]), *shape) for k, t in enumerate(tensors))


def cartesian_prod(*tensors):
    return stack([g.reshape(-1) for g in meshgrid(*tensors)], 1)


def combinations(t, r=2, with_replacement=False):
    import itertools
    pick = itertools.combinations_with_replacement if with_replacement else itertools.combinations
    index = np.array(list(pick(range(t._s[0]), r)), np.int64)
    return getitem(t, wrap(index))


def _unfold_bw(n, g, d, size, step):
    z = np.zeros(n.shp[0], g.dtype)
    windows = np.moveaxis(g, -1, d + 1)
    for i in range(size):
        at = [slice(None)] * z.ndim
        at[d] = np.arange(windows.shape[d]) * step + i
        z[tuple(at)] += np.take(windows, i, d + 1)
    return z


UnfoldBackward0 = node_class('UnfoldBackward0', _unfold_bw)


def unfold(t, dimension, size, step):
    d = _dim(dimension, len(t._s))
    if size > t._s[d]:
        raise RuntimeError(f'maximum size for tensor at dimension {d} is {t._s[d]} but size is {size}')

    def windows(a):
        y = np.lib.stride_tricks.sliding_window_view(a, size, d)
        return y[(slice(None),) * d + (slice(None, None, step),)]
    return view_of(t, windows, UnfoldBackward0, d, size, step)


def as_strided(t, size, stride, storage_offset=0):
    a = np.ascontiguousarray(t._a).ravel()[storage_offset:]
    return wrap(np.lib.stride_tricks.as_strided(a, tuple(size), tuple(s * a.itemsize for s in stride)), t.dtype, t.device)


# -- ordering ----------------------------------------------------------------------------------------------------------------------------------
def _order_bw(n, g, index, d):
    if isinstance(g, ndarray):
        z = np.zeros(n.shp[0], g.dtype)
        np.put_along_axis(z, index, g, d)
        return z
    return scatter(zeros(n.shp[0], dtype=g.dtype, device=g.device), d, wrap(index, int64, g.device), g)


SortBackward0 = node_class('SortBackward0', _order_bw)
TopkBackward0 = node_class('TopkBackward0', _order_bw)


def _sortable(a, descending):
    if not descending:
        return a
    return ~a if a.dtype.kind in 'ub' else -a


def sort(t, dim=-1, descending=False, stable=False, *, out=None):
    kind = _Return.make('sort', 'values', 'indices')
    if t._abs:
        t = AB.settle(t)
        if t._abs:
            return kind(AB.op(SortBackward0, (t,), t._s, t.dtype), AB.op(None, (), t._s, int64, dev=t.device))
    if not t._s:
        return kind(alias(t), wrap(np.zeros((), np.int64), int64, t.device))
    d = _dim(dim, len(t._s))
    index = np.argsort(_sortable(t._a, descending), d, kind='stable').astype(np.int64)
    return kind(rec(wrap(np.take_along_axis(t._a, index, d), t.dtype, t.device), SortBackward0, (t,), index, d),
                wrap(index, int64, t.device))


def argsort(t, dim=-1, descending=False, stable=False):
    return sort(t, dim, descending, stable)[1]


def msort(t):
    return sort(t, 0)[0]


def topk(t, k, dim=-1, largest=True, sorted=True, *, out=None):
    kind = _Return.make('topk', 'values', 'indices')
    k = int(k)
    d = _dim(dim, len(t._s))
    if t._s and k > t._s[d]:
        raise RuntimeError('selected index k out of range')
    if t._abs:
        t = AB.settle(t)
        if t._abs:
            shape = t._s[:d] + (k,) + t._s[d + 1:]
            return kind(AB.op(TopkBackward0, (t,), shape, t.dtype),
                        AB.op(None, (), shape, int64, dev=t.device))
    keys = _sortable(t._a, largest)
    lead = (slice(None),) * d
    if 0 < k < t._s[d] // 4:
        rough = np.argpartition(keys, k - 1, d)[lead + (slice(0, k),)]
        order = np.argsort(np.take_along_axis(keys, rough, d), d, kind='stable')
        index = np.take_along_axis(rough, order, d)
    else:
        index = np.argsort(keys, d, kind='stable')[lead + (slice(0, k),)]
    index = index.astype(np.int64)
    return kind(rec(wrap(np.take_along_axis(t._a, index, d), t.dtype, t.device), TopkBackward0, (t,), index, d),
                wrap(index, int64, t.device))


def kthvalue(t, k, dim=-1, keepdim=False):
    d = _dim(dim, len(t._s))
    values, index = sort(t, d)
    pick = _Return.make('kthvalue', 'values', 'indices')
    if keepdim:
        return pick(narrow(values, d, k - 1, 1), narrow(index, d, k - 1, 1))
    return pick(select(values, d, k - 1), select(index, d, k - 1))


def unique(t, sorted=True, return_inverse=False, return_counts=False, dim=None):
    d = None if dim is None else _dim(dim, len(t._s))
    y, inverse, counts = np.unique(t._a, return_inverse=True, return_counts=True, axis=d)
    out = [wrap(y, t.dtype, t.device)]
    if return_inverse:
        out.append(wrap(inverse.reshape(t._s if d is None else (t._s[d],)).astype(np.int64), int64, t.device))
    if return_counts:
        out.append(wrap(counts.astype(np.int64), int64, t.device))
    return out[0] if len(out) == 1 else tuple(out)


def unique_consecutive(t, return_inverse=False, return_counts=False, dim=None):
    x = t._a.ravel()
    starts = np.flatnonzero(np.concatenate([[True], x[1:] != x[:-1]])) if x.size else np.zeros(0, int)
    out = [wrap(x[starts], t.dtype, t.device)]
    if return_inverse:
        inverse = np.zeros(x.size, np.int64)
        inverse[starts[1:]] = 1
        out.append(wrap(np.cumsum(inverse).astype(np.int64), int64, t.device).reshape(t._s))
    if return_counts:
        out.append(wrap(np.diff(np.append(starts, x.size)).astype(np.int64), int64, t.device))
    return out[0] if len(out) == 1 else tuple(out)


def isin(elements, test_elements):
    a = elements._a if isinstance(elements, Tensor) else elements
    b = test_elements._a if isinstance(test_elements, Tensor) else test_elements
    dev = elements.device if isinstance(elements, Tensor) else test_elements.device
    return wrap(np.isin(a, b), bool_, dev)


def bincount(t, weights=None, minlength=0):
    y = np.bincount(t._a, None if weights is None else weights._a, minlength)
    return wrap(y.astype(np.int64) if weights is None else y, None, t.device)


def histc(t, bins=100, min=0, max=0, *, out=None):
    lo, hi = (min, max) if min != max else (t._a.min(), t._a.max())
    return wrap(np.histogram(t._a, bins, (float(lo), float(hi)))[0].astype(t.dtype.np), t.dtype, t.device)


def histogram(t, bins, *, range=None, weight=None, density=False):
    bins = bins._a if isinstance(bins, Tensor) else bins
    h, edges = np.histogram(t._a, bins, range, density=density)
    return _Return.make('histogram', 'hist', 'bin_edges')(wrap(h.astype(t.dtype.np), t.dtype), wrap(
        edges.astype(t.dtype.np), t.dtype))


def searchsorted(sorted_sequence, values, *, out_int32=False, right=False, side=None):
    how = side or ('right' if right else 'left')
    scalar = not isinstance(values, Tensor)
    v = np.asarray(values) if scalar else values._a
    s = sorted_sequence._a
    if s.ndim == 1:
        y = np.searchsorted(s, v, how)
    else:
        y = np.stack([np.searchsorted(a, b, how) for a, b in zip(s.reshape(-1, s.shape[-1]), v.reshape(-1, v.shape[-1]))])
        y = y.reshape(v.shape)
    return wrap(np.asarray(y).astype(np.int64), int64, sorted_sequence.device)


def bucketize(values, boundaries, *, out_int32=False, right=False):
    return searchsorted(boundaries, values, right=right)


def diff(t, n=1, dim=-1):
    for _ in range(n):
        size = t._s[_dim(dim, len(t._s))]
        t = narrow(t, dim, 1, size - 1) - narrow(t, dim, 0, size - 1)
    return t


def multinomial(t, num_samples, replacement=False, *, generator=None, out=None):
    from . import _rng
    if t._abs:
        t = AB.settle(t)
        if t._abs:
            shape = t._s[:-1] + (num_samples,)
            return AB.op(None, (), shape, int64, dev=t.device)
    if t.dtype.kind != 2:
        raise RuntimeError(f'"multinomial" not implemented for \'{t.dtype.legacy}\'')
    p = t._a.reshape(-1, t._s[-1])
    if not np.all(np.isfinite(p)) or np.any(p < 0):
        raise RuntimeError('probability tensor contains either `inf`, `nan` or element < 0')
    if np.any(p.sum(-1) <= 0):
        raise RuntimeError('invalid multinomial distribution (sum of probabilities <= 0)')
    if not replacement and num_samples > p.shape[-1]:
        raise RuntimeError('cannot sample n_sample > prob_dist.size(-1) samples without replacement')
    gen = generator or _rng.default(t.device)
    if replacement and num_samples > 1:
        c = np.cumsum(p.astype(np.float64), -1)
        c /= c[:, -1:]
        u = gen.uniform64(len(p) * num_samples).reshape(len(p), num_samples)
        y = np.stack([np.searchsorted(row, v) for row, v in zip(c, u)])
        y = np.minimum(y, p.shape[-1] - 1)
    else:
        q = p / _rng.exponential(gen, p.size).reshape(p.shape)
        y = q.argmax(-1)[:, None] if num_samples == 1 else np.argsort(-q, -1, kind='stable')[:, :num_samples]
    y = y.astype(np.int64)
    return give_out(wrap(y.reshape(t._s[:-1] + (num_samples,)), int64, t.device), out)
