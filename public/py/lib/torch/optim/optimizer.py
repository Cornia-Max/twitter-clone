import functools
import math
from collections import OrderedDict, defaultdict
from copy import deepcopy
from itertools import chain

import numpy as np

import torch
from .. import _kern, _sim
from .._autograd import G
from .._tensor import Tensor, wrap, zeros_like


class _Required:
    def __repr__(self):
        return '<required parameter>'


required = _Required()


class Optimizer:
    def __init__(self, params, defaults):
        self.defaults = defaults
        if isinstance(params, Tensor):
            raise TypeError('params argument given to the optimizer should be an iterable of Tensors or dicts, but got '
                            + torch.typename(params))
        self.state = defaultdict(dict)
        self.param_groups = []
        self._optimizer_step_pre_hooks, self._optimizer_step_post_hooks = OrderedDict(), OrderedDict()
        groups = list(params)
        if not groups:
            raise ValueError('optimizer got an empty parameter list')
        if not isinstance(groups[0], dict):
            groups = [{'params': groups}]
        for group in groups:
            self.add_param_group(group)

    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)
        inner = cls.__dict__.get('step')
        if inner is None or getattr(inner, '_wrapped', False):
            return

        @functools.wraps(inner)
        def step(self, *args, **kwargs):
            for hook in self._optimizer_step_pre_hooks.values():
                hook(self, args, kwargs)
            result = inner(self, *args, **kwargs)
            for hook in self._optimizer_step_post_hooks.values():
                hook(self, args, kwargs)
            self._opt_called = True
            torch._sim.stepped()
            return result
        step._wrapped = True
        cls.step = step

    def add_param_group(self, param_group):
        if not isinstance(param_group, dict):
            raise TypeError(f'param_group must be a dict, but got {type(param_group)}')
        params = param_group['params']
        if isinstance(params, Tensor):
            params = [params]
        elif isinstance(params, set):
            raise TypeError('optimizer parameters need to be organized in ordered collections, but the ordering of tensors in '
                            'sets will change between runs. Please use a list instead.')
        params = [p[1] if isinstance(p, tuple) else p for p in params]
        param_group['params'] = params
        for p in params:
            if not isinstance(p, Tensor):
                raise TypeError('optimizer can only optimize Tensors, but one of the params is ' + torch.typename(p))
            if not p.is_leaf:
                raise ValueError("can't optimize a non-leaf Tensor")
        for name, default in self.defaults.items():
            if default is required and name not in param_group:
                raise ValueError(f"parameter group didn't specify a value of required optimization parameter {name}")
            param_group.setdefault(name, default)
        if len(params) != len({id(p) for p in params}):
            import warnings
            warnings.warn('optimizer contains a parameter group with duplicate parameters; in future, this will cause an '
                          'error; see github.com/pytorch/pytorch/issues/40967 for more information', stacklevel=3)
        known = {id(p) for group in self.param_groups for p in group['params']}
        if any(id(p) in known for p in params):
            raise ValueError('some parameters appear in more than one parameter group')
        self.param_groups.append(param_group)

    def zero_grad(self, set_to_none=True):
        for group in self.param_groups:
            for p in group['params']:
                if p.grad is not None:
                    if set_to_none:
                        p.grad = None
                    else:
                        p.grad = p.grad.detach().zero_()

    def step(self, closure=None):
        raise NotImplementedError

    def _begin(self, closure):
        if closure is None:
            return None
        before, G.grad = G.grad, True
        try:
            return closure()
        finally:
            G.grad = before

    def _each(self, moments):
        """
        Parameters with real gradients, one at a time. Abstract ones are updated together, in one pass over their memory;
        what they contain afterwards is unknown.
        """
        gpus = {}
        for group in self.param_groups:
            for p in group['params']:
                g = p.grad
                if g is None:
                    continue
                if p._abs or g._abs:
                    if p not in self.state and moments:
                        self.state[p] = self._abstract_state(p, moments)
                    state = self.state.get(p, {})
                    if 'step' in state:
                        state['step'] += 1
                    # No number that was there before may pass for the result of this step.
                    for t in (p, *(state[name] for name in state if name != 'step')):
                        if isinstance(t, Tensor):
                            if not t._abs:
                                t._forget()
                            t._abs, t._lz = True, None
                    gpu = _sim.on(p.device)
                    gpus[id(gpu)] = (gpu, gpus.get(id(gpu), (gpu, 0))[1] + p.nbytes)
                    continue
                yield group, p, g
        for gpu, nbytes in gpus.values():
            gpu.run(nbytes * 3, nbytes * (2 + 3 * moments), 12)

    def _abstract_state(self, p, moments):
        out = {'step': torch.tensor(0.0)}
        for name in ('exp_avg', 'exp_avg_sq')[:moments]:
            out[name] = zeros_like(p)
        return out

    # -- state ---------------------------------------------------------------------------------------------------------------
    def state_dict(self):
        ids, groups = {}, []
        for group in self.param_groups:
            packed = {k: v for k, v in group.items() if k != 'params'}
            for p in group['params']:
                ids.setdefault(id(p), len(ids))
            packed['params'] = [ids[id(p)] for p in group['params']]
            groups.append(packed)
        state = {(ids[id(k)] if isinstance(k, Tensor) else k): v for k, v in self.state.items()}
        return {'state': state, 'param_groups': groups}

    def load_state_dict(self, state_dict):
        groups, saved = self.param_groups, state_dict['param_groups']
        if len(groups) != len(saved):
            raise ValueError('loaded state dict has a different number of parameter groups')
        if any(len(g['params']) != len(s['params']) for g, s in zip(groups, saved)):
            raise ValueError("loaded state dict contains a parameter group that doesn't match the size of optimizer's group")
        by_id = dict(zip(chain.from_iterable(g['params'] for g in saved), chain.from_iterable(g['params'] for g in groups)))

        def move(value, p, key=None):
            if isinstance(value, Tensor):
                if key == 'step':
                    return value.clone()
                return value.to(dtype=p.dtype if p.is_floating_point() else None, device=p.device, copy=True)
            if isinstance(value, dict):
                return {k: move(v, p, k) for k, v in value.items()}
            return deepcopy(value)
        state = defaultdict(dict)
        for key, value in state_dict['state'].items():
            if key in by_id:
                state[by_id[key]] = move(value, by_id[key])
            else:
                state[key] = value
        self.state = state
        self.param_groups = [{**{k: deepcopy(v) for k, v in s.items() if k != 'params'}, 'params': g['params']}
                             for g, s in zip(groups, saved)]
        for group in self.param_groups:
            for name, default in self.defaults.items():
                group.setdefault(name, default)

    def register_step_pre_hook(self, hook):
        from ..nn.modules.module import RemovableHandle
        handle = RemovableHandle(self._optimizer_step_pre_hooks)
        self._optimizer_step_pre_hooks[handle.id] = hook
        return handle

    def register_step_post_hook(self, hook):
        from ..nn.modules.module import RemovableHandle
        handle = RemovableHandle(self._optimizer_step_post_hooks)
        self._optimizer_step_post_hooks[handle.id] = hook
        return handle

    def __repr__(self):
        text = type(self).__name__ + ' ('
        for i, group in enumerate(self.param_groups):
            text += f'\nParameter Group {i}\n'
            for key in sorted(group):
                if key != 'params':
                    text += f'    {key}: {group[key]}\n'
        return text + ')'


