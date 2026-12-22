import operator
from collections import OrderedDict
from itertools import chain, islice

from .module import Module, _addindent
from ..parameter import Parameter
from ..._tensor import Tensor


class Sequential(Module):
    def __init__(self, *args):
        super().__init__()
        if len(args) == 1 and isinstance(args[0], OrderedDict):
            for key, module in args[0].items():
                self.add_module(key, module)
        else:
            for i, module in enumerate(args):
                self.add_module(str(i), module)

    def _at(self, i):
        size = len(self)
        i = operator.index(i)
        if not -size <= i < size:
            raise IndexError(f'index {i} is out of range')
        return next(islice(self._modules.keys(), i % size, None))

    def __getitem__(self, i):
        if isinstance(i, slice):
            return type(self)(OrderedDict(list(self._modules.items())[i]))
        return self._modules[self._at(i)]

    def __setitem__(self, i, module):
        setattr(self, self._at(i), module)

    def __delitem__(self, i):
        for key in list(self._modules)[i] if isinstance(i, slice) else [self._at(i)]:
            del self._modules[key]
        self._renumber()

    def _renumber(self):
        object.__setattr__(self, '_modules', {str(k): m for k, m in enumerate(self._modules.values())})

    def __len__(self):
        return len(self._modules)

    def __iter__(self):
        return iter(self._modules.values())

    def __add__(self, other):
        return Sequential(*self, *other)

    def append(self, module):
        self.add_module(str(len(self)), module)
        return self

    def extend(self, modules):
        for module in modules:
            self.append(module)
        return self

    def insert(self, index, module):
        items = list(self._modules.values())
        items.insert(index, module)
        object.__setattr__(self, '_modules', {str(k): m for k, m in enumerate(items)})
        return self

    def pop(self, key):
        module = self[key]
        del self[key]
        return module

    def forward(self, input):
        for module in self._modules.values():
            input = module(input)
        return input


class ModuleList(Module):
    def __init__(self, modules=None):
        super().__init__()
        if modules is not None:
            self.extend(modules)

    def _at(self, i):
        size = len(self)
        i = operator.index(i)
        if not -size <= i < size:
            raise IndexError(f'index {i} is out of range')
        return str(i % size)

    def __getitem__(self, i):
        if isinstance(i, slice):
            return type(self)(list(self._modules.values())[i])
        return self._modules[self._at(i)]

    def __setitem__(self, i, module):
        self._modules[self._at(i)] = module

    def __delitem__(self, i):
        for key in list(self._modules)[i] if isinstance(i, slice) else [self._at(i)]:
            del self._modules[key]
        object.__setattr__(self, '_modules', {str(k): m for k, m in enumerate(self._modules.values())})

    def __len__(self):
        return len(self._modules)

    def __iter__(self):
        return iter(self._modules.values())

    def __iadd__(self, modules):
        return self.extend(modules)

    def __add__(self, other):
        return ModuleList(chain(self, other))

    def append(self, module):
        self.add_module(str(len(self)), module)
        return self

    def extend(self, modules):
        offset = len(self)
        for i, module in enumerate(modules):
            self.add_module(str(offset + i), module)
        return self

    def insert(self, index, module):
        items = list(self._modules.values())
        items.insert(index, module)
        object.__setattr__(self, '_modules', {str(k): m for k, m in enumerate(items)})

    def pop(self, key):
        module = self[key]
        del self[key]
        return module

    def __repr__(self):
        texts = [repr(item) for item in self]
        if not texts:
            return self._get_name() + '()'
        groups = []
        for i, text in enumerate(texts):
            if groups and groups[-1][2] == text:
                groups[-1][1] = i
            else:
                groups.append([i, i, text])
        lines = []
        for start, end, text in groups:
            head = f'({start}): ' if start == end else f'({start}-{end}): {end - start + 1} x '
            lines.append(head + _addindent(text, 2))
        return self._get_name() + '(\n  ' + '\n  '.join(lines) + '\n)'


class ModuleDict(Module):
    def __init__(self, modules=None):
        super().__init__()
        if modules is not None:
            self.update(modules)

    def __getitem__(self, key):
        return self._modules[key]

    def __setitem__(self, key, module):
        self.add_module(key, module)

    def __delitem__(self, key):
        del self._modules[key]

    def __len__(self):
        return len(self._modules)

    def __iter__(self):
        return iter(self._modules)

    def __contains__(self, key):
        return key in self._modules

    def clear(self):
        self._modules.clear()

    def pop(self, key):
        return self._modules.pop(key)

    def keys(self):
        return self._modules.keys()

    def items(self):
        return self._modules.items()

    def values(self):
        return self._modules.values()

    def update(self, modules):
        for key, module in modules.items() if hasattr(modules, 'items') else modules:
            self[key] = module


def _describe(p):
    return f'{type(p).__name__ if not isinstance(p, Parameter) else "Parameter"} containing: [{p.dtype} of size ' \
           f'{"x".join(map(str, p._s))}' + (f' ({p.device})' if p.is_cuda else '') + ']'


class ParameterList(Module):
    def __init__(self, values=None):
        super().__init__()
        self._size = 0
        if values is not None:
            self.extend(values)

    def __getitem__(self, i):
        if isinstance(i, slice):
            return type(self)([self[k] for k in range(*i.indices(len(self)))])
        return getattr(self, str(i % self._size if -self._size <= i < self._size else _out(i)))

    def __setitem__(self, i, value):
        setattr(self, str(i % self._size), value if not isinstance(value, Tensor) or isinstance(value, Parameter) else
                Parameter(value))

    def __len__(self):
        return self._size

    def __iter__(self):
        return iter(self[i] for i in range(len(self)))

    def append(self, value):
        self._size += 1
        self[self._size - 1] = value
        return self

    def extend(self, values):
        for value in values:
            self.append(value)
        return self

    def extra_repr(self):
        return '\n'.join(f'  ({i}): {_describe(p)}' for i, p in enumerate(self))


def _out(i):
    raise IndexError(f'index {i} is out of range')


class ParameterDict(Module):
    def __init__(self, parameters=None):
        super().__init__()
        self._keys = {}
        if parameters is not None:
            self.update(parameters)

    def __getitem__(self, key):
        return getattr(self, key)

    def __setitem__(self, key, value):
        self._keys[key] = None
        setattr(self, key, Parameter(value) if isinstance(value, Tensor) and not isinstance(value, Parameter) else value)

    def __delitem__(self, key):
        del self._keys[key]
        delattr(self, key)

    def __len__(self):
        return len(self._keys)

    def __iter__(self):
        return iter(self._keys)

    def __contains__(self, key):
        return key in self._keys

    def keys(self):
        return self._keys.keys()

    def items(self):
        return ((k, self[k]) for k in self._keys)

    def values(self):
        return (self[k] for k in self._keys)

    def update(self, parameters):
        for key, value in parameters.items() if hasattr(parameters, 'items') else parameters:
            self[key] = value

    def extra_repr(self):
        return '\n'.join(f'  ({k}): {_describe(p)}' for k, p in self.items())
