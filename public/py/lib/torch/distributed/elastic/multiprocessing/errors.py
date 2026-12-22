import functools


class ChildFailedError(Exception):
    pass


def record(fn, error_handler=None):
    @functools.wraps(fn)
    def run(*args, **kwargs):
        return fn(*args, **kwargs)
    return run
