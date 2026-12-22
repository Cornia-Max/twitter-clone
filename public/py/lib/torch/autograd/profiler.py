import contextlib


class set_detect_anomaly:
    def __init__(self, mode=True, check_nan=True):
        self.mode = mode

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass


class detect_anomaly(set_detect_anomaly):
    def __init__(self, check_nan=True):
        import warnings
        warnings.warn('Anomaly Detection has been enabled. This mode will increase the runtime and should only be enabled for '
                      'debugging.', stacklevel=2)
        super().__init__(True)


class record_function(contextlib.ContextDecorator):
    def __init__(self, name, args=None):
        self.name = name

    def __enter__(self):
        from ..profiler import _active
        import time
        self.start = time.perf_counter()
        self.watching = _active[-1] if _active else None
        return self

    def __exit__(self, *exc):
        if self.watching is not None:
            import time
            self.watching._add(self.name, time.perf_counter() - self.start)


@contextlib.contextmanager
def emit_nvtx(enabled=True, record_shapes=False):
    yield


def profile(*args, **kwargs):
    from ..profiler import profile as make
    return make()
