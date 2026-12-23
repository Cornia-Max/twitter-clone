"""
The machine this process runs on: GPU names, memory accounting and the clock of simulated kernels.

Real arrays are computed by numpy and cost whatever they cost. Abstract tensors (see _abstract.py) never compute: every
operation adds the time it would take on the rented GPU to a device timeline, and anything that has to wait for the GPU
(`.item()`, `.cpu()`, `synchronize()`) blocks until the timeline has caught up, just like CUDA's asynchronous queue.
"""
import os
import threading
import time

try:
    import _mirror
except ImportError:
    _mirror = None

GIB = 1024 ** 3
MIB = 1024 ** 2


class OutOfMemoryError(RuntimeError):
    pass


OutOfMemoryError.__module__ = 'torch'

_machine = None


def machine():
    global _machine
    if _machine is None:
        info = {}
        if _mirror is not None:
            try:
                info = _mirror.machine() or {}
            except Exception:
                info = {}
        _machine = {'gpus': [], 'vcpus': os.cpu_count() or 4, 'ram_gb': 16, **info}
    return _machine


def set_machine(info):
    """Tests and the kernel's reset between runs."""
    global _machine, _cuda_context
    _machine = info and {'gpus': [], 'vcpus': 4, 'ram_gb': 16, **info}
    _gpus.clear()
    _steps[0] = 0
    _seen[:] = time.perf_counter(), {}
    _cuda_context = False
    from . import _dtypes
    for key in [k for k in _dtypes._devices if k != 'cpu']:
        del _dtypes._devices[key]


def visible_gpus():
    gpus = machine()['gpus']
    chosen = os.environ.get('CUDA_VISIBLE_DEVICES')
    if chosen is not None:
        picked = []
        for part in chosen.split(','):
            part = part.strip()
            if not part.isdigit() or int(part) >= len(gpus):
                break
            picked.append(gpus[int(part)])
        return picked
    return gpus


_current = [0]
_cuda_context = False


def check_device(index):
    count = len(visible_gpus())
    if not count:
        if not machine()['gpus']:
            from . import version
            if version.cuda is None:
                raise AssertionError('Torch not compiled with CUDA enabled')
            raise RuntimeError('Found no NVIDIA driver on your system. Please check that you have an NVIDIA GPU and '
                               'installed a driver from http://www.nvidia.com/Download/index.aspx')
        raise RuntimeError('No CUDA GPUs are available')
    index = _current[0] if index is None else index
    if index >= count:
        raise RuntimeError('CUDA error: invalid device ordinal\n'
                           'CUDA kernel errors might be asynchronously reported at some other API call, so the stacktrace '
                           'below might be incorrect.\nFor debugging consider passing CUDA_LAUNCH_BLOCKING=1\n'
                           'Compile with `TORCH_USE_CUDA_DSA` to enable device-side assertions.\n')
    global _cuda_context
    _cuda_context = True
    return index


