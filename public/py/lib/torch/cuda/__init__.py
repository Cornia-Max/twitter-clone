"""torch.cuda for the GPUs of the machine this process runs on."""
import contextlib
import sys
import types

from .. import _rng, _sim
from .._dtypes import device as _device_type
from .._sim import OutOfMemoryError  # noqa: F401
from .._tensor import legacy_types as _legacy
from . import amp  # noqa: F401

globals().update(_legacy()[1])
has_half = True
default_generators = ()


def _index(device):
    if device is None:
        return _sim._current[0]
    if isinstance(device, int):
        return device
    d = _device_type(device)
    return _sim._current[0] if d.index is None else d.index


def _gpu(device=None):
    from .._dtypes import as_device
    return _sim.on(as_device(f'cuda:{_index(device)}'))


def is_available():
    return bool(_sim.visible_gpus())


def device_count():
    return len(_sim.visible_gpus())


def is_initialized():
    return _sim._cuda_context


def init():
    _sim.check_device(None)


def current_device():
    return _sim.check_device(None)


def set_device(device):
    i = _index(device)
    if i >= 0:
        _sim._current[0] = _sim.check_device(i)


class device:
    def __init__(self, device):
        self.idx, self.prev = _index(device), 0

    def __enter__(self):
        self.prev = _sim._current[0]
        _sim._current[0] = self.idx

    def __exit__(self, *exc):
        _sim._current[0] = self.prev


class device_of(device):
    def __init__(self, obj):
        super().__init__(obj.get_device() if obj.is_cuda else _sim._current[0])


class _Properties:
    def __init__(self, index):
        gpu, info = _gpu(index), _sim.visible_gpus()[index]
        self.name, self.total_memory = gpu.name, gpu.total
        cores = info.get('cores') or _cores(gpu.name)
        self.major, self.minor = _capability(gpu.name)
        self.multi_processor_count = cores
        self.is_integrated = self.is_multi_gpu_board = 0
        self.uuid = info.get('uuid', '')
        self.pci_bus_id = 193 + index
        self.L2_cache_size = 50 * _sim.MIB

    def __repr__(self):
        return (f"_CudaDeviceProperties(name='{self.name}', major={self.major}, minor={self.minor}, "
                f'total_memory={self.total_memory // _sim.MIB}MB, multi_processor_count={self.multi_processor_count})')


SPECS = (('B200', 148, (10, 0)), ('B300', 160, (10, 0)), ('H200', 132, (9, 0)), ('H100 PCIe', 114, (9, 0)),
         ('H100', 132, (9, 0)), ('GH200', 132, (9, 0)), ('A100', 108, (8, 0)), ('5090', 170, (12, 0)), ('5080', 84, (12, 0)),
         ('PRO 6000', 188, (12, 0)), ('4090', 128, (8, 9)), ('4080', 76, (8, 9)), ('6000 Ada', 142, (8, 9)),
         ('5000 Ada', 100, (8, 9)), ('4000 Ada', 48, (8, 9)), ('2000 Ada', 22, (8, 9)), ('L40S', 142, (8, 9)),
         ('L40', 142, (8, 9)), ('L4', 58, (8, 9)), ('3090', 82, (8, 6)), ('3080', 68, (8, 6)), ('3070', 46, (8, 6)),
         ('A40', 84, (8, 6)), ('A6000', 84, (8, 6)), ('A5000', 64, (8, 6)), ('A4500', 56, (8, 6)), ('A4000', 48, (8, 6)),
         ('A30', 56, (8, 0)), ('T4', 40, (7, 5)), ('V100', 80, (7, 0)), ('P100', 56, (6, 0)))


def _spec(name):
    return next((s for s in SPECS if s[0].lower() in name.lower()), ('', 100, (8, 0)))


def _cores(name):
    return _spec(name)[1]


def _capability(name):
    return _spec(name)[2]


def get_device_name(device=None):
    return _sim.visible_gpus()[_sim.check_device(_index(device))].get('name', 'NVIDIA GPU')


def get_device_properties(device=None):
    index = _index(device)
    if index < 0 or index >= device_count():
        _sim.check_device(None)
        raise AssertionError('Invalid device id')
    _sim.check_device(index)
    return _Properties(index)


def get_device_capability(device=None):
    return _capability(get_device_name(device))


def get_arch_list():
    return ['sm_75', 'sm_80', 'sm_86', 'sm_90', 'sm_100', 'sm_120'] if is_available() else []


def is_bf16_supported(including_emulation=True):
    if not is_available():
        return False
    return including_emulation or get_device_capability()[0] >= 8


def can_device_access_peer(device, peer_device):
    return True


def synchronize(device=None):
    _sim.check_device(None)
    _gpu(device).sync()


def ipc_collect():
    pass


