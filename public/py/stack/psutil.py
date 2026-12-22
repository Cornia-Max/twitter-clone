"""psutil for the machine a program runs on: what it has, and what this program uses of it."""
import collections
import os
import shutil
import sys
import time

import _mirror

__version__ = '7.2.2'
version_info = (7, 2, 2)
LINUX, WINDOWS, MACOS, BSD, POSIX = True, False, False, False, True
STATUS_RUNNING, STATUS_SLEEPING, STATUS_ZOMBIE = 'running', 'sleeping', 'zombie'
AF_LINK = 17

svmem = collections.namedtuple('svmem', 'total available percent used free active inactive buffers cached shared slab')
sswap = collections.namedtuple('sswap', 'total used free percent sin sout')
sdiskusage = collections.namedtuple('sdiskusage', 'total used free percent')
sdiskpart = collections.namedtuple('sdiskpart', 'device mountpoint fstype opts')
sdiskio = collections.namedtuple('sdiskio', 'read_count write_count read_bytes write_bytes read_time write_time read_merged_count '
                                            'write_merged_count busy_time')
snetio = collections.namedtuple('snetio', 'bytes_sent bytes_recv packets_sent packets_recv errin errout dropin dropout')
scputimes = collections.namedtuple('scputimes', 'user nice system idle iowait irq softirq steal guest guest_nice')
scpufreq = collections.namedtuple('scpufreq', 'current min max')
pmem = collections.namedtuple('pmem', 'rss vms shared text lib data dirty')
pcputimes = collections.namedtuple('pcputimes', 'user system children_user children_system iowait')
_started = time.time()
_last = {}


class Error(Exception):
    pass


class NoSuchProcess(Error):
    def __init__(self, pid, name=None, msg=None):
        super().__init__(msg or f'process PID not found (pid={pid})')
        self.pid, self.name = pid, name


class ZombieProcess(NoSuchProcess):
    pass


class AccessDenied(Error):
    pass


class TimeoutExpired(Error):
    pass


def _host(name, default):
    return (_mirror.host() or {}).get('machine', {}).get(name) or default


def _own_bytes():
    """Memory of this interpreter: the size of its WebAssembly memory, or what the kernel says elsewhere."""
    try:
        import pyodide_js
        return int(pyodide_js._module.HEAP8.length)
    except (ImportError, AttributeError):
        import resource
        return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024


def cpu_count(logical=True):
    count = int(_host('vcpus', os.cpu_count() or 1))
    return count if logical else max(1, count // 2)


def _busy(key):
    """Share of one core this program used since the last question."""
    now, used = time.time(), time.process_time()
    before = _last.get(key)
    _last[key] = now, used
    if before is None or now - before[0] < 1e-3:
        return 0.0
    return min(100.0, 100 * (used - before[1]) / (now - before[0]))


def cpu_percent(interval=None, percpu=False):
    if interval:
        _busy('system')
        time.sleep(interval)
    busy, cores = _busy('system'), cpu_count()
    return [round(busy, 1)] + [0.0] * (cores - 1) if percpu else round(busy / cores, 1)


def cpu_times(percpu=False):
    used = time.process_time()
    return scputimes(round(used, 2), 0.0, 0.0, round((time.time() - _started) * cpu_count() - used, 2), 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)


def cpu_freq(percpu=False):
    return None


def getloadavg():
    return tuple(_host('load', [0.0, 0.0, 0.0]))


def virtual_memory():
    total = int(_host('ram_gb', 16) * 2 ** 30)
    used = _own_bytes()
    left = total - used
    return svmem(total, left, round(100 * used / total, 1), used, left, used, 0, 0, 0, 0, 0)


def swap_memory():
    return sswap(0, 0, 0, 0.0, 0, 0)


def disk_usage(path):
    total, used, free = shutil.disk_usage(path)
    return sdiskusage(total, used, free, round(100 * used / total, 1) if total else 0.0)


def disk_partitions(all=False):
    return [sdiskpart('overlay', '/', 'overlay', 'rw,relatime')]


def disk_io_counters(perdisk=False, nowrap=True):
    return {} if perdisk else sdiskio(*[0] * 9)


def net_io_counters(pernic=False, nowrap=True):
    return {} if pernic else snetio(*[0] * 8)


def net_if_addrs():
    return {}


def boot_time():
    return _started


def pids():
    return [os.getpid()]


def pid_exists(pid):
    return pid in pids()


def process_iter(attrs=None, ad_value=None):
    return iter([Process()])


def wait_procs(procs, timeout=None, callback=None):
    return [], list(procs)


class Process:
    def __init__(self, pid=None):
        self.pid = os.getpid() if pid is None else pid
        if not pid_exists(self.pid):
            raise NoSuchProcess(self.pid)
        self.info = {}

    def memory_info(self):
        size = _own_bytes()
        return pmem(size, size, 0, 0, 0, size, 0)

    memory_full_info = memory_info

    def memory_percent(self, memtype='rss'):
        return 100 * _own_bytes() / virtual_memory().total

    def cpu_percent(self, interval=None):
        if interval:
            _busy('process')
            time.sleep(interval)
        return round(_busy('process'), 1)

    def cpu_times(self):
        return pcputimes(round(time.process_time(), 2), 0.0, 0.0, 0.0, 0.0)

    def cpu_affinity(self, cpus=None):
        return list(range(cpu_count()))

    def create_time(self):
        return _started

    def name(self):
        return 'python3'

    def exe(self):
        return sys.executable

    def cmdline(self):
        return ['python3', *sys.argv]

    def cwd(self):
        return os.getcwd()

    def username(self):
        return os.environ.get('USER', 'root')

    def status(self):
        return STATUS_RUNNING

    def num_threads(self):
        import threading
        return threading.active_count()

    def num_fds(self):
        return 3

    def nice(self, value=None):
        return 0

    def ppid(self):
        return os.getppid()

    def parent(self):
        return None

    def children(self, recursive=False):
        return []

    def is_running(self):
        return True

    def oneshot(self):
        import contextlib
        return contextlib.nullcontext()

    def as_dict(self, attrs=None, ad_value=None):
        known = ('pid', 'name', 'cmdline', 'status', 'username', 'create_time', 'num_threads', 'memory_info')
        values = {n: getattr(self, n) for n in attrs or known}
        return {n: v() if callable(v) else v for n, v in values.items()}

    def terminate(self):
        import signal
        os.kill(self.pid, signal.SIGTERM)

    def kill(self):
        import signal
        os.kill(self.pid, signal.SIGKILL)

    def wait(self, timeout=None):
        return 0

    def __repr__(self):
        return f"psutil.Process(pid={self.pid}, name='{self.name()}', status='running')"
