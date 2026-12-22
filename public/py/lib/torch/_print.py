"""How tensors look when printed."""
import contextlib
import math

import numpy as np

from ._autograd import G
from ._dtypes import bool_, complex64, complex128, float64, get_default_device, get_default_dtype, int64


class _Options:
    precision, threshold, edgeitems, linewidth, sci_mode = 4, 1000, 3, 80, None


OPTIONS = _Options()
PROFILES = {'default': (4, 1000, 3), 'short': (2, 1000, 2), 'full': (4, math.inf, 3)}


def set_printoptions(precision=None, threshold=None, edgeitems=None, linewidth=None, profile=None, sci_mode=None):
    if profile is not None:
        OPTIONS.precision, OPTIONS.threshold, OPTIONS.edgeitems = PROFILES[profile]
        OPTIONS.linewidth = 80
    for name, value in (('precision', precision), ('threshold', threshold), ('edgeitems', edgeitems),
                        ('linewidth', linewidth)):
        if value is not None:
            setattr(OPTIONS, name, value)
    OPTIONS.sci_mode = sci_mode


def get_printoptions():
    return {name: getattr(OPTIONS, name) for name in ('precision', 'threshold', 'edgeitems', 'linewidth', 'sci_mode')}


@contextlib.contextmanager
def printoptions(**kwargs):
    before = get_printoptions()
    set_printoptions(**kwargs)
    try:
        yield
    finally:
        set_printoptions(**before)


class _Formatter:
    def __init__(self, a):
        a = a.reshape(-1)
        self.floating = a.dtype.kind == 'f'
        self.whole, self.scientific, self.width = True, False, 1
        if not self.floating:
            self.width = max([1, *(len(str(v)) for v in a.tolist())])
            return
        real = a[np.isfinite(a) & (a != 0)].astype(np.float64)
        if not real.size:
            return
        low, high = np.abs(real).min(), np.abs(real).max()
        self.whole = bool((real == np.ceil(real)).all())
        self.scientific = bool(high / low > 1000.0 or high > 1.0e8 or low < 1.0e-4) if OPTIONS.sci_mode is None \
            else OPTIONS.sci_mode
        if self.scientific:
            self.width = max(len(f'{v:.{OPTIONS.precision}e}') for v in real.tolist())
        elif self.whole:
            self.width = max(len(f'{v:.0f}') + 1 for v in real.tolist())
        else:
            self.width = max(len(f'{v:.{OPTIONS.precision}f}') for v in real.tolist())

    def format(self, value):
        if not self.floating:
            text = str(value)
        elif self.scientific:
            text = f'{value:.{OPTIONS.precision}e}'
        elif self.whole:
            text = f'{value:.0f}'
            if math.isfinite(value):
                text += '.'
        else:
            text = f'{value:.{OPTIONS.precision}f}'
        return text.rjust(self.width)


class _Complex:
    def __init__(self, a):
        self.real, self.imag = _Formatter(a.real), _Formatter(a.imag)
        self.width = self.real.width + self.imag.width + 1

    def format(self, value):
        imag = (self.imag.format(value.imag) + 'j').lstrip()
        return self.real.format(value.real) + ('' if imag[0] in '+-' else '+') + imag


def _corners(a):
    """The part of a large array that is shown."""
    e = OPTIONS.edgeitems
    for axis, size in enumerate(a.shape):
        if size > 2 * e:
            a = np.take(a, [*range(e), *range(size - e, size)], axis)
    return a


def _body(a, indent, short, fmt):
    e = OPTIONS.edgeitems
    if a.ndim == 0:
        return fmt.format(a.item())
    cut = short and a.shape[0] > 2 * e
    if a.ndim == 1:
        per_line = max(1, math.floor((OPTIONS.linewidth - indent) / (fmt.width + 2)))
        if cut:
            data = [fmt.format(v) for v in a[:e].tolist()] + [' ...'] + [fmt.format(v) for v in a[-e:].tolist()]
        else:
            data = [fmt.format(v) for v in a.tolist()]
        lines = [', '.join(data[i:i + per_line]) for i in range(0, len(data), per_line)]
        return '[' + (',\n' + ' ' * (indent + 1)).join(lines) + ']'
    if cut:
        rows = [_body(a[i], indent + 1, short, fmt) for i in range(e)] + ['...'] + \
               [_body(a[i], indent + 1, short, fmt) for i in range(len(a) - e, len(a))]
    else:
        rows = [_body(row, indent + 1, short, fmt) for row in a]
    return '[' + (',' + '\n' * (a.ndim - 1) + ' ' * (indent + 1)).join(rows) + ']'


def array_text(a, indent):
    if a.size == 0:
        return '[]'
    short = a.size > OPTIONS.threshold
    seen = _corners(a) if short else a
    return _body(a, indent, short, (_Complex if a.dtype.kind == 'c' else _Formatter)(seen))


def to_string(t):
    from .nn.parameter import Parameter
    from ._tensor import HUGE, Tensor
    prefix = 'tensor(' if type(t) in (Tensor, Parameter) else f'{type(t).__name__}('
    indent = len(prefix)
    suffixes = []
    if t.device.type != get_default_device().type or t.device.type == 'cuda' and t.device.index:
        suffixes.append(f"device='{t.device}'")
    default = get_default_dtype()
    usual = t.dtype in (default, complex128 if default is float64 else complex64, int64, bool_)
    if t.device.type == 'meta' or t._abs and (t._lz is None or t.numel() >= HUGE):
        suffixes.append(f'size={tuple(t._s)}')
        if t.dtype is not default:
            suffixes.append(f'dtype={t.dtype}')
        body = '...'
    elif t.numel() == 0:
        if len(t._s) != 1:
            suffixes.append(f'size={tuple(t._s)}')
        if t.dtype is not default:
            suffixes.append(f'dtype={t.dtype}')
        body = '[]'
    else:
        if not usual:
            suffixes.append(f'dtype={t.dtype}')
        before, G.grad = G.grad, False
        try:
            a = t._values()
        finally:
            G.grad = before
        body = array_text(a, indent)
    if t._fn is not None:
        suffixes.append(f'grad_fn=<{t._fn.name()}>')
    elif t._rg:
        suffixes.append('requires_grad=True')
    text = prefix + body
    last = len(text) - text.rfind('\n') + 1
    parts = [text]
    for suffix in suffixes:
        if last + len(suffix) + 2 > OPTIONS.linewidth:
            parts.append(',\n' + ' ' * indent + suffix)
            last = indent + len(suffix)
        else:
            parts.append(', ' + suffix)
            last += len(suffix) + 2
    return ''.join(parts) + ')'
