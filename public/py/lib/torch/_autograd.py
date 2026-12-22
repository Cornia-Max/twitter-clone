"""Reverse-mode autograd: the recorded graph and the engine that walks it."""
import heapq
import itertools

import numpy as np


class _State:
    grad = True
    inference = False
    # dtype while autocast is on, per device type.
    autocast = {}
    depth = 0


G = _State()
_seq = itertools.count(1)


class _Abstract:
    """Gradient of something that was never computed."""
    __slots__ = ()

    def __repr__(self):
        return '<abstract>'


ABS = _Abstract()


class Node:
    """
    One recorded operation. `bw(node, grad, *saved)` returns one gradient per input. It is written against the operators
    shared by numpy arrays and tensors, so the same code differentiates twice when create_graph is on; `kinds` says what
    each saved value was: the index of an input, OUT for the result, None for a constant.
    """
    __slots__ = ('edges', 'shp', 'sv', 'seq', 'abs', 'cost', 'hooks', 'nout', 'captures', 'freed', 'meta', '__weakref__')
    kinds = ()
    recompute = None

    def __init__(self):
        self.seq = next(_seq)
        self.abs = False
        self.cost = None
        self.hooks = None
        self.nout = 1
        self.captures = None
        self.freed = False
        self.meta = None

    def name(self):
        return type(self).__name__

    @property
    def next_functions(self):
        return tuple((None, 0) if e is None else e for e in self.edges)

    @property
    def metadata(self):
        self.meta = self.meta or {}
        return self.meta

    def need(self, i):
        return self.edges[i] is not None

    def register_hook(self, fn):
        self.hooks = (self.hooks or []) + [('post', fn)]
        return Handle(self.hooks, self.hooks[-1])

    def register_prehook(self, fn):
        self.hooks = (self.hooks or []) + [('pre', fn)]
        return Handle(self.hooks, self.hooks[-1])

    def __repr__(self):
        return f'<{type(self).__name__} object at {id(self):#x}>'


OUT = -1


class Handle:
    def __init__(self, hooks, item):
        self.hooks, self.item = hooks, item

    def remove(self):
        if self.item in self.hooks:
            self.hooks.remove(self.item)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.remove()


class AccumulateGrad(Node):
    __slots__ = ('variable',)

    def __init__(self, tensor):
        super().__init__()
        self.seq = 0
        self.edges = ()
        self.variable = tensor


def node_class(name, bw=None, kinds=(), recompute=None):
    return type(name, (Node,), {'__slots__': (), 'bw': staticmethod(bw) if bw else None, 'kinds': kinds,
                                'recompute': staticmethod(recompute) if recompute else None, '__module__': ''})


def edge(t):
    if t._fn is not None:
        return t._fn, t._oi
    if t._rg:
        leaf = t._lf
        if leaf is None:
            leaf = t._lf = AccumulateGrad(t)
        return leaf, 0
    return None


def rec(out, cls, inputs, *saved):
    """Records `out = op(inputs)` when any input takes part in autograd."""
    if G.grad:
        for t in inputs:
            if t._rg or t._fn is not None:
                node = cls()
                node.edges = [edge(t) for t in inputs]
                node.shp = [t._s for t in inputs]
                node.sv = saved
                out._fn = node
                break
    return out


def rec_multi(outs, cls, inputs, *saved):
    if G.grad and any(t._rg or t._fn is not None for t in inputs):
        node = cls()
        node.edges = [edge(t) for t in inputs]
        node.shp = [t._s for t in inputs]
        node.sv = saved
        node.nout = len(outs)
        node.meta = {'outs': [(o._s, o.dtype, o.device) for o in outs]}
        for i, out in enumerate(outs):
            out._fn, out._oi = node, i
    return outs


FREED = ('Trying to backward through the graph a second time (or directly access saved tensors after they have already been '
         'freed). Saved intermediate values of the graph are freed when you call .backward() or autograd.grad(). Specify '
         'retain_graph=True if you need to backward through the graph a second time or if you need to access saved tensors '
         'after calling backward.')

