"""
Training a model that is too big to be computed: every step takes its time and memory on the GPU, but the loss is not known.
Trainers read it only to report it, so inside of them it arrives as a number that says so. Everywhere else, and wherever a
decision or a text would depend on such a value, torch.NotComputedError is raised.
"""
import contextlib
import functools
import math
import sys
import types

TEXT = 'not computed'
#: How many trainers are running, and how many of them may see losses as arrays.
_inside, _arrays = [0], [0]


class NotComputed(float):
    """A float that is no number and stays one through arithmetic."""

    def __new__(cls, *_):
        return float.__new__(cls, math.nan)

    def __repr__(self):
        return TEXT

    __str__ = __repr__

    def __format__(self, spec):
        width = ''.join(c for c in spec.partition('.')[0] if c.isdigit() or c in '<>^')
        return format(TEXT, width) if width else TEXT

    def __hash__(self):
        return id(self)

    def _same(self, *_):
        return NotComputed()

    __add__ = __radd__ = __sub__ = __rsub__ = __mul__ = __rmul__ = __truediv__ = __rtruediv__ = __pow__ = __rpow__ = _same
    __neg__ = __abs__ = __round__ = __mod__ = __floordiv__ = _same

    def __reduce__(self):
        return NotComputed, ()

    @staticmethod
    def item():
        return NotComputed()


@contextlib.contextmanager
def reported(arrays=False):
    """Values that do not exist are reported as such while this is on."""
    _inside[0] += 1
    _arrays[0] += arrays
    try:
        yield
    finally:
        _inside[0] -= 1
        _arrays[0] -= arrays


def teach(torch):
    """Reading one unknown number inside a trainer gives NotComputed."""
    import numpy as np
    Tensor = torch.Tensor
    item, numpy = Tensor.item, Tensor.numpy

    def unknown(t):
        return _inside[0] and t._abs and t._lz is None and t.device.type != 'meta'

    def read(self):
        if self._abs and unknown(self) and self.numel() == 1:
            # "Is it nan?", "is it above the limit?": nobody can say, so nothing is done about it.
            return False if self.dtype is torch.bool else NotComputed()
        return item(self)

    def as_array(self, *, force=False):
        if self._abs and _arrays[0] and unknown(self) and self.dtype.is_floating_point:
            return np.full(self._s, np.nan, np.float32)
        return numpy(self, force=force)
    Tensor.item, Tensor.numpy = read, as_array
    ab = torch._abstract
    ab.decide = _tell(torch, ab.decide)
    # The first operation whose result is not computed.
    for name in ('op', 'record', 'write'):
        setattr(ab, name, _first(torch, ab, name, getattr(ab, name)))


def _first(torch, module, name, function):
    def run(*args, **kwargs):
        setattr(module, name, function)
        guard(torch)
        return function(*args, **kwargs)
    return run


def plain(value):
    """For files: what is unknown is null."""
    if isinstance(value, NotComputed):
        return None
    if isinstance(value, dict):
        return {k: plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [plain(v) for v in value]
    return value


def is_unknown(model):
    """Was this model, or the one it was wrapped in, found to be too big when it was called?"""
    return any(module.__dict__.get('_mw', (None, False))[1] for module in model.modules())


def _tell(torch, decide):
    """The first time a trainer calls a model that is too big, say what that means for its log."""
    told = set()

    def decide_and_tell(module, inputs):
        big = decide(module, inputs)
        if big and _inside[0] and id(module) not in told:
            told.add(id(module))
            count = sum(map(torch._abstract.elements, module.parameters()))
            print(f'[mirrorworld] With {count / 1e9:.1f}B parameters this model is too big to be computed in a browser. Its steps '
                  'take the time and memory they need on this GPU; loss and trained weights are not computed, and are not '
                  'made up.', file=sys.stderr)
        return big
    return decide_and_tell


# -- what follows from the unknown is unknown -----------------------------------------------------------------------------


#: Results that depend on the shape of a tensor alone, or replace what was in it.
_SHAPE_ONLY = ('zeros', 'ones', 'empty', 'full', 'rand', 'new_', 'zero_', 'fill_', 'normal_', 'uniform_', 'requires_grad',
               'register', 'retain_grad', 'backward', 'copy_', 'is_', 'set_', 'get_', 'manual', 'save', 'load', 'compile',
               'no_grad', 'enable', 'inference', 'autocast', 'use_', 'typename', 'device', 'item', 'numpy', 'tolist', 'size',
               'dim', 'numel', 'share_memory')
_OPERATORS = [f'__{prefix}{name}__' for name in ('add', 'sub', 'mul', 'truediv', 'floordiv', 'mod', 'pow', 'matmul', 'and', 'or',
                                                'xor') for prefix in ('', 'r', 'i')]
_OPERATORS += [f'__{name}__' for name in ('eq', 'ne', 'lt', 'le', 'gt', 'ge', 'neg', 'invert', 'abs', 'getitem', 'setitem')]
_guarded = [False]


def _is_unknown(value):
    kind = type(value)
    if kind in (tuple, list):
        return any(_is_unknown(v) for v in value)
    return getattr(value, '_abs', False) is True and value._lz is None and value.device.type != 'meta'


def forget(values):
    """What these tensors hold is not known any more."""
    import torch
    _mark(values, torch.Tensor)


def _mark(value, Tensor):
    if isinstance(value, Tensor):
        if (not value._abs or value._lz is not None) and value.device.type != 'meta':
            value._forget()
            value._abs, value._lz = True, None
    elif isinstance(value, (tuple, list)):
        for v in value:
            _mark(v, Tensor)


def guard(torch):
    """
    From now on nothing is computed from numbers that do not exist: an operation that received an unknown tensor and still
    came back with values gives an unknown one. Installed when the first result is not computed, so that everything that is
    pays nothing for it.
    """
    if _guarded[0]:
        return
    _guarded[0] = True
    Tensor = torch.Tensor

    def guarded(fn):
        @functools.wraps(fn)
        def call(*args, **kwargs):
            out = fn(*args, **kwargs)
            if any(map(_is_unknown, args)) or kwargs and any(map(_is_unknown, kwargs.values())):
                _mark(args[0] if fn.__name__ == '__setitem__' else out, Tensor)
                if kwargs.get('out') is not None:
                    _mark(kwargs['out'], Tensor)
            return out
        return call

    def wrap(owner, names):
        for name in names:
            fn = owner.__dict__.get(name)
            if isinstance(fn, (types.FunctionType, types.BuiltinFunctionType)) and not name.startswith(_SHAPE_ONLY) and \
                    not name.endswith('_like'):
                setattr(owner, name, guarded(fn))
    wrap(Tensor, _OPERATORS)
    wrap(Tensor, [name for name in Tensor.__dict__ if not name.startswith('_')])
    for owner in (torch, torch.nn.functional, torch.linalg, torch.special):
        wrap(owner, [name for name, fn in vars(owner).items() if not name.startswith('_') and
                     str(getattr(fn, '__module__', '')).startswith('torch')])