def check(ok, name, value):
    if not ok:
        raise ValueError(f'Invalid {name}: {value}')


def number(value):
    return float(value) if isinstance(value, Tensor) else value


def scalar(value):
    return wrap(np.asarray(value, np.float32))



class SGD(Optimizer):
    def __init__(self, params, lr=1e-3, momentum=0, dampening=0, weight_decay=0, nesterov=False, *, maximize=False,
                 foreach=None, differentiable=False, fused=None):
        check(number(lr) >= 0, 'learning rate', lr)
        check(momentum >= 0, 'momentum value', momentum)
        check(weight_decay >= 0, 'weight_decay value', weight_decay)
        if nesterov and (momentum <= 0 or dampening != 0):
            raise ValueError('Nesterov momentum requires a momentum and zero dampening')
        super().__init__(params, dict(lr=lr, momentum=momentum, dampening=dampening, weight_decay=weight_decay,
                                      nesterov=nesterov, maximize=maximize, foreach=foreach, differentiable=differentiable,
                                      fused=fused))

    def step(self, closure=None):
        loss = self._begin(closure)
        for group, p, g in self._each(1 if self.defaults['momentum'] else 0):
            a, d, momentum = p._a, g._a, group['momentum']
            if group['maximize']:
                d = -d
            if group['weight_decay']:
                d = d + a * group['weight_decay']
            if momentum:
                state = self.state[p]
                buffer = state.get('momentum_buffer')
                if buffer is None:
                    buffer = state['momentum_buffer'] = wrap(np.array(d), p.dtype, p.device)
                else:
                    b = buffer._a
                    b *= momentum
                    b += d * (1 - group['dampening'])
                d = d + buffer._a * momentum if group['nesterov'] else buffer._a
            a -= d * number(group['lr'])
        return loss

    def _abstract_state(self, p, moments):
        return {'momentum_buffer': zeros_like(p)}


