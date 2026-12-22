"""torch.library: operators that packages with compiled code define, with a kernel per device."""
import sys
import types

import torch
from torch import _abstract, _sim
from _stack import unknown

_operators = {}


class _Namespace(types.ModuleType):
    pass


class Operator:
    """torch.ops.<namespace>.<name>, or one overload of it."""

    def __init__(self, name):
        self._qualname, self.kernels, self.fake, self.cost, self._overloads = name, {}, None, None, {}

    def overload(self, name):
        if name in ('', 'default'):
            return self
        if name not in self._overloads:
            self._overloads[name] = Operator(f'{self._qualname}.{name}')
        return self._overloads[name]

    def __getattr__(self, name):
        if name.startswith('_') or name != 'default' and name not in self.__dict__['_overloads']:
            raise AttributeError(f"The underlying op of '{self._qualname}' has no overload name '{name}'")
        return self.overload(name)

    def __call__(self, *args, **kwargs):
        tensors = _abstract.tensors_in(args, _abstract.tensors_in(kwargs, []))
        device = _abstract.device_of(tensors)
        if device.type != 'cpu' and self.cost:
            _sim.on(device).run(*self.cost(*args, **kwargs))
        if self.fake and (device.type == 'meta' or any(map(unknown._is_unknown, tensors))):
            out = self.fake(*args, **kwargs)
            if device.type != 'meta':
                unknown._mark(out, torch.Tensor)
            return out
        kernel = self.kernels.get(device.type) or self.kernels.get('default') or self.fake
        if kernel is None:
            raise NotImplementedError(f"Could not run '{self._qualname}' with arguments from the '{device.type.upper()}' backend.")
        return kernel(*args, **kwargs)

    def __repr__(self):
        return f"<OpOverloadPacket(op='{self._qualname.replace('::', '.')}')>"


def operator(qualname):
    name, _, overload = qualname.partition('.')
    if name not in _operators:
        _operators[name] = Operator(name)
        space, _, short = name.partition('::')
        operators = type(torch.ops)
        path = f'torch.ops.{space}'
        if path not in operators.known:
            operators.known[path] = _Namespace(path)
        setattr(operators.known[path], short, _operators[name])
    return _operators[name].overload(overload)


def define(qualname, schema='', *, lib=None, tags=()):
    operator(qualname)


class _Context:
    """What a described result cannot know is how many outliers there are; none is the common case."""

    @staticmethod
    def new_dynamic_size(*, min=0, max=None):
        return min


def install():
    library = sys.modules['torch.library']
    keep_kernel, keep_fake = library.register_kernel, library.register_fake

    def register_kernel(op, device_types, func=None, /, *, lib=None):
        def add(function):
            if isinstance(op, str) and op.partition('.')[0] in _operators:
                for device in [device_types] if isinstance(device_types, str) else device_types or ['default']:
                    operator(op).kernels[device] = function
                return function
            return keep_kernel(op, function)
        return add(func) if func is not None else add

    def register_fake(op, func=None, /, *, lib=None, _stacklevel=1, allow_override=False):
        def add(function):
            if isinstance(op, str) and op.partition('.')[0] in _operators:
                operator(op).fake = function
                return function
            return keep_fake(op, function)
        return add(func) if func is not None else add
    library.define, library.register_kernel, library.register_fake = define, register_kernel, register_fake
    library.get_ctx = lambda: _Context
