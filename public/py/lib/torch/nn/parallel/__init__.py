import contextlib
import warnings

from ..modules.module import Module


class DistributedDataParallel(Module):
    def __init__(self, module, device_ids=None, output_device=None, dim=0, broadcast_buffers=True, process_group=None,
                 bucket_cap_mb=None, find_unused_parameters=False, **_):
        super().__init__()
        from ... import distributed as dist
        if not dist.is_initialized():
            raise ValueError('Default process group has not been initialized, please make sure to call init_process_group.')
        self.module = module
        self.device_ids, self.require_backward_grad_sync = device_ids, True

    def forward(self, *inputs, **kwargs):
        return self.module(*inputs, **kwargs)

    @contextlib.contextmanager
    def no_sync(self):
        before, self.require_backward_grad_sync = self.require_backward_grad_sync, False
        try:
            yield
        finally:
            self.require_backward_grad_sync = before


def scatter(inputs, target_gpus, dim=0):
    """One part of the batch for each GPU. What is no tensor goes to every one of them as it is."""
    from ... import Tensor

    def parts(value):
        if isinstance(value, Tensor):
            return list(value.chunk(len(target_gpus), dim))
        if isinstance(value, tuple) and hasattr(value, '_fields') and value:
            return [type(value)(*one) for one in zip(*map(parts, value))]
        if isinstance(value, (tuple, list)) and value:
            return [type(value)(one) for one in zip(*map(parts, value))]
        if isinstance(value, dict) and value:
            return [type(value)(one) for one in zip(*map(parts, value.items()))]
        return [value for _ in target_gpus]
    return parts(inputs)


def gather(outputs, target_device, dim=0):
    from ... import Tensor, cat

    def join(outputs):
        out = outputs[0]
        if isinstance(out, Tensor):
            if all(one.dim() == 0 for one in outputs) and dim == 0:
                warnings.warn('Was asked to gather along dimension 0, but all input tensors were scalars; will instead unsqueeze '
                              'and return a vector.', stacklevel=4)
                outputs = [one.unsqueeze(0) for one in outputs]
            return cat(list(outputs), dim)
        if out is None:
            return None
        if isinstance(out, dict):
            if not all(len(out) == len(one) for one in outputs):
                raise ValueError('All dicts must have the same number of keys')
            return type(out)((key, join([one[key] for one in outputs])) for key in out)
        if hasattr(out, '_fields'):
            return type(out)(*map(join, zip(*outputs)))
        return type(out)(map(join, zip(*outputs)))
    return join(outputs)


class DataParallel(Module):
    """The GPUs of the machine share a batch. Here one after the other does its part, with the same numbers as the result."""

    def __init__(self, module, device_ids=None, output_device=None, dim=0):
        super().__init__()
        from ... import cuda
        ids = list(range(cuda.device_count() if cuda.is_available() else 0)) if device_ids is None else list(device_ids)
        self.module, self.dim = module, dim
        self.device_ids = [getattr(one, 'index', one) or 0 for one in ids]
        self.output_device = output_device if output_device is not None else (self.device_ids or [None])[0]

    def forward(self, *inputs, **kwargs):
        if len(self.device_ids) < 2:
            return self.module(*inputs, **kwargs)
        first = scatter(inputs, self.device_ids, self.dim) if inputs else []
        second = scatter(kwargs, self.device_ids, self.dim) if kwargs else []
        count = max(len(first), len(second), 1)
        first += [()] * (count - len(first))
        second += [{}] * (count - len(second))
        outputs = [self.module(*args, **named) for args, named in zip(first, second)]
        return outputs[0] if count == 1 else gather(outputs, self.output_device, self.dim)
