import math
import warnings
from bisect import bisect_right
from collections import Counter

from .._tensor import Tensor


class LRScheduler:
    def __init__(self, optimizer, last_epoch=-1):
        from .optimizer import Optimizer
        if not isinstance(optimizer, Optimizer):
            raise TypeError(f'{type(optimizer).__name__} is not an Optimizer')
        self.optimizer = optimizer
        for group in optimizer.param_groups:
            if last_epoch == -1:
                lr = group['lr']
                group.setdefault('initial_lr', float(lr) if isinstance(lr, Tensor) else lr)
            elif 'initial_lr' not in group:
                raise KeyError("param 'initial_lr' is not specified in param_groups[0] when resuming an optimizer")
        self.base_lrs = [group['initial_lr'] for group in optimizer.param_groups]
        self.last_epoch = last_epoch
        self._step_count = 0
        self._is_initial = True
        self.step()
        self._is_initial = False

    def state_dict(self):
        return {k: v for k, v in self.__dict__.items() if k != 'optimizer'}

    def load_state_dict(self, state_dict):
        self.__dict__.update(state_dict)

    def get_last_lr(self):
        return self._last_lr

    def get_lr(self):
        raise NotImplementedError

    def step(self, epoch=None):
        self._step_count += 1
        if self._step_count == 2 and not getattr(self.optimizer, '_opt_called', False):
            warnings.warn('Detected call of `lr_scheduler.step()` before `optimizer.step()`. In PyTorch 1.1.0 and later, you '
                          'should call them in the opposite order: `optimizer.step()` before `lr_scheduler.step()`.  Failure '
                          'to do this will result in PyTorch skipping the first value of the learning rate schedule. See '
                          'more details at https://pytorch.org/docs/stable/optim.html#how-to-adjust-learning-rate',
                          UserWarning, stacklevel=2)
        self.last_epoch = self.last_epoch + 1 if epoch is None else epoch
        values = self._closed_form() if epoch is not None and hasattr(self, '_closed_form') else self.get_lr()
        for group, lr in zip(self.optimizer.param_groups, values):
            if isinstance(group['lr'], Tensor):
                group['lr'].fill_(lr)
            else:
                group['lr'] = lr
        self._last_lr = [group['lr'] for group in self.optimizer.param_groups]

    def _lrs(self):
        return [float(group['lr']) if isinstance(group['lr'], Tensor) else group['lr'] for group in self.optimizer.param_groups]


_LRScheduler = LRScheduler


class LambdaLR(LRScheduler):
    def __init__(self, optimizer, lr_lambda, last_epoch=-1):
        n = len(optimizer.param_groups)
        self.lr_lambdas = list(lr_lambda) if isinstance(lr_lambda, (list, tuple)) else [lr_lambda] * n
        if len(self.lr_lambdas) != n:
            raise ValueError(f'Expected {n} lr_lambdas, but got {len(self.lr_lambdas)}')
        super().__init__(optimizer, last_epoch)

    def state_dict(self):
        return {k: v for k, v in self.__dict__.items() if k not in ('optimizer', 'lr_lambdas')}

    def get_lr(self):
        return [base * fn(self.last_epoch) for fn, base in zip(self.lr_lambdas, self.base_lrs)]


class MultiplicativeLR(LambdaLR):
    def get_lr(self):
        if self._is_initial:
            return self._lrs()
        return [lr * fn(self.last_epoch) for fn, lr in zip(self.lr_lambdas, self._lrs())]