in_backward = [0]


def engine(roots, keep, create, wanted=None):
    """
    Walks the graph from `roots` [(tensor, grad)]. Nodes are numbered in creation order, so always taking the highest
    number is a topological order. With `wanted` ({(node, output): slot}) nothing is accumulated and those gradients are
    returned instead.
    """
    from . import _sim
    from ._tensor import Tensor, wrap

    heap, grads, found = [], {}, {}
    floor = min((n.seq for n, _ in wanted), default=0) if wanted is not None else -1

    def give(target, g):
        node, slot = target
        if wanted is not None and node.seq < floor:
            return
        buffer = grads.get(node)
        if buffer is None:
            grads[node] = buffer = [None] * node.nout
            heapq.heappush(heap, (-node.seq, id(node), node))
        have = buffer[slot]
        buffer[slot] = g if have is None else ABS if have is ABS or g is ABS else have + g

    for tensor, g in roots:
        give(edge(tensor), g)

    previous, G.grad = G.grad, create
    in_backward[0] += 1
    try:
        while heap:
            node = heapq.heappop(heap)[2]
            buffer = grads.pop(node)
            if node.captures:
                for slot, action in node.captures:
                    if buffer[slot] is not None:
                        buffer[slot] = action(buffer[slot])
            if wanted is not None:
                for slot in range(node.nout):
                    if (node, slot) in wanted and buffer[slot] is not None:
                        found[wanted[node, slot]] = buffer[slot]
            if type(node) is AccumulateGrad:
                if wanted is None and buffer[0] is not None:
                    accumulate(node.variable, buffer[0], create)
                continue
            if node.freed:
                raise RuntimeError(FREED)
            if node.abs or any(g is ABS for g in buffer):
                if node.cost is not None:
                    gpu, flops, nbytes, ops = node.cost
                    gpu.run(flops, nbytes, ops)
                result = [ABS] * len(node.edges)
            else:
                g = buffer[0] if node.nout == 1 else fill(node, buffer, create)
                if node.hooks:
                    for when, fn in node.hooks:
                        if when == 'pre':
                            new = fn(tuple(wrap_all([g] if node.nout == 1 else g)))
                            if new is not None:
                                new = [n if create else n._a for n in (new if isinstance(new, tuple) else (new,))]
                                g = new[0] if node.nout == 1 else new
                if create:
                    saved = [as_saved(node, v, node.kinds[i] if i < len(node.kinds) else None)
                             for i, v in enumerate(node.sv)]
                    if node.recompute is not None:
                        result = again(node, g, saved)
                    else:
                        result = node.bw(node, g, *saved)
                else:
                    result = node.bw(node, g, *node.sv)
                if type(result) is not tuple:
                    result = (result,)
                if node.hooks:
                    for when, fn in node.hooks:
                        if when == 'post':
                            new = fn(tuple(wrap_all(result)), tuple(wrap_all([g] if node.nout == 1 else g)))
                            if new is not None:
                                result = [n if create or n is None else n._a
                                          for n in (new if isinstance(new, tuple) else (new,))]
            if not keep:
                node.sv, node.freed = None, True
            for target, g in zip(node.edges, result):
                if target is not None and g is not None:
                    if isinstance(g, np.generic):
                        g = np.asarray(g)
                    give(target, g)
    finally:
        G.grad = previous
        in_backward[0] -= 1
    return found


def wrap_all(values):
    from ._tensor import Tensor, wrap
    return [v if v is None or isinstance(v, Tensor) else wrap(v) for v in values]


def fill(node, buffer, create):
    from ._tensor import wrap
    out = []
    for g, (shape, dt, dev) in zip(buffer, node.meta['outs']):
        if g is None:
            g = np.zeros(shape, dt.np)
            g = wrap(g, dt, dev) if create else g
        out.append(g)
    return out