class Adam(Optimizer):
    decoupled = False

    def __init__(self, params, lr=1e-3, betas=(0.9, 0.999), eps=1e-8, weight_decay=0, amsgrad=False, *, foreach=None,
                 maximize=False, capturable=False, differentiable=False, fused=None, decoupled_weight_decay=False):
        check(number(lr) >= 0, 'learning rate', lr)
        check(eps >= 0, 'epsilon value', eps)
        for i in (0, 1):
            check(0 <= number(betas[i]) < 1, f'beta parameter at index {i}', betas[i])
        check(weight_decay >= 0, 'weight_decay value', weight_decay)
        if fused and foreach:
            raise RuntimeError('`fused` and `foreach` cannot be `True` together.')
        super().__init__(params, dict(lr=lr, betas=betas, eps=eps, weight_decay=weight_decay, amsgrad=amsgrad,
                                      maximize=maximize, foreach=foreach, capturable=capturable,
                                      differentiable=differentiable, fused=fused,
                                      decoupled_weight_decay=self.decoupled or decoupled_weight_decay))

    def step(self, closure=None):
        loss = self._begin(closure)
        for group, p, g in self._each(2):
            state = self.state[p]
            if not state:
                state['step'] = scalar(0.0)
                state['exp_avg'], state['exp_avg_sq'] = zeros_like(p), zeros_like(p)
                if group['amsgrad']:
                    state['max_exp_avg_sq'] = zeros_like(p)
            t = float(state['step']._a) + 1
            state['step']._a = np.asarray(t, np.float32)
            b1, b2 = number(group['betas'][0]), number(group['betas'][1])
            lr, eps, decay = number(group['lr']), group['eps'], group['weight_decay']
            step, root = lr / (1 - b1 ** t), math.sqrt(1 - b2 ** t)
            separate = group['decoupled_weight_decay']
            keep, l2 = (1 - lr * decay, 0.0) if separate else (1.0, decay)
            a, d, m, v = p._a, g._a, state['exp_avg']._a, state['exp_avg_sq']._a
            if group['maximize']:
                d = -d
            if not group['amsgrad'] and _kern.adam(a, d, m, v, b1, b2, step, root, eps, keep, l2):
                continue
            if keep != 1:
                a *= keep
            if l2:
                d = d + a * l2
            m += (d - m) * (1 - b1)
            v *= b2
            v += d * d * (1 - b2)
            if group['amsgrad']:
                top = state['max_exp_avg_sq']._a
                np.maximum(top, v, out=top)
                v = top
            a -= step * m / (np.sqrt(v) / root + eps)
        return loss

    def _abstract_state(self, p, moments):
        return {'step': scalar(0.0), 'exp_avg': zeros_like(p), 'exp_avg_sq': zeros_like(p)}


