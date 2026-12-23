"""torch.jit: scripts and traces are the Python they came from."""


def script(obj, **_):
    return obj


def trace(func, example_inputs=None, **_):
    return func


def ignore(fn=None, **_):
    return fn if callable(fn) else lambda f: f


unused = export = script_if_tracing = _script_if_tracing = _overload_method = ignore


def is_scripting():
    return False


def is_tracing():
    return False


def save(m, f, **_):
    from ._serialize import save as write
    write(m, f)


def load(f, map_location=None, **_):
    from ._serialize import load as read
    return read(f, map_location, weights_only=False)