def as_saved(node, value, kind):
    """A saved array as a tensor that is still connected to the graph."""
    from ._tensor import wrap
    if kind is None or value is None or not isinstance(value, np.ndarray) or kind >= len(node.edges):
        return value
    t = wrap(value)
    if kind == OUT:
        t._fn = node
    elif node.edges[kind] is not None:
        source, slot = node.edges[kind]
        if type(source) is AccumulateGrad:
            return source.variable
        t._fn, t._oi = source, slot
    return t


def again(node, g, saved):
    """Second-order gradients of fused operations: redo them from differentiable pieces."""
    pairs = [(v, kind) for v, kind in zip(saved, node.kinds) if v is not None and kind is not None and kind >= 0]
    inputs, order = [v for v, _ in pairs], [kind for _, kind in pairs]
    out = node.recompute(node, *saved)
    need = [i for i, kind in enumerate(order) if node.edges[kind] is not None]
    grads = grad_of([out], [inputs[i] for i in need], [g], True, True, True)
    result = [None] * len(node.edges)
    for i, value in zip(need, grads):
        result[order[i]] = value
    return tuple(result)


def accumulate(leaf, g, create):
    from ._tensor import Tensor, abstract, wrap
    for hook in leaf._hooks or ():
        value = abstract(leaf._s, leaf.dtype, leaf.device) if g is ABS else g if create else wrap(g, leaf.dtype, leaf.device)
        new = hook(value)
        if new is not None:
            g = ABS if new._abs else new if create else new._a
    if g is ABS:
        if leaf.grad is None or not leaf.grad._abs:
            leaf.grad = abstract(leaf._s, leaf.dtype, leaf.device)
    elif create:
        leaf.grad = g if leaf.grad is None else leaf.grad + g
    elif leaf.grad is None or leaf.grad._abs:
        leaf.grad = wrap(np.array(g, leaf.dtype.np), leaf.dtype, leaf.device)
    elif leaf.grad._fn is None:
        have = leaf.grad._a
        np.add(have, g, out=have, casting='unsafe')
    else:
        leaf.grad = leaf.grad + wrap(g, leaf.dtype, leaf.device)
    for hook in leaf._post or ():
        hook(leaf)


def first_grad(root, given):
    from ._tensor import Tensor
    if root._fn is None and not root._rg:
        raise RuntimeError('element 0 of tensors does not require grad and does not have a grad_fn')
    if given is None:
        if root.numel() != 1:
            raise RuntimeError('grad can be implicitly created only for scalar outputs')
        return np.ones(root._s, root.dtype.np)
    if given._s != root._s:
        raise RuntimeError(f'Mismatch in shape: grad_output[0] has a shape of {given.shape} and output[0] has a shape of '
                           f'{root.shape}.')
    return ABS if given._abs else given


def as_list(value):
    from ._tensor import Tensor
    return [] if value is None else [value] if isinstance(value, Tensor) else list(value)


def prepare(outputs, grads, create):
    from ._tensor import Tensor, wrap
    grads = grads or [None] * len(outputs)
    roots = []
    for i, (t, g) in enumerate(zip(outputs, grads)):
        g = first_grad(t, g)
        if create and isinstance(g, np.ndarray):
            g = wrap(g, t.dtype, t.device)
        elif not create and isinstance(g, Tensor):
            g = g._a
        roots.append((t, ABS if t._abs else g))
    return roots


def backward(tensors, grad_tensors=None, retain_graph=None, create_graph=False, inputs=None):
    tensors = as_list(tensors)
    keep = create_graph if retain_graph is None else retain_graph
    roots = prepare(tensors, as_list(grad_tensors), create_graph)
    if inputs is not None:
        inputs = as_list(inputs)
        wanted = {edge(t): i for i, t in enumerate(inputs)}
        for i, g in engine(roots, keep, create_graph, wanted).items():
            accumulate(inputs[i], g, create_graph)
        return
    engine(roots, keep, create_graph)


