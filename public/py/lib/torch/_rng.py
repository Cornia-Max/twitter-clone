"""Random numbers. The CPU generator reproduces PyTorch's own stream, so seeded tutorials print the same numbers."""
import math
import os

import numpy as np

from . import _kern

_TWO_PI = 2 * math.pi


class Generator:
    __module__ = 'torch'

    def __init__(self, device='cpu'):
        from ._dtypes import as_device
        self.device = as_device(device)
        self._bits = np.random.MT19937()
        self._next = None
        self.manual_seed(67280421310721 if self.device.type == 'cpu' else 0)

    def manual_seed(self, seed):
        seed = int(seed)
        self._seed = seed
        self._bits._legacy_seeding(seed & 0xFFFFFFFF)
        self._next = None
        return self

    def seed(self):
        seed = int.from_bytes(os.urandom(8), 'little') >> 1
        self.manual_seed(seed)
        return seed

    def initial_seed(self):
        return self._seed

    def get_state(self):
        from ._tensor import from_numpy
        state = self._bits.state['state']
        head = np.array([self._seed & 0xFFFFFFFF, state['pos'], 0 if self._next is None else 1], np.int64)
        tail = np.array([self._next or 0.0])
        raw = np.concatenate([head.view(np.uint8), state['key'].astype(np.uint64).view(np.uint8), tail.view(np.uint8)])
        return from_numpy(np.concatenate([raw, np.zeros(5056 - len(raw), np.uint8)]))

    def set_state(self, state):
        raw = np.ascontiguousarray(np.asarray(state._a if hasattr(state, '_a') else state, np.uint8))
        head = raw[:24].view(np.int64)
        self._seed = int(head[0])
        self._bits.state = {'bit_generator': 'MT19937',
                            'state': {'key': raw[24:24 + 624 * 8].view(np.uint64).astype(np.uint32), 'pos': int(head[1])}}
        self._next = float(raw[24 + 624 * 8:32 + 624 * 8].view(np.float64)[0]) if head[2] else None
        return self

    def clone_state(self):
        return self._bits.state, self._next

    def restore(self, saved):
        self._bits.state, self._next = saved

    # -- raw words ---------------------------------------------------------------------------------------------------
    def words(self, n):
        return self._bits.random_raw(n)

    def skip(self, n):
        self._bits.random_raw(n, False)

    @property
    def at(self):
        """Address of the generator's state: 624 words and the position in them."""
        return self._bits.ctypes.state_address

    def uniform32(self, n):
        fast = _kern.uniform(self.at, n) if n > 64 else None
        return fast if fast is not None else (self._bits.random_raw(n) & 0xFFFFFF).astype(np.float32) * np.float32(2.0 ** -24)

    def words64(self, n):
        w = self._bits.random_raw(2 * n).reshape(-1, 2)
        return (w[:, 0] << np.uint64(32)) | w[:, 1]

    def uniform64(self, n):
        return (self.words64(n) & np.uint64((1 << 53) - 1)).astype(np.float64) * 2.0 ** -53


default_generator = Generator()
_cuda_generator = None


def default(device=None):
    global _cuda_generator
    if device is not None and device.type == 'cuda':
        if _cuda_generator is None:
            _cuda_generator = Generator('cpu')
            _cuda_generator.manual_seed(default()._seed)
        return _cuda_generator
    return default_generator


def manual_seed(seed):
    seed = int(seed)
    if not -0x8000000000000000 <= seed <= 0xFFFFFFFFFFFFFFFF:
        raise RuntimeError('Overflow when unpacking long long')
    default().manual_seed(seed)
    if _cuda_generator is not None:
        _cuda_generator.manual_seed(seed)
    return default()


def seed():
    value = default().seed()
    manual_seed(value)
    return value


# -- distributions -------------------------------------------------------------------------------------------------------
def rand(gen, n, double=False):
    return gen.uniform64(n) if double else gen.uniform32(n)


def _box_muller(u, out, double):
    """u: (k, 16) uniforms, as PyTorch's vectorised normal_fill."""
    one = 1.0 if double else np.float32(1)
    radius = np.sqrt(-2 * np.log(one - u[:, :8]))
    theta = (_TWO_PI if double else np.float32(_TWO_PI)) * u[:, 8:]
    out[:, :8], out[:, 8:] = radius * np.cos(theta), radius * np.sin(theta)


def randn_words(n):
    """How many 32-bit words a float32 randn of n >= 16 elements consumes."""
    return n + (16 if n % 16 else 0)


def randn(gen, n, double=False):
    if n >= 16:
        draw = gen.uniform64 if double else gen.uniform32
        kind = np.float64 if double else np.float32
        full = n // 16 * 16
        out = np.empty(n, kind)
        # All n uniforms are drawn first; a trailing partial block then redraws the last 16 values.
        chunk = 1 << 20
        for start in range(0, full, chunk):
            stop = min(full, start + chunk)
            _box_muller(draw(stop - start).reshape(-1, 16), out[start:stop].reshape(-1, 16), double)
        if n % 16:
            draw(n - full)
            last = np.empty((1, 16), kind)
            _box_muller(draw(16).reshape(1, 16), last, double)
            out[-16:] = last
        return out
    out = np.empty(n)
    for i in range(n):
        if gen._next is not None:
            out[i], gen._next = gen._next, None
            continue
        u1, u2 = gen.uniform64(2)
        radius, theta = math.sqrt(-2 * math.log1p(-u2)), _TWO_PI * u1
        gen._next = radius * math.sin(theta)
        out[i] = radius * math.cos(theta)
    return out if double else out.astype(np.float32)


def randint(gen, low, high, n):
    span = high - low
    if span >= 1 << 32:
        return (gen.words64(n) % np.uint64(span)).astype(np.int64) + low
    return (gen.words(n) % np.uint64(span)).astype(np.int64) + low


def randperm(gen, n):
    if n < 2:
        return np.arange(n)
    picks = (gen.words(n - 1) % np.arange(n, 1, -1, dtype=np.uint64)).tolist()
    order = list(range(n))
    for i, z in enumerate(picks):
        order[i], order[i + z] = order[i + z], order[i]
    return np.array(order, np.int64)


def bernoulli(gen, p, n):
    """Mask of n booleans that are True with probability p (a number, or a float32 array of n)."""
    return (gen.uniform32(n) if isinstance(p, np.ndarray) else gen.uniform64(n)) < p


def exponential(gen, n, rate=1.0):
    return -np.log1p(-gen.uniform64(n)) / rate
