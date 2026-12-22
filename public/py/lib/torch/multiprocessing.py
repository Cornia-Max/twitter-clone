"""Processes run one after the other in this process: enough for spawn-style launchers and for queues."""
from multiprocessing import *  # noqa: F401,F403


def spawn(fn, args=(), nprocs=1, join=True, daemon=False, start_method='spawn'):
    import os
    os.environ.setdefault('WORLD_SIZE', str(nprocs))
    fn(0, *args)


def set_sharing_strategy(strategy):
    pass


def get_all_sharing_strategies():
    return {'file_descriptor', 'file_system'}


def set_start_method(method, force=False):
    pass


def get_start_method(allow_none=False):
    return 'spawn'