class AdamW(Adam):
    decoupled = True

    def __init__(self, params, lr=1e-3, betas=(0.9, 0.999), eps=1e-8, weight_decay=1e-2, amsgrad=False, *, maximize=False,
                 foreach=None, capturable=False, differentiable=False, fused=None):
        super().__init__(params, lr, betas, eps, weight_decay, amsgrad, foreach=foreach, maximize=maximize,
                         capturable=capturable, differentiable=differentiable, fused=fused)


class _Generic(Optimizer):
    """Optimizers written as an update rule over arrays."""
    moments = 1

    def update(self, p, d, state, group, t):
        raise NotImplementedError

    def step(self, closure=None):
        loss = self._begin(closure)
        for group, p, g in self._each(self.moments):
            state = self.state[p]
            t = float(state['step']._a) + 1 if state else 1.0
            d = -g._a if group.get('maximize') else g._a
            if group.get('weight_decay') and not getattr(self, 'decoupled', False):
                d = d + p._a * group['weight_decay']
            state['step'] = scalar(t)
            self.update(p, d, state, group, t)
        return loss


def _slot(state, name, p, value=0.0):
    if name not in state:
        state[name] = wrap(np.full(p._s, value, p.dtype.np), p.dtype, p.device)
    return state[name]._a


class RMSprop(_Generic):
    def __init__(self, params, lr=1e-2, alpha=0.99, eps=1e-8, weight_decay=0, momentum=0, centered=False, capturable=False,
                 foreach=None, maximize=False, differentiable=False):
        check(number(lr) >= 0, 'learning rate', lr)
        super().__init__(params, dict(lr=lr, momentum=momentum, alpha=alpha, eps=eps, centered=centered,
                                      weight_decay=weight_decay, capturable=capturable, foreach=foreach, maximize=maximize,
                                      differentiable=differentiable))

    def update(self, p, d, state, group, t):
        v = _slot(state, 'square_avg', p)
        v *= group['alpha']
        v += d * d * (1 - group['alpha'])
        spread = v
        if group['centered']:
            m = _slot(state, 'grad_avg', p)
            m += (d - m) * (1 - group['alpha'])
            spread = v - m * m
        step = d / (np.sqrt(spread) + group['eps'])
        if group['momentum']:
            b = _slot(state, 'momentum_buffer', p)
            b *= group['momentum']
            b += step
            step = b
        p._a[...] -= step * number(group['lr'])


class Adagrad(_Generic):
    def __init__(self, params, lr=1e-2, lr_decay=0, weight_decay=0, initial_accumulator_value=0, eps=1e-10, foreach=None, *,
                 maximize=False, differentiable=False, fused=None):
        super().__init__(params, dict(lr=lr, lr_decay=lr_decay, eps=eps, weight_decay=weight_decay, foreach=foreach,
                                      initial_accumulator_value=initial_accumulator_value, maximize=maximize,
                                      differentiable=differentiable, fused=fused))

    def update(self, p, d, state, group, t):
        v = _slot(state, 'sum', p, group['initial_accumulator_value'])
        v += d * d
        p._a[...] -= d / (np.sqrt(v) + group['eps']) * (number(group['lr']) / (1 + (t - 1) * group['lr_decay']))


class Adadelta(_Generic):
    def __init__(self, params, lr=1.0, rho=0.9, eps=1e-6, weight_decay=0, foreach=None, *, capturable=False, maximize=False,
                 differentiable=False):
        super().__init__(params, dict(lr=lr, rho=rho, eps=eps, weight_decay=weight_decay, maximize=maximize,
                                      capturable=capturable, foreach=foreach, differentiable=differentiable))

    def update(self, p, d, state, group, t):
        rho, eps = group['rho'], group['eps']
        v, u = _slot(state, 'square_avg', p), _slot(state, 'acc_delta', p)
        v *= rho
        v += d * d * (1 - rho)
        step = np.sqrt(u + eps) / np.sqrt(v + eps) * d
        u *= rho
        u += step * step * (1 - rho)
        p._a[...] -= step * number(group['lr'])


