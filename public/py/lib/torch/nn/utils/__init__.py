import functools
import math

import numpy as np

import torch
from . import rnn  # noqa: F401
from ... import _abstract as AB
from ..._tensor import Tensor, wrap


def _list(parameters):
    return [parameters] if isinstance(parameters, Tensor) else list(parameters)


def get_total_norm(tensors, norm_type=2.0, error_if_nonfinite=False, foreach=None):
    tensors = [t for t in _list(tensors) if t is not None]
    if not tensors:
        return torch.tensor(0.0)
    first = tensors[0]
    if any(t._abs for t in tensors):
        return AB.op(None, (), (), first.dtype, dev=first.device)
    if norm_type == math.inf:
        value = max(float(np.abs(t._a).max()) for t in tensors)
    elif norm_type == 2:
        value = math.sqrt(sum(float(np.dot(a, a)) for a in (t._a.reshape(-1) for t in tensors)))
    else:
        value = sum(float((np.abs(t._a) ** norm_type).sum()) for t in tensors) ** (1 / norm_type)
    if error_if_nonfinite and not math.isfinite(value):
        raise RuntimeError(f'The total norm of order {norm_type} for gradients from `parameters` is non-finite, so it cannot be '
                           'clipped. To disable this error and scale the gradients by the non-finite norm anyway, set '
                           '`error_if_nonfinite=False`')
    return wrap(np.asarray(value, first.dtype.np), first.dtype, first.device)


def clip_grads_with_norm_(parameters, max_norm, total_norm, foreach=None):
    if total_norm._abs:
        return
    scale = float(max_norm) / (float(total_norm._a) + 1e-6)
    if scale < 1:
        for p in _list(parameters):
            if p.grad is not None and not p.grad._abs:
                p.grad._a[...] *= p.grad.dtype.np.type(scale)


def clip_grad_norm_(parameters, max_norm, norm_type=2.0, error_if_nonfinite=False, foreach=None):
    parameters = _list(parameters)
    norm = get_total_norm([p.grad for p in parameters if p.grad is not None], float(norm_type), error_if_nonfinite)
    clip_grads_with_norm_(parameters, max_norm, norm)
    return norm


def clip_grad_value_(parameters, clip_value, foreach=None):
    for p in _list(parameters):
        if p.grad is not None and not p.grad._abs:
            np.clip(p.grad._a, -clip_value, clip_value, out=p.grad._a)


def parameters_to_vector(parameters):
    return torch.cat([p.view(-1) for p in parameters])


def vector_to_parameters(vec, parameters):
    at = 0
    for p in parameters:
        n = p.numel()
        p.data = vec[at:at + n].view_as(p).data
        at += n


def skip_init(module_cls, *args, **kwargs):
    kwargs.pop('device', None)
    return module_cls(*args, **kwargs)


def weight_norm(module, name='weight', dim=0):
    from ..parameter import Parameter
    weight = getattr(module, name)
    dims = [d for d in range(weight.dim()) if d != dim]
    del module._parameters[name]
    module.register_parameter(name + '_g', Parameter(weight.detach().norm(2, dims, keepdim=True)))
    module.register_parameter(name + '_v', Parameter(weight.detach().clone()))

    def compute(mod, inputs):
        g, v = getattr(mod, name + '_g'), getattr(mod, name + '_v')
        object.__setattr__(mod, name, v * (g / v.norm(2, dims, keepdim=True)))
    compute(module, None)
    module.register_forward_pre_hook(compute)
    return module


def spectral_norm(module, name='weight', n_power_iterations=1, eps=1e-12, dim=0):
    from ..parameter import Parameter
    weight = getattr(module, name)
    del module._parameters[name]
    module.register_parameter(name + '_orig', Parameter(weight.detach()))
    normalize = functools.partial(torch.nn.functional.normalize, dim=0, eps=eps)
    module.register_buffer(name + '_u', normalize(torch.randn(weight._s[dim])))

    def compute(mod, inputs):
        w = getattr(mod, name + '_orig')
        flat = w.movedim(dim, 0).reshape(w._s[dim], -1)
        u = getattr(mod, name + '_u')
        with torch.no_grad():
            for _ in range(n_power_iterations):
                v = normalize(flat.t() @ u)
                u.copy_(normalize(flat @ v))
        object.__setattr__(mod, name, w / torch.dot(u.clone(), flat @ v))
    compute(module, None)
    module.register_forward_pre_hook(compute)
    return module


def remove_weight_norm(module, name='weight'):
    from ..parameter import Parameter
    value = module.__dict__.pop(name)
    for tail in ('_g', '_v'):
        del module._parameters[name + tail]
    module._forward_pre_hooks.clear()
    module.register_parameter(name, Parameter(value.detach()))
    return module


from . import parametrizations, parametrize, prune  # noqa: E402,F401
