"""The parts of the standard library that need an operating system, connected to the simulated machine."""
import asyncio
import builtins
import contextlib
import errno
import getpass
import importlib
import io
import os
import platform
import shutil
import signal
import subprocess
import sys
import sysconfig
import threading
import time

import _mirror
from _mirror import _process, _sockets


def sleep(seconds, /):
    seconds = float(seconds) if not hasattr(seconds, '__index__') else seconds.__index__()
    if seconds < 0:
        raise ValueError('sleep length must be non-negative')
    if seconds < 0.001:
        end = time.perf_counter() + seconds
        while time.perf_counter() < end:
            pass
        return
    _mirror.nap(seconds)


_real_signal = signal.signal


def _signal(number, handler):
    """The machine sends a program only the signals it takes; the others end it from outside."""
    before = _real_signal(number, handler)
    changed = (before == signal.SIG_DFL) != (handler == signal.SIG_DFL)
    if changed and number in (signal.SIGTERM, signal.SIGHUP, signal.SIGUSR1, signal.SIGUSR2, signal.SIGQUIT):
        try:
            _mirror.call('signal.catch', {'signal': int(number), 'on': handler != signal.SIG_DFL})
        except _mirror.HostError:
            pass  # no terminal, or a moment in which nobody can wait
    return before


class Leave(SystemExit):
    """The program is over at once: no exit functions, no threads that finish."""


def _leave(status):
    if not _mirror.process.get('pid'):
        _real_leave(status)  # The kernel of a notebook dies, and the notebook starts another one.
    raise Leave(status)


def _raise_signal(number):
    """A signal nobody handles ends the program the way it ends every other one on this machine."""
    number = int(number)
    ends = number not in (signal.SIGINT, signal.SIGCHLD, signal.SIGCONT, signal.SIGURG, signal.SIGWINCH)
    if ends and _mirror.process.get('pid') and signal.getsignal(number) in (signal.SIG_DFL, None):
        for stream in (sys.stdout, sys.stderr):
            stream.flush()
        _mirror.call('shell.signal', {'pid': os.getpid(), 'signal': number})
        raise Leave(128 + number)
    return _real_raise_signal(number)


_real_leave = os._exit
_real_raise_signal = signal.raise_signal


def _input(prompt='', /):
    from _mirror._kernel import ask
    if sys.stdin is not sys.__stdin__ and sys.stdin is not None:
        sys.stdout.write(str(prompt))
        sys.stdout.flush()
        line = sys.stdin.readline()
        if not line:
            raise EOFError('EOF when reading a line')
        return line.rstrip('\n')
    return ask(prompt)


def _getpass(prompt='Password: ', stream=None, *, echo_char=None):
    from _mirror._kernel import ask
    return ask(prompt, secret=True)


# ------------------------------------------------------------------------------------------------------- files

_real_open = io.open
_real_os_open = os.open


def _fetch_large(file):
    """Big files stay on the machine's disk until a program opens them."""
    from _mirror_js import fill, isRemote
    try:
        path = os.path.realpath(os.fspath(file))
        path = path.decode() if isinstance(path, bytes) else path
    except TypeError:
        return
    if isRemote(path):
        fill(path, _mirror.call('fs.read', {'path': path}))


def _open(file, mode='r', buffering=-1, encoding=None, errors=None, newline=None, closefd=True, opener=None):
    from _mirror_js import remoteCount
    if not isinstance(file, int) and 'w' not in mode and remoteCount():
        _fetch_large(file)
    return _real_open(file, mode, buffering, encoding, errors, newline, closefd, opener)


def _os_open(path, flags, mode=0o777, *, dir_fd=None):
    from _mirror_js import remoteCount
    if not flags & os.O_TRUNC and remoteCount():
        _fetch_large(path)
    return _real_os_open(path, flags, mode)


# ----------------------------------------------------------------------------------------------------- threads

_threads = []
#: Threads whose server goes on answering while the rest of the program runs.
_staying = []
#: Watchers that loop until the program ends: tqdm's and the one that redraws rich's live displays.
_ENDLESS = {'TMonitor', '_RefreshThread'}


@contextlib.contextmanager
def without_loop():
    """An event loop belongs to the thread that runs it. Another thread sees none and may start its own."""
    loop = asyncio._get_running_loop()
    task = asyncio.tasks._swap_current_task(loop, None) if loop else None
    asyncio._set_running_loop(None)
    try:
        yield
    finally:
        asyncio._set_running_loop(loop)
        if loop:
            asyncio.tasks._swap_current_task(loop, task)


