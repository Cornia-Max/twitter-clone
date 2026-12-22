import contextlib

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


class DataParallel(Module):
    def __init__(self, module, device_ids=None, output_device=None, dim=0):
        super().__init__()
        self.module, self.device_ids = module, device_ids

    def forward(self, *inputs, **kwargs):
        return self.module(*inputs, **kwargs)
