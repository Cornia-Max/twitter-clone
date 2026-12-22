"""torch.func on top of the ordinary engine: vmap loops, everything else differentiates."""
import torch
from .autograd import functional as _F


def functional_call(module, parameters_and_buffers, args=None, kwargs=None, *, tie_weights=True, strict=False):
    if isinstance(parameters_and_buffers, (list, tuple)):
        parameters_and_buffers = {k: v for d in parameters_and_buffers for k, v in d.items()}
    swapped = []
    try:
        for name, value in parameters_and_buffers.items():
            path, _, leaf = name.rpartition('.')
            owner = module.get_submodule(path)
            table = owner._parameters if leaf in owner._parameters else owner._buffers
            swapped.append((table, leaf, table[leaf]))
            table[leaf] = value
        args = () if args is None else args if isinstance(args, tuple) else (args,)
        return module(*args, **(kwargs or {}))
    finally:
        for table, leaf, value in reversed(swapped):
            table[leaf] = value


def _map(fn, value):
    if isinstance(value, dict):
        return {k: _map(fn, v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return type(value)(_map(fn, v) for v in value)
    return fn(value)


def _leaves(value):
    if isinstance(value, dict):
        return [x for v in value.values() for x in _leaves(v)]
    if isinstance(value, (list, tuple)):
        return [x for v in value for x in _leaves(v)]
    return [value]


def grad_and_value(func, argnums=0, has_aux=False):
    def run(*args, **kwargs):
        picked = (argnums,) if isinstance(argnums, int) else argnums
        args = list(args)
        with torch.enable_grad():
            for i in picked:
                args[i] = _map(lambda t: t.detach().requires_grad_() if not t.requires_grad else t.view_as(t), args[i])
            result = func(*args, **kwargs)
            value, aux = result if has_aux else (result, None)
            leaves = [t for i in picked for t in _leaves(args[i])]
            grads = iter(torch.autograd.grad(value, leaves, create_graph=True, allow_unused=True, materialize_grads=True))
            out = tuple(_map(lambda _: next(grads), args[i]) for i in picked)
        out = out[0] if isinstance(argnums, int) else out
        return (out, (value, aux)) if has_aux else (out, value)
    return run


def grad(func, argnums=0, has_aux=False):
    inner = grad_and_value(func, argnums, has_aux)

    def run(*args, **kwargs):
        out, value = inner(*args, **kwargs)
        return (out, value[1]) if has_aux else out
    return run


def vmap(func, in_dims=0, out_dims=0, randomness='error', chunk_size=None):
    def run(*args, **kwargs):
        dims = [in_dims] * len(args) if isinstance(in_dims, int) else list(in_dims)
        size = next(leaf._s[d] for a, d in zip(args, dims) if d is not None for leaf in _leaves(a))
        rows = [func(*[a if d is None else _map(lambda t, d=d: t.select(d, i), a) for a, d in zip(args, dims)], **kwargs)
                for i in range(size)]

        def join(parts):
            if isinstance(parts[0], dict):
                return {k: join([p[k] for p in parts]) for k in parts[0]}
            if isinstance(parts[0], (list, tuple)):
                return type(parts[0])(join([p[k] for p in parts]) for k in range(len(parts[0])))
            return torch.stack(parts, out_dims)
        return join(rows)
    return run


def jacrev(func, argnums=0, **_):
    def run(*args):
        def only(x):
            return func(*[x if i == argnums else a for i, a in enumerate(args)])
        return _F.jacobian(only, args[argnums], create_graph=True)
    return run


jacfwd = jacrev


def hessian(func, argnums=0):
    return jacrev(jacrev(func, argnums), argnums)


def vjp(func, *primals, has_aux=False):
    with torch.enable_grad():
        xs = [p.detach().requires_grad_() for p in primals]
        out = func(*xs)

    def back(v):
        return torch.autograd.grad(out, xs, v, retain_graph=True, allow_unused=True, materialize_grads=True)
    return out.detach(), back


def jvp(func, primals, tangents, **_):
    return _F.jvp(func, primals, tangents)


def stack_module_state(models):
    params = {k: torch.stack([dict(m.named_parameters())[k].detach() for m in models]).requires_grad_()
              for k, _ in models[0].named_parameters()}
    buffers = {k: torch.stack([dict(m.named_buffers())[k] for m in models]) for k, _ in models[0].named_buffers()}
    return params, buffers
