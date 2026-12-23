"""
Abstract tensors: models that do not fit into a browser.

An abstract tensor has a shape, a dtype and a place in GPU memory, but no values. Operations on it infer the result's shape,
count the work and put it on the device's timeline, so shapes, out-of-memory errors and the time a step takes can be found out
before renting something bigger. What a computation would have produced is unknown, and nothing here pretends otherwise:
reading such a value raises NotComputedError.
"""
import math
import os
import sys
import time

import numpy as np

from . import _sim
from ._autograd import G, Node, edge
from ._dtypes import CPU, bool_, float32, float64
from ._tensor import HUGE, Recipe, Tensor, abstract, count, wrap

TRACE = [None]
# The model that was last found to be too big: (name, parameters).
LARGE = [None]


class NotComputedError(RuntimeError):
    """A value was needed that was never computed."""


NotComputedError.__module__ = 'torch'


def not_computed(t):
    what = f'{LARGE[0][0]} ({LARGE[0][1]:,} parameters)' if LARGE[0] else f'A tensor of shape {list(t._s)}'
    return NotComputedError(
        f'{what} is too big to be computed in a browser. Its shapes, GPU memory and step times are worked out, but its values '
        '(loss, logits, gradients, trained weights) do not exist and are not made up. Use fewer layers, a smaller width, batch '
        'or context to train for real.')


def notice(text):
    print(f'[mirrorworld] {text}', file=sys.stderr, flush=True)


# The settings nanoGPT's README gives for computers without a GPU.
NANO = (' With the small settings from the README every step takes well under a second: --eval_iters=20 --block_size=64 '
        '--batch_size=12 --n_layer=4 --n_head=4 --n_embd=128 --max_iters=2000 --lr_decay_iters=2000 --dropout=0.0')


# -- running and recording ------------------------------------------------------------------------------------------------------------
class Seconds:
    """Stands in for a Gpu in Node.cost when the duration is already known."""
    __slots__ = ('gpu',)

    def __init__(self, gpu):
        self.gpu = gpu

    def run(self, seconds, nbytes, ops):
        self.gpu.spend(seconds)


def weight_of(dt):
    return 1 if dt.itemsize <= 2 else 16 if dt is float64 else 2


def record(out, cls, inputs, gpu, flops, nbytes, keep):
    gpu.run(flops, nbytes)
    if TRACE[0] is not None:
        TRACE[0].append((flops, nbytes))
    if cls is None or not G.grad:
        return out
    for t in inputs:
        if t._rg or t._fn is not None:
            break
    else:
        return out
    node = cls()
    node.edges = [edge(t) for t in inputs]
    node.shp = None
    node.abs = True
    node.sv = tuple([t._st for t in keep if t._st is not None])
    parts = 0
    for e in node.edges:
        parts += e is not None
    node.cost = (gpu, flops * min(parts, 2), nbytes * 1.5, 1)
    out._fn = node
    return out


def device_of(inputs):
    for t in inputs:
        if not t.device._cpu:
            return t.device
    return CPU


def op(cls, inputs, shape, dt, flops=0, keep=(), dev=None, passes=1):
    dev = dev or device_of(inputs)
    out = abstract(shape, dt, dev)
    if dev.type == 'meta':
        return out
    moved = out.numel() * dt.itemsize * passes
    for t in inputs:
        moved += count(t._s) * t.dtype.itemsize
    return record(out, cls, inputs, _sim.on(dev), flops * weight_of(dt), moved, keep)


def settle(t):
    """Large tensors that are only described (fresh weights, zeros) become real when something small is done with them."""
    if t._abs and t._lz is not None and not G.grad and count(t._s) < (1 << 22) and t.device.type != 'meta':
        return wrap(realise(t).astype(t.dtype.np, copy=False), t.dtype, t.device)
    return t


def unary(fn, cls, a, keep='', shape=None):
    b = settle(a)
    if b is not a:
        return fn(b)
    out = op(cls, (a,), a._s if shape is None else shape, a.dtype)
    if keep and out._fn is not None:
        out._fn.sv = tuple(s for s in ((a._st if 'x' in keep else None), (out._st if 'y' in keep else None)) if s)
    return out


def elementwise(fn, cls, a, b, both, keep=()):
    a2 = settle(a)
    b2 = settle(b) if both else b
    if a2 is not a or b2 is not b:
        return fn(a2, b2)
    if not both:
        return op(cls, (a,), a._s, a.dtype)
    from ._math import shapes
    return op(cls, (a, b), shapes(a._s, b._s), a.dtype, keep=keep)