class Gpu:
    """Timeline and allocator of one device."""

    def __init__(self, index, info):
        self.index = index
        self.name = info.get('name', 'NVIDIA GPU')
        self.total = int(info.get('vram_gb', 24) * GIB * 0.985)
        # What a well-written model reaches of the dense half-precision peak on large matrix products.
        self.flops = info.get('tflops', 100) * 1e12 * 0.42
        self.bandwidth = info.get('mem_bw_gbs', 1000) * 1e9 * 0.55
        self.context = int(info.get('context_mb', 480) * MIB)
        self.allocated = self.reserved = self.peak = self.peak_reserved = 0
        self.ready_at = 0.0
        self.busy = 0.0
        self.op_seconds = 7e-6
        self.lock = threading.Lock()

    def alloc(self, nbytes):
        nbytes = (nbytes + 511) & ~511
        used = self.allocated + nbytes
        if used > self.reserved:
            if used + self.context > self.total:
                self._oom(nbytes)
            step = 2 * MIB if nbytes < MIB else 20 * MIB if nbytes < 10 * MIB else 2 * MIB
            grow = -(-(used - self.reserved) // step) * step
            self.reserved = min(self.reserved + grow, self.total - self.context)
            self.peak_reserved = max(self.peak_reserved, self.reserved)
        self.allocated = used
        if used > self.peak:
            self.peak = used
        return nbytes

    def _oom(self, nbytes):
        free = max(0, self.total - self.context - self.reserved)
        raise OutOfMemoryError(
            f'CUDA out of memory. Tried to allocate {size(nbytes)}. GPU {self.index} has a total capacity of '
            f'{size(self.total)} of which {size(free)} is free. Including non-PyTorch memory, this process has '
            f'{size(self.reserved + self.context)} memory in use. Of the allocated memory {size(self.allocated)} is '
            f'allocated by PyTorch, and {size(self.reserved - self.allocated)} is reserved by PyTorch but unallocated. If '
            'reserved but unallocated memory is large try setting PYTORCH_ALLOC_CONF=expandable_segments:True to avoid '
            'fragmentation.  See documentation for Memory Management  '
            '(https://pytorch.org/docs/stable/notes/cuda.html#environment-variables)')

    def run(self, flops, nbytes=0, ops=1):
        seconds = max(flops / self.flops, nbytes / self.bandwidth) + ops * self.op_seconds
        now = time.perf_counter()
        self.ready_at = (self.ready_at if self.ready_at > now else now) + seconds
        self.busy += seconds

    def spend(self, seconds):
        now = time.perf_counter()
        self.ready_at = (self.ready_at if self.ready_at > now else now) + seconds
        self.busy += seconds

    def sync(self):
        wait = self.ready_at - time.perf_counter()
        if wait > 0.0004:
            time.sleep(wait)


class Cpu(Gpu):
    """Abstract work placed on the CPU: same timeline, no memory limit of its own."""

    def __init__(self, info):
        super().__init__(0, {'name': 'cpu', 'vram_gb': 1 << 20})
        self.flops = max(1, info['vcpus']) * 45e9
        self.bandwidth = 60e9
        self.op_seconds = 3e-6


def size(n):
    return f'{n / GIB:.2f} GiB' if n >= GIB else f'{n / MIB:.2f} MiB' if n >= MIB else f'{n / 1024:.2f} KiB' \
        if n >= 1024 else f'{n} bytes'


_gpus = {}


def on(device):
    key = device.index or 0 if device.type == 'cuda' else -1
    found = _gpus.get(key)
    if found is None:
        found = _gpus[key] = Gpu(key, visible_gpus()[key]) if key >= 0 else Cpu(machine())
    return found


_seen = [0.0, {}]


def usage():
    """What nvidia-smi would show for this process since the last call. None before a GPU is used."""
    gpus = [g for key, g in _gpus.items() if key >= 0]
    if not gpus:
        return None
    now, before = time.perf_counter(), _seen[1]
    passed = max(now - _seen[0], 1e-3)
    everything, visible = machine()['gpus'], visible_gpus()
    each = [{'index': next(i for i, one in enumerate(everything) if one is visible[g.index]), 'vramGb': round((g.reserved + g.context) / GIB, 3),
             'util': round(min(1, max(0, g.busy - before.get(g.index, 0)) / passed), 5)} for g in gpus]
    _seen[:] = now, {g.index: g.busy for g in gpus}
    # Under torchrun this process is rank 0. The other ranks do the same with their share of the batch, each on the next GPU.
    ranks = int(os.environ.get('LOCAL_WORLD_SIZE') or 1)
    if ranks > 1 and len(each) == 1:
        used = {each[0]['index']}
        for index, one in enumerate(everything):
            if len(used) < ranks and index not in used and any(one is seen for seen in visible):
                used.add(index)
                each.append({**each[0], 'index': index})
    count = len(everything)
    total = {'vramGb': round(sum(g['vramGb'] for g in each), 3),
             'utilization': round(sum(g['util'] for g in each) / count, 5)}
    return total if len(each) == count else {**total, 'gpus': each}


_steps = [0, 0.0, 0.0]


def stepped():
    """After every optimizer step. Once it is clear how long one takes, says whose time that is."""
    _steps[0] += 1
    if _steps[0] not in (2, 5) or -1 in _gpus or not _gpus:
        return
    gpu = next(iter(_gpus.values()))
    now = time.perf_counter()
    if _steps[0] == 2:
        _steps[1:] = now, gpu.busy
        return
    here, there = (now - _steps[1]) / 3, (gpu.busy - _steps[2]) / 3
    from ._abstract import LARGE, notice
    # A model whose values are not known has its time from the GPU already; what is left is the work around it.
    if there and here > 1.5 * there and not LARGE[0]:
        notice(f'This model is small enough to be computed for real, and the device you are holding does it: about {span(here)} '
               f'a step. The {gpu.name} would take about {span(there)}. The machine is billed for the time it takes here.')


def span(seconds):
    return f'{seconds:.1f} s' if seconds >= 1 else f'{seconds * 1000:.0f} ms' if seconds >= 0.01 else f'{seconds * 1000:.1f} ms'


def sync_all():
    for gpu in _gpus.values():
        gpu.sync()


class Block:
    """Memory of one tensor on a GPU; released when the last view of it goes away."""
    __slots__ = ('gpu', 'nbytes')

    def __init__(self, gpu, nbytes):
        self.nbytes = gpu.alloc(nbytes)
        self.gpu = gpu

    def __del__(self):
        try:
            self.gpu.allocated -= self.nbytes
        except AttributeError:
            pass
