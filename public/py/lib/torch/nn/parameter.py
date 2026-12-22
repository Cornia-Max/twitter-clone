import torch
from .._tensor import Tensor, alias, empty


class Parameter(Tensor):
    __module__ = 'torch.nn.parameter'

    def __new__(cls, data=None, requires_grad=True):
        if data is None:
            data = empty(0)
        new = alias(data, cls)
        if requires_grad:
            if data.dtype.kind < 2:
                raise RuntimeError('Only Tensors of floating point and complex dtype can require gradients')
            new._rg = True
        return new

    def __repr__(self, *, tensor_contents=None):
        return 'Parameter containing:\n' + Tensor.__repr__(self)

    def __reduce_ex__(self, protocol):
        from .._serialize import reduce_parameter
        return reduce_parameter(self)


class Buffer(Tensor):
    __module__ = 'torch.nn.parameter'

    def __new__(cls, data=None, *, persistent=True):
        new = alias(empty(0) if data is None else data, cls)
        new.persistent = persistent
        return new


class UninitializedParameter(Parameter):
    __module__ = 'torch.nn.parameter'


def is_lazy(param):
    return isinstance(param, UninitializedParameter)
