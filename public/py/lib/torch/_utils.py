"""Functions that checkpoints refer to by name."""
import numpy as np

from ._tensor import Tensor, wrap


def _rebuild_tensor(storage, offset, size, stride):
    return storage.tensor(offset, tuple(size), tuple(stride))


def _rebuild_tensor_v2(storage, offset, size, stride, requires_grad, backward_hooks, metadata=None):
    t = _rebuild_tensor(storage, offset, size, stride)
    t._rg = requires_grad
    return t


_rebuild_tensor_v3 = _rebuild_tensor_v2


def _rebuild_parameter(data, requires_grad, backward_hooks):
    from .nn.parameter import Parameter
    return Parameter(data, requires_grad)


def _rebuild_parameter_with_state(data, requires_grad, backward_hooks, state):
    param = _rebuild_parameter(data, requires_grad, backward_hooks)
    param.__dict__.update(state if isinstance(state, dict) else {})
    return param


def _rebuild_device_tensor_from_numpy(data, dtype, device, requires_grad):
    from ._dtypes import as_device
    t = wrap(np.asarray(data, dtype.np), dtype, as_device(device))
    t._rg = requires_grad
    return t


def _rebuild_from_state(shape, dtype, device, recipe, requires_grad, parameter):
    """An abstract tensor inside a plain pickle or a copy between processes."""
    from ._dtypes import as_device
    from ._tensor import abstract
    t = abstract(shape, dtype, as_device(device))
    t._lz, t._rg = recipe, requires_grad
    if parameter:
        return _rebuild_parameter(t, requires_grad, None)
    return t


def _flatten_dense_tensors(tensors):
    from ._shape import cat
    return cat([t.reshape(-1) for t in tensors])


def _unflatten_dense_tensors(flat, tensors):
    out, at = [], 0
    for t in tensors:
        out.append(flat[at:at + t.numel()].view(t._s))
        at += t.numel()
    return tuple(out)


def _is_tensor(value):
    return isinstance(value, Tensor)
