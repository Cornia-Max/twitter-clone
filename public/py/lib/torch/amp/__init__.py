import functools
import warnings

import numpy as np

from .. import _sim
from .._autograd import G
from .._dtypes import as_dtype, bfloat16, float16
from .._tensor import Tensor

_defaults = {'cuda': float16, 'cpu': bfloat16}


class autocast:
    def __init__(self, device_type, dtype=None, enabled=True, cache_enabled=None):
        if not isinstance(device_type, str):
            raise ValueError(f'Expected `device_type` of type `str`, got: `{type(device_type)}`')
        if device_type not in ('cuda', 'cpu', 'mps', 'xpu'):
            raise RuntimeError(f"User specified an unsupported autocast device_type '{device_type}'")
        self.device, self.fast_dtype = device_type, as_dtype(dtype) or _defaults.get(device_type, float16)
        if enabled and device_type == 'cuda' and not _sim.visible_gpus():
            warnings.warn("User provided device_type of 'cuda', but CUDA is not available. Disabling", stacklevel=2)
            enabled = False
        if enabled and not self.fast_dtype.half:
            warnings.warn(f'In {device_type.upper()} autocast, but the target dtype is not supported. Disabling autocast.\n '
                          f'{device_type.upper()} Autocast only supports dtypes of torch.bfloat16, torch.float16 currently.',
                          stacklevel=2)
            enabled = False
        self.enabled, self._stack = enabled, []

    def __enter__(self):
        self._stack.append(G.autocast)
        table = {k: v for k, v in G.autocast.items() if k != self.device}
        if self.enabled:
            table[self.device] = self.fast_dtype
        G.autocast = table
        return self

    def __exit__(self, *exc):
        G.autocast = self._stack.pop()
        return False

    def __call__(self, fn):
        @functools.wraps(fn)
        def run(*args, **kwargs):
            with self:
                return fn(*args, **kwargs)
        return run


def is_autocast_available(device_type):
    return device_type in ('cuda', 'cpu')


def custom_fwd(fwd=None, **_):
    return fwd or (lambda f: f)


custom_bwd = custom_fwd


class GradScaler:
    def __init__(self, device='cuda', init_scale=2.0 ** 16, growth_factor=2.0, backoff_factor=0.5, growth_interval=2000,
                 enabled=True):
        self._device, self._enabled = device, enabled
        if enabled and device == 'cuda' and not _sim.visible_gpus():
            warnings.warn('torch.cuda.amp.GradScaler is enabled, but CUDA is not available.  Disabling.', stacklevel=2)
            self._enabled = False
        self._scale, self._growth, self._backoff, self._interval = float(init_scale), growth_factor, backoff_factor, \
            growth_interval
        self._good, self._bad_step, self._unscaled = 0, False, set()

    def scale(self, outputs):
        if not self._enabled:
            return outputs
        if isinstance(outputs, Tensor):
            return outputs * self._scale
        return type(outputs)(self.scale(o) for o in outputs)

    def unscale_(self, optimizer):
        if not self._enabled:
            return
        if id(optimizer) in self._unscaled:
            raise RuntimeError('unscale_() has already been called on this optimizer since the last update().')
        self._unscaled.add(id(optimizer))
        bad = False
        for group in optimizer.param_groups:
            for p in group['params']:
                if p.grad is not None and not p.grad._abs:
                    p.grad._a *= p.grad.dtype.np.type(1 / self._scale)
                    bad = bad or not np.isfinite(p.grad._a).all()
        self._bad_step = self._bad_step or bad

    def step(self, optimizer, *args, **kwargs):
        if not self._enabled:
            return optimizer.step(*args, **kwargs)
        if id(optimizer) not in self._unscaled:
            self.unscale_(optimizer)
        return None if self._bad_step else optimizer.step(*args, **kwargs)

    def update(self, new_scale=None):
        if not self._enabled:
            return
        if new_scale is not None:
            self._scale = float(new_scale)
        elif self._bad_step:
            self._scale *= self._backoff
            self._good = 0
        else:
            self._good += 1
            if self._good == self._interval:
                self._scale *= self._growth
                self._good = 0
        self._bad_step = False
        self._unscaled.clear()

    def get_scale(self):
        return self._scale if self._enabled else 1.0

    def is_enabled(self):
        return self._enabled

    def get_growth_factor(self):
        return self._growth

    def get_backoff_factor(self):
        return self._backoff

    def get_growth_interval(self):
        return self._interval

    def state_dict(self):
        return {'scale': self._scale, 'growth_factor': self._growth, 'backoff_factor': self._backoff,
                'growth_interval': self._interval, '_growth_tracker': self._good} if self._enabled else {}

    def load_state_dict(self, state_dict):
        if not self._enabled:
            return
        if not state_dict:
            raise RuntimeError('The source state dict is empty, possibly because it was saved from a disabled instance of '
                               'GradScaler.')
        self._scale, self._growth = state_dict['scale'], state_dict['growth_factor']
        self._backoff, self._interval = state_dict['backoff_factor'], state_dict['growth_interval']
        self._good = state_dict['_growth_tracker']
