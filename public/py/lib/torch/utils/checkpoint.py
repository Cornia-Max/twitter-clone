"""Gradient checkpointing: forget activations in the forward pass, compute them again in the backward pass."""
import torch
from .._abstract import tensors_in
from .._autograd import G, edge, node_class
from .._tensor import Tensor, alias


def _bw(node, g, run, inputs, args, kwargs, rng):
    state = torch.get_rng_state()
    torch.set_rng_state(rng)
    fresh = []

    def renew(value):
        if isinstance(value, Tensor):
            new = alias(value)
            new._rg = value.requires_grad
            fresh.append(new)
            return new
        return value
    before, G.grad = G.grad, True
    try:
        out = run(*[renew(a) for a in args], **{k: renew(v) for k, v in kwargs.items()})
        outs = [t for t in tensors_in(out, []) if t.requires_grad]
        leaves = [t for t in fresh if t._rg]
        grads = [g] if node.nout == 1 else g
        from .._tensor import wrap
        given = [wrap(v, t.dtype, t.device) if not isinstance(v, Tensor) else v for v, t in zip(grads, outs)]
        # Parameters used inside accumulate here; the inputs' share goes back to the outer graph.
        hooks = {}
        for i, leaf in enumerate(leaves):
            leaf.register_hook(lambda value, i=i: hooks.__setitem__(i, value))
        torch.autograd.backward(outs, given)
    finally:
        G.grad = before
        torch.set_rng_state(state)
    result, at = [], 0
    for t in inputs:
        if t.requires_grad:
            value = hooks.get(at)
            result.append(None if value is None else value._a)
            at += 1
        else:
            result.append(None)
    return tuple(result)


CheckpointFunctionBackward = node_class('CheckpointFunctionBackward', _bw)


def checkpoint(function, *args, use_reentrant=None, context_fn=None, determinism_check='default', debug=False,
               preserve_rng_state=True, early_stop=True, **kwargs):
    if not G.grad:
        return function(*args, **kwargs)
    inputs = [*tensors_in(args, []), *tensors_in(kwargs, [])]
    if any(t._abs for t in inputs):
        return _abstract_checkpoint(function, args, kwargs, inputs)
    rng = torch.get_rng_state()
    before, G.grad = G.grad, False
    try:
        out = function(*args, **kwargs)
    finally:
        G.grad = before
    outs = tensors_in(out, [])
    node = CheckpointFunctionBackward()
    node.edges, node.shp = [edge(t) for t in inputs], [t._s for t in inputs]
    node.sv = (function, inputs, args, kwargs, rng)
    node.nout = len(outs)
    node.meta = {'outs': [(o._s, o.dtype, o.device) for o in outs]}
    for i, o in enumerate(outs):
        o._fn, o._oi = node, i
    return out


def _abstract_checkpoint(function, args, kwargs, inputs):
    """Releases what the block saved and doubles its forward work in the backward pass."""
    from .. import _abstract
    outer, _abstract.TRACE[0] = _abstract.TRACE[0], []
    try:
        out = function(*args, **kwargs)
        work = [t for t in _abstract.TRACE[0] if t[0] != 'loss']
    finally:
        inner, _abstract.TRACE[0] = _abstract.TRACE[0], outer
        if outer is not None:
            outer.extend(inner)
    stop = {t._fn for t in inputs if t._fn is not None}
    stack, seen = [t._fn for t in tensors_in(out, []) if t._fn is not None], set()
    first = True
    while stack:
        node = stack.pop()
        if node in seen or node in stop or not getattr(node, 'cost', None):
            continue
        seen.add(node)
        node.sv = ()
        if first:
            gpu, flops, nbytes, ops = node.cost
            node.cost = (gpu, flops + sum(w[0] for w in work), nbytes + sum(w[1] for w in work), ops + len(work))
            first = False
        stack += [e[0] for e in node.edges if e is not None]
    return out


def checkpoint_sequential(functions, segments, input, use_reentrant=None, **kwargs):
    layers = list(functions.children()) if isinstance(functions, torch.nn.Module) else list(functions)
    size = max(1, len(layers) // segments)
    for start in range(0, len(layers), size):
        part = layers[start:start + size]

        def run(x, part=part):
            for layer in part:
                x = layer(x)
            return x
        input = checkpoint(run, input, use_reentrant=use_reentrant)
    return input


def get_device_states(*args):
    """The random state of every GPU the inputs are on."""
    found = sorted({t.device.index or 0 for t in tensors_in(args, []) if t.device.type == 'cuda'})
    return found, [torch.cuda.get_rng_state(i) for i in found]


def set_device_states(devices, states, *, device_type=None):
    for device, state in zip(devices, states):
        torch.cuda.set_rng_state(state, device)