def _start(self):
    """
    One interpreter, one thread: a thread runs when it is started, until it is finished. Producers and consumers that
    share a queue, streamers and pools work, and so do servers; two other endless loops next to each other do not.
    """
    if not self._initialized:
        raise RuntimeError('thread.__init__() not called')
    if self._started.is_set():
        raise RuntimeError('threads can only be started once')
    self._started.set()
    self._ident = id(self)
    self._native_id = self._ident & 0xFFFF
    if type(self).__name__ in _ENDLESS:
        return
    with threading._active_limbo_lock:
        threading._active[self._ident] = self
    current = threading.current_thread
    threading.current_thread = threading.currentThread = lambda: self
    stays = False
    try:
        with without_loop():
            self.run()
    except _sockets.StaysUp:
        stays = True
        _staying.append(self)
    except SystemExit:
        pass
    except KeyboardInterrupt:
        raise
    except BaseException:
        threading.excepthook(threading.ExceptHookArgs([*sys.exc_info(), self]))
    finally:
        threading.current_thread = threading.currentThread = current
        if not stays:
            thread_ended(self)


def thread_ended(thread):
    threading._active.pop(thread._ident, None)
    thread._mirror_done = True
    if thread in _staying:
        _staying.remove(thread)


def _is_alive(self):
    if self is threading.main_thread():
        return True
    return self._started.is_set() and not getattr(self, '_mirror_done', False)


def _join(self, timeout=None):
    if not self._started.is_set():
        raise RuntimeError('cannot join thread before it is started')
    end = None if timeout is None else time.monotonic() + timeout
    while self in _staying and (end is None or time.monotonic() < end):
        _mirror.nap(0.03)


def _timer_start(self):
    """threading.Timer waits first; it runs once the program has nothing else to do."""
    self._started.set()
    self._due = time.monotonic() + self.interval
    _threads.append(self)


def _timer_join(self, timeout=None):
    if self in _threads:
        _threads.remove(self)
        wait = self._due - time.monotonic()
        if timeout is not None and wait > timeout:
            _threads.append(self)
            return sleep(max(0, timeout))
        if not self.finished.is_set():
            if wait > 0:
                sleep(wait)
            self.function(*self.args, **self.kwargs)
        self.finished.set()
        self._mirror_done = True


def join_threads():
    while _threads:
        timer = min(_threads, key=lambda t: t._due)
        if timer.daemon:
            _threads.remove(timer)
        else:
            timer.join()
    while any(not thread.daemon for thread in _staying):
        _mirror.nap(0.1)


def end_threads(kept):
    """The program is over: what it left running goes with it. `kept` were there before it."""
    _threads.clear()
    for thread in list(_staying):
        if thread not in kept:
            _sockets.end_of(thread)
            thread_ended(thread)


def _submit(self, fn, /, *args, **kwargs):
    from concurrent.futures import Future
    if self._shutdown:
        raise RuntimeError('cannot schedule new futures after shutdown')
    future = Future()
    future.set_running_or_notify_cancel()
    try:
        with without_loop():
            result = fn(*args, **kwargs)
        future.set_result(result)
    except KeyboardInterrupt:
        raise
    except BaseException as error:
        future.set_exception(error)
    return future


# ----------------------------------------------------------------------------------------------------- asyncio


class _Selector:
    """Never ready: an event loop over it only sleeps until its next timer, during which JavaScript can run."""

    def __init__(self, loop):
        self._map = {}
        self.loop = loop
        #: The servers of this loop that accept connections.
        self.serves = set()
        #: The loop is turned one step at a time, between everything else the program does.
        self.steps = False
        self.pause = 0

    def select(self, timeout=None):
        if self.steps:
            self.pause = 0.05 if timeout is None else timeout
            return []
        if timeout != 0 and self.serves and threading.current_thread() is not threading.main_thread() and _mirror.can_wait():
            _sockets.keep_running(self.loop)
        _mirror.nap(0.05 if timeout is None else timeout)
        return []

    def get_map(self):
        return self._map

    def close(self):
        pass


class Loop(asyncio.base_events.BaseEventLoop):
    def __init__(self, selector=None):
        super().__init__()
        self._selector = _Selector(self)
        self._main = None
        self._clock_resolution = 1e-3

    def run_until_complete(self, future):
        self._main = asyncio.ensure_future(future, loop=self)
        return super().run_until_complete(self._main)

    def _process_events(self, events):
        pass

    def _write_to_self(self):
        pass

    def add_signal_handler(self, sig, callback, *args):
        signal.signal(sig, lambda *_: callback(*args))

    def remove_signal_handler(self, sig):
        signal.signal(sig, signal.default_int_handler if sig == signal.SIGINT else signal.SIG_DFL)

    async def create_server(self, factory, host=None, port=None, *, sock=None, **options):
        return await _sockets.serve(self, factory, host, port, sock)

    async def create_connection(self, factory, host=None, port=None, *, ssl=None, sock=None, server_hostname=None,
                                **options):
        return await _sockets.connect(self, factory, host, port, ssl, sock, server_hostname)

    async def getaddrinfo(self, host, port, **options):
        return _sockets.getaddrinfo(host, port, **options)

    async def run_in_executor(self, executor, func, *args):
        with without_loop():
            return func(*args)