def compare(fn, a, b):
    a2 = settle(a)
    b2 = settle(b) if isinstance(b, Tensor) else b
    if fn is not None and (a2 is not a or b2 is not b):
        return fn(a2, b2)
    return op(None, (), np.broadcast_shapes(a._s, b._s) if isinstance(b, Tensor) else a._s, bool_, dev=a.device)


def reduce(fn, cls, a, shape, dt):
    b = settle(a)
    return fn(b) if b is not a else op(cls, (a,), shape, dt)


def view(t, shape, cls, how=None):
    out = object.__new__(Tensor)
    out._s, out.dtype, out.device, out._abs = tuple(shape), t.dtype, t.device, True
    if t._st is not None:
        out._st = t._st
    if G.grad and (t._rg or t._fn is not None):
        node = cls()
        node.edges, node.shp, node.abs, node.sv = [edge(t)], None, True, ()
        out._fn = node
    return out


def getitem(t, basic, advanced):
    shape = t._a[basic + (Ellipsis,)].shape
    from ._shape import IndexBackward0, SliceBackward0
    if advanced is None:
        return view(t, shape, SliceBackward0)
    return op(IndexBackward0, (t,), indexed_shape(shape, advanced), t.dtype)


def indexed_shape(shape, index):
    """Shape of zeros(shape)[index] without allocating the result."""
    arrays, places, out, axis = [], [], [], 0
    for i in index:
        if isinstance(i, np.ndarray):
            places.append(len(out))
            if i.dtype.kind == 'b':
                arrays += list(i.nonzero())
                axis += i.ndim
            else:
                arrays.append(i)
                axis += 1
        else:
            out.append(shape[axis])
            axis += 1
    out += shape[axis:]
    joined = list(np.broadcast_shapes(*[a.shape for a in arrays]))
    at = places[0] if len(set(places)) == 1 else 0
    return tuple(out[:at] + joined + out[at:])


def write(t, value):
    """x[index] = value where either side is abstract: the target becomes abstract."""
    if not t._abs:
        t.__dict__.pop('_a', None)
        t._abs = True
    t._lz = None
    if G.grad and value.requires_grad:
        from ._tensor import CopySlices, alias_graph
        record(t, CopySlices, (alias_graph(t), value), _sim.on(t.device), 0, value.nbytes, ())


def embedding(ids, weight):
    from ._nnops import EmbeddingBackward0
    return op(EmbeddingBackward0, (weight, ids), ids._s + weight._s[1:], weight.dtype)


def linear(x, weight, bias):
    from ._nnops import AddmmBackward0
    flops = 2 * count(x._s) * weight._s[0]
    inputs = (x, weight) if bias is None else (x, weight, bias)
    return op(AddmmBackward0, inputs, x._s[:-1] + weight._s[:1], x.dtype, flops, keep=(x, weight))


def loss(cls, x, target, reduction):
    dt = float32 if x.dtype.half and G.autocast else x.dtype
    return op(cls, (x,), target._s if reduction == 'none' else (), dt, keep=(x,))


def realise(t):
    """The numbers of a tensor that is only described, if they are known."""
    if t.device.type == 'meta':
        raise NotImplementedError('Cannot copy out of meta tensor; no data!')
    if t._lz is None:
        raise not_computed(t)
    n = count(t._s)
    if n > HUGE:
        raise MemoryError(f'Unable to allocate {_sim.size(t.nbytes)} for an array with shape {t._s} and data type '
                          f'{t.dtype.name}')
    return t._lz.fill().reshape(t._s)


# -- the model as a whole --------------------------------------------------------------------------------------------------------------------------
# The part of the matrix kernels' speed that remains in a whole training step.
WHOLE_STEP = 0.45
_rate = [0.0]
# Bytes a model may take on a computer: WebAssembly memory ends at 4 GB, and Python, the data and temporary results need room
# too. A phone has less.
REAL_BYTES = 2.6e9
# A step longer than this is not worth waiting for.
REAL_SECONDS = 900
SLOW_SECONDS = 5
FORCE = [None]


def rate():
    """Operations per second this browser reaches, measured once."""
    from . import _kern
    if _sim._mirror is None:
        return 2e10
    if not _rate[0]:
        n = 768 if _kern.gather() else 320
        a = np.ones((n, n), np.float32)
        best = min(_seconds(_kern.matmul, a, a) for _ in range(3))
        _rate[0] = min(max(WHOLE_STEP * 2 * n ** 3 / best, 5e8), 1e11)
    return _rate[0]


def _seconds(function, *args):
    start = time.perf_counter()
    function(*args)
    return max(time.perf_counter() - start, 1e-4)


