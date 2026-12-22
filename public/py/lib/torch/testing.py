import numpy as np

import torch


def assert_close(actual, expected, *, rtol=None, atol=None, equal_nan=False, msg=None, **_):
    a, b = torch.as_tensor(actual), torch.as_tensor(expected)
    if a._s != b._s:
        raise AssertionError(f'The values for attribute \'shape\' do not match: {a.shape} != {b.shape}.')
    if a.dtype is not b.dtype:
        raise AssertionError(f'The values for attribute \'dtype\' do not match: {a.dtype} != {b.dtype}.')
    if rtol is None:
        rtol, atol = {'float16': (1e-3, 1e-5), 'bfloat16': (1.6e-2, 1e-5), 'float32': (1.3e-6, 1e-5),
                      'float64': (1e-7, 1e-7)}.get(a.dtype.name, (0.0, 0.0))
    x, y = a.detach()._values(), b.detach()._values()
    ok = np.isclose(x, y, rtol, atol or 0.0, equal_nan) if a.dtype.kind >= 2 else x == y
    if np.all(ok):
        return
    if a.dim() == 0:
        raise AssertionError(f'Scalars are not close!\n\nExpected {b.item()} but got {a.item()}.')
    gap = np.where(ok, 0, np.abs(x.astype(np.float64) - y))
    at = tuple(int(i) for i in np.unravel_index(np.argmax(gap), gap.shape))
    bad = int((~ok).sum())
    raise AssertionError(f'Tensor-likes are not {"close" if a.dtype.kind >= 2 else "equal"}!\n\nMismatched elements: {bad} / '
                         f'{ok.size} ({100 * bad / ok.size:.1f}%)\nGreatest absolute difference: {gap.max()} at index {at}'
                         f' (up to {atol} allowed)')


def make_tensor(*shape, dtype, device='cpu', low=None, high=None, requires_grad=False, **_):
    shape = shape[0] if len(shape) == 1 and not isinstance(shape[0], int) else shape
    low, high = -9 if low is None else low, 9 if high is None else high
    if dtype.is_floating_point:
        return (torch.rand(shape, dtype=dtype, device=device) * (high - low) + low).requires_grad_(requires_grad)
    return torch.randint(int(low), int(high) + 1, tuple(shape), device=device).to(dtype)