class Adamax(_Generic):
    moments = 2

    def __init__(self, params, lr=2e-3, betas=(0.9, 0.999), eps=1e-8, weight_decay=0, foreach=None, *, maximize=False,
                 differentiable=False, capturable=False):
        super().__init__(params, dict(lr=lr, betas=betas, eps=eps, weight_decay=weight_decay, foreach=foreach,
                                      maximize=maximize, differentiable=differentiable, capturable=capturable))

    def update(self, p, d, state, group, t):
        (b1, b2), eps = group['betas'], group['eps']
        m, u = _slot(state, 'exp_avg', p), _slot(state, 'exp_inf', p)
        m += (d - m) * (1 - b1)
        np.maximum(u * b2, np.abs(d) + eps, out=u)
        p._a[...] -= m / u * (number(group['lr']) / (1 - b1 ** t))


class NAdam(_Generic):
    moments = 2

    def __init__(self, params, lr=2e-3, betas=(0.9, 0.999), eps=1e-8, weight_decay=0, momentum_decay=4e-3,
                 decoupled_weight_decay=False, *, foreach=None, maximize=False, capturable=False, differentiable=False):
        super().__init__(params, dict(lr=lr, betas=betas, eps=eps, weight_decay=weight_decay, momentum_decay=momentum_decay,
                                      decoupled_weight_decay=decoupled_weight_decay, maximize=maximize, foreach=foreach,
                                      capturable=capturable, differentiable=differentiable))

    def update(self, p, d, state, group, t):
        (b1, b2), eps, lr = group['betas'], group['eps'], number(group['lr'])
        now = b1 * (1 - 0.5 * 0.96 ** (t * group['momentum_decay']))
        after = b1 * (1 - 0.5 * 0.96 ** ((t + 1) * group['momentum_decay']))
        product = float(state['mu_product']._a) * now if 'mu_product' in state else now
        state['mu_product'] = scalar(product)
        m, v = _slot(state, 'exp_avg', p), _slot(state, 'exp_avg_sq', p)
        m += (d - m) * (1 - b1)
        v *= b2
        v += d * d * (1 - b2)
        root = np.sqrt(v / (1 - b2 ** t)) + eps
        p._a[...] -= d / root * (lr * (1 - now) / (1 - product)) + m / root * (lr * after / (1 - product * after))


class RAdam(_Generic):
    moments = 2

    def __init__(self, params, lr=1e-3, betas=(0.9, 0.999), eps=1e-8, weight_decay=0, decoupled_weight_decay=False, *,
                 foreach=None, maximize=False, capturable=False, differentiable=False):
        super().__init__(params, dict(lr=lr, betas=betas, eps=eps, weight_decay=weight_decay, maximize=maximize,
                                      foreach=foreach, capturable=capturable, differentiable=differentiable,
                                      decoupled_weight_decay=decoupled_weight_decay))

    def update(self, p, d, state, group, t):
        (b1, b2), lr = group['betas'], number(group['lr'])
        m, v = _slot(state, 'exp_avg', p), _slot(state, 'exp_avg_sq', p)
        m += (d - m) * (1 - b1)
        v *= b2
        v += d * d * (1 - b2)
        unbiased = m / (1 - b1 ** t)
        limit = 2 / (1 - b2) - 1
        rho = limit - 2 * t * b2 ** t / (1 - b2 ** t)
        if rho > 5:
            rect = math.sqrt((rho - 4) * (rho - 2) * limit / ((limit - 4) * (limit - 2) * rho))
            unbiased = unbiased * rect * (math.sqrt(1 - b2 ** t) / (np.sqrt(v) + group['eps']))
        p._a[...] -= unbiased * lr


