"""torch.compile: nothing to compile for small models, a captured program for the ones that are too big to compute."""
import functools
import types

from . import _abstract
from ._autograd import G


class _Owner:
    def __init__(self):
        self.programs = {}


def compile(model=None, *, fullgraph=False, dynamic=None, backend='inductor', mode=None, options=None, disable=False):
    from .nn import Module
    if model is None:
        return lambda m: compile(m, fullgraph=fullgraph, dynamic=dynamic, backend=backend, mode=mode, options=options,
                                 disable=disable)
    if mode not in (None, 'default', 'reduce-overhead', 'max-autotune', 'max-autotune-no-cudagraphs'):
        raise RuntimeError(f'Unrecognized mode={mode}, should be one of: default, reduce-overhead, max-autotune, '
                           'max-autotune-no-cudagraphs')
    if disable:
        return model
    if isinstance(model, Module):
        return OptimizedModule(model)
    if not callable(model):
        raise TypeError(f'expected a callable, got {type(model)}')

    @functools.wraps(model)
    def run(*args, **kwargs):
        return model(*args, **kwargs)
    run._torchdynamo_orig_callable = model
    return run


def _optimized_module():
    from .nn import Module

    class OptimizedModule(Module):
        """What torch.compile(module) returns: the module, with a captured forward."""
        __module__ = 'torch._dynamo.eval_frame'

        def __init__(self, mod):
            super().__init__()
            self._orig_mod = mod
            object.__setattr__(self, '_owner', _Owner())

        def __getattr__(self, name):
            if name == '_orig_mod':
                return self._modules['_orig_mod']
            return getattr(self._modules['_orig_mod'], name)

        def __setattr__(self, name, value):
            mod = self.__dict__.get('_modules', {}).get('_orig_mod')
            if mod is not None and name != 'training':
                setattr(mod, name, value)
            else:
                super().__setattr__(name, value)

        def _call_impl(self, *args, **kwargs):
            mod = self._modules['_orig_mod']
            if G.depth or mod._hooked:
                return mod(*args, **kwargs)
            G.depth = 1
            try:
                return _abstract.compiled_call(self._owner, mod, args, kwargs, lambda: mod.forward(*args, **kwargs))
            finally:
                G.depth = 0

        __call__ = _call_impl

        def forward(self, *args, **kwargs):
            return self._modules['_orig_mod'](*args, **kwargs)

    return OptimizedModule


OptimizedModule = None


def _ready():
    global OptimizedModule
    OptimizedModule = _optimized_module()


def compile_module(module):
    """module.compile(): in place."""
    owner = _Owner()

    def call(self, *args, **kwargs):
        if G.depth or self._hooked:
            return self._enter_call(args, kwargs)
        G.depth = 1
        try:
            return _abstract.compiled_call(owner, self, args, kwargs, lambda: self.forward(*args, **kwargs))
        finally:
            G.depth = 0
    object.__setattr__(module, '_compiled_call', types.MethodType(call, module))


def reset():
    pass


def disable(fn=None, recursive=True, **_):
    return fn if fn is not None else lambda f: f


def is_compiling():
    return False


def is_dynamo_compiling():
    return False


def cudagraph_mark_step_begin():
    pass


def set_stance(stance='default', **_):
    pass


def allow_in_graph(fn):
    return fn
