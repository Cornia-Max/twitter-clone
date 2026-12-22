from copy import deepcopy

import torch
from ..nn import Module


class AveragedModel(Module):
    def __init__(self, model, device=None, avg_fn=None, multi_avg_fn=None, use_buffers=False):
        super().__init__()
        self.module = deepcopy(model)
        self.avg_fn = avg_fn
        self.register_buffer('n_averaged', torch.tensor(0))

    def forward(self, *args, **kwargs):
        return self.module(*args, **kwargs)

    def update_parameters(self, model):
        n = int(self.n_averaged)
        with torch.no_grad():
            for mine, new in zip(self.module.parameters(), model.parameters()):
                if n == 0:
                    mine.copy_(new)
                elif self.avg_fn is not None:
                    mine.copy_(self.avg_fn(mine, new, n))
                else:
                    mine.add_((new - mine) / (n + 1))
        self.n_averaged.add_(1)


def get_ema_avg_fn(decay=0.999):
    return lambda averaged, new, n: decay * averaged + (1 - decay) * new
