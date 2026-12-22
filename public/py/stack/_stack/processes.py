"""
Pools of worker processes. A browser gives a program one process, so the work of a pool is done in it, one task after the
other: the results are the same, only not faster.
"""
import errno
import os
import queue
import sys
import threading
import types


class _Result:
    def __init__(self, function, args, kwargs, callback=None, error_callback=None):
        self._value = self._error = None
        try:
            self._value = function(*args, **(kwargs or {}))
            if callback:
                callback(self._value)
        except Exception as error:
            self._error = error
            if error_callback:
                error_callback(error)

    def ready(self):
        return True

    def successful(self):
        return self._error is None

    def wait(self, timeout=None):
        return None

    def get(self, timeout=None):
        if self._error is not None:
            raise self._error
        return self._value


class Pool:
    def __init__(self, processes=None, initializer=None, initargs=(), maxtasksperchild=None, context=None):
        if processes is not None and processes < 1:
            raise ValueError('Number of processes must be at least 1')
        self._processes, self._ctx, self._pool, self._open = processes or 1, context, [], True
        if initializer:
            initializer(*(initargs or ()))

    def _check(self):
        if not self._open:
            raise ValueError('Pool not running')

    def apply(self, func, args=(), kwds=None):
        return self.apply_async(func, args, kwds).get()

    def apply_async(self, func, args=(), kwds=None, callback=None, error_callback=None):
        self._check()
        return _Result(func, args, kwds, callback, error_callback)

    def map(self, func, iterable, chunksize=None):
        self._check()
        return [func(item) for item in iterable]

    def map_async(self, func, iterable, chunksize=None, callback=None, error_callback=None):
        return self.apply_async(self.map, (func, iterable), None, callback, error_callback)

    def imap(self, func, iterable, chunksize=1):
        self._check()
        return map(func, iterable)

    imap_unordered = imap

    def starmap(self, func, iterable, chunksize=None):
        self._check()
        return [func(*args) for args in iterable]

    def starmap_async(self, func, iterable, chunksize=None, callback=None, error_callback=None):
        return self.apply_async(self.starmap, (func, iterable), None, callback, error_callback)

    def close(self):
        self._open = False

    terminate = close

    def join(self):
        if self._open:
            raise ValueError('Pool is still running')

    def __enter__(self):
        self._check()
        return self

    def __exit__(self, *_):
        self.terminate()


class Manager:
    """Objects that processes share: ordinary ones, there is only one process."""
    Queue, JoinableQueue = queue.Queue, queue.Queue
    Lock, RLock, Event, Semaphore, Condition = (threading.Lock, threading.RLock, threading.Event, threading.Semaphore,
                                                threading.Condition)
    dict, list, Namespace = dict, list, types.SimpleNamespace

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return None

    def shutdown(self):
        return None


class SemLock:
    """What _multiprocessing.SemLock does, between the threads of one process."""
    SEM_VALUE_MAX = 2147483647

    def __init__(self, kind, value, maxvalue, name=None, unlink=True):
        self.kind, self.maxvalue, self.name, self.handle = kind, maxvalue, name, 0
        self._value, self._owner, self._depth, self._changed = value, None, 0, threading.Condition()

    def acquire(self, block=True, timeout=None):
        me = threading.get_ident()
        with self._changed:
            if self.kind == 0 and self._owner == me:
                self._depth += 1
                return True
            if self._value <= 0 and not (block and self._changed.wait_for(lambda: self._value > 0, timeout)):
                return False
            self._value -= 1
            self._owner, self._depth = me, 1
            return True

    __enter__ = acquire

    def release(self):
        with self._changed:
            if self.kind == 0:
                if self._owner != threading.get_ident():
                    raise AssertionError('attempt to release recursive lock not owned by thread')
                self._depth -= 1
                if self._depth:
                    return
                self._owner = None
            elif self._value >= self.maxvalue:
                raise ValueError('semaphore or lock released too many times')
            self._value += 1
            self._changed.notify()

    def __exit__(self, *_):
        self.release()

    def _count(self):
        return self._depth if self._is_mine() else 0

    def _is_mine(self):
        return self._owner == threading.get_ident()

    def _is_zero(self):
        return self._value == 0

    def _get_value(self):
        return self._value

    def _after_fork(self):
        return None

    @staticmethod
    def _rebuild(*_):
        raise OSError('a lock cannot move to another process')


def install():
    """The compiled part of multiprocessing, enough to import what is built on it."""
    if '_multiprocessing' in sys.modules:
        return
    try:
        import _multiprocessing  # noqa: F401
    except ImportError:
        stub = types.ModuleType('_multiprocessing')
        stub.SemLock, stub.sem_unlink, stub.flags = SemLock, lambda name: None, {}
        sys.modules[stub.__name__] = stub
        shared = types.ModuleType('_posixshmem')
        shared.shm_open = shared.shm_unlink = _no_shared_memory
        sys.modules[shared.__name__] = shared
        # joblib would start workers with fork and exec. Without them it does the work itself.
        os.environ.setdefault('JOBLIB_MULTIPROCESSING', '0')


def _no_shared_memory(*_args, **_options):
    raise OSError(errno.ENOSYS, os.strerror(errno.ENOSYS))


def adjust(module):
    if module.__name__.endswith('py_utils'):
        module.iflatmap_unordered = _iflatmap
        return
    module.BaseContext.Pool = lambda self, processes=None, initializer=None, initargs=(), maxtasksperchild=None: \
        Pool(processes, initializer, initargs, maxtasksperchild, self)
    module.BaseContext.Manager = lambda self: Manager()
    package = sys.modules.get(module.__name__.rpartition('.')[0])
    for name in ('Pool', 'Manager'):
        if hasattr(package, name):
            setattr(package, name, getattr(module._default_context, name))


def _iflatmap(pool, func, *, kwargs_iterable):
    for kwargs in kwargs_iterable:
        yield from func(**kwargs)
