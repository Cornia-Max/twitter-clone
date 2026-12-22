import contextlib


@contextlib.contextmanager
def dual_level():
    yield 0


def make_dual(tensor, tangent, *, level=None):
    raise NotImplementedError('Forward mode AD is not available in this build')
