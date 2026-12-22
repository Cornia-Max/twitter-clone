import numpy as np

import torch
from .._tensor import Tensor, wrap


class GradcheckError(RuntimeError):
    pass


def _tuple(x):
    return tuple(x) if isinstance(x, (tuple, list)) else (x,)


def gradcheck(func, inputs, *, eps=1e-6, atol=1e-5, rtol=1e-3, raise_exception=True, nondet_tol=0.0, check_undefined_grad=True,
              check_grad_dtypes=False, fast_mode=False, **_):
    """Compares analytical gradients with central differences, element by element."""
    inputs = _tuple(inputs)
    outs = [o for o in _tuple(func(*inputs)) if isinstance(o, Tensor) and o.requires_grad]
    for i, x in enumerate(inputs):
        if not isinstance(x, Tensor) or not x.requires_grad:
            continue
        if x.dtype is not torch.float64:
            import warnings
            warnings.warn(f'Input #{i} requires gradient and is not a double precision floating point or complex. This check '
                          'will likely fail if all the inputs are not of double precision floating point or complex. ',
                          stacklevel=2)
        numeric = [np.zeros((x.numel(), o.numel())) for o in outs]
        data = x._a
        for k, at in enumerate(np.ndindex(data.shape)):
            keep = data[at]
            with torch.no_grad():
                data[at] = keep + eps
                high = [np.array(o._a, np.float64) for o in _tuple(func(*inputs)) if o.dtype.kind >= 2]
                data[at] = keep - eps
                low = [np.array(o._a, np.float64) for o in _tuple(func(*inputs)) if o.dtype.kind >= 2]
            data[at] = keep
            for j, _o in enumerate(outs):
                numeric[j][k] = ((high[j] - low[j]) / (2 * eps)).ravel()
        for j, o in enumerate(outs):
            analytic = np.zeros_like(numeric[j])
            for m in range(o.numel()):
                seed = np.zeros(o.numel(), o.dtype.np)
                seed[m] = 1
                g, = torch.autograd.grad(o, x, wrap(seed.reshape(o._s), o.dtype), retain_graph=True, allow_unused=True)
                if g is not None:
                    analytic[:, m] = g.detach()._a.ravel()
            if not np.allclose(analytic, numeric[j], rtol, atol):
                if not raise_exception:
                    return False
                raise GradcheckError(f'Jacobian mismatch for output {j} with respect to input {i},\n'
                                     f'numerical:{torch.from_numpy(numeric[j])}\nanalytical:{torch.from_numpy(analytic)}\n')
    return True


def gradgradcheck(func, inputs, grad_outputs=None, **kwargs):
    inputs = _tuple(inputs)
    outs = [o for o in _tuple(func(*inputs)) if o.requires_grad]
    if grad_outputs is None:
        grad_outputs = [torch.randn(o._s, dtype=o.dtype).requires_grad_() for o in outs]
    grad_outputs = _tuple(grad_outputs)
    n = len(grad_outputs)

    def first(*args):
        xs, gs = args[:-n], args[-n:]
        ys = [o for o in _tuple(func(*xs)) if o.requires_grad]
        wanted = [x for x in xs if isinstance(x, Tensor) and x.requires_grad]
        return torch.autograd.grad(ys, wanted, gs, create_graph=True, allow_unused=True, materialize_grads=True)
    return gradcheck(first, (*inputs, *grad_outputs), **{k: v for k, v in kwargs.items() if k != 'gen_non_contig_grad_outputs'})