def empty_cache():
    for gpu in _sim._gpus.values():
        step = 2 * _sim.MIB
        gpu.reserved = min(gpu.reserved, -(-gpu.allocated // step) * step)


def memory_allocated(device=None):
    return _gpu(device).allocated if is_available() else 0


def max_memory_allocated(device=None):
    return _gpu(device).peak if is_available() else 0


def memory_reserved(device=None):
    return _gpu(device).reserved if is_available() else 0


def max_memory_reserved(device=None):
    return _gpu(device).peak_reserved if is_available() else 0


memory_cached, max_memory_cached = memory_reserved, max_memory_reserved


def reset_peak_memory_stats(device=None):
    gpu = _gpu(device)
    gpu.peak, gpu.peak_reserved = gpu.allocated, gpu.reserved


reset_max_memory_allocated = reset_max_memory_cached = reset_accumulated_memory_stats = reset_peak_memory_stats


def mem_get_info(device=None):
    gpu = _gpu(device)
    return gpu.total - gpu.context - gpu.reserved, gpu.total


def memory_stats(device=None):
    gpu = _gpu(device)
    return {'allocated_bytes.all.current': gpu.allocated, 'allocated_bytes.all.peak': gpu.peak,
            'reserved_bytes.all.current': gpu.reserved, 'reserved_bytes.all.peak': gpu.peak_reserved,
            'active_bytes.all.current': gpu.allocated, 'active_bytes.all.peak': gpu.peak, 'num_ooms': 0}


def memory_summary(device=None, abbreviated=False):
    gpu = _gpu(device)
    line = '|' + '=' * 75 + '|'
    rows = [('Allocated memory', gpu.allocated, gpu.peak), ('GPU reserved memory', gpu.reserved, gpu.peak_reserved)]
    body = '\n'.join(f'| {name:<21} | {now // _sim.MIB:>8} MiB | {top // _sim.MIB:>8} MiB |' + ' ' * 22 + '|'
                     for name, now, top in rows)
    return (f'{line}\n|{f"PyTorch CUDA memory summary, device ID {gpu.index}":^75}|\n{line}\n'
            f'|        Metric         | Cur Usage    | Peak Usage   |{" " * 22}|\n{line}\n{body}\n{line}\n')


def set_per_process_memory_fraction(fraction, device=None):
    pass


def _record_memory_history(enabled='all', **_):
    pass



def utilization(device=None):
    gpu = _gpu(device)
    return 98 if gpu.ready_at > _sim.time.perf_counter() - 0.5 else 0


def temperature(device=None):
    return 64 if utilization(device) else 34


def power_draw(device=None):
    return 640_000 if utilization(device) else 70_000


# -- random numbers -----------------------------------------------------------------------------------------------------------------------
def manual_seed(seed):
    _rng.default(_device_type('cuda', 0)).manual_seed(seed) if is_available() else None


def manual_seed_all(seed):
    manual_seed(seed)


def seed():
    if is_available():
        _rng.default(_device_type('cuda', 0)).seed()


seed_all = seed


def initial_seed():
    return _rng.default(_device_type('cuda', 0)).initial_seed()


def get_rng_state(device='cuda'):
    _sim.check_device(None)
    return _rng.default(_device_type('cuda', 0)).get_state()


def set_rng_state(new_state, device='cuda'):
    _sim.check_device(None)
    _rng.default(_device_type('cuda', 0)).set_state(new_state)


def get_rng_state_all():
    return [get_rng_state(i) for i in range(device_count())]


def set_rng_state_all(new_states):
    for i, state in enumerate(new_states):
        set_rng_state(state, i)


# -- streams and events ---------------------------------------------------------------------------------------------------------------------
class Event:
    def __init__(self, enable_timing=False, blocking=False, interprocess=False):
        self.at = None

    def record(self, stream=None):
        self.at = max(_gpu().ready_at, _sim.time.perf_counter())

    def wait(self, stream=None):
        pass

    def query(self):
        return self.at is None or self.at <= _sim.time.perf_counter()

    def synchronize(self):
        wait = (self.at or 0) - _sim.time.perf_counter()
        if wait > 0:
            _sim.time.sleep(wait)

    def elapsed_time(self, end_event):
        return (end_event.at - self.at) * 1000


class Stream:
    def __init__(self, device=None, priority=0, **_):
        self.device = device

    def synchronize(self):
        synchronize()

    def wait_stream(self, stream):
        pass

    def wait_event(self, event):
        pass

    def record_event(self, event=None):
        event = event or Event()
        event.record()
        return event

    def query(self):
        return _gpu().ready_at <= _sim.time.perf_counter()


def current_stream(device=None):
    return Stream(device)


def default_stream(device=None):
    return Stream(device)


@contextlib.contextmanager
def stream(stream):
    yield


def is_current_stream_capturing():
    return False


class _Nvtx(types.ModuleType):
    range_push = staticmethod(lambda msg: 0)
    range_pop = staticmethod(lambda: 0)
    mark = staticmethod(lambda msg: None)

    @staticmethod
    @contextlib.contextmanager
    def range(msg, *args, **kwargs):
        yield


nvtx = _Nvtx('torch.cuda.nvtx')
memory = types.ModuleType('torch.cuda.memory')
random = types.ModuleType('torch.cuda.random')
memory.__dict__.update({k: v for k, v in list(globals().items()) if 'mem' in k and callable(v)})
random.__dict__.update({k: v for k, v in list(globals().items()) if 'seed' in k or 'rng' in k})
sys.modules.update({'torch.cuda.nvtx': nvtx, 'torch.cuda.memory': memory, 'torch.cuda.random': random})
