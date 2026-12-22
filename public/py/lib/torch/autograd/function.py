from .._autograd import ABS, G, Node, edge
from .._tensor import Tensor, alias, wrap


class FunctionCtx(Node):
    """`ctx` of custom functions: it is the graph node itself."""
    __slots__ = ('__dict__',)

    def save_for_backward(self, *tensors):
        self.to_save = tensors

    save_for_forward = save_for_backward

    @property
    def saved_tensors(self):
        if self.freed:
            from .._autograd import FREED
            raise RuntimeError(FREED)
        return tuple(self.__dict__.get('to_save', ()))

    saved_variables = saved_tensors

    def mark_dirty(self, *tensors):
        self.dirty = tensors

    def mark_non_differentiable(self, *tensors):
        self.fixed = {id(t) for t in tensors}

    def set_materialize_grads(self, value):
        self.materialize = value

    @property
    def needs_input_grad(self):
        return self.__dict__.get('wants', ())


class _FunctionMeta(type):
    def __init__(cls, name, bases, fields):
        super().__init__(name, bases, fields)
        if bases:
            cls._backward_cls = type(name + 'Backward', (FunctionCtx,), {'__slots__': (), 'owner': cls, 'bw': staticmethod(_run),
                                                                         '__module__': cls.__module__})


def _run(node, g, *_):
    many = g if node.nout > 1 else [g]
    given = [v if isinstance(v, Tensor) or v is None else wrap(v) for v in many]
    before = G.grad
    G.grad = any(isinstance(v, Tensor) for v in many if v is not None)
    create = G.grad
    try:
        back = node.owner.backward if node.owner.backward is not Function.backward else node.owner.vjp
        result = back(node, *given)
    finally:
        G.grad = before
    if not isinstance(result, tuple):
        result = (result,)
    if len(result) != len(node.places) and any(r is not None for r in result[len(node.places):]):
        raise RuntimeError(f'function {type(node).__name__} returned an incorrect number of gradients (expected '
                           f'{len(node.places)}, got {len(result)})')
    out = []
    for place, value in zip(node.places, result):
        if place:
            out.append(None if value is None else value if create else ABS if value._abs else value._a)
    return tuple(out)


class Function(metaclass=_FunctionMeta):
    @staticmethod
    def forward(*args, **kwargs):
        raise NotImplementedError('You must implement the forward function for custom autograd.Function.')

    @staticmethod
    def backward(ctx, *grad_outputs):
        raise NotImplementedError('You must implement either the backward or vjp method for your custom autograd.Function to '
                                  'use it with backward mode AD.')

    vjp = backward

    @staticmethod
    def setup_context(ctx, outputs, inputs):
        pass

    @classmethod
    def apply(cls, *args):
        node = cls._backward_cls()
        places = [isinstance(a, Tensor) for a in args]
        inputs = [a for a in args if isinstance(a, Tensor)]
        node.places = places
        node.wants = tuple(isinstance(a, Tensor) and a.requires_grad for a in args)
        before, G.grad = G.grad, False
        try:
            if 'setup_context' in cls.__dict__:
                result = cls.forward(*args)
                cls.setup_context(node, result, args)
            else:
                result = cls.forward(node, *args)
        finally:
            G.grad = before
        outs = [o for o in (result if isinstance(result, tuple) else (result,)) if isinstance(o, Tensor)]
        if not G.grad or not any(node.wants):
            return result
        node.edges = [edge(t) for t in inputs]
        node.shp = [t._s for t in inputs]
        node.sv = ()
        node.nout = len(outs)
        node.meta = {'outs': [(o._s, o.dtype, o.device) for o in outs]}
        fixed = node.__dict__.get('fixed', ())
        made = []
        dirty = {id(t) for t in node.__dict__.get('dirty', ())}
        slot = 0
        for o in result if isinstance(result, tuple) else (result,):
            if isinstance(o, Tensor):
                if id(o) not in dirty and any(o is t for t in inputs):
                    o = alias(o)
                if id(o) not in fixed and o.dtype.kind >= 2:
                    o._fn, o._oi = node, slot
                slot += 1
            made.append(o)
        return tuple(made) if isinstance(result, tuple) else made[0]


class InplaceFunction(Function):
    pass


def once_differentiable(fn):
    return fn