def grad_of(outputs, inputs, grad_outputs=None, retain_graph=None, create_graph=False, allow_unused=False,
            materialize=False):
    from ._tensor import abstract, wrap, zeros_like
    outputs, inputs = as_list(outputs), as_list(inputs)
    keep = create_graph if retain_graph is None else retain_graph
    wanted, twice = {}, {}
    for i, t in enumerate(inputs):
        if t._fn is None and not t._rg:
            raise RuntimeError('One of the differentiated Tensors does not require grad')
        key = edge(t)
        if key in wanted:
            twice[i] = wanted[key]
        else:
            wanted[key] = i
    found = engine(prepare(outputs, as_list(grad_outputs), create_graph), keep, create_graph, wanted)
    result = []
    for i, t in enumerate(inputs):
        g = found.get(twice.get(i, i))
        if g is None:
            if not allow_unused and not materialize:
                raise RuntimeError('One of the differentiated Tensors appears to not have been used in the graph. Set '
                                   'allow_unused=True if this is the desired behavior.')
            result.append(zeros_like(t) if materialize else None)
        elif g is ABS:
            result.append(abstract(t._s, t.dtype, t.device))
        else:
            result.append(g if create_graph else wrap(np.asarray(g, t.dtype.np), t.dtype, t.device))
    return tuple(result)


# -- grad modes -------------------------------------------------------------------------------------------------------------
class _Switch:
    """Context manager and decorator that sets the grad mode."""
    value = False

    def __init__(self, fn=None):
        self._fn = None
        if callable(fn):
            import functools
            self._fn = self(fn)
            functools.update_wrapper(self, fn)

    def __new__(cls, fn=None, *args, **kwargs):
        if callable(fn) and cls in (no_grad, enable_grad):
            made = object.__new__(cls)
            made.__init__()
            return made(fn)
        return object.__new__(cls)

    def __enter__(self):
        if not hasattr(self, '_stack'):
            self._stack = []
        self._stack.append((G.grad, G.inference))
        self._set()
        return self

    def _set(self):
        G.grad = self.value

    def __exit__(self, *exc):
        G.grad, G.inference = self._stack.pop()
        return False

    def __call__(self, fn):
        import functools
        import inspect

        if inspect.isgeneratorfunction(fn):
            @functools.wraps(fn)
            def generator(*args, **kwargs):
                with self:
                    it = fn(*args, **kwargs)
                while True:
                    with self:
                        try:
                            item = next(it)
                        except StopIteration as stop:
                            return stop.value
                    yield item
            return generator

        @functools.wraps(fn)
        def run(*args, **kwargs):
            before = G.grad, G.inference
            self._set()
            try:
                return fn(*args, **kwargs)
            finally:
                G.grad, G.inference = before
        return run


class no_grad(_Switch):
    __module__ = 'torch'


class enable_grad(_Switch):
    __module__ = 'torch'
    value = True


class set_grad_enabled(_Switch):
    __module__ = 'torch'

    def __new__(cls, mode):
        return object.__new__(cls)

    def __init__(self, mode):
        self.value, self.prev = bool(mode), G.grad
        G.grad = self.value

    def __enter__(self):
        G.grad = self.value
        return self

    def __exit__(self, *exc):
        G.grad = self.prev

    def __call__(self, fn):
        G.grad = self.prev
        return super().__call__(fn)


class inference_mode(_Switch):
    __module__ = 'torch'

    def __new__(cls, mode=True):
        made = object.__new__(cls)
        if callable(mode):
            made.mode = True
            return made(mode)
        return made

    def __init__(self, mode=True):
        self.mode = bool(mode)

    def _set(self):
        if self.mode:
            G.grad, G.inference = False, True


def is_grad_enabled():
    return G.grad


def is_inference_mode_enabled():
    return G.inference
