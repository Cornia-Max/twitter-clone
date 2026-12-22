"""
torch.distributed. Processes of one job do not exist side by side in the browser: rank 0 of a torchrun job runs, and the
work of the other ranks is part of its timing. Collectives are therefore about one real participant.
"""
import contextlib
import os
import time
from datetime import timedelta

from .. import _sim
from .._tensor import Tensor


class ReduceOp:
    SUM, AVG, PRODUCT, MIN, MAX = 'sum', 'avg', 'product', 'min', 'max'


class Backend(str):
    GLOO, NCCL, MPI, UCC, UNDEFINED = 'gloo', 'nccl', 'mpi', 'ucc', 'undefined'


class ProcessGroup:
    def __init__(self, ranks, backend):
        self.ranks, self.backend = ranks, backend

    def rank(self):
        return get_rank()

    def size(self):
        return len(self.ranks)


class Work:
    def wait(self, timeout=None):
        return True

    def is_completed(self):
        return True


class group:
    WORLD = None


GroupMember = group
default_pg_timeout = timedelta(minutes=30)
_world = None
_rank = 0


def is_available():
    return True


def is_nccl_available():
    return True


def is_gloo_available():
    return True


def is_mpi_available():
    return False


def is_torchelastic_launched():
    return 'TORCHELASTIC_RUN_ID' in os.environ


def is_initialized():
    return _world is not None


def init_process_group(backend=None, init_method=None, timeout=None, world_size=-1, rank=-1, store=None, group_name='',
                       pg_options=None, device_id=None):
    global _world, _rank
    if _world is not None:
        raise ValueError('trying to initialize the default process group twice!')
    backend = (backend or ('nccl' if _sim.visible_gpus() else 'gloo')).lower()
    if backend not in ('nccl', 'gloo', 'mpi', 'ucc'):
        raise ValueError(f"Invalid backend: '{backend}'")
    if init_method in (None, 'env://') and store is None:
        for name, given in (('RANK', rank), ('WORLD_SIZE', world_size), ('MASTER_ADDR', -1), ('MASTER_PORT', -1)):
            if given == -1 and name not in os.environ:
                raise ValueError(f'Error initializing torch.distributed using env:// rendezvous: environment variable {name} '
                                 'expected, but not set')
    if backend == 'nccl' and not _sim.visible_gpus():
        raise ValueError('ProcessGroupNCCL is only supported with GPUs, no GPUs found!')
    _rank = int(os.environ.get('RANK', 0)) if rank == -1 else rank
    size = int(os.environ.get('WORLD_SIZE', 1)) if world_size == -1 else world_size
    _world = ProcessGroup(list(range(size)), backend)
    group.WORLD = _world


def destroy_process_group(group=None):
    global _world
    if group is None or group is _world:
        _world = None


def _need():
    if _world is None:
        raise ValueError('Default process group has not been initialized, please make sure to call init_process_group.')
    return _world


def get_rank(group=None):
    return _rank if _need() else 0


def get_world_size(group=None):
    return (group or _need()).size()


def get_backend(group=None):
    return (group or _need()).backend


def new_group(ranks=None, timeout=None, backend=None, **_):
    return ProcessGroup(ranks or _need().ranks, backend or _need().backend)


def _transfer(tensor, share=1.0):
    n = get_world_size()
    if n > 1 and isinstance(tensor, Tensor):
        nbytes = tensor.nbytes * share
        if tensor.is_cuda:
            _sim.on(tensor.device).spend(nbytes / 40e9 + 20e-6)
        else:
            time.sleep(min(nbytes / 5e9, 1.0))


def all_reduce(tensor, op=ReduceOp.SUM, group=None, async_op=False):
    n = get_world_size(group)
    _transfer(tensor, 2.0)
    if op == ReduceOp.SUM and n > 1 and not tensor._abs:
        # Every rank contributes about the same as this one.
        tensor.mul_(n)
    return Work() if async_op else None


def reduce(tensor, dst=0, op=ReduceOp.SUM, group=None, async_op=False):
    return all_reduce(tensor, op, group, async_op)


def broadcast(tensor, src=0, group=None, async_op=False):
    _need()
    _transfer(tensor)
    return Work() if async_op else None


def all_gather(tensor_list, tensor, group=None, async_op=False):
    _transfer(tensor)
    for target in tensor_list:
        target.copy_(tensor)
    return Work() if async_op else None


def all_gather_into_tensor(output, input, group=None, async_op=False):
    n = get_world_size(group)
    output.copy_(input.repeat(n, *[1] * (input.dim() - 1)) if n > 1 else input.reshape(output._s))
    return Work() if async_op else None


def all_gather_object(object_list, obj, group=None):
    object_list[:] = [obj] * len(object_list)


def gather(tensor, gather_list=None, dst=0, group=None, async_op=False):
    return all_gather(gather_list or [], tensor, group, async_op)


def gather_object(obj, object_gather_list=None, dst=0, group=None):
    if object_gather_list is not None:
        all_gather_object(object_gather_list, obj)


def scatter(tensor, scatter_list=None, src=0, group=None, async_op=False):
    if scatter_list:
        tensor.copy_(scatter_list[get_rank()])
    return Work() if async_op else None


def reduce_scatter(output, input_list, op=ReduceOp.SUM, group=None, async_op=False):
    output.copy_(input_list[get_rank()])
    return Work() if async_op else None


def broadcast_object_list(object_list, src=0, group=None, device=None):
    _need()


def barrier(group=None, async_op=False, device_ids=None):
    _need()
    _sim.sync_all()
    return Work() if async_op else None


def monitored_barrier(group=None, timeout=None, wait_all_ranks=False):
    barrier()


@contextlib.contextmanager
def _coalescing_manager(*args, **kwargs):
    yield