def step_cost(module, args):
    """Rough operations and bytes of one training step of `module` on these inputs, from its layers alone."""
    from .nn import modules as nn
    first = next((a for a in args if isinstance(a, Tensor) and a._s), None)
    if first is None:
        return 0.0, 0.0
    whole = first.dtype.kind == 1
    shape = first._s
    positions = count(shape) if whole else shape[0]
    spatial = list(shape[2:]) if not whole and len(shape) >= 3 else None
    sequence = shape[1] if whole and len(shape) > 1 or len(shape) == 3 else 1
    convolutional = any(isinstance(m, nn._ConvNd) for m in module.modules())
    if not whole and len(shape) == 3 and not convolutional:
        positions = shape[0] * shape[1]
    flops, kept, pixels = 0.0, 0.0, count(spatial) if spatial else 1
    for m in module.modules():
        if isinstance(m, nn._ConvNd):
            strides = m.stride if isinstance(m.stride, tuple) else (m.stride,)
            pixels = pixels * count(strides) if m.transposed else max(1, pixels / count(strides))
            flops += m.weight.numel() * pixels * shape[0]
            kept += m.out_channels * pixels * shape[0]
        elif isinstance(m, (nn._MaxPoolNd, nn._AvgPoolNd)):
            size = m.kernel_size if isinstance(m.kernel_size, tuple) else (m.kernel_size,) * (len(spatial or [0, 0]))
            pixels = max(1, pixels / count(size))
        elif isinstance(m, nn.Linear):
            flops += m.in_features * m.out_features * positions  # The weight itself may be packed by a quantizer.
            # The scores of a vocabulary are kept three times: as they are, as probabilities and as their gradient.
            kept += m.out_features * positions * (3 if m.out_features > 8192 else 1)
        elif isinstance(m, nn.RNNBase):
            flops += sum(p.numel() for p in m.parameters()) * positions * (1 if whole or len(shape) == 3 else sequence)
            kept += m.hidden_size * m.num_layers * 6 * positions
    if not flops:
        flops = sum(p.numel() for p in module.parameters() if len(p._s) > 1) * (positions / 4 if whole else positions)
    return 6.0 * flops, 5.2 * kept


def tensors_in(value, out):
    if isinstance(value, Tensor):
        out.append(value)
    elif isinstance(value, (list, tuple)):
        for v in value:
            tensors_in(v, out)
    elif isinstance(value, dict):
        for v in value.values():
            tensors_in(v, out)
    return out


def enter(module, args, kwargs):
    """Called when user code calls a model. Decides, from size alone, whether it is computed. True when it is not."""
    inputs = tensors_in(args, [])
    if kwargs:
        tensors_in(kwargs, inputs)
    signature = tuple([t._s for t in inputs]), G.grad
    known = module.__dict__.get('_mw')
    if known is None or known[0] != signature:
        known = signature, decide(module, inputs), on_the_card(module, inputs)
        object.__setattr__(module, '_mw', known)
    if known[2] and not known[1]:
        gpu, seconds = known[2]
        gpu.busy += seconds
    return known[1]


def on_the_card(module, inputs):
    """The GPU a small model lies on, and what one pass of it would take there: arithmetic, and a launch for every kernel."""
    first = next(module.parameters(), None)
    if first is None or first.device.type != 'cuda':
        return None
    training = G.grad and any(p._rg for p in module.parameters())
    gpu = _sim.on(first.device)
    layers = sum(1 for m in module.modules() if not m._modules)
    work = step_cost(module, inputs)[0] / gpu.flops + layers * 24 * gpu.op_seconds
    return gpu, work * (1 if training else 0.3)


def elements(p):
    """How many weights a parameter holds; quantizers pack several into one element."""
    state = p.__dict__.get('quant_state')
    return p.numel() if state is None else count(state.shape)


def decide(module, inputs):
    params = list(module.parameters())
    if not params or params[0].device.type == 'meta':
        return False
    total = sum(map(elements, params))
    training = G.grad and any(p._rg for p in params)
    flops, kept = step_cost(module, inputs)
    # Weights, and for those that are trained a gradient and two moments.
    memory = sum(p.numel() * p.dtype.np.itemsize for p in params)
    if training:
        memory += 12 * sum(p.numel() for p in params if p._rg) + kept
    seconds = flops / rate() * (1 if training else 0.35)
    room = min(REAL_BYTES, _sim.machine().get('page_bytes', REAL_BYTES))
    big = FORCE[0] if FORCE[0] is not None else memory > room or seconds > REAL_SECONDS
    was = any(p._abs for p in params)
    if not big:
        if was and any(p._lz is None and p._abs for p in params):
            return True
        for p in params:
            if p._abs:
                p._a, p._abs = p._lz.fill(), False
        if seconds > SLOW_SECONDS and '_told' not in module.__dict__:
            object.__setattr__(module, '_told', True)
            notice(f'One {"training step" if training else "forward pass"} of {type(module).__name__} is about '
                   f'{flops * (1 if training else 0.35) / 1e12:.2g} trillion operations. The browser really computes them, '
                   f'which takes about {spoken(seconds)}, longer than the GPU would. A smaller batch, context or model is faster.'
                   + smaller(module))
        return False
    LARGE[0] = type(module).__name__, total
    if not was:
        make_abstract(module)
        if FORCE[0] is None:
            place = 'in the browser of this phone, but not of a computer' if room < memory < REAL_BYTES else 'in a browser'
            notice(f'{type(module).__name__} ({total / 1e6:,.1f}M parameters) is too big to be computed {place}. Shapes, GPU memory '
                   'and step times are worked out; losses and outputs are not available.' + smaller(module))
    return True


