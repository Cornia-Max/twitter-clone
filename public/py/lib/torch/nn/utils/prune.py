"""Pruning by masks: weight = weight_orig * weight_mask, recomputed before every forward."""
import torch

from ..parameter import Parameter


def _apply(module, name, mask):
    if name + '_mask' in module._buffers:
        mask = mask * getattr(module, name + '_mask')
    else:
        weight = module._parameters.pop(name)
        module.register_parameter(name + '_orig', Parameter(weight.detach()))
        module.register_buffer(name + '_mask', torch.ones_like(weight))

        def compute(mod, inputs):
            object.__setattr__(mod, name, getattr(mod, name + '_orig') * getattr(mod, name + '_mask'))
        module.__dict__.setdefault('_pruning', {})[name] = module.register_forward_pre_hook(compute), compute
    setattr(module, name + '_mask', mask)
    module._pruning[name][1](module, None)
    return module


def _amount(amount, n):
    if isinstance(amount, float) and not 0 <= amount <= 1:
        raise ValueError(f'amount={amount} should either be a float in the range [0, 1] or a non-negative integer')
    return round(amount * n) if isinstance(amount, float) else min(int(amount), n)


def _lowest(scores, kept, k):
    mask = kept.detach().clone().reshape(-1)
    if k:
        mask[scores.masked_fill(mask == 0, float('inf')).topk(k, largest=False)[1]] = 0
    return mask


def _state(module, name):
    mask = module._buffers.get(name + '_mask')
    weight = getattr(module, name).detach()
    return weight, torch.ones_like(weight) if mask is None else mask


def l1_unstructured(module, name, amount, importance_scores=None):
    weight, kept = _state(module, name)
    scores = (weight if importance_scores is None else importance_scores).abs().reshape(-1)
    return _apply(module, name, _lowest(scores, kept, _amount(amount, int(kept.sum()))).view(weight.shape))


def random_unstructured(module, name, amount):
    weight, kept = _state(module, name)
    return _apply(module, name, _lowest(torch.rand(weight.numel()), kept, _amount(amount, int(kept.sum()))).view(weight.shape))


def ln_structured(module, name, amount, n, dim, importance_scores=None):
    weight, kept = _state(module, name)
    source = weight if importance_scores is None else importance_scores
    norms = source.norm(n, [d for d in range(weight.dim()) if d != dim % weight.dim()])
    mask = kept.clone().movedim(dim, 0)
    mask[norms.topk(_amount(amount, len(norms)), largest=False)[1]] = 0
    return _apply(module, name, mask.movedim(0, dim))


def global_unstructured(parameters, pruning_method=None, importance_scores=None, **kwargs):
    amount = kwargs['amount']
    states = [_state(module, name) for module, name in parameters]
    scores = torch.cat([w.abs().reshape(-1) for w, _ in states])
    kept = torch.cat([m.reshape(-1) for _, m in states])
    mask, at = _lowest(scores, kept, _amount(amount, int(kept.sum()))), 0
    for (module, name), (weight, _) in zip(parameters, states):
        _apply(module, name, mask[at:at + weight.numel()].view(weight.shape))
        at += weight.numel()


class L1Unstructured:
    pass


def custom_from_mask(module, name, mask):
    return _apply(module, name, mask.to(getattr(module, name).dtype))


def remove(module, name):
    if name + '_mask' not in module._buffers:
        raise ValueError(f"Parameter '{name}' of module {module} has to be pruned before pruning can be removed")
    value = getattr(module, name + '_orig').detach() * module._buffers.pop(name + '_mask')
    module._pruning.pop(name)[0].remove()
    del module._parameters[name + '_orig']
    module.__dict__.pop(name, None)
    module.register_parameter(name, Parameter(value))
    return module


def is_pruned(module):
    return any(m.__dict__.get('_pruning') for m in module.modules())
