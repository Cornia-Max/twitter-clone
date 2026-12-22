import torch


def _tuple(x):
    return (x,) if isinstance(x, torch.Tensor) else tuple(x)


def _fresh(inputs, create):
    return tuple(x if create and x.requires_grad else x.detach().requires_grad_() for x in _tuple(inputs))


def _rows(y, xs, create):
    rows = []
    flat = y.reshape(-1)
    for i in range(flat.numel()):
        rows.append(torch.autograd.grad(flat[i], xs, retain_graph=True, create_graph=create, allow_unused=True,
                                        materialize_grads=True))
    return [torch.stack([r[j] for r in rows]).reshape(*y._s, *x._s) for j, x in enumerate(xs)]


def jacobian(func, inputs, create_graph=False, strict=False, vectorize=False, strategy='reverse-mode'):
    with torch.enable_grad():
        xs = _fresh(inputs, create_graph)
        ys = func(*xs)
        out = tuple(tuple(_rows(y, xs, create_graph)) for y in _tuple(ys))
    if isinstance(inputs, torch.Tensor):
        out = tuple(row[0] for row in out)
    return out[0] if isinstance(ys, torch.Tensor) else out


def hessian(func, inputs, create_graph=False, strict=False, vectorize=False, outer_jacobian_strategy='reverse-mode'):
    def first(*xs):
        return torch.autograd.grad(func(*xs), xs, create_graph=True, allow_unused=True, materialize_grads=True)
    single = isinstance(inputs, torch.Tensor)
    out = jacobian(lambda *xs: first(*xs)[0] if single else first(*xs), inputs, create_graph)
    return out


def vjp(func, inputs, v=None, create_graph=False, strict=False):
    with torch.enable_grad():
        xs = _fresh(inputs, create_graph)
        y = func(*xs)
        grads = torch.autograd.grad(y, xs, v, create_graph=create_graph, allow_unused=True, materialize_grads=True)
    return y.detach() if not create_graph else y, grads[0] if isinstance(inputs, torch.Tensor) else grads


def jvp(func, inputs, v=None, create_graph=False, strict=False):
    with torch.enable_grad():
        xs = _fresh(inputs, create_graph)
        y = func(*xs)
        u = torch.zeros_like(y).requires_grad_()
        back = torch.autograd.grad(y, xs, u, create_graph=True, allow_unused=True, materialize_grads=True)
        vs = _tuple(v) if v is not None else tuple(torch.ones_like(x) for x in xs)
        out, = torch.autograd.grad(back, u, vs, create_graph=create_graph)
    return y.detach() if not create_graph else y, out


def hvp(func, inputs, v=None, create_graph=False, strict=False):
    with torch.enable_grad():
        xs = _fresh(inputs, create_graph)
        y = func(*xs)
        first = torch.autograd.grad(y, xs, create_graph=True)
        out = torch.autograd.grad(first, xs, v if v is None else _tuple(v), create_graph=create_graph, allow_unused=True,
                                  materialize_grads=True)
    return y.detach(), out[0] if isinstance(inputs, torch.Tensor) else out


vhp = hvp