class Muon(_Generic):
    """Momentum orthogonalised by Newton-Schulz iteration, for weight matrices."""
    decoupled = True

    def __init__(self, params, lr=1e-3, weight_decay=0.1, momentum=0.95, nesterov=True, ns_coefficients=(3.4445, -4.775, 2.0315),
                 eps=1e-7, ns_steps=5, *, adjust_lr_fn=None):
        super().__init__(params, dict(lr=lr, weight_decay=weight_decay, momentum=momentum, nesterov=nesterov,
                                      ns_coefficients=ns_coefficients, eps=eps, ns_steps=ns_steps, adjust_lr_fn=adjust_lr_fn))
        for group in self.param_groups:
            for p in group['params']:
                if p.dim() != 2:
                    raise ValueError(f'Muon only supports 2D parameters whereas we found a parameter with size: {p.size()}')

    def update(self, p, d, state, group, t):
        lr, b = number(group['lr']), _slot(state, 'momentum_buffer', p)
        b += (d - b) * (1 - group['momentum'])
        x = d + (b - d) * group['momentum'] if group['nesterov'] else b
        tall = x.shape[0] > x.shape[1]
        x = x.T if tall else x
        x = x / max(float(np.linalg.norm(x)), group['eps'])
        c0, c1, c2 = group['ns_coefficients']
        for _ in range(group['ns_steps']):
            gram = x @ x.T
            x = c0 * x + (c1 * gram + c2 * gram @ gram) @ x
        x = x.T if tall else x
        rows, cols = p._s
        scale = 0.2 * math.sqrt(max(rows, cols)) if group['adjust_lr_fn'] == 'match_rms_adamw' else math.sqrt(
            max(1.0, rows / cols))
        p._a[...] *= 1 - lr * group['weight_decay']
        p._a[...] -= x.astype(p.dtype.np) * (lr * scale)


class LBFGS(Optimizer):
    def __init__(self, params, lr=1, max_iter=20, max_eval=None, tolerance_grad=1e-7, tolerance_change=1e-9, history_size=100,
                 line_search_fn=None):
        super().__init__(params, dict(lr=lr, max_iter=max_iter, max_eval=max_eval or max_iter * 5 // 4,
                                      tolerance_grad=tolerance_grad, tolerance_change=tolerance_change,
                                      history_size=history_size, line_search_fn=line_search_fn))
        self._params = self.param_groups[0]['params']
        self._memory = ([], [], None, None)

    def _flat(self):
        return np.concatenate([(np.zeros(p._s, p.dtype.np) if p.grad is None else p.grad._a).ravel() for p in self._params])

    def _move(self, step):
        at = 0
        for p in self._params:
            n = p.numel()
            p._a[...] += step[at:at + n].reshape(p._s)
            at += n

    def step(self, closure):
        group = self.param_groups[0]
        first = self._begin(closure)
        loss, g = float(first), self._flat()
        s_list, y_list, last_g, last_step = self._memory
        for i in range(group['max_iter']):
            if np.abs(g).max() <= group['tolerance_grad']:
                break
            if last_g is not None:
                y = g - last_g
                if y @ last_step > 1e-10:
                    s_list.append(last_step)
                    y_list.append(y)
                    del s_list[:-group['history_size']], y_list[:-group['history_size']]
            q, alphas = -g, []
            for s, y in zip(reversed(s_list), reversed(y_list)):
                alpha = (s @ q) / (y @ s)
                q = q - alpha * y
                alphas.append(alpha)
            if s_list:
                q = q * ((s_list[-1] @ y_list[-1]) / (y_list[-1] @ y_list[-1]))
            for s, y, alpha in zip(s_list, y_list, reversed(alphas)):
                q = q + s * (alpha - (y @ q) / (y @ s))
            slope = float(g @ q)
            size = group['lr'] * (min(1.0, 1.0 / float(np.abs(g).sum())) if last_g is None else 1.0)
            last_g = g
            if group['line_search_fn'] is not None:
                for _ in range(20):
                    self._move(q * size)
                    new = float(self._begin(closure))
                    if new <= loss + 1e-4 * size * slope:
                        break
                    self._move(-q * size)
                    size *= 0.5
            else:
                self._move(q * size)
                new = float(self._begin(closure))
            last_step, g = q * size, self._flat()
            change, loss = abs(new - loss), new
            if change < group['tolerance_change'] or np.abs(last_step).max() <= group['tolerance_change']:
                break
        self._memory = (s_list, y_list, last_g, last_step)
        return first
