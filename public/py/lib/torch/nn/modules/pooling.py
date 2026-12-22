from .module import Module
from .. import functional as F


class _MaxPoolNd(Module):
    n = 2

    def __init__(self, kernel_size, stride=None, padding=0, dilation=1, return_indices=False, ceil_mode=False):
        super().__init__()
        self.kernel_size, self.stride, self.padding = kernel_size, kernel_size if stride is None else stride, padding
        self.dilation, self.return_indices, self.ceil_mode = dilation, return_indices, ceil_mode

    def forward(self, input):
        return F._n.max_pool(input, self.kernel_size, self.stride, self.padding, self.dilation, self.ceil_mode,
                             self.return_indices, self.n)

    def extra_repr(self):
        return (f'kernel_size={self.kernel_size}, stride={self.stride}, padding={self.padding}, dilation={self.dilation}, '
                f'ceil_mode={self.ceil_mode}')


class _AvgPoolNd(Module):
    n = 2

    def __init__(self, kernel_size, stride=None, padding=0, ceil_mode=False, count_include_pad=True, divisor_override=None):
        super().__init__()
        self.kernel_size, self.stride, self.padding = kernel_size, kernel_size if stride is None else stride, padding
        self.ceil_mode, self.count_include_pad, self.divisor_override = ceil_mode, count_include_pad, divisor_override

    def forward(self, input):
        return F._n.avg_pool(input, self.kernel_size, self.stride, self.padding, self.ceil_mode, self.count_include_pad,
                             self.divisor_override, self.n)

    def extra_repr(self):
        return f'kernel_size={self.kernel_size}, stride={self.stride}, padding={self.padding}'


class _AdaptivePool(Module):
    n, how = 2, 'avg'

    def __init__(self, output_size, return_indices=False):
        super().__init__()
        self.output_size = output_size

    def forward(self, input):
        return F._n.adaptive_pool(input, self.output_size, self.n, self.how)

    def extra_repr(self):
        return f'output_size={self.output_size}'


def _make(name, base, **fields):
    return type(name, (base,), {**fields, '__module__': __name__})


MaxPool1d, MaxPool2d, MaxPool3d = (_make(f'MaxPool{n}d', _MaxPoolNd, n=n) for n in (1, 2, 3))
AvgPool1d, AvgPool2d, AvgPool3d = (_make(f'AvgPool{n}d', _AvgPoolNd, n=n) for n in (1, 2, 3))
AdaptiveAvgPool1d, AdaptiveAvgPool2d, AdaptiveAvgPool3d = (
    _make(f'AdaptiveAvgPool{n}d', _AdaptivePool, n=n, how='avg') for n in (1, 2, 3))
AdaptiveMaxPool1d, AdaptiveMaxPool2d, AdaptiveMaxPool3d = (
    _make(f'AdaptiveMaxPool{n}d', _AdaptivePool, n=n, how='max') for n in (1, 2, 3))
