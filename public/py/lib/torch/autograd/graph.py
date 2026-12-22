import contextlib

from .._autograd import Node  # noqa: F401


@contextlib.contextmanager
def saved_tensors_hooks(pack_hook, unpack_hook):
    yield


@contextlib.contextmanager
def save_on_cpu(pin_memory=False, device_type='cuda'):
    yield


@contextlib.contextmanager
def disable_saved_tensors_hooks(message):
    yield