_close_runner = asyncio.Runner.close


def _runner_close(self):
    if not (self._loop and self._loop._selector.steps):
        _close_runner(self)


class Policy(asyncio.events._BaseDefaultEventLoopPolicy):
    _loop_factory = Loop



def wait_for(coroutine):
    """Runs a coroutine to its end from synchronous code, on the loop of this session."""
    loop = _mirror._host.get('loop')
    if loop is None or loop.is_closed():
        loop = _mirror._host['loop'] = Loop()
    asyncio.events._set_running_loop(None)
    try:
        return loop.run_until_complete(coroutine)
    finally:
        asyncio.events._set_running_loop(None)


# ------------------------------------------------------------------------------------------------------ system


def _terminal_size(fd=1):
    from _mirror._kernel import _options
    tty = _options.get('tty')
    if not tty:
        raise OSError(errno.ENOTTY, 'Inappropriate ioctl for device')
    return os.terminal_size((tty['cols'], tty['rows']))


def _uname():
    machine = _mirror.machine()
    return os.uname_result(('Linux', _mirror.host().get('hostname', 'localhost'), machine.get('kernel', '6.8.0-60-generic'),
                            '#63-Ubuntu SMP PREEMPT_DYNAMIC', machine.get('arch', 'x86_64')))


def _cpus():
    return _mirror.machine().get('vcpus', 4)


def disk_usage(path):
    """The interpreter only knows its own memory; df knows the disks of the machine."""
    os.stat(path)
    try:
        answer = subprocess.run(['df', os.path.abspath(path)], capture_output=True, text=True).stdout
        total, used, free = (1024 * int(blocks) for blocks in answer.splitlines()[-1].split()[1:4])
    except (OSError, ValueError, IndexError):
        return _disk_of_interpreter(path)
    return shutil._ntuple_diskusage(total, used, free)


_disk_of_interpreter = shutil.disk_usage


def install():
    time.sleep = sleep
    signal.signal = _signal
    shutil.disk_usage = disk_usage
    builtins.input = _input
    getpass.getpass = getpass.unix_getpass = _getpass
    getpass.getuser = lambda: os.environ.get('USER', 'root')
    builtins.open = io.open = _open
    os.open = _os_open
    os.cpu_count = _cpus
    os.process_cpu_count = _cpus
    os.sched_getaffinity = lambda pid: set(range(_cpus()))
    os.getloadavg = lambda: tuple(_mirror.machine().get('load', (0.1, 0.1, 0.1)))
    os.get_terminal_size = _terminal_size
    os.uname = _uname
    os.getpid = lambda: _mirror.process.get('pid') or _mirror.host().get('pid', 4242)
    os._exit = _leave
    os.abort = lambda: _raise_signal(signal.SIGABRT)
    signal.raise_signal = _raise_signal
    os.getppid = lambda: _mirror.process.get('ppid') or 1
    os.getuid = os.geteuid = lambda: 0 if os.environ.get('USER', 'root') == 'root' else 1000
    threading.Thread.start = _start
    threading.Thread.is_alive = _is_alive
    threading.Thread.join = _join
    threading.Timer.start = _timer_start
    threading.Timer.join = _timer_join
    import concurrent.futures.thread
    concurrent.futures.thread.ThreadPoolExecutor.submit = _submit
    platform.libc_ver = lambda *a, **k: ('glibc', '2.39')
    platform._uname_cache = None
    # The interpreter's description of its own build is a module named after the real platform.
    build = sysconfig._get_sysconfigdata_name()
    sys.platform = 'linux'
    sys.version = sys.version.partition('[')[0].strip() + ' [GCC 13.3.0]'
    platform._sys_version_cache.clear()
    sys.modules[sysconfig._get_sysconfigdata_name()] = importlib.import_module(build)
    _mirror._browser_loop = asyncio.get_event_loop()
    asyncio.events._event_loop_policy = Policy()
    asyncio.events._set_running_loop(None)
    asyncio.Runner.close = _runner_close
    asyncio.new_event_loop = asyncio.events.new_event_loop = Loop
    # Servers like uvicorn ask for this one by name.
    asyncio.SelectorEventLoop = asyncio.unix_events.SelectorEventLoop = Loop
    from pyodide.webloop import _orig_run
    asyncio.run = asyncio.runners.run = _orig_run
    _process.install()
    _sockets.install()