class StepLR(LRScheduler):
    def __init__(self, optimizer, step_size, gamma=0.1, last_epoch=-1):
        self.step_size, self.gamma = step_size, gamma
        super().__init__(optimizer, last_epoch)

    def get_lr(self):
        if self.last_epoch == 0 or self.last_epoch % self.step_size:
            return self._lrs()
        return [lr * self.gamma for lr in self._lrs()]

    def _closed_form(self):
        return [base * self.gamma ** (self.last_epoch // self.step_size) for base in self.base_lrs]


class MultiStepLR(LRScheduler):
    def __init__(self, optimizer, milestones, gamma=0.1, last_epoch=-1):
        self.milestones, self.gamma = Counter(milestones), gamma
        super().__init__(optimizer, last_epoch)

    def get_lr(self):
        if self.last_epoch not in self.milestones:
            return self._lrs()
        return [lr * self.gamma ** self.milestones[self.last_epoch] for lr in self._lrs()]

    def _closed_form(self):
        done = bisect_right(sorted(self.milestones.elements()), self.last_epoch)
        return [base * self.gamma ** done for base in self.base_lrs]


class ConstantLR(LRScheduler):
    def __init__(self, optimizer, factor=1.0 / 3, total_iters=5, last_epoch=-1):
        self.factor, self.total_iters = factor, total_iters
        super().__init__(optimizer, last_epoch)

    def get_lr(self):
        if self.last_epoch == 0:
            return [lr * self.factor for lr in self._lrs()]
        return [lr / self.factor for lr in self._lrs()] if self.last_epoch == self.total_iters else self._lrs()


class LinearLR(LRScheduler):
    def __init__(self, optimizer, start_factor=1.0 / 3, end_factor=1.0, total_iters=5, last_epoch=-1):
        if start_factor > 1.0 or start_factor <= 0:
            raise ValueError('Starting multiplicative factor expected to be greater than 0 and less or equal to 1.')
        self.start_factor, self.end_factor, self.total_iters = start_factor, end_factor, total_iters
        super().__init__(optimizer, last_epoch)

    def get_lr(self):
        if self.last_epoch == 0:
            return [lr * self.start_factor for lr in self._lrs()]
        if self.last_epoch > self.total_iters:
            return self._lrs()
        change = self.end_factor - self.start_factor
        return [lr * (1.0 + change / (self.total_iters * self.start_factor + (self.last_epoch - 1) * change))
                for lr in self._lrs()]


class ExponentialLR(LRScheduler):
    def __init__(self, optimizer, gamma, last_epoch=-1):
        self.gamma = gamma
        super().__init__(optimizer, last_epoch)

    def get_lr(self):
        return self._lrs() if self.last_epoch == 0 else [lr * self.gamma for lr in self._lrs()]

    def _closed_form(self):
        return [base * self.gamma ** self.last_epoch for base in self.base_lrs]


class PolynomialLR(LRScheduler):
    def __init__(self, optimizer, total_iters=5, power=1.0, last_epoch=-1):
        self.total_iters, self.power = total_iters, power
        super().__init__(optimizer, last_epoch)

    def get_lr(self):
        if self._is_initial or self.last_epoch > self.total_iters:
            return self._lrs()
        decay = ((1.0 - self.last_epoch / self.total_iters) / (1.0 - (self.last_epoch - 1) / self.total_iters)) ** self.power
        return [lr * decay for lr in self._lrs()]


class CosineAnnealingLR(LRScheduler):
    def __init__(self, optimizer, T_max, eta_min=0.0, last_epoch=-1):
        self.T_max, self.eta_min = T_max, eta_min
        super().__init__(optimizer, last_epoch)

    def get_lr(self):
        e, t, low = self.last_epoch, self.T_max, self.eta_min
        if e == 0:
            return self._lrs()
        if (e - 1 - t) % (2 * t) == 0:
            return [lr + (base - low) * (1 - math.cos(math.pi / t)) / 2 for base, lr in zip(self.base_lrs, self._lrs())]
        ratio = (1 + math.cos(math.pi * e / t)) / (1 + math.cos(math.pi * (e - 1) / t))
        return [ratio * (lr - low) + low for lr in self._lrs()]

    def _closed_form(self):
        return [self.eta_min + (base - self.eta_min) * (1 + math.cos(math.pi * self.last_epoch / self.T_max)) / 2
                for base in self.base_lrs]


class CosineAnnealingWarmRestarts(LRScheduler):
    def __init__(self, optimizer, T_0, T_mult=1, eta_min=0.0, last_epoch=-1):
        self.T_0, self.T_i, self.T_mult, self.eta_min, self.T_cur = T_0, T_0, T_mult, eta_min, last_epoch
        super().__init__(optimizer, last_epoch)

    def get_lr(self):
        return [self.eta_min + (base - self.eta_min) * (1 + math.cos(math.pi * self.T_cur / self.T_i)) / 2
                for base in self.base_lrs]

    def step(self, epoch=None):
        at = self.last_epoch + 1 if epoch is None else epoch
        span = self.T_0
        while at >= span:
            at -= span
            span *= self.T_mult
        self.T_cur, self.T_i = at, span
        before = self.last_epoch
        super().step()
        self.last_epoch = before + 1 if epoch is None else math.floor(epoch)


class CyclicLR(LRScheduler):
    def __init__(self, optimizer, base_lr, max_lr, step_size_up=2000, step_size_down=None, mode='triangular', gamma=1.0,
                 scale_fn=None, scale_mode='cycle', cycle_momentum=True, base_momentum=0.8, max_momentum=0.9, last_epoch=-1):
        n = len(optimizer.param_groups)
        self.low = list(base_lr) if isinstance(base_lr, (list, tuple)) else [base_lr] * n
        self.high = list(max_lr) if isinstance(max_lr, (list, tuple)) else [max_lr] * n
        for group, lr in zip(optimizer.param_groups, self.low):
            group['lr'] = lr
        self.up, self.down, self.mode, self.gamma = step_size_up, step_size_down or step_size_up, mode, gamma
        self.scale = scale_fn
        super().__init__(optimizer, last_epoch)

    def get_lr(self):
        total = self.up + self.down
        cycle, at = divmod(self.last_epoch, total)
        height = at / self.up if at <= self.up else 1 - (at - self.up) / self.down
        scale = {'triangular': 1.0, 'triangular2': 1 / 2 ** cycle, 'exp_range': self.gamma ** self.last_epoch}.get(self.mode, 1)
        return [low + (high - low) * height * scale for low, high in zip(self.low, self.high)]


class OneCycleLR(LRScheduler):
    def __init__(self, optimizer, max_lr, total_steps=None, epochs=None, steps_per_epoch=None, pct_start=0.3,
                 anneal_strategy='cos', cycle_momentum=True, base_momentum=0.85, max_momentum=0.95, div_factor=25.0,
                 final_div_factor=1e4, three_phase=False, last_epoch=-1):
        if total_steps is None:
            if epochs is None or steps_per_epoch is None:
                raise ValueError('You must define either total_steps OR (epochs AND steps_per_epoch)')
            total_steps = epochs * steps_per_epoch
        self.total_steps, self.linear = total_steps, anneal_strategy == 'linear'
        n = len(optimizer.param_groups)
        highs = list(max_lr) if isinstance(max_lr, (list, tuple)) else [max_lr] * n
        up = float(pct_start * total_steps) - 1
        self.phases = [(up, 'initial_lr', 'max_lr', 'max_momentum', 'base_momentum')]
        if three_phase:
            self.phases += [(2 * up + 1, 'max_lr', 'initial_lr', 'base_momentum', 'max_momentum'),
                            (total_steps - 1, 'initial_lr', 'min_lr', 'max_momentum', 'max_momentum')]
        else:
            self.phases += [(total_steps - 1, 'max_lr', 'min_lr', 'base_momentum', 'max_momentum')]
        self.cycle_momentum = cycle_momentum and any(k in optimizer.defaults for k in ('momentum', 'betas'))
        if last_epoch == -1:
            for group, high in zip(optimizer.param_groups, highs):
                group['max_lr'] = high
                group['initial_lr'] = high / div_factor
                group['min_lr'] = group['initial_lr'] / final_div_factor
                group['lr'] = group['initial_lr']
                if self.cycle_momentum:
                    group['max_momentum'], group['base_momentum'] = max_momentum, base_momentum
        super().__init__(optimizer, last_epoch)

    def get_lr(self):
        at = self.last_epoch
        if at > self.total_steps:
            raise ValueError(f'Tried to step {at} times. The specified number of total steps is {self.total_steps}')

        def between(a, b, share):
            return (b - a) * share + a if self.linear else b + (a - b) / 2.0 * (1 + math.cos(math.pi * share))
        out = []
        for group in self.optimizer.param_groups:
            start = 0
            for i, (end, a, b, m_a, m_b) in enumerate(self.phases):
                if at <= end or i == len(self.phases) - 1:
                    share = (at - start) / (end - start)
                    out.append(between(group[a], group[b], share))
                    if self.cycle_momentum:
                        m = between(group[m_a], group[m_b], share)
                        if 'betas' in group:
                            group['betas'] = (m, *group['betas'][1:])
                        else:
                            group['momentum'] = m
                    break
                start = end
        return out


class ReduceLROnPlateau(LRScheduler):
    def __init__(self, optimizer, mode='min', factor=0.1, patience=10, threshold=1e-4, threshold_mode='rel', cooldown=0,
                 min_lr=0, eps=1e-8):
        if factor >= 1.0:
            raise ValueError('Factor should be < 1.0.')
        self.optimizer, self.mode, self.factor, self.patience = optimizer, mode, factor, patience
        self.threshold, self.threshold_mode, self.cooldown, self.eps = threshold, threshold_mode, cooldown, eps
        self.min_lrs = list(min_lr) if isinstance(min_lr, (list, tuple)) else [min_lr] * len(optimizer.param_groups)
        self.best = math.inf if mode == 'min' else -math.inf
        self.num_bad_epochs = self.cooldown_counter = self.last_epoch = 0
        self._last_lr = self._lrs()

    def is_better(self, a, best):
        sign = -1 if self.mode == 'min' else 1
        if self.threshold_mode == 'rel':
            return a < best * (1 - self.threshold) if self.mode == 'min' else a > best * (1 + self.threshold)
        return a * sign > best * sign + self.threshold

    def step(self, metrics, epoch=None):
        current = float(metrics)
        self.last_epoch += 1
        if self.is_better(current, self.best):
            self.best, self.num_bad_epochs = current, 0
        else:
            self.num_bad_epochs += 1
        if self.cooldown_counter > 0:
            self.cooldown_counter -= 1
            self.num_bad_epochs = 0
        if self.num_bad_epochs > self.patience:
            for group, low in zip(self.optimizer.param_groups, self.min_lrs):
                old = float(group['lr'])
                new = max(old * self.factor, low)
                if old - new > self.eps:
                    group['lr'] = new
            self.cooldown_counter, self.num_bad_epochs = self.cooldown, 0
        self._last_lr = self._lrs()


class SequentialLR(LRScheduler):
    def __init__(self, optimizer, schedulers, milestones, last_epoch=-1):
        if len(milestones) != len(schedulers) - 1:
            raise ValueError('Sequential Schedulers expects number of schedulers provided to be one more than the number of '
                             f'milestone points, but got number of schedulers {len(schedulers)} and the number of milestones '
                             f'to be equal to {len(milestones)}')
        self.optimizer, self._schedulers, self._milestones, self.last_epoch = optimizer, schedulers, milestones, last_epoch + 1
        for group in optimizer.param_groups:
            group['lr'] = group['initial_lr']
        for scheduler in schedulers:
            scheduler.last_epoch -= 1
        self._begin(schedulers[0])
        self._last_lr = schedulers[0].get_last_lr()

    @staticmethod
    def _begin(scheduler):
        scheduler._is_initial = True
        scheduler.step()
        scheduler._is_initial = False

    def step(self, epoch=None):
        self.last_epoch += 1
        i = bisect_right(self._milestones, self.last_epoch)
        scheduler = self._schedulers[i]
        if i > 0 and self._milestones[i - 1] == self.last_epoch:
            for group in self.optimizer.param_groups:
                group['lr'] = group['initial_lr']
            scheduler.last_epoch = -1
            self._begin(scheduler)
        else:
            scheduler.step()
        self._last_lr = scheduler.get_last_lr()

    def state_dict(self):
        return {**{k: v for k, v in self.__dict__.items() if k not in ('optimizer', '_schedulers')},
                '_schedulers': [s.state_dict() for s in self._schedulers]}

    def load_state_dict(self, state_dict):
        inner = state_dict['_schedulers']
        self.__dict__.update({k: v for k, v in state_dict.items() if k != '_schedulers'})
        for scheduler, state in zip(self._schedulers, inner):
            scheduler.load_state_dict(state)


class ChainedScheduler(LRScheduler):
    def __init__(self, schedulers, optimizer=None):
        self._schedulers, self.optimizer = schedulers, optimizer or schedulers[0].optimizer
        self._last_lr = self._lrs()

    def step(self):
        for scheduler in self._schedulers:
            scheduler.step()
        self._last_lr = self._lrs()
