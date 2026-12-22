import contextlib

from . import _rng
from ._rng import default_generator, manual_seed, seed  # noqa: F401


def initial_seed():
    return default_generator.initial_seed()


def get_rng_state():
    return default_generator.get_state()


def set_rng_state(new_state):
    default_generator.set_state(new_state)


@contextlib.contextmanager
def fork_rng(devices=None, enabled=True, **_):
    if not enabled:
        yield
        return
    from ._dtypes import device
    from ._sim import visible_gpus
    gens = [default_generator, *([_rng.default(device('cuda', 0))] if visible_gpus() else [])]
    saved = [g.get_state() for g in gens]
    try:
        yield
    finally:
        for g, state in zip(gens, saved):
            g.set_state(state)