def smaller(module):
    return NANO if type(module).__name__ == 'GPT' and os.path.exists('config/train_shakespeare_char.py') else ''


def spoken(seconds):
    return f'{seconds:.0f} s' if seconds < 90 else f'{seconds / 60:.0f} minutes'


def make_abstract(module):
    for p in module.parameters():
        if not p._abs:
            if '_a' in p.__dict__:
                if p._lz is None:
                    p._lz = Recipe('const', p._s, p.dtype)
                    p._lz.array = p._a
                del p._a
            p._abs = True
        p.grad = None


# -- torch.compile -------------------------------------------------------------------------------------------------------------------------------------
class CompiledFunctionBackward(Node):
    __slots__ = ()


class Program:
    """One traced call of an abstract model: replayed without running its Python again, as a compiled graph would."""
    SPEED = 0.74

    def __init__(self, gpu, trace, out):
        self.gpu = gpu
        self.seconds = self.time(trace)
        self.usable = True
        self.leaves, blocks, back = [], {}, []
        self.out = self.describe(out)
        seen, stack = set(), [t._fn for t in tensors_in(out, []) if t._fn is not None]
        while stack:
            node = stack.pop()
            if node in seen:
                continue
            seen.add(node)
            if hasattr(node, 'variable'):
                self.leaves.append(node.variable)
                continue
            if node.cost:
                back.append(node.cost[1:3])
            for block in node.sv or ():
                if isinstance(block, _sim.Block):
                    blocks[id(block)] = block.nbytes
            stack += [e[0] for e in node.edges if e is not None]
        self.back = self.time(back)
        self.memory = sum(blocks.values())

    def time(self, ops):
        gpu = self.gpu
        return self.SPEED * sum(max(f / gpu.flops, b / gpu.bandwidth) + gpu.op_seconds for f, b in ops)

    def describe(self, out):
        if isinstance(out, Tensor) and out._abs:
            return 'tensor', out._s, out.dtype, out.device
        if out is None or isinstance(out, (int, float, str, bool)):
            return 'plain', out
        if type(out) in (tuple, list):
            return type(out), [self.describe(o) for o in out]
        self.usable = False
        return None

    def run(self):
        self.gpu.spend(self.seconds)
        node = None
        if G.grad and self.leaves:
            node = CompiledFunctionBackward()
            node.edges, node.shp, node.abs = [edge(p) for p in self.leaves], None, True
            node.sv = (_sim.Block(self.gpu, self.memory),) if self.gpu.name != 'cpu' else ()
            node.cost = (Seconds(self.gpu), self.back, 0, 0)
        return self.build(self.out, node)

    def build(self, spec, node):
        kind = spec[0]
        if kind == 'plain':
            return spec[1]
        if kind != 'tensor':
            return kind(self.build(s, node) for s in spec[1])
        out = abstract(*spec[1:])
        out._fn = node
        return out


def compiled_call(owner, module, args, kwargs, call):
    """The forward of torch.compile'd modules."""
    if not enter(module, args, kwargs):
        return call()
    inputs = tensors_in((args, kwargs), [])
    device = next(module.parameters()).device
    key = tuple([(t._s, t.dtype.name) for t in inputs]), G.grad, module.training, G.autocast.get(device.type)
    programs = owner.programs
    known = programs.get(key)
    if known is not None and known.usable:
        return known.run()
    gpu = _sim.on(device)
    if known is None and gpu.name != 'cpu':
        layers = sum(1 for m in module.modules() if type(m).__name__ in ('Block', 'TransformerBlock', 'DecoderLayer')) or 4
        time.sleep(min(48.0, 6.0 + 1.6 * layers) if not programs else 2.5)
    TRACE[0] = trace = []
    try:
        out = call()
    finally:
        TRACE[0] = None
    if known is None:
        programs[key] = Program(gpu, trace, out)
    return out
